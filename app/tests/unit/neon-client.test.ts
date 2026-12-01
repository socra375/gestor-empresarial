import { describe, expect, it, vi, beforeEach } from 'vitest';

// El cliente se calcula una sola vez, al cargar el módulo: cada caso reimporta desde cero con vi.resetModules().
describe('src/lib/neon/client.ts', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it('funciona sin variables de entorno: la dirección pública de Neon viene en el código', async () => {
    const { neon, isNeonConfigured } = await import('../../src/lib/neon/client');
    expect(isNeonConfigured).toBe(true);
    expect(typeof neon.from).toBe('function');
    expect(typeof neon.auth.signInWithPassword).toBe('function');
    expect(typeof neon.rpc).toBe('function');
  });

  it('VITE_NEON_URL permite apuntar a otra base (por ejemplo, una rama de pruebas)', async () => {
    vi.stubEnv('VITE_NEON_URL', 'https://ep-otra.c-15.us-east-1.aws.neon.tech/neondb');
    const { neon, isNeonConfigured } = await import('../../src/lib/neon/client');
    expect(isNeonConfigured).toBe(true);
    expect(typeof neon.from).toBe('function');
  });
});

// Guarda de identidad: antes de cada petición a la API de datos se garantiza un JWT vigente (una petición con
// el token de sesión opaco llega como anónima: no da error y devuelve una lista vacía).
describe('guarda de identidad de la API de datos', () => {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const jwt = (expInSeconds: number) =>
    `${b64({ alg: 'ES256' })}.${b64({ role: 'authenticated', exp: Math.floor(Date.now() / 1000) + expInSeconds })}.firma`;

  beforeEach(() => {
    vi.resetModules();
  });

  it('una petición a /rest/v1/ que ya lleva un JWT vigente pasa tal cual', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const original = window.fetch;
    window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get('Authorization') });
      return new Response('[]', { status: 200 });
    }) as typeof window.fetch;
    try {
      await import('../../src/lib/neon/client'); // instala la guarda sobre el fetch simulado
      const token = jwt(600);
      await window.fetch('https://ejemplo.neon.tech/neondb/rest/v1/customers', { headers: { Authorization: `Bearer ${token}` } });
      expect(calls.at(-1)?.auth).toBe(`Bearer ${token}`);
    } finally {
      window.fetch = original;
    }
  });

  it('una petición que NO es de la API de datos no se toca', async () => {
    const calls: Array<{ auth: string | null }> = [];
    const original = window.fetch;
    window.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ auth: new Headers(init?.headers).get('Authorization') });
      return new Response('{}', { status: 200 });
    }) as typeof window.fetch;
    try {
      await import('../../src/lib/neon/client');
      await window.fetch('https://ejemplo.neon.tech/neondb/auth/get-session', { headers: { Authorization: 'Bearer opaco' } });
      expect(calls.at(-1)?.auth).toBe('Bearer opaco');
    } finally {
      window.fetch = original;
    }
  });
});
