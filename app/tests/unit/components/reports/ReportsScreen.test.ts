import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const noop = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/lib/actions/appointments', () => ({ loadAppointments: noop }));
vi.mock('../../../../src/lib/actions/services', () => ({ loadServices: noop }));
vi.mock('../../../../src/lib/actions/invoices', () => ({ loadInvoices: noop }));
vi.mock('../../../../src/lib/actions/customers', () => ({ loadCustomers: noop, loadCredits: noop }));
const rep = vi.hoisted(() => ({ addExpense: vi.fn(), removeExpense: vi.fn(), listExpenses: vi.fn(), listRecentExpenses: vi.fn() }));
vi.mock('../../../../src/lib/actions/reports', () => rep);

const { default: ReportsScreen } = await import('../../../../src/lib/components/reports/ReportsScreen.svelte');
const { currentBusinessId, currentBusiness } = await import('../../../../src/lib/stores/session');
const { appointments } = await import('../../../../src/lib/stores/appointments');
const { services } = await import('../../../../src/lib/stores/services');
const { invoices } = await import('../../../../src/lib/stores/invoices');
const { customers, customerCredits } = await import('../../../../src/lib/stores/customers');
const { toDateInputValue } = await import('../../../../src/lib/utils/dates');

const today = new Date();
const at = (h: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, 0, 0).toISOString();
// Una cita completada hoy cae en la semana y el mes actuales, sea cual sea el día en que corra la prueba.
const expense = (id: string, concept: string, amount: number) =>
  ({ id, business_id: 'biz-1', concept, category: 'productos', amount, spent_on: toDateInputValue(today), created_at: today.toISOString() });

beforeEach(() => {
  vi.clearAllMocks();
  currentBusinessId.set('biz-1');
  currentBusiness.set({ id: 'biz-1', name: 'Mi Salón', currency_symbol: 'RD$', report_period: 'semanal' } as never);
  services.set([{ id: 's1', business_id: 'biz-1', name: 'Corte', price: 800, duration_minutes: 30, active: true } as never]);
  customers.set([{ id: 'c1', business_id: 'biz-1', name: 'Ana Pérez', phone: null } as never]);
  customerCredits.set([]);
  invoices.set([]);
  appointments.set([
    { id: 'a1', business_id: 'biz-1', customer_id: 'c1', employee_id: 'e', service_id: 's1', service_ids: null, start_at: at(9), end_at: at(10), status: 'completada', price: null, notes: null } as never,
    { id: 'a2', business_id: 'biz-1', customer_id: 'c1', employee_id: 'e', service_id: 's1', service_ids: null, start_at: at(11), end_at: at(12), status: 'completada', price: null, notes: null } as never,
  ]);
  rep.listExpenses.mockResolvedValue([expense('e1', 'Tinte', 500)]);
  rep.listRecentExpenses.mockResolvedValue([expense('e1', 'Tinte', 500)]);
});
afterEach(() => cleanup());

describe('ReportsScreen', () => {
  it('muestra lo que ganas, lo que gastas y la ganancia neta del período', async () => {
    const { container } = render(ReportsScreen);
    const kpi = (cls: string) => container.querySelector(`.rep-kpi.${cls} b`)?.textContent;
    await waitFor(() => expect(kpi('bad')).toBe('RD$500.00'));
    expect(kpi('good')).toBe('RD$1,600.00'); // gana
    expect(kpi('net')).toBe('RD$1,100.00'); // neta
    expect(screen.getByText('2 citas completadas')).toBeTruthy();
    expect(screen.getByText('Semanal')).toBeTruthy();
  });

  it('el período lo manda la configuración del negocio (mensual)', async () => {
    currentBusiness.set({ id: 'biz-1', name: 'Mi Salón', currency_symbol: 'RD$', report_period: 'mensual' } as never);
    render(ReportsScreen);
    await waitFor(() => expect(screen.getByText('Mensual')).toBeTruthy());
    expect(screen.getByText('Este mes')).toBeTruthy();
  });

  it('clientes frecuentes y servicios más pedidos', async () => {
    render(ReportsScreen);
    await waitFor(() => expect(screen.getByText('Ana Pérez')).toBeTruthy());
    expect(screen.getByText('2 visitas · RD$1,600.00')).toBeTruthy();
    expect(screen.getAllByText('2× · RD$1,600.00').length).toBeGreaterThan(0);
  });

  it('no deja ir a un período futuro', async () => {
    render(ReportsScreen);
    expect((screen.getByRole('button', { name: 'Período siguiente' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Período anterior' }));
    expect((screen.getByRole('button', { name: 'Período siguiente' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('anota un gasto: categoría + concepto + monto, y se limpia el formulario', async () => {
    rep.addExpense.mockResolvedValue(expense('e2', 'Shampoo', 640));
    render(ReportsScreen);
    await fireEvent.click(screen.getByLabelText('Alquiler'));
    await fireEvent.input(screen.getByLabelText('Concepto'), { target: { value: 'Shampoo' } });
    await fireEvent.input(screen.getByLabelText('Monto'), { target: { value: '640' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Anotar gasto' }));
    await waitFor(() => expect(rep.addExpense).toHaveBeenCalledTimes(1));
    expect(rep.addExpense.mock.calls[0]![0]).toMatchObject({ businessId: 'biz-1', concept: 'Shampoo', category: 'alquiler', amount: 640 });
    await waitFor(() => expect((screen.getByLabelText('Concepto') as HTMLInputElement).value).toBe(''));
  });

  it('un gasto reciente se repite con un toque (rellena concepto, categoría y monto)', async () => {
    render(ReportsScreen);
    await fireEvent.click(await screen.findByRole('button', { name: 'Tinte · RD$500.00' }));
    expect((screen.getByLabelText('Concepto') as HTMLInputElement).value).toBe('Tinte');
    expect((screen.getByLabelText('Monto') as HTMLInputElement).value).toBe('500');
  });

  it('sin concepto o monto no guarda y avisa', async () => {
    render(ReportsScreen);
    await fireEvent.submit(screen.getByRole('button', { name: 'Anotar gasto' }).closest('form')!);
    expect(rep.addExpense).not.toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toContain('monto mayor que cero');
  });

  it('quitar un gasto lo borra', async () => {
    rep.removeExpense.mockResolvedValue(undefined);
    render(ReportsScreen);
    await fireEvent.click(await screen.findByRole('button', { name: 'Quitar el gasto Tinte' }));
    await waitFor(() => expect(rep.removeExpense).toHaveBeenCalledWith('e1'));
  });

  it('compartir por WhatsApp arma el resumen', async () => {
    render(ReportsScreen);
    const link = (await screen.findByRole('button', { name: 'Compartir por WhatsApp' })) as HTMLAnchorElement;
    await waitFor(() => expect(decodeURIComponent(link.href.split('text=')[1]!)).toContain('Gastas: RD$500.00'));
    const text = decodeURIComponent(link.href.split('text=')[1]!);
    expect(text).toContain('Mi Salón');
    expect(text).toContain('Ganas: RD$1,600.00');
    expect(text).toContain('Ganancia neta: RD$1,100.00');
  });

  it('no tiene violaciones de accesibilidad', async () => {
    const { container } = render(ReportsScreen);
    await screen.findByText('Ana Pérez');
    await expectNoA11yViolations(container);
  });
});
