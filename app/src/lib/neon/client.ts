import { createClient } from '@neon/neon-js/supabase';
import type { Database } from '../types/database.types';

/**
 * Cliente único de Neon (Auth + Data API), con la misma interfaz que supabase-js.
 *
 * Una sola dirección pública (servidor + base): el cliente deriva de ella la del servicio de
 * autenticación y la de la API de datos. No hay claves en el navegador: la seguridad la ponen
 * las reglas de la base (RLS, ver neon/schema.sql) y el token de cada usuario.
 * `VITE_NEON_URL` permite apuntar a otra base (por ejemplo, una rama de pruebas).
 */
const DEFAULT_NEON_URL = 'https://ep-winter-union-bbnawhtk.c-15.us-east-1.aws.neon.tech/neondb';
const url: string = (import.meta.env.VITE_NEON_URL as string | undefined) || DEFAULT_NEON_URL;

export const isNeonConfigured = Boolean(url);

// ---- Guarda de identidad para la API de datos ----
// La base trata como «anónima» cualquier petición cuya cabecera Authorization no sea un JWT válido y
// vigente. El cliente arma esa cabecera con session.token, que solo es un JWT cuando la respuesta de
// sesión trajo el JWT firmado; si no, viaja el token opaco de la sesión. Al cargar, la app lanza varias
// lecturas en paralelo y alguna puede salir así: llega como anónima, NO da error y devuelve una lista
// VACÍA (clientes que «desaparecen»), o rechaza una escritura por seguridad. Antes de enviar cada
// petición a la API de datos se garantiza un JWT vigente:
//   · si la cabecera ya lleva uno, pasa tal cual (y se recuerda en memoria);
//   · si no, se usa el último JWT bueno de esta sesión;
//   · si tampoco hay, UNA sola consulta compartida a la sesión (hasta ~2 s) lo obtiene para todas.
// Debe instalarse ANTES de crear el cliente: el cliente guarda la función fetch que existe en ese momento.
const DATA_API_PATH = '/rest/v1/';

function jwtClaimsOf(token: unknown): { role?: string; exp?: number } | null {
  try {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    return JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}
const jwtUsable = (token: unknown, marginSeconds = 10): boolean => {
  const c = jwtClaimsOf(token);
  return Boolean(c && c.role && c.exp && c.exp * 1000 > Date.now() + marginSeconds * 1000);
};

let lastGoodJwt: string | null = null;
let jwtInFlight: Promise<string | null> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = any;

function fetchSessionJwt(): Promise<string | null> {
  if (!jwtInFlight) {
    jwtInFlight = (async () => {
      const client: AnyClient = neon;
      const ba = client.auth.getBetterAuthInstance?.();
      const betterAuth = typeof ba?.getSession === 'function' ? ba : null;
      for (let i = 0; i < 6; i++) {
        let token: string | null = null;
        let session: unknown = null;
        if (i === 0 || !betterAuth) {
          const { data } = await client.auth.getSession();
          session = data?.session;
          token = (data?.session as { access_token?: string } | null)?.access_token ?? null;
        } else {
          // La primera respuesta de sesión queda en caché aunque no trajera el JWT: se fuerza una consulta a la red.
          const res = await betterAuth.getSession({ fetchOptions: { headers: { 'X-Force-Fetch': '1' } } });
          session = res?.data?.session;
          token = (res?.data?.session as { token?: string } | null)?.token ?? null;
        }
        if (i === 0 && !session) break; // sin sesión: no hay nada que esperar
        if (jwtUsable(token)) {
          lastGoodJwt = token;
          return token;
        }
        await new Promise((r) => setTimeout(r, 250 * i));
      }
      return null;
    })().finally(() => {
      jwtInFlight = null;
    });
  }
  return jwtInFlight;
}

export function clearJwtCache(): void {
  lastGoodJwt = null;
  jwtInFlight = null;
}

function installIdentityGuard(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!target.includes(DATA_API_PATH)) return nativeFetch(input, init);
    try {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      const current = (headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (jwtUsable(current)) {
        lastGoodJwt = current;
        return nativeFetch(input, init);
      }
      let token = jwtUsable(lastGoodJwt, 30) ? lastGoodJwt : null;
      if (!token) token = await fetchSessionJwt();
      if (!token) return nativeFetch(input, init);
      headers.set('Authorization', 'Bearer ' + token);
      return nativeFetch(input instanceof Request ? new Request(input, { headers }) : input, { ...(init || {}), headers });
    } catch (e) {
      console.warn('Guarda de identidad:', e);
      return nativeFetch(input, init); // la guarda nunca debe impedir la petición
    }
  };
}

installIdentityGuard();

export const neon = createClient<Database>(url);

/**
 * Pregunta a la base quién cree que es la persona de esta sesión (public.whoami) y espera, con unos
 * pocos reintentos, a que la reconozca. Se hace ANTES de leer ningún dato: una petición sin identidad
 * no da error, devuelve «nada», y la app tomaría a un empleado por administrador de un negocio vacío.
 */
export async function checkDatabaseIdentity(userId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { data, error } = await (neon as AnyClient).rpc('whoami');
      if (!error && (data as { auth_uid?: string } | null)?.auth_uid === userId) return true;
    } catch (e) {
      console.error('whoami:', e);
    }
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  return false;
}
