import { describe, expect, it, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/svelte';
import { businessAccess } from '../../../../src/lib/stores/session';
import TrialCountdown from '../../../../src/lib/components/shared/TrialCountdown.svelte';
import type { BusinessAccess } from '../../../../src/lib/types/businessAccess';

const access = (over: Partial<BusinessAccess>): BusinessAccess => ({
  status: 'trial', plan: 'prueba', expires_at: null, reason: null, is_super_admin: false,
  modules: ['facturas', 'equipo', 'estadisticas'], trial_plan: null, ...over,
});
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000 + 5_000).toISOString();

afterEach(() => {
  cleanup();
  businessAccess.set(null);
  vi.useRealTimers();
});

describe('TrialCountdown', () => {
  it('muestra el cronómetro completo durante la prueba', () => {
    businessAccess.set(access({ expires_at: inDays(6) }));
    render(TrialCountdown);
    expect(screen.getByText('Tu prueba gratuita')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toContain('6');
  });

  it('no muestra nada en un plan pagado ni en una cuenta ilimitada', () => {
    businessAccess.set(access({ status: 'active', plan: 'mensual', expires_at: inDays(20) }));
    const { container } = render(TrialCountdown);
    expect(container.textContent?.trim()).toBe('');
    cleanup();
    businessAccess.set(access({ is_super_admin: true, status: 'active', plan: null }));
    expect(render(TrialCountdown).container.textContent?.trim()).toBe('');
  });

  it('la barra general solo aparece en los últimos 2 días', () => {
    businessAccess.set(access({ expires_at: inDays(5) }));
    const far = render(TrialCountdown, { props: { compact: true, onlyWhenClose: true } });
    expect(far.container.textContent?.trim()).toBe('');
    cleanup();
    businessAccess.set(access({ expires_at: inDays(1.5) }));
    render(TrialCountdown, { props: { compact: true, onlyWhenClose: true } });
    expect(screen.getByRole('status').textContent).toMatch(/Tu prueba termina en 1 d 1\d h/);
  });
});
