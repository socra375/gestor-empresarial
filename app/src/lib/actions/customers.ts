import { get } from 'svelte/store';
import { listCustomers, createCustomer as apiCreateCustomer, createCustomers } from '../api/customers';
import { logActivity } from '../api/activityLog';
import type { ImportItem } from '../utils/importClients';
import { listCustomerCredits, updateCustomerCredit } from '../api/customerCredits';
import { customers, customerCredits } from '../stores/customers';
import type { TablesInsert } from '../types/database.types';

export async function loadCustomers(businessId: string): Promise<void> {
  customers.set(await listCustomers(businessId));
}

export async function loadCredits(businessId: string): Promise<void> {
  customerCredits.set(await listCustomerCredits(businessId));
}

export interface RegisterCustomerInput {
  businessId: string;
  name: string;
  phone: string;
  address: string | null;
  email: string | null;
}

/** Sin edición ni borrado -- el legado tampoco los tiene para clientes. */
export async function registerCustomer(input: RegisterCustomerInput): Promise<void> {
  const payload: TablesInsert<'customers'> = {
    business_id: input.businessId,
    name: input.name,
    phone: input.phone,
    address: input.address,
    email: input.email,
  };
  await apiCreateCustomer(payload);
  await loadCustomers(input.businessId);
}

export interface PayCreditInput {
  creditId: string;
  amountToPay: number;
}

/**
 * El estado pasa a "pagado" en cuanto lo abonado alcanza el total del
 * crédito, igual que el legado. El monto y el estado nuevos se calculan
 * acá (no en la capa de datos) porque dependen de leer el crédito actual
 * primero -- más de un paso de negocio.
 */
export async function payCredit(input: PayCreditInput): Promise<void> {
  const credit = get(customerCredits).find((c) => c.id === input.creditId);
  if (!credit) return;

  const newPaid = Number(credit.amount_paid) + input.amountToPay;
  const newStatus = newPaid >= Number(credit.amount) ? 'pagado' : 'parcial';

  await updateCustomerCredit(input.creditId, { amount_paid: newPaid, status: newStatus });
  await loadCredits(credit.business_id);
}

export interface ImportResult {
  inserted: number;
  /** El plan no deja crear más clientes: lo que faltó no se importó. */
  limitReached: boolean;
  limit: number | null;
}

const CHUNK = 100;

/**
 * Crea los clientes importados de a 100. Si la base responde que se llegó al límite del plan
 * (`CUSTOMER_LIMIT:<n>`), mete solo los que aún caben y lo avisa en vez de fallar con todo.
 */
export async function importCustomers(
  businessId: string,
  items: ImportItem[],
  existingCount: number,
  activityMessage: (count: number) => string
): Promise<ImportResult> {
  const payloads = items.map((i) => ({
    business_id: businessId,
    name: i.name,
    phone: i.phone || null,
    email: i.email || null,
    address: i.address || null,
    notes: i.notes || null,
  }));
  let inserted = 0;
  let limitReached = false;
  let limit: number | null = null;
  try {
    for (let from = 0; from < payloads.length; from += CHUNK) {
      const chunk = payloads.slice(from, from + CHUNK);
      try {
        await createCustomers(chunk);
        inserted += chunk.length;
      } catch (err) {
        const found = /CUSTOMER_LIMIT:(\d+)/.exec(err instanceof Error ? err.message : String(err))?.[1];
        if (!found) throw err;
        limit = Number(found);
        limitReached = true;
        const room = Math.max(0, limit - (existingCount + inserted));
        if (room > 0) {
          await createCustomers(chunk.slice(0, room));
          inserted += room;
        }
        break;
      }
    }
  } finally {
    if (inserted > 0) {
      await logActivity({ business_id: businessId, action: activityMessage(inserted) }).catch(() => {});
    }
    await loadCustomers(businessId);
  }
  return { inserted, limitReached, limit };
}
