import type { AuthError } from '../types/neon';
import { neon, checkDatabaseIdentity } from '../api/client';
import { getBusinessById, createBusiness, upsertBusiness } from '../api/businesses';
import { getMembershipByUserId, upsertBusinessMember } from '../api/businessMembers';
import { redeemInviteCode } from '../api/employeeInvites';
import { getMyBusinessAccess } from '../api/businessAccess';
import {
  currentUserId,
  currentBusinessId,
  currentUserRole,
  currentBusiness,
  businessAccess,
  resetSession,
} from '../stores/session';
import { LOCKED_STATUSES, type PaidPlan } from '../types/businessAccess';
import { getPendingTrial } from '../utils/pendingTrial';
import type { Tables, TablesInsert } from '../types/database.types';
import { LEGAL_VERSION } from '../utils/legal';
import { requestAccountSwitch } from '../utils/landing';

/** La base no reconoce la sesión recién iniciada (se pide cerrar sesión y volver a entrar). */
export const IDENTITY_ERROR = 'IDENTITY_UNRECOGNIZED';

export interface PendingInvite {
  code: string;
  employeeName: string;
}

/** El link de confirmación de una invitación llega con ?invite=&empname=. */
export function readPendingInviteFromUrl(url: URL): PendingInvite | null {
  const code = url.searchParams.get('invite');
  if (!code) return null;
  return { code, employeeName: url.searchParams.get('empname') ?? '' };
}

export function buildSignUpRedirectUrl(
  baseUrl: string,
  invite: PendingInvite | null,
  trialPlan: PaidPlan | null = null
): string {
  const params = new URLSearchParams();
  if (invite) {
    params.set('invite', invite.code);
    params.set('empname', invite.employeeName);
  }
  if (trialPlan) params.set('plan', trialPlan);
  const query = params.toString();
  return query ? `${baseUrl}?${query}` : baseUrl;
}

export type SignInOrSignUpResult =
  | { status: 'signed_in' }
  | { status: 'signup_email_sent' }
  /** El correo ya tiene cuenta y la contraseña no coincide (o se creó con Google y no tiene contraseña). */
  | { status: 'account_exists' }
  /** La cuenta existe pero todavía no abrió el enlace de confirmación. */
  | { status: 'email_not_confirmed' }
  | { status: 'error'; error: AuthError };

/**
 * Un solo formulario hace las dos cosas, igual que en el legado: intenta
 * iniciar sesión primero, y solo si falla intenta registrar una cuenta
 * nueva (con el código de invitación, si hay uno, viajando en la URL de
 * confirmación del correo).
 *
 * Si el correo ya está registrado no se trata como registro nuevo: Neon Auth
 * responde al signUp con un usuario sin identidades (o con
 * user_already_exists si la confirmación por correo está apagada), y ahí se
 * avisa que la cuenta existe en vez de "revisa tu correo".
 */
export async function signInOrSignUp(params: {
  email: string;
  password: string;
  invite: PendingInvite | null;
  redirectBaseUrl: string;
}): Promise<SignInOrSignUpResult> {
  const { error: signInError } = await neon.auth.signInWithPassword({
    email: params.email,
    password: params.password,
  });
  if (!signInError) return { status: 'signed_in' };
  if (signInError.code === 'email_not_confirmed') return { status: 'email_not_confirmed' };

  const redirectUrl = buildSignUpRedirectUrl(params.redirectBaseUrl, params.invite, getPendingTrial());
  const { data: signUpData, error: signUpError } = await neon.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      emailRedirectTo: redirectUrl,
      // El servicio exige un nombre: un empleado ya escribió el suyo; el resto usa su correo.
      data: { displayName: params.invite?.employeeName || params.email.split('@')[0] },
    },
  });
  if (signUpError) {
    const text = `${signUpError.code ?? ''} ${signUpError.message ?? ''}`;
    return /already exist|already registered|use another email|user_already_exists/i.test(text)
      ? { status: 'account_exists' }
      : { status: 'error', error: signUpError };
  }
  if (signUpData?.user && signUpData.user.identities?.length === 0) return { status: 'account_exists' };
  // Constancia de aceptación de Términos y Privacidad (el formulario no deja registrarse sin marcarla):
  // se guarda en el negocio al crearlo, en cuanto hay sesión.
  rememberTermsAcceptance();
  // Sin verificación de correo, el registro abre la sesión de inmediato.
  return signUpData?.session ? { status: 'signed_in' } : { status: 'signup_email_sent' };
}

const TERMS_KEY = 'ge_terms_pending';

function rememberTermsAcceptance(): void {
  try {
    localStorage.setItem(TERMS_KEY, JSON.stringify({ at: new Date().toISOString(), version: LEGAL_VERSION }));
  } catch {
    // localStorage no disponible: el registro sigue, sin constancia local.
  }
}

function takeTermsAcceptance(): { terms_accepted_at: string; terms_version: string } | null {
  try {
    const raw = localStorage.getItem(TERMS_KEY);
    if (!raw) return null;
    localStorage.removeItem(TERMS_KEY);
    const parsed = JSON.parse(raw) as { at?: string; version?: string };
    return parsed.at && parsed.version ? { terms_accepted_at: parsed.at, terms_version: parsed.version } : null;
  } catch {
    return null;
  }
}

export async function signInWithGoogle(redirectTo: string) {
  // select_account: Google muestra siempre el selector de cuentas, así se
  // puede elegir (o agregar) otra cuenta en vez de entrar con la última usada.
  return neon.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, queryParams: { prompt: 'select_account' } },
  });
}

export async function signOut(): Promise<void> {
  await neon.auth.signOut();
  resetSession();
}

