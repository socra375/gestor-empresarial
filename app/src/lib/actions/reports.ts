import { updateBusiness } from '../api/businesses';
import { createExpense, deleteExpense, listExpenses, listRecentExpenses } from '../api/expenses';
import { logActivity } from '../api/activityLog';
import { currentBusiness } from '../stores/session';
import type { ReportPeriod, ExpenseCategory } from '../utils/report';
import type { Tables } from '../types/database.types';

/** Guarda si el reporte del negocio se arma por semana o por mes (se elige en Configuración). */
export async function updateReportPeriod(businessId: string, period: ReportPeriod, activityMessage: string): Promise<void> {
  const patch = { report_period: period, updated_at: new Date().toISOString() };
  await updateBusiness(businessId, patch);
  currentBusiness.update((b) => (b ? { ...b, ...patch } : b));
  await logActivity({ business_id: businessId, action: activityMessage });
}

export { listExpenses, listRecentExpenses };

export interface AddExpenseInput {
  businessId: string;
  concept: string;
  category: ExpenseCategory;
  amount: number;
  spentOn: string;
}

export async function addExpense(input: AddExpenseInput): Promise<Tables<'expenses'>> {
  const concept = input.concept.trim();
  if (!concept) throw new Error('EMPTY_CONCEPT');
  if (!(input.amount > 0)) throw new Error('BAD_AMOUNT');
  return createExpense({
    business_id: input.businessId,
    concept: concept.slice(0, 120),
    category: input.category,
    amount: Math.round(input.amount * 100) / 100,
    spent_on: input.spentOn,
  });
}

export async function removeExpense(id: string): Promise<void> {
  await deleteExpense(id);
}
