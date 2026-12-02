import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const act = vi.hoisted(() => ({ updateReportPeriod: vi.fn() }));
vi.mock('../../../../src/lib/actions/reports', () => act);

const { default: ReportsTab } = await import('../../../../src/lib/components/settings/ReportsTab.svelte');

const business = (report_period: string) => ({ id: 'biz-1', report_period }) as never;

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('ReportsTab (Configuración → Reportes)', () => {
  it('parte del período guardado y deja elegir semanal o mensual', () => {
    render(ReportsTab, { props: { businessId: 'biz-1', business: business('mensual') } });
    expect((screen.getByLabelText('Cada mes') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Cada semana (de lunes a domingo)') as HTMLInputElement).checked).toBe(false);
  });

  it('un negocio sin período guardado parte en semanal', () => {
    render(ReportsTab, { props: { businessId: 'biz-1', business: business('raro') } });
    expect((screen.getByLabelText('Cada semana (de lunes a domingo)') as HTMLInputElement).checked).toBe(true);
  });

  it('guarda el período elegido y lo confirma', async () => {
    act.updateReportPeriod.mockResolvedValue(undefined);
    render(ReportsTab, { props: { businessId: 'biz-1', business: business('semanal') } });
    await fireEvent.click(screen.getByLabelText('Cada mes'));
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(act.updateReportPeriod).toHaveBeenCalledWith('biz-1', 'mensual', expect.stringContaining('mensual'));
    expect((await screen.findByRole('status')).textContent).toBe('Listo: tu reporte será mensual.');
  });

  it('si falla el guardado, lo dice', async () => {
    act.updateReportPeriod.mockRejectedValue(new Error('sin red'));
    render(ReportsTab, { props: { businessId: 'biz-1', business: business('semanal') } });
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo guardar: sin red');
  });

  it('no tiene violaciones de accesibilidad', async () => {
    const { container } = render(ReportsTab, { props: { businessId: 'biz-1', business: business('semanal') } });
    await expectNoA11yViolations(container);
  });
});
