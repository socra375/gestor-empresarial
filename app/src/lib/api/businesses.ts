import { neon } from './client';
import { unwrap, unwrapNullable } from './errors';
import type { Tables, TablesInsert, TablesUpdate } from '../types/database.types';

export async function getBusinessById(id: string): Promise<Tables<'businesses'> | null> {
  const result = await neon.from('businesses').select('*').eq('id', id).maybeSingle();
  return unwrapNullable(result);
}

export async function createBusiness(business: TablesInsert<'businesses'>): Promise<Tables<'businesses'>> {
  const result = await neon.from('businesses').insert([business]).select().single();
  return unwrap(result);
}

/** Alta/actualización de una fila por `id` en un solo paso (usado en onboarding). */
export async function upsertBusiness(business: TablesInsert<'businesses'>): Promise<void> {
  const result = await neon.from('businesses').upsert(business);
  unwrapNullable(result);
}

export async function updateBusiness(id: string, patch: TablesUpdate<'businesses'>): Promise<void> {
  const result = await neon.from('businesses').update(patch).eq('id', id);
  unwrapNullable(result);
}
