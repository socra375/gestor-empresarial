import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';

function mockMatchMedia(dark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: dark && q.includes('dark'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  window.matchMedia = globalThis.matchMedia as typeof window.matchMedia;
}

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    vi.resetModules();
  });

  it('resolveTheme: auto sigue al sistema; claro/oscuro son fijos', async () => {
    mockMatchMedia(true);
    const { resolveTheme } = await import('../../src/lib/theme');
    expect(resolveTheme('auto')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
    mockMatchMedia(false);
    expect(resolveTheme('auto')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
  });

  it('setThemePreference guarda la preferencia y fija data-theme', async () => {
    mockMatchMedia(false);
    const m = await import('../../src/lib/theme');
    m.setThemePreference('dark');
    expect(localStorage.getItem('ainova_theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(get(m.themePreference)).toBe('dark');
  });

  it('toggleTheme pasa de automático (sistema claro) a oscuro y vuelve', async () => {
    mockMatchMedia(false);
    const m = await import('../../src/lib/theme');
    m.toggleTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    m.toggleTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('lee la preferencia guardada al iniciar', async () => {
    localStorage.setItem('ainova_theme', 'dark');
    mockMatchMedia(false);
    const m = await import('../../src/lib/theme');
    m.initTheme();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});
