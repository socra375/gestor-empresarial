import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { expectNoA11yViolations } from '../../support/axe';
import ThemeMenu from '../../../../src/lib/components/shared/ThemeMenu.svelte';
import { themePreference, setThemePreference } from '../../../../src/lib/theme';

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  localStorage.clear();
  setThemePreference('auto');
});
afterEach(() => cleanup());

describe('ThemeMenu', () => {
  it('empieza cerrado, con el botón «Tema» y sin opciones a la vista', () => {
    render(ThemeMenu);
    const btn = screen.getByRole('button', { name: 'Tema' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('abre un menú con Claro / Oscuro / Automático y marca el actual', async () => {
    render(ThemeMenu);
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Claro', 'Oscuro', 'Automático']);
    expect(screen.getByRole('menuitemradio', { name: 'Automático' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Tema' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('elegir una opción cambia el tema, se guarda y cierra el menú', async () => {
    render(ThemeMenu);
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await fireEvent.click(screen.getByRole('menuitemradio', { name: 'Oscuro' }));
    expect(get(themePreference)).toBe('dark');
    expect(localStorage.getItem('ainova_theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Escape y un clic fuera lo cierran', async () => {
    render(ThemeMenu);
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await fireEvent.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('las flechas recorren las opciones', async () => {
    render(ThemeMenu);
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await screen.findByRole('menu');
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.textContent?.trim()).toBe('Automático');
    await fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent?.trim()).toBe('Claro');
    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(document.activeElement?.textContent?.trim()).toBe('Automático');
  });

  it('no tiene violaciones de accesibilidad (cerrado y abierto)', async () => {
    const { container } = render(ThemeMenu);
    await expectNoA11yViolations(container);
    await fireEvent.click(screen.getByRole('button', { name: 'Tema' }));
    await expectNoA11yViolations(container);
  });
});
