// Motor del tema (claro | oscuro | automático). La preferencia se guarda por dispositivo; el atributo
// data-theme de <html> lo lee src/theme.css. public/theme-init.js aplica el tema antes de pintar.
import { writable, get } from 'svelte/store';

export type ThemePreference = 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'ainova_theme';

function readStored(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' || v === 'auto' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

const systemDark = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  return pref === 'dark' || (pref === 'auto' && systemDark()) ? 'dark' : 'light';
}

export const themePreference = writable<ThemePreference>(readStored());

function apply(pref: ThemePreference): void {
  const resolved = resolveTheme(pref);
  document.documentElement.setAttribute('data-theme', resolved);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0f1311' : '#047857');
}

export function setThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // localStorage no disponible: el tema aplica en esta sesión.
  }
  themePreference.set(pref);
  apply(pref);
}

/** Alterna entre claro y oscuro (botón rápido). Sale de «automático» a la opción contraria a la actual. */
export function toggleTheme(): void {
  setThemePreference(resolveTheme(get(themePreference)) === 'dark' ? 'light' : 'dark');
}

/** Se llama una vez al arrancar: aplica el tema guardado y sigue los cambios del sistema en modo automático. */
export function initTheme(): void {
  apply(get(themePreference));
  if (typeof window.matchMedia === 'function') {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (get(themePreference) === 'auto') apply('auto');
    });
  }
}
