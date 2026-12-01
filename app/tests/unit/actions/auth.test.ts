import { describe, expect, it, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

const neonMock = vi.hoisted(() => ({
  auth: {
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signInWithOAuth: vi.fn(),
    signOut: vi.fn(),
    getUser: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    getBetterAuthInstance: vi.fn(),
  },
}));
const checkDatabaseIdentity = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/api/client', () => ({ neon: neonMock, checkDatabaseIdentity }));

const businessesMock = vi.hoisted(() => ({
  getBusinessById: vi.fn(),
  createBusiness: vi.fn(),
  upsertBusiness: vi.fn(),
}));
vi.mock('../../../src/lib/api/businesses', () => businessesMock);

const businessMembersMock = vi.hoisted(() => ({
  getMembershipByUserId: vi.fn(),
  upsertBusinessMember: vi.fn(),
}));
vi.mock('../../../src/lib/api/businessMembers', () => businessMembersMock);

const employeeInvitesMock = vi.hoisted(() => ({
  redeemInviteCode: vi.fn(),
}));
vi.mock('../../../src/lib/api/employeeInvites', () => employeeInvitesMock);

const businessAccessMock = vi.hoisted(() => ({
  getMyBusinessAccess: vi.fn(),
}));
vi.mock('../../../src/lib/api/businessAccess', () => businessAccessMock);
const ACTIVE_ACCESS = { status: 'active', plan: 'anual', expires_at: '2027-09-25T00:00:00Z', reason: null, is_super_admin: false, modules: ['facturas', 'equipo', 'estadisticas'], trial_plan: null };

const {
  readPendingInviteFromUrl,
  buildSignUpRedirectUrl,
  signInOrSignUp,
  signOut,
  signInWithGoogle,
  switchAccount,
  resolveSessionAfterLogin,
  completeOnboarding,
  sendPasswordLink,
  sendForcedPasswordLink,
  resetPasswordWithToken,
  IDENTITY_ERROR,
} = await import('../../../src/lib/actions/auth');
const { currentUserId, currentBusinessId, currentUserRole, currentBusiness, businessAccess, isBusinessBlocked } =
  await import('../../../src/lib/stores/session');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  checkDatabaseIdentity.mockResolvedValue(true);
  businessAccessMock.getMyBusinessAccess.mockResolvedValue(ACTIVE_ACCESS);
  businessAccess.set(null);
  currentUserId.set(null);
  currentBusinessId.set(null);
  currentUserRole.set('admin');
  currentBusiness.set(null);
});

describe('readPendingInviteFromUrl', () => {
  it('lee el código y el nombre de empleado de la URL', () => {
    const url = new URL('https://app.test/?invite=EMPABC123&empname=Ana');
    expect(readPendingInviteFromUrl(url)).toEqual({ code: 'EMPABC123', employeeName: 'Ana' });
  });

  it('devuelve null si no hay parámetro invite', () => {
    expect(readPendingInviteFromUrl(new URL('https://app.test/'))).toBeNull();
  });

  it('el nombre de empleado es opcional', () => {
    const url = new URL('https://app.test/?invite=EMPABC123');
    expect(readPendingInviteFromUrl(url)).toEqual({ code: 'EMPABC123', employeeName: '' });
  });
});

describe('buildSignUpRedirectUrl', () => {
  it('agrega el plan elegido en la landing para que sobreviva a la confirmación del correo', () => {
    expect(buildSignUpRedirectUrl('https://app.test/', null, 'semestral')).toBe('https://app.test/?plan=semestral');
    const url = new URL(buildSignUpRedirectUrl('https://app.test/', { code: 'EMP1', employeeName: 'Ana' }, 'anual'));
    expect(url.searchParams.get('invite')).toBe('EMP1');
    expect(url.searchParams.get('plan')).toBe('anual');
  });

  it('sin invitación, devuelve la URL base tal cual', () => {
    expect(buildSignUpRedirectUrl('https://app.test/', null)).toBe('https://app.test/');
  });

  it('con invitación, agrega invite y empname como query params', () => {
    const url = buildSignUpRedirectUrl('https://app.test/', { code: 'EMPABC123', employeeName: 'Ana Pérez' });
    expect(url).toBe('https://app.test/?invite=EMPABC123&empname=Ana+P%C3%A9rez');
  });
});

