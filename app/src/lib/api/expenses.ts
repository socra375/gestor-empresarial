import { neon } from './client';
import { unwrap } from './errors';
import type { Tables, TablesInsert } from '../types/database.types';

/** Gastos con fecha dentro de [from, to] (ambas YYYY-MM-DD, inclusive). */
export async function listExpenses(businessId: string, from: string, to: string): Promise<Tables<'expenses'>[]> {
  const result = await neon
    .from('expenses')
    .select('*')
    .eq('business_id', businessId)
    .gte('spent_on', from)
    .lte('spent_on', to)
    .order('spent_on', { ascending: false });
  return unwrap(result);
}

/** Conceptos de los últimos gastos (para sugerirlos al escribir y no teclear de nuevo). */
export async function listRecentExpenses(businessId: string, limit = 60): Promise<Tables<'expenses'>[]> {
  const result = await neon
    .from('expenses')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return unwrap(result);
}

export async function createExpense(payload: TablesInsert<'expenses'>): Promise<Tables<'expenses'>> {
  const result = await neon.from('expenses').insert([payload]).select().single();
  return unwrap(result);
}

export async function deleteExpense(id: string): Promise<void> {
  const result = await neon.from('expenses').delete().eq('id', id);
  unwrap({ data: true, error: result.error });
}
