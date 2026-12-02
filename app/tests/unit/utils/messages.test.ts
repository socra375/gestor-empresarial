import { describe, expect, it } from 'vitest';
import { buildMessageQueues, firstName } from '../../../src/lib/utils/messages';
import type { Tables } from '../../../src/lib/types/database.types';

const NOW = new Date(2026, 11, 2, 12, 0, 0); // miércoles 2 dic 2026, 12:00
const cust = (id: string, name: string, phone: string | null): Tables<'customers'> => ({ id, business_id: 'b', name, phone, notes: null, address: null, email: null, created_at: null });
const appt = (id: string, customer_id: string | null, status: string, start: string): Tables<'appointments'> =>
  ({ id, business_id: 'b', customer_id, employee_id: 'e', service_id: 's', service_ids: null, start_at: start, end_at: start, status, price: null, notes: null, created_at: null }) as Tables<'appointments'>;

const customers = [cust('c1', 'Ana Pérez', '809-555-0101'), cust('c2', 'Rosa Díaz', '829 555 0102'), cust('c3', 'Sin Teléfono', null), cust('c4', 'Luisa Gómez', '849-555-0104')];

describe('buildMessageQueues', () => {
  it('recordar: solo citas de mañana, pendientes o confirmadas, de clientes con teléfono', () => {
    const q = buildMessageQueues(
      [
        appt('a1', 'c1', 'confirmada', '2026-12-03T09:00:00'),
        appt('a2', 'c2', 'pendiente', '2026-12-03T15:00:00'),
        appt('a3', 'c3', 'confirmada', '2026-12-03T10:00:00'),
        appt('a4', 'c1', 'cancelada', '2026-12-03T11:00:00'),
        appt('a5', 'c2', 'confirmada', '2026-12-04T09:00:00'),
        appt('a6', null, 'confirmada', '2026-12-03T12:00:00'),
      ],
      customers, NOW
    );
    expect(q.remind.map((m) => m.id)).toEqual(['remind:a1', 'remind:a2']);
    expect(q.remind[0]!.phone).toBe('18095550101');
  });

  it('confirmar: pendientes de los próximos 7 días (no las confirmadas ni las lejanas)', () => {
    const q = buildMessageQueues(
      [
        appt('p1', 'c1', 'pendiente', '2026-12-03T09:00:00'),
        appt('p2', 'c2', 'pendiente', '2026-12-09T09:00:00'),
        appt('p3', 'c2', 'pendiente', '2026-12-10T09:00:00'),
        appt('k1', 'c1', 'confirmada', '2026-12-04T09:00:00'),
      ],
      customers, NOW
    );
    expect(q.confirm.map((m) => m.id)).toEqual(['confirm:p1', 'confirm:p2']);
  });

  it('agradecer: citas completadas hoy', () => {
    const q = buildMessageQueues(
      [appt('t1', 'c1', 'completada', '2026-12-02T09:00:00'), appt('t2', 'c2', 'completada', '2026-12-01T09:00:00'), appt('t3', 'c3', 'completada', '2026-12-02T10:00:00')],
      customers, NOW
    );
    expect(q.thanks.map((m) => m.id)).toEqual(['thanks:t1']);
  });

  it('te extrañamos: 30 o más días sin venir, con teléfono y sin cita por delante; los más antiguos primero', () => {
    const q = buildMessageQueues(
      [
        appt('o1', 'c1', 'completada', '2026-10-20T09:00:00'), // 43 días
        appt('o2', 'c2', 'completada', '2026-11-02T09:00:00'), // 30 días
        appt('o3', 'c4', 'completada', '2026-11-10T09:00:00'), // 22 días: aún no
        appt('o4', 'c3', 'completada', '2026-09-01T09:00:00'), // sin teléfono
      ],
      customers, NOW
    );
    expect(q.miss.map((m) => [m.id, m.daysSince])).toEqual([['miss:c1', 43], ['miss:c2', 30]]);
  });

  it('te extrañamos: quien ya tiene una cita próxima no entra; cuenta la última visita completada', () => {
    const q = buildMessageQueues(
      [
        appt('o1', 'c1', 'completada', '2026-09-01T09:00:00'),
        appt('o2', 'c1', 'completada', '2026-11-28T09:00:00'),
        appt('o3', 'c2', 'completada', '2026-09-01T09:00:00'),
        appt('f1', 'c2', 'confirmada', '2026-12-15T09:00:00'),
      ],
      customers, NOW
    );
    expect(q.miss).toEqual([]);
  });

  it('un cliente que nunca completó una cita no es «te extrañamos»', () => {
    const q = buildMessageQueues([appt('x', 'c1', 'cancelada', '2026-09-01T09:00:00')], customers, NOW);
    expect(q.miss).toEqual([]);
  });

  it('firstName toma solo el primer nombre', () => {
    expect(firstName('  Ana María  Pérez ')).toBe('Ana');
    expect(firstName('Luisa')).toBe('Luisa');
  });
});