describe('signInOrSignUp', () => {
  it('si el login funciona, no intenta registrar una cuenta nueva', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: null });

    const result = await signInOrSignUp({
      email: 'a@b.com',
      password: 'secret1',
      invite: null,
      redirectBaseUrl: 'https://app.test/',
    });

    expect(result).toEqual({ status: 'signed_in' });
    expect(neonMock.auth.signUp).not.toHaveBeenCalled();
  });

  it('si el login falla, intenta registrar una cuenta con el redirect de la invitación', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid credentials' } });
    neonMock.auth.signUp.mockResolvedValue({ error: null });

    const result = await signInOrSignUp({
      email: 'nueva@b.com',
      password: 'secret1',
      invite: { code: 'EMPABC123', employeeName: 'Ana' },
      redirectBaseUrl: 'https://app.test/',
    });

    expect(result).toEqual({ status: 'signup_email_sent' });
    expect(neonMock.auth.signUp).toHaveBeenCalledWith({
      email: 'nueva@b.com',
      password: 'secret1',
      options: {
        emailRedirectTo: 'https://app.test/?invite=EMPABC123&empname=Ana',
        data: { displayName: 'Ana' },
      },
    });
  });

  it('sin verificación de correo, el registro abre la sesión de inmediato (signed_in) y recuerda la aceptación de términos', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid credentials' } });
    neonMock.auth.signUp.mockResolvedValue({ data: { user: { id: 'u9' }, session: { access_token: 'x' } }, error: null });

    const result = await signInOrSignUp({ email: 'nueva@b.com', password: 'secret1', invite: null, redirectBaseUrl: 'https://app.test/' });

    expect(result).toEqual({ status: 'signed_in' });
    expect(neonMock.auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ data: { displayName: 'nueva' } }) })
    );
    expect(JSON.parse(localStorage.getItem('ge_terms_pending') ?? 'null')).toEqual({ at: expect.any(String), version: '2026-09-27' });
  });

  it('si tanto el login como el registro fallan, devuelve el error', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'bad creds' } });
    neonMock.auth.signUp.mockResolvedValue({ error: { message: 'email ya registrado' } });

    const result = await signInOrSignUp({
      email: 'x@b.com',
      password: 'secret1',
      invite: null,
      redirectBaseUrl: 'https://app.test/',
    });

    expect(result).toEqual({ status: 'error', error: { message: 'email ya registrado' } });
  });

  const LOGIN = { email: 'ana@b.com', password: 'otra-clave', invite: null, redirectBaseUrl: 'https://app.test/' };

  it('si el correo ya tiene cuenta (signUp sin identidades), avisa que existe en vez de "revisa tu correo"', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials', code: 'invalid_credentials' } });
    neonMock.auth.signUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [] } }, error: null });

    expect(await signInOrSignUp(LOGIN)).toEqual({ status: 'account_exists' });
  });

  it('con la confirmación por correo apagada, user_already_exists también es "la cuenta existe"', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials', code: 'invalid_credentials' } });
    neonMock.auth.signUp.mockResolvedValue({ data: { user: null }, error: { message: 'User already registered', code: 'user_already_exists' } });

    expect(await signInOrSignUp(LOGIN)).toEqual({ status: 'account_exists' });
  });

  it('una cuenta sin confirmar no se vuelve a registrar ni dispara otro correo', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Email not confirmed', code: 'email_not_confirmed' } });

    expect(await signInOrSignUp(LOGIN)).toEqual({ status: 'email_not_confirmed' });
    expect(neonMock.auth.signUp).not.toHaveBeenCalled();
  });

  it('un registro nuevo de verdad (con identidad) sigue pidiendo revisar el correo', async () => {
    neonMock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials', code: 'invalid_credentials' } });
    neonMock.auth.signUp.mockResolvedValue({ data: { user: { id: 'u2', identities: [{ provider: 'email' }] } }, error: null });

    expect(await signInOrSignUp(LOGIN)).toEqual({ status: 'signup_email_sent' });
  });
});

