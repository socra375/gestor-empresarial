import type { Tables } from '../types/database.types';
import { normalizeWhatsappPhone } from './reminders';

export type MessageKind = 'remind' | 'confirm' | 'miss' | 'thanks';

export interface MessageTarget {
  /** Clave estable para recordar que ya se envió (p. ej. "remind:<cita>"). */
  id: string;
  kind: MessageKind;
  customerId: string;
  name: string;
  /** Teléfono en el formato que pide wa.me. */
  phone: string;
  /** Cita a la que se refiere (recordar, confirmar, agradecer). */
  appointment: Tables<'appointments'> | null;
  /** Última visita completada (solo «te extrañamos»). */
  lastVisit: Date | null;
  /** Días desde la última visita (solo «te extrañamos»). */
  daysSince: number | null;
}

export type MessageQueues = Record<MessageKind, MessageTarget[]>;

export const MISS_DAYS = 30;
const DAY_MS = 86_400_000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Arma las listas de mensajes que el negocio puede mandar hoy, ya filtradas:
 *   remind  - citas de mañana (pendientes o confirmadas)
 *   confirm - citas pendientes de los próximos 7 días, para pedir confirmación
 *   miss    - clientes con teléfono que llevan más de `missDays` sin venir y sin cita por delante
 *   thanks  - citas completadas hoy, para agradecer la visita
 * Solo entran clientes registrados con un teléfono usable.
 */
export function buildMessageQueues(
  appointments: Tables<'appointments'>[],
  customers: Tables<'customers'>[],
  now: Date,
  missDays = MISS_DAYS
): MessageQueues {
  const byId = new Map(customers.map((c) => [c.id, c]));
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const dayAfter = addDays(today, 2);
  const weekAhead = addDays(today, 8);

  const queues: MessageQueues = { remind: [], confirm: [], miss: [], thanks: [] };

  const target = (kind: MessageKind, appt: Tables<'appointments'>): MessageTarget | null => {
    const customer = appt.customer_id ? byId.get(appt.customer_id) : undefined;
    const phone = normalizeWhatsappPhone(customer?.phone);
    if (!customer || !phone) return null;
    return { id: `${kind}:${appt.id}`, kind, customerId: customer.id, name: customer.name, phone, appointment: appt, lastVisit: null, daysSince: null };
  };

  const upcoming = [...appointments]
    .filter((a) => (a.status === 'pendiente' || a.status === 'confirmada') && new Date(a.start_at) > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at));

  for (const a of upcoming) {
    const at = new Date(a.start_at);
    if (at >= tomorrow && at < dayAfter) {
      const item = target('remind', a);
      if (item) queues.remind.push(item);
    }
    if (a.status === 'pendiente' && at < weekAhead) {
      const item = target('confirm', a);
      if (item) queues.confirm.push(item);
    }
  }

  for (const a of [...appointments].sort((x, y) => x.start_at.localeCompare(y.start_at))) {
    if (a.status !== 'completada') continue;
    const at = new Date(a.start_at);
    if (at >= today && at < tomorrow) {
      const item = target('thanks', a);
      if (item) queues.thanks.push(item);
    }
  }

  const lastCompleted = new Map<string, Date>();
  const hasUpcoming = new Set<string>();
  for (const a of appointments) {
    if (!a.customer_id) continue;
    const at = new Date(a.start_at);
    if (a.status === 'completada') {
      const prev = lastCompleted.get(a.customer_id);
      if (!prev || at > prev) lastCompleted.set(a.customer_id, at);
    } else if ((a.status === 'pendiente' || a.status === 'confirmada') && at > now) {
      hasUpcoming.add(a.customer_id);
    }
  }
  for (const [customerId, last] of lastCompleted) {
    const customer = byId.get(customerId);
    const phone = normalizeWhatsappPhone(customer?.phone);
    if (!customer || !phone || hasUpcoming.has(customerId)) continue;
    const days = Math.floor((today.getTime() - startOfDay(last).getTime()) / DAY_MS);
    if (days < missDays) continue;
    queues.miss.push({ id: `miss:${customerId}`, kind: 'miss', customerId, name: customer.name, phone, appointment: null, lastVisit: last, daysSince: days });
  }
  queues.miss.sort((a, b) => (b.daysSince ?? 0) - (a.daysSince ?? 0));

  return queues;
}

/** Solo el primer nombre: «Hola Ana» suena más natural que el nombre completo. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
