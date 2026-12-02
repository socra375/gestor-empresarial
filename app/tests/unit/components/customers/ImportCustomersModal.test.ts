import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const act = vi.hoisted(() => ({ importCustomers: vi.fn() }));
vi.mock('../../../../src/lib/actions/customers', () => act);

const { default: ImportCustomersModal } = await import('../../../../src/lib/components/customers/ImportCustomersModal.svelte');
const { customers } = await import('../../../../src/lib/stores/customers');
const { businessAccess } = await import('../../../../src/lib/stores/session');

const csvFile = (text: string, name = 'clientes.csv') => new File([text], name, { type: 'text/csv' });
const CSV = 'Nombre;Teléfono;Correo\nAna Pérez;(809) 555-0100;\nSofía Ramírez;829-555-0120;sofia@x.com\n;849-555-0122;\nValeria Sosa;+1 809 555 0123;\n';

async function pick(file: File) {
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  await fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(() => {
  vi.clearAllMocks();
  customers.set([{ id: 'c0', business_id: 'biz-1', name: 'Ana Pérez', phone: '809-555-0100' } as never]);
  businessAccess.set(null);
});
afterEach(() => {
  cleanup();
  businessAccess.set(null);
});

describe('ImportCustomersModal', () => {
  it('es un diálogo con el título y las dos acciones iniciales', () => {
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    expect(screen.getByRole('dialog', { name: 'Importar clientes' })).toBeTruthy();
    expect(screen.getByText('Elegir archivo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Descargar plantilla' })).toBeTruthy();
  });

  it('lee el CSV, muestra la vista previa y cuenta nuevos, repetidos y sin nombre', async () => {
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await pick(csvFile(CSV));
    expect((await screen.findByText('2 nuevos · 1 ya existen · 1 sin nombre')).textContent).toBeTruthy();
    expect(screen.getByText('Ya existe')).toBeTruthy();
    expect(screen.getByText('Sin nombre')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Importar 2 clientes' })).toBeTruthy();
  });

  it('al confirmar crea solo los nuevos y lo dice', async () => {
    act.importCustomers.mockResolvedValue({ inserted: 2, limitReached: false, limit: null });
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await pick(csvFile(CSV));
    await fireEvent.click(await screen.findByRole('button', { name: 'Importar 2 clientes' }));
    await waitFor(() => expect(act.importCustomers).toHaveBeenCalledTimes(1));
    const [bizId, items, existing] = act.importCustomers.mock.calls[0]!;
    expect(bizId).toBe('biz-1');
    expect(items.map((i: { name: string }) => i.name)).toEqual(['Sofía Ramírez', 'Valeria Sosa']);
    expect(existing).toBe(1);
    expect((await screen.findByRole('status')).textContent).toBe('Listo: se importaron 2 clientes.');
  });

  it('con el plan al límite avisa y solo importa los que caben', async () => {
    businessAccess.set({ status: 'trial', plan: 'prueba', trial_plan: null, expires_at: null, reason: null, is_super_admin: false, modules: [] } as never);
    customers.set(Array.from({ length: 14 }, (_, i) => ({ id: `c${i}`, business_id: 'biz-1', name: `Cliente ${i}`, phone: `80955500${String(i).padStart(2, '0')}` }) as never));
    act.importCustomers.mockResolvedValue({ inserted: 1, limitReached: true, limit: 15 });
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await pick(csvFile(CSV));
    expect((await screen.findByText(/Tu plan permite 15 clientes: se importarán solo 1/)).textContent).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Importar 1 clientes' }));
    expect((await screen.findByRole('status')).textContent).toContain('tu plan permite 15');
  });

  it('un archivo sin columna de nombre, uno vacío y un .xls viejo dan avisos claros', async () => {
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await pick(csvFile('Teléfono;Correo\n809-555-0101;a@b.c\n'));
    expect((await screen.findByRole('alert')).textContent).toContain('columna de nombre');
    await pick(csvFile('Nombre;Teléfono\n'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('no tiene clientes'));
    await pick(csvFile('x', 'viejo.xls'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('.xls antiguos'));
  });

  it('si la importación falla, muestra el error y deja reintentar', async () => {
    act.importCustomers.mockRejectedValue(new Error('sin red'));
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await pick(csvFile(CSV));
    await fireEvent.click(await screen.findByRole('button', { name: 'Importar 2 clientes' }));
    expect((await screen.findByRole('alert')).textContent).toContain('sin red');
    expect((screen.getByRole('button', { name: 'Importar 2 clientes' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('Cerrar llama a onClose', async () => {
    const onClose = vi.fn();
    render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose } });
    await fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('no tiene violaciones de accesibilidad (inicio y vista previa)', async () => {
    const { container } = render(ImportCustomersModal, { props: { businessId: 'biz-1', onClose: vi.fn() } });
    await expectNoA11yViolations(container);
    await pick(csvFile(CSV));
    await screen.findByText('Importar 2 clientes', { selector: 'button' });
    await expectNoA11yViolations(container);
  });
});