describe('resolveSessionAfterLogin', () => {
  it('con invitación pendiente, canjea el código y queda como employee', async () => {
    employeeInvitesMock.redeemInviteCode.mockResolvedValue('biz-1');
    businessesMock.getBusinessById.mockResolvedValue({ id: 'biz-1', name: 'Le Salon', onboarding_completed: true });

    const result = await resolveSessionAfterLogin('user-emp', { code: 'EMPABC123', employeeName: 'Ana' });

    expect(employeeInvitesMock.redeemInviteCode).toHaveBeenCalledWith('EMPABC123', 'Ana');
    expect(result.role).toBe('employee');
    expect(result.businessId).toBe('biz-1');
    expect(result.inviteError).toBeNull();
    expect(get(currentUserRole)).toBe('employee');
    expect(get(currentBusinessId)).toBe('biz-1');
  });

  it('con un código de invitación inválido, no aborta: sigue la resolución normal y reporta el error', async () => {
    employeeInvitesMock.redeemInviteCode.mockRejectedValue(new Error('Código de invitación inválido o ya utilizado'));
    businessMembersMock.getMembershipByUserId.mockResolvedValue(null);
    businessesMock.getBusinessById.mockResolvedValue({ id: 'user-6', name: 'Mi Salón', onboarding_completed: true });

    const result = await resolveSessionAfterLogin('user-6', { code: 'VENCIDO', employeeName: 'Ana' });

    expect(result.inviteError).toBe('Código de invitación inválido o ya utilizado');
    expect(result.role).toBe('admin');
    expect(result.businessId).toBe('user-6');
  });

  it('sin invitación, con membresía existente, usa el rol y negocio de business_members', async () => {
    businessMembersMock.getMembershipByUserId.mockResolvedValue({ business_id: 'biz-2', role: 'employee' });
    businessesMock.getBusinessById.mockResolvedValue({ id: 'biz-2', name: 'Otro Salón' });

    const result = await resolveSessionAfterLogin('user-2', null);

    expect(result).toEqual({
      businessId: 'biz-2',
      role: 'employee',
      business: { id: 'biz-2', name: 'Otro Salón' },
      inviteError: null,
    });
    expect(businessesMock.createBusiness).not.toHaveBeenCalled();
  });

  it('sin invitación ni membresía, es un admin dueño de su propio negocio (userId = businessId)', async () => {
    businessMembersMock.getMembershipByUserId.mockResolvedValue(null);
    businessesMock.getBusinessById.mockResolvedValue({ id: 'user-3', name: 'Mi Salón', onboarding_completed: true });

    const result = await resolveSessionAfterLogin('user-3', null);

    expect(result.businessId).toBe('user-3');
    expect(result.role).toBe('admin');
    expect(businessesMock.createBusiness).not.toHaveBeenCalled();
  });

  it('admin nuevo sin fila de negocio todavía: la crea con onboarding pendiente', async () => {
    businessMembersMock.getMembershipByUserId.mockResolvedValue(null);
    businessesMock.getBusinessById.mockResolvedValue(null);
    businessesMock.createBusiness.mockResolvedValue({ id: 'user-4', name: 'Mi Salón', onboarding_completed: false });

    const result = await resolveSessionAfterLogin('user-4', null);

    expect(businessesMock.createBusiness).toHaveBeenCalledWith({
      id: 'user-4',
      name: 'Mi Salón',
      onboarding_completed: false,
    });
    expect(result.business).toEqual({ id: 'user-4', name: 'Mi Salón', onboarding_completed: false });
  });

  it('si la base no reconoce la sesión, falla ANTES de leer ningún dato (una lectura anónima devolvería «nada»)', async () => {
    checkDatabaseIdentity.mockResolvedValue(false);

    await expect(resolveSessionAfterLogin('user-x', null)).rejects.toThrow(IDENTITY_ERROR);

    expect(checkDatabaseIdentity).toHaveBeenCalledWith('user-x');
    expect(businessAccessMock.getMyBusinessAccess).not.toHaveBeenCalled();
    expect(businessesMock.getBusinessById).not.toHaveBeenCalled();
  });

  it('admin nuevo con aceptación de términos pendiente: la constancia viaja al crear el negocio (y se consume)', async () => {
    localStorage.setItem('ge_terms_pending', JSON.stringify({ at: '2026-12-01T10:00:00.000Z', version: '2026-09-27' }));
    businessMembersMock.getMembershipByUserId.mockResolvedValue(null);
    businessesMock.getBusinessById.mockResolvedValue(null);
    businessesMock.createBusiness.mockResolvedValue({ id: 'user-7' });

    await resolveSessionAfterLogin('user-7', null);

    expect(businessesMock.createBusiness).toHaveBeenCalledWith({
      id: 'user-7',
      name: 'Mi Salón',
      onboarding_completed: false,
      terms_accepted_at: '2026-12-01T10:00:00.000Z',
      terms_version: '2026-09-27',
    });
    expect(localStorage.getItem('ge_terms_pending')).toBeNull();
  });

  it('un empleado sin negocio todavía NO dispara la creación (solo un admin puede)', async () => {
    businessMembersMock.getMembershipByUserId.mockResolvedValue({ business_id: 'biz-5', role: 'employee' });
    businessesMock.getBusinessById.mockResolvedValue(null);

    const result = await resolveSessionAfterLogin('user-5', null);

    expect(businessesMock.createBusiness).not.toHaveBeenCalled();
    expect(result.business).toBeNull();
  });

  it.each(['blocked', 'paused', 'expired'])(
    'negocio %s: se detiene antes de buscar membresía o crear el negocio',
    async (status) => {
      businessAccessMock.getMyBusinessAccess.mockResolvedValue({ ...ACTIVE_ACCESS, status, reason: 'Pago pendiente' });

      const result = await resolveSessionAfterLogin('user-7', null);

      expect(result.businessId).toBeNull();
      expect(businessMembersMock.getMembershipByUserId).not.toHaveBeenCalled();
      expect(businessesMock.getBusinessById).not.toHaveBeenCalled();
      expect(businessesMock.createBusiness).not.toHaveBeenCalled();
      expect(get(isBusinessBlocked)).toBe(true);
      expect(get(currentUserId)).toBe('user-7');
    }
  );

  it('negocio en prueba o activo: continúa normalmente y no queda bloqueado', async () => {
    businessAccessMock.getMyBusinessAccess.mockResolvedValue({ ...ACTIVE_ACCESS, status: 'trial', plan: 'prueba' });
    businessMembersMock.getMembershipByUserId.mockResolvedValue(null);
    businessesMock.getBusinessById.mockResolvedValue({ id: 'user-8', name: 'Salón', onboarding_completed: true });

    const result = await resolveSessionAfterLogin('user-8', null);

    expect(result.businessId).toBe('user-8');
    expect(get(isBusinessBlocked)).toBe(false);
  });
});