/** "Agregar o cambiar cuenta": cierra la sesión y deja el formulario de acceso listo para otra cuenta. */
export async function switchAccount(): Promise<void> {
  requestAccountSwitch();
  await signOut();
}

export interface ResolvedSession {
  /** null cuando el negocio está bloqueado, pausado o vencido. */
  businessId: string | null;
  role: 'admin' | 'employee';
  business: Tables<'businesses'> | null;
  /** Si venía un código de invitación y el canje falló, el mensaje para mostrar (auth.invite_invalid). */
  inviteError: string | null;
}

/**
 * Corre una vez por sesión iniciada: canjea una invitación pendiente (si
 * hay una), resuelve a qué negocio pertenece el usuario y con qué rol, y
 * carga (o crea, si es un admin nuevo) los datos del negocio. Deja el
 * resultado en los stores de sesión y lo devuelve para que el llamador
 * decida el siguiente paso (mostrar onboarding, o el shell principal).
 *
 * Igual que el legado: si el canje de la invitación falla (código
 * inválido o vencido), no aborta -- sigue con la resolución normal por
 * business_members, y deja el mensaje en `inviteError` para que la UI lo
 * muestre.
 */
export async function resolveSessionAfterLogin(
  userId: string,
  pendingInvite: PendingInvite | null
): Promise<ResolvedSession> {
  // Antes de leer ningún dato: que la base reconozca esta sesión (una lectura anónima no da error, devuelve «nada»).
  if (!(await checkDatabaseIdentity(userId))) throw new Error(IDENTITY_ERROR);
  currentUserId.set(userId);

  let businessId: string | null = null;
  let role: 'admin' | 'employee' = 'admin';
  let inviteError: string | null = null;

  if (pendingInvite) {
    try {
      businessId = await redeemInviteCode(pendingInvite.code, pendingInvite.employeeName);
      role = 'employee';
    } catch (err) {
      inviteError = err instanceof Error ? err.message : String(err);
    }
  }

  // Antes de buscar membresía o crear "Mi Salón": con el negocio bloqueado,
  // pausado o vencido, RLS oculta todo y se intentaría crear un duplicado.
  const access = await getMyBusinessAccess();
  businessAccess.set(access);
  if (LOCKED_STATUSES.includes(access.status)) {
    return { businessId: null, role, business: null, inviteError };
  }

  if (!businessId) {
    const membership = await getMembershipByUserId(userId);
    if (membership) {
      businessId = membership.business_id;
      role = membership.role as 'admin' | 'employee';
    } else {
      businessId = userId;
      role = 'admin';
    }
  }

  let business = await getBusinessById(businessId);
  if (!business && role === 'admin') {
    business = await createBusiness({ id: businessId, name: 'Mi Salón', onboarding_completed: false, ...(takeTermsAcceptance() ?? {}) });
  }

  currentBusinessId.set(businessId);
  currentUserRole.set(role);
  currentBusiness.set(business);

  return { businessId, role, business, inviteError };
}

export interface OnboardingInput {
  businessId: string;
  name: string;
  type: 'individual' | 'group';
  teamSize: number | null;
  currencySymbol: string;
}

export interface OnboardingResult {
  requiresForcedPassword: boolean;
}

/**
 * A diferencia del legado (que no releía ni actualizaba currentBusinessData
 * tras guardar el onboarding, dejando el nombre mostrado desactualizado
 * hasta la próxima carga), aquí el store se actualiza con los datos recién
 * guardados -- una mejora incidental de fiabilidad, no un cambio de
 * comportamiento visible para nadie que dependiera del bug.
 */
export async function completeOnboarding(input: OnboardingInput): Promise<OnboardingResult> {
  const patch: TablesInsert<'businesses'> = {
    id: input.businessId,
    name: input.name,
    business_type: input.type,
    currency_symbol: input.currencySymbol,
    onboarding_completed: true,
    ...(input.type === 'group' ? { team_size: input.teamSize } : {}),
  };

  if (input.type === 'group') {
    await upsertBusinessMember({ business_id: input.businessId, user_id: input.businessId, role: 'admin' });
  }
  await upsertBusiness(patch);

  currentBusiness.update((business) => ({ ...(business as Tables<'businesses'>), ...patch }));

  return { requiresForcedPassword: input.type === 'group' };
}

/**
 * Neon Auth no cambia la contraseña desde una sesión abierta: se crea o se cambia con un enlace que
 * llega al correo (sirve igual a quien entró con Google y todavía no tiene una).
 */
export async function sendPasswordLink(email: string, redirectBaseUrl: string): Promise<{ error: AuthError | null }> {
  const { error } = await neon.auth.resetPasswordForEmail(email, { redirectTo: `${redirectBaseUrl}?reset=1` });
  return { error: error ?? null };
}

/** Envía el enlace para crear la contraseña al correo de la sesión actual (onboarding con equipo). */
export async function sendForcedPasswordLink(redirectBaseUrl: string): Promise<{ error: AuthError | null; email: string }> {
  const { data } = await neon.auth.getUser();
  const email = data?.user?.email ?? '';
  if (!email) return { error: { message: 'No pude leer tu correo. Cierra sesión y vuelve a entrar.' }, email };
  const { error } = await sendPasswordLink(email, redirectBaseUrl);
  return { error, email };
}

/** Llegada desde el enlace del correo (?reset=1&token=…): guarda la contraseña nueva. */
export async function resetPasswordWithToken(token: string, newPassword: string): Promise<{ error: AuthError | null }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ba = (neon.auth as any).getBetterAuthInstance?.();
  if (!ba) return { error: { message: 'No disponible' } };
  const { error } = await ba.resetPassword({ newPassword, token });
  return { error: error ?? null };
}
