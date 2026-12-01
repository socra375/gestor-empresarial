import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mockQueryResult } from '../support/neonMock';

const neonMock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }));
vi.mock('../../../src/lib/api/client', () => ({ neon: neonMock }));

const { listCustomers, createCustomer } = await import('../../../src/lib/api/customers');

beforeEach(() => {
  neonMock.from.mockReset();
});

describe('listCustomers', () => {
  it('filtra por business_id', async () => {
    const builder = mockQueryResult(neonMock, { data: [], error: null });
    await listCustomers('biz-1');
    expect(neonMock.from).toHaveBeenCalledWith('customers');
    expect(builder.eq).toHaveBeenCalledWith('business_id', 'biz-1');
  });
});

describe('createCustomer', () => {
  it('inserta la fila envuelta en un arreglo', async () => {
    const payload = { business_id: 'biz-1', name: 'Ana Pérez', phone: '809-000' };
    const builder = mockQueryResult(neonMock, { data: null, error: null });
    await createCustomer(payload);
    expect(builder.insert).toHaveBeenCalledWith([payload]);
  });
});
