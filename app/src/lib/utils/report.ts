import type { Tables } from '../types/database.types';
import { apptServices, collectedRevenue, getAppointmentClientName } from './appointments';
import { getCalendarWeekRange, toDateInputValue } from './dates';

export type ReportPeriod = 'semanal' | 'mensual';

export const EXPENSE_CATEGORIES = ['productos', 'alquiler', 'servicios', 'sueldos', 'publicidad', 'otros'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export function isReportPeriod(value: unknown): value is ReportPeriod {
  return value === 'semanal' || value === 'mensual';
}

export interface PeriodRange {
  /** Inicio inclusivo (00:00 local). */
  start: Date;
  /** Fin exclusivo (00:00 local del día siguiente al último). */
  end: Date;
  /** Primer y último día, YYYY-MM-DD (ambos inclusive): para filtrar gastos por fecha. */
  from: string;
  to: string;
}

/**
 * Semana calendario (lunes a domingo) o mes calendario. `offset` mueve el período: 0 = el actual, -1 = el anterior.
 */
export function periodRange(period: ReportPeriod, reference: Date, offset = 0): PeriodRange {
  let start: Date;
  let end: Date;
  if (period === 'semanal') {
    const week = getCalendarWeekRange(reference);
    start = new Date(week.start.getFullYear(), week.start.getMonth(), week.start.getDate() + offset * 7);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  } else {
    start = new Date(reference.getFullYear(), reference.getMonth() + offset, 1);
    end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  }
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  return { start, end, from: toDateInputValue(start), to: toDateInputValue(last) };
}

export interface ReportClient {
  key: string;
  name: string;
  visits: number;
  spent: number;
}

export interface ReportService {
  id: string;
  name: string;
  count: number;
  revenue: number;
}

export interface ReportSummary {
  income: number;
  expenses: number;
  net: number;
  completed: number;
  averageTicket: number;
  expensesByCategory: { category: string; total: number }[];
  topClients: ReportClient[];
  topServices: ReportService[];
}

export interface ReportData {
  appointments: Tables<'appointments'>[];
  services: Tables<'services'>[];
  invoices: Tables<'invoices'>[];
  credits: Tables<'customer_credits'>[];
  customers: Tables<'customers'>[];
  expenses: Tables<'expenses'>[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cifras de un período: lo que se gana es lo realmente cobrado (igual que el Inicio: un fiado cuenta cuando se
 * abona), los gastos son los anotados con fecha dentro del período, y los rankings salen de las citas completadas.
 */
export function buildReport(data: ReportData, range: PeriodRange, walkinLabel: string, top = 5): ReportSummary {
  const completed = data.appointments.filter((a) => {
    if (a.status !== 'completada') return false;
    const at = new Date(a.start_at);
    return at >= range.start && at < range.end;
  });

  let income = 0;
  const clients = new Map<string, ReportClient>();
  const services = new Map<string, ReportService>();

  for (const appt of completed) {
    const collected = collectedRevenue(appt, data.services, data.invoices, data.credits);
    income += collected;

    const key = appt.customer_id ?? `walkin:${getAppointmentClientName(appt, data.customers, walkinLabel)}`;
    const client = clients.get(key) ?? { key, name: getAppointmentClientName(appt, data.customers, walkinLabel), visits: 0, spent: 0 };
    client.visits += 1;
    client.spent += collected;
    clients.set(key, client);

    const list = apptServices(appt, data.services);
    const priceSum = list.reduce((acc, s) => acc + Number(s.price ?? 0), 0);
    for (const s of list) {
      const share = priceSum > 0 ? Number(s.price ?? 0) / priceSum : 1 / list.length;
      const entry = services.get(s.id) ?? { id: s.id, name: s.name, count: 0, revenue: 0 };
      entry.count += 1;
      entry.revenue += collected * share;
      services.set(s.id, entry);
    }
  }

  const periodExpenses = data.expenses.filter((e) => e.spent_on >= range.from && e.spent_on <= range.to);
  const totalExpenses = periodExpenses.reduce((acc, e) => acc + Number(e.amount), 0);
  const byCategory = new Map<string, number>();
  for (const e of periodExpenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + Number(e.amount));

  return {
    income: round2(income),
    expenses: round2(totalExpenses),
    net: round2(income - totalExpenses),
    completed: completed.length,
    averageTicket: completed.length ? round2(income / completed.length) : 0,
    expensesByCategory: [...byCategory.entries()]
      .map(([category, total]) => ({ category, total: round2(total) }))
      .sort((a, b) => b.total - a.total),
    topClients: [...clients.values()]
      .map((c) => ({ ...c, spent: round2(c.spent) }))
      .sort((a, b) => b.visits - a.visits || b.spent - a.spent || a.name.localeCompare(b.name))
      .slice(0, top),
    topServices: [...services.values()]
      .map((s) => ({ ...s, revenue: round2(s.revenue) }))
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue || a.name.localeCompare(b.name))
      .slice(0, top),
  };
}

/** Variación porcentual respecto al período anterior; null si no hay con qué comparar (anterior en 0). */
export function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}
