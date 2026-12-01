import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mockQueryResult } from '../support/neonMock';

const neonMock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }));
vi.mock('../../../src/lib/api/client', () => ({ neon: neonMock }));

const { logActivity, listActivityLog } = await import('../../../src/lib/api/activityLog');

beforeEach(() => {
  neonMock.from.mockReset();
});

describe('logActivity', () => {
  it('inserta la fila envuelta en un arreglo', async () => {
    const payload = { business_id: 'biz-1', user_id: 'user-1', action: 'Servicio creado' };
    const builder = mockQueryResult(neonMock, { data: null, error: null });
    await logActivity(payload);
    expect(builder.insert).toHaveBeenCalledWith([payload]);
  });
});

describe('listActivityLog', () => {
  it('filtra por negocio, ordena descendente y limita a 30 por defecto', async () => {
    const builder = mockQueryResult(neonMock, { data: [], error: null });
    await listActivityLog('biz-1');
    expect(builder.eq).toHaveBeenCalledWith('business_id', 'biz-1');
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(builder.limit).toHaveBeenCalledWith(30);
  });

  it('acepta un límite distinto', async () => {
    const builder = mockQueryResult(neonMock, { data: [], error: null });
    await listActivityLog('biz-1', 5);
    expect(builder.limit).toHaveBeenCalledWith(5);
  });
});