describe('completeOnboarding', () => {
  it('negocio individual: solo hace upsert de businesses, sin afiliar business_members', async () => {
    const result = await completeOnboarding({
      businessId: 'biz-1',
      name: 'Mi Salón',
      type: 'individual',
      teamSize: null,
      currencySymbol: '$',
    });

    expect(result).toEqual({ requiresForcedPassword: false });
    expect(businessMembersMock.upsertBusinessMember).not.toHaveBeenCalled();
    expect(businessesMock.upsertBusiness).toHaveBeenCalledWith({
      id: 'biz-1',
      name: 'Mi Salón',
      business_type: 'individual',
      currency_symbol: '$',
      onboarding_completed: true,
    });
    expect(get(currentBusiness)).toMatchObject({ name: 'Mi Salón', business_type: 'individual' });
  });

  it('negocio con equipo: afilia al dueño como admin y exige contraseña forzada después', async () => {
    const result = await completeOnboarding({
      businessId: 'biz-1',
      name: 'Salón con Equipo',
      type: 'group',
      teamSize: 5,
      currencySymbol: 'RD$',
    });

    expect(result).toEqual({ requiresForcedPassword: true });
    expect(businessMembersMock.upsertBusinessMember).toHaveBeenCalledWith({
      business_id: 'biz-1',
      user_id: 'biz-1',
      role: 'admin',
    });
    expect(businessesMock.upsertBusiness).toHaveBeenCalledWith({
      id: 'biz-1',
      name: 'Salón con Equipo',
      business_type: 'group',
      currency_symbol: 'RD$',
      onboarding_completed: true,
      team_size: 5,
    });
  });
});

