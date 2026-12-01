import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mockQueryResult } from '../support/neonMock';

// vi.hoisted no puede referenciar un helper importado (los imports aún no
// están enlazados cuando corre) — se construye el mock en línea aquí y se
// usa el helper importado solo dentro de los `it(...)`, más abajo.
const neonMock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }));
vi.mock('../../../src/lib/api/client', () => ({ neon: neonMock }));

const { getBusinessById, createBusiness, upsertBusiness, updateBusiness } =
  await import('../../../src/lib/api/businesses');
const { ApiError } = await import('../../../src/lib/api/errors');

beforeEach(() => {
  neonMock.from.mockReset();
});

describe('getBusinessById', () => {
  it('devuelve el negocio cuando existe', async () => {
    const business = { id: 'biz-1', name: 'Le Salon' };
    const builder = mockQueryResult(neonMock, { data: business, error: null });

    const result = await getBusinessById('biz-1');

    expect(neonMock.from).toHaveBeenCalledWith('businesses');
    expect(builder.select).toHaveBeenCalledWith('*');
    expect(builder.eq).toHaveBeenCalledWith('id', 'biz-1');
    expect(builder.maybeSingle).toHaveBeenCalled();
    expect(result).toEqual(business);
  });

  it('devuelve null cuando no existe, sin lanzar', async () => {
    mockQueryResult(neonMock, { data: null, error: null });
    await expect(getBusinessById('no-existe')).resolves.toBeNull();
  });

  it('lanza ApiError si PostgREST devuelve un error', async () => {
    mockQueryResult(neonMock, { data: null, error: { message: 'boom' } });
    await expect(getBusinessById('biz-1')).rejects.toThrow(ApiError);
  });
});

describe('createBusiness', () => {
  it('inserta y devuelve la fila creada', async () => {
    const created = { id: 'biz-1', name: 'Mi Salón' };
    const builder = mockQueryResult(neonMock, { data: created, error: null });

    const result = await createBusiness({ id: 'biz-1', name: 'Mi Salón' });

    expect(builder.insert).toHaveBeenCalledWith([{ id: 'biz-1', name: 'Mi Salón' }]);
    expect(builder.select).toHaveBeenCalled();
    expect(builder.single).toHaveBeenCalled();
    expect(result).toEqual(created);
  });
});

describe('upsertBusiness', () => {
  it('llama upsert con la fila dada', async () => {
    const builder = mockQueryResult(neonMock, { data: null, error: null });
    await upsertBusiness({ id: 'biz-1', name: 'Mi Salón', business_type: 'individual' });
    expect(builder.upsert).toHaveBeenCalledWith({ id: 'biz-1', name: 'Mi Salón', business_type: 'individual' });
  });
});

describe('updateBusiness', () => {
  it('actualiza solo el negocio con ese id', async () => {
    const builder = mockQueryResult(neonMock, { data: null, error: null });
    await updateBusiness('biz-1', { theme: 'light' });
    expect(builder.update).toHaveBeenCalledWith({ theme: 'light' });
    expect(builder.eq).toHaveBeenCalledWith('id', 'biz-1');
  });
});

