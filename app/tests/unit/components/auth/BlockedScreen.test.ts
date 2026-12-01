import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';
import { businessAccess, currentUserId } from '../../../../src/lib/stores/session';
import type { BusinessAccess } from '../../../../src/lib/types/businessAccess';

const exportMock = vi.hoisted(() => ({ canExportData: vi.fn(), exportBusinessData: vi.fn() }));
vi.mock('../../../../src/lib/actions/exportData', () => exportMock);
vi.mock('../../../../src/lib/actions/auth', () => ({ signOut: vi.fn() }));

const { default: BlockedScreen } = await import('../../../../src/lib/components/auth/BlockedScreen.svelte');

const access = (status: BusinessAccess['status']): BusinessAccess => ({
  status, plan: 'prueba', expires_at: null, reason: null, is_super_admin: false,
  modules: ['facturas', 'equipo', 'estadisticas'], trial_plan: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  currentUserId.set('u1');
});
afterEach(() => {
  cleanup();
  businessAccess.set(null);
  currentUserId.set(null);
});

describe('BlockedScreen: acceso terminado', () => {
  it('con la prueba vencida y siendo la dueña, ofrece descargar los datos', async () => {
    exportMock.canExportData.mockResolvedValue(true);
    exportMock.exportBusinessData.mockResolvedValue({ errors: [], counts: {} });
    businessAccess.set(access('expired'));
    render(BlockedScreen);

    await fireEvent.click(await screen.findByRole('button', { name: 'Descargar Excel (.xlsx)' }));
    expect(exportMock.exportBusinessData).toHaveBeenCalledWith('xlsx', 'u1');
    await fireEvent.click(screen.getByRole('button', { name: 'Descargar CSV (.zip)' }));
    expect(exportMock.exportBusinessData).toHaveBeenCalledWith('csv', 'u1');
  });

  it('si la descarga falla, lo dice', async () => {
    exportMock.canExportData.mockResolvedValue(true);
    exportMock.exportBusinessData.mockRejectedValue(new Error('sin red'));
    businessAccess.set(access('expired'));
    render(BlockedScreen);
    await fireEvent.click(await screen.findByRole('button', { name: 'Descargar Excel (.xlsx)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('sin red');
  });

  it('un empleado (que no puede leer el negocio vencido) no ve la descarga', async () => {
    exportMock.canExportData.mockResolvedValue(false);
    businessAccess.set(access('expired'));
    render(BlockedScreen);
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Descargar Excel (.xlsx)' })).toBeNull();
  });

  it('bloqueado o en pausa NO ofrece descarga y ni siquiera lo consulta', async () => {
    for (const status of ['blocked', 'paused'] as const) {
      businessAccess.set(access(status));
      render(BlockedScreen);
      await Promise.resolve();
      expect(screen.queryByRole('button', { name: 'Descargar Excel (.xlsx)' })).toBeNull();
      cleanup();
    }
    expect(exportMock.canExportData).not.toHaveBeenCalled();
  });

  it('no tiene violaciones de accesibilidad', async () => {
    exportMock.canExportData.mockResolvedValue(true);
    businessAccess.set(access('expired'));
    const { container } = render(BlockedScreen);
    await screen.findByRole('button', { name: 'Descargar Excel (.xlsx)' });
    await expectNoA11yViolations(container);
  });
});