describe('contraseña por enlace de correo (Neon Auth no cambia la contraseña desde una sesión abierta)', () => {
  it('sendPasswordLink pide el enlace con ?reset=1 como destino', async () => {
    neonMock.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    const result = await sendPasswordLink('a@b.com', 'https://app.test/');
    expect(neonMock.auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.com', { redirectTo: 'https://app.test/?reset=1' });
    expect(result.error).toBeNull();
  });

  it('sendPasswordLink devuelve el error del servicio', async () => {
    neonMock.auth.resetPasswordForEmail.mockResolvedValue({ error: { message: 'sin correo' } });
    expect((await sendPasswordLink('a@b.com', 'https://app.test/')).error).toEqual({ message: 'sin correo' });
  });

  it('sendForcedPasswordLink usa el correo de la sesión actual', async () => {
    neonMock.auth.getUser.mockResolvedValue({ data: { user: { email: 'yo@salon.com' } } });
    neonMock.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    const result = await sendForcedPasswordLink('https://app.test/');
    expect(result).toEqual({ error: null, email: 'yo@salon.com' });
    expect(neonMock.auth.resetPasswordForEmail).toHaveBeenCalledWith('yo@salon.com', { redirectTo: 'https://app.test/?reset=1' });
  });

  it('sendForcedPasswordLink sin correo legible avisa y no pide ningún enlace', async () => {
    neonMock.auth.getUser.mockResolvedValue({ data: { user: null } });
    const result = await sendForcedPasswordLink('https://app.test/');
    expect(result.error?.message).toMatch(/correo/);
    expect(neonMock.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('resetPasswordWithToken guarda la contraseña con el token del enlace', async () => {
    const resetPassword = vi.fn().mockResolvedValue({ error: null });
    neonMock.auth.getBetterAuthInstance.mockReturnValue({ resetPassword });
    const result = await resetPasswordWithToken('tok-1', 'nueva-clave-1');
    expect(resetPassword).toHaveBeenCalledWith({ newPassword: 'nueva-clave-1', token: 'tok-1' });
    expect(result.error).toBeNull();
  });

  it('resetPasswordWithToken propaga un token vencido', async () => {
    neonMock.auth.getBetterAuthInstance.mockReturnValue({ resetPassword: vi.fn().mockResolvedValue({ error: { message: 'invalid token' } }) });
    expect((await resetPasswordWithToken('viejo', 'nueva-clave-1')).error).toEqual({ message: 'invalid token' });
  });
});

describe('signOut', () => {
  it('cierra sesión y limpia los stores', async () => {
    currentUserId.set('user-1');
    currentBusinessId.set('biz-1');
    neonMock.auth.signOut.mockResolvedValue({ error: null });

    await signOut();

    expect(neonMock.auth.signOut).toHaveBeenCalled();
    expect(get(currentUserId)).toBeNull();
    expect(get(currentBusinessId)).toBeNull();
  });
});

describe('signInWithGoogle', () => {
  it('pide a Google mostrar el selector de cuentas', async () => {
    neonMock.auth.signInWithOAuth.mockResolvedValue({ error: null });
    await signInWithGoogle('https://app.test/');
    expect(neonMock.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://app.test/', queryParams: { prompt: 'select_account' } },
    });
  });
});

describe('switchAccount', () => {
  it('cierra la sesión marcando el cambio de cuenta (el cierre no lleva a la landing)', async () => {
    sessionStorage.clear();
    neonMock.auth.signOut.mockResolvedValue({ error: null });
    await switchAccount();
    expect(neonMock.auth.signOut).toHaveBeenCalled();
    expect(sessionStorage.getItem('gestorSwitchAccount')).toBe('1');
  });
});
