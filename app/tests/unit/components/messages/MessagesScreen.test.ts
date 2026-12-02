import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const noop = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/lib/actions/appointments', () => ({ loadAppointments: noop }));
vi.mock('../../../../src/lib/actions/services', () => ({ loadServices: noop }));
vi.mock('../../../../src/lib/actions/customers', () => ({ loadCustomers: noop }));

const { default: MessagesScreen } = await import('../../../../src/lib/components/messages/MessagesScreen.svelte');
const { currentBusinessId, currentBusiness } = await import('../../../../src/lib/stores/session');
const { appointments } = await import('../../../../src/lib/stores/appointments');
const { services } = await import('../../../../src/lib/stores/services');
const { customers } = await import('../../../../src/lib/stores/customers');

const day = (offset: number, h: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset, h, 0, 0).toISOString();
};
const appt = (id: string, customer_id: string, status: string, start: string) =>
  ({ id, business_id: 'biz-1', customer_id, employee_id: 'e', service_id: 's1', service_ids: null, start_at: start, end_at: start, status, price: null, notes: null }) as never;

beforeEach(() => {
  localStorage.clear();
  currentBusinessId.set('biz-1');
  currentBusiness.set({ id: 'biz-1', name: 'Salón Aurora' } as never);
  services.set([{ id: 's1', business_id: 'biz-1', name: 'Corte', price: 800, duration_minutes: 30, active: true } as never]);
  customers.set([
    { id: 'c1', business_id: 'biz-1', name: 'Ana Pérez', phone: '809-555-0101' } as never,
    { id: 'c2', business_id: 'biz-1', name: 'Rosa Díaz', phone: '829-555-0102' } as never,
    { id: 'c3', business_id: 'biz-1', name: 'Sin Teléfono', phone: null } as never,
  ]);
  appointments.set([
    appt('a1', 'c1', 'confirmada', day(1, 23)),
    appt('a2', 'c3', 'confirmada', day(1, 22)),
    appt('o1', 'c2', 'completada', day(-45, 10)),
  ]);
});
afterEach(() => cleanup());

describe('MessagesScreen', () => {
  it('arma las listas del día: recordar mañana y clientes que no vienen; sin teléfono no aparece', () => {
    render(MessagesScreen);
    expect(screen.getByRole('heading', { level: 2, name: 'Recordar las citas de mañana' })).toBeTruthy();
    const remind = screen.getByRole('heading', { level: 2, name: 'Recordar las citas de mañana' }).closest('section')!;
    expect(remind.textContent).toContain('Ana Pérez');
    expect(remind.textContent).toContain('1 por enviar');
    expect(screen.queryByText('Sin Teléfono')).toBeNull();
    const miss = screen.getByRole('heading', { level: 2, name: 'Clientes que hace tiempo no vienen' }).closest('section')!;
    expect(miss.textContent).toContain('Rosa Díaz');
    expect(miss.textContent).toContain('Última visita hace 45 días');
  });

  it('el botón Enviar abre WhatsApp con el mensaje ya escrito y el negocio', () => {
    render(MessagesScreen);
    const link = screen.getAllByRole('button', { name: 'Enviar' })[0] as HTMLAnchorElement;
    expect(link.href.startsWith('https://wa.me/18095550101?text=')).toBe(true);
    const text = decodeURIComponent(link.href.split('text=')[1]!);
    expect(text).toContain('Hola Ana');
    expect(text).toContain('Salón Aurora');
    expect(text).toContain('(Corte)');
  });

  it('al enviar se marca como enviado y se recuerda', async () => {
    render(MessagesScreen);
    const link = screen.getAllByRole('button', { name: 'Enviar' })[0] as HTMLAnchorElement;
    link.addEventListener('click', (e) => e.preventDefault());
    await fireEvent.click(link);
    expect(screen.getAllByRole('button', { name: '✓ Enviado · reenviar' }).length).toBeGreaterThan(0);
    expect(localStorage.getItem('gestorRemindersSent')).toContain('remind:a1');
    cleanup();
    render(MessagesScreen);
    expect(screen.getAllByRole('button', { name: '✓ Enviado · reenviar' }).length).toBeGreaterThan(0);
  });

  it('sin nada que avisar lo dice', () => {
    appointments.set([]);
    render(MessagesScreen);
    expect(screen.getByRole('status').textContent).toContain('Todo al día');
  });

  it('no tiene violaciones de accesibilidad', async () => {
    const { container } = render(MessagesScreen);
    await expectNoA11yViolations(container);
  });
});
