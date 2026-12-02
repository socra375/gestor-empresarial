import { describe, expect, it } from 'vitest';
import { buildReport, percentChange, periodRange, isReportPeriod, type ReportData } from '../../../src/lib/utils/report';
import type { Tables } from '../../../src/lib/types/database.types';

const svc = (id: string, name: string, price: number): Tables<'services'> =>
  ({ id, business_id: 'b', name, category: null, duration_minutes: 30, price, active: true, created_at: null }) as Tables<'services'>;
const appt = (id: string, over: Partial<Tables<'appointments'>>): Tables<'appointments'> =>
  ({ id, business_id: 'b', customer_id: null, employee_id: 'e', service_id: 's1', service_ids: null, start_at: '2026-12-02T15:00:00', end_at: '2026-12-02T16:00:00', status: 'completada', price: null, notes: null, created_at: null, ...over }) as Tables<'appointments'>;
const cust = (id: string, name: string): Tables<'customers'> => ({ id, business_id: 'b', name, phone: null, notes: null, address: null, email: null, created_at: null });
const exp = (id: string, spent_on: string, amount: number, category = 'otros'): Tables<'expenses'> =>
  ({ id, business_id: 'b', concept: 'x', category, amount, spent_on, created_at: null }) as Tables<'expenses'>;

describe('periodRange', () => {
  it('semana: lunes a domingo, con el anterior y el siguiente', () => {
    const ref = new Date(2026, 11, 2); // miércoles 2 dic 2026
    const w = periodRange('semanal', ref);
    expect([w.from, w.to]).toEqual(['2026-11-30', '2026-12-06']);
    const prev = periodRange('semanal', ref, -1);
    expect([prev.from, prev.to]).toEqual(['2026-11-23', '2026-11-29']);
    expect(periodRange('semanal', ref, 1).from).toBe('2026-12-07');
  });

  it('mes: primero al último día, incluso en febrero y cambio de año', () => {
    const m = periodRange('mensual', new Date(2026, 11, 15));
    expect([m.from, m.to]).toEqual(['2026-12-01', '2026-12-31']);
    expect(periodRange('mensual', new Date(2026, 11, 15), 1).to).toBe('2027-01-31');
    expect(periodRange('mensual', new Date(2028, 1, 10)).to).toBe('2028-02-29');
  });

  it('el fin es exclusivo: una cita a las 23:59 del último día entra, la de las 00:00 siguiente no', () => {
    const r = periodRange('semanal', new Date(2026, 11, 2));
    expect(new Date('2026-12-06T23:59:00') < r.end).toBe(true);
    expect(new Date('2026-12-07T00:00:00') < r.end).toBe(false);
  });

  it('isReportPeriod acepta solo semanal y mensual', () => {
    expect(isReportPeriod('semanal')).toBe(true);
    expect(isReportPeriod('mensual')).toBe(true);
    expect(isReportPeriod('diario')).toBe(false);
  });
});

describe('buildReport', () => {
  const services = [svc('s1', 'Corte', 800), svc('s2', 'Tinte', 2400), svc('s3', 'Manicure', 600)];
  const customers = [cust('c1', 'Ana'), cust('c2', 'Rosa')];
  const range = periodRange('semanal', new Date(2026, 11, 2));
  const base: ReportData = {
    services, customers, invoices: [], credits: [], expenses: [],
    appointments: [
      appt('a1', { customer_id: 'c1', service_id: 's1', start_at: '2026-12-01T10:00:00' }),
      appt('a2', { customer_id: 'c1', service_id: 's2', start_at: '2026-12-03T10:00:00' }),
      appt('a3', { customer_id: 'c2', service_id: 's1', start_at: '2026-12-04T10:00:00' }),
      appt('a4', { customer_id: null, notes: 'WALKIN:Luisa', service_id: 's3', start_at: '2026-12-05T10:00:00' }),
      appt('x1', { customer_id: 'c1', status: 'cancelada', start_at: '2026-12-02T10:00:00' }),
      appt('x2', { customer_id: 'c2', start_at: '2026-11-20T10:00:00' }),
    ],
  };

  it('suma lo cobrado de las citas completadas del período (ignora canceladas y de otro período)', () => {
    const r = buildReport(base, range, 'Sin registrar');
    expect(r.income).toBe(800 + 2400 + 800 + 600);
    expect(r.completed).toBe(4);
    expect(r.averageTicket).toBe(1150);
  });

  it('gastos del período y por categoría, y ganancia neta', () => {
    const r = buildReport(
      { ...base, expenses: [exp('1', '2026-12-01', 500, 'productos'), exp('2', '2026-12-06', 300, 'productos'), exp('3', '2026-12-03', 200, 'alquiler'), exp('4', '2026-11-29', 999), exp('5', '2026-12-07', 999)] },
      range, 'Sin registrar'
    );
    expect(r.expenses).toBe(1000);
    expect(r.expensesByCategory).toEqual([{ category: 'productos', total: 800 }, { category: 'alquiler', total: 200 }]);
    expect(r.net).toBe(4600 - 1000);
  });

  it('clientes frecuentes: por visitas, luego por gasto; walk-in con su nombre', () => {
    const r = buildReport(base, range, 'Sin registrar');
    expect(r.topClients.map((c) => [c.name, c.visits, c.spent])).toEqual([['Ana', 2, 3200], ['Rosa', 1, 800], ['Luisa', 1, 600]]);
  });

  it('servicios más pedidos: por veces, luego por ingreso', () => {
    const r = buildReport(base, range, 'Sin registrar');
    expect(r.topServices.map((s) => [s.name, s.count, s.revenue])).toEqual([['Corte', 2, 1600], ['Manicure', 1, 600], ['Tinte', 1, 2400]].sort((a, b) => (b[1] as number) - (a[1] as number) || (b[2] as number) - (a[2] as number)));
  });

  it('una cita con varios servicios reparte lo cobrado en proporción a su precio', () => {
    const data: ReportData = { ...base, appointments: [appt('m', { customer_id: 'c1', service_ids: ['s1', 's2'], service_id: 's1', price: 3200, start_at: '2026-12-02T10:00:00' })] };
    const r = buildReport(data, range, 'Sin registrar');
    expect(r.income).toBe(3200);
    expect(r.topServices.find((s) => s.name === 'Corte')!.revenue).toBe(800);
    expect(r.topServices.find((s) => s.name === 'Tinte')!.revenue).toBe(2400);
  });

  it('un fiado sin abonar no cuenta como ganancia', () => {
    const data: ReportData = {
      ...base,
      appointments: [appt('f', { customer_id: 'c1', start_at: '2026-12-02T10:00:00' })],
      invoices: [{ id: 'i1', appointment_id: 'f', payment_method: 'credito' } as Tables<'invoices'>],
      credits: [{ id: 'cr', invoice_id: 'i1', amount: 800, amount_paid: 300 } as Tables<'customer_credits'>],
    };
    expect(buildReport(data, range, 'x').income).toBe(300);
  });

  it('sin datos devuelve ceros y listas vacías', () => {
    const r = buildReport({ ...base, appointments: [] }, range, 'x');
    expect(r).toMatchObject({ income: 0, expenses: 0, net: 0, completed: 0, averageTicket: 0, topClients: [], topServices: [], expensesByCategory: [] });
  });
});

describe('percentChange', () => {
  it('calcula la variación y devuelve null si el período anterior fue 0', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
  });
});
