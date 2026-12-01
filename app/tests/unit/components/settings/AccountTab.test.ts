import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const accountActionsMock = vi.hoisted(() => ({ getAccountInfo: vi.fn() }));
vi.mock('../../../../src/lib/actions/account', () => accountActionsMock);

const authActionsMock = vi.hoisted(() => ({ sendForcedPasswordLink: vi.fn(), switchAccount: vi.fn() }));
vi.mock('../../../../src/lib/actions/auth', async () => {
  const actual =
    await vi.importActual<typeof import('../../../../src/lib/actions/auth')>('../../../../src/lib/actions/auth');
  return { ...actual, sendForcedPasswordLink: authActionsMock.sendForcedPasswordLink, switchAccount: authActionsMock.switchAccount };
});

const { default: AccountTab } = await import('../../../../src/lib/components/settings/AccountTab.svelte');

afterEach(() => cleanup());

beforeEach(() => {
  vi.clearAllMocks();
  accountActionsMock.getAccountInfo.mockResolvedValue({ avatarUrl: '', name: 'Ana Pérez', email: 'ana@example.com' });
});

describe('AccountTab', () => {
  it('"Agregar o cambiar cuenta" cierra la sesión para entrar con otra', async () => {
    render(AccountTab);
    expect(screen.getByRole('heading', { name: 'Agregar o cambiar cuenta' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Agregar o cambiar cuenta' }));
    expect(authActionsMock.switchAccount).toHaveBeenCalledTimes(1);
  });

  it('muestra el nombre y correo del usuario autenticado', async () => {
    render(AccountTab);
    expect(await screen.findByText('Ana Pérez')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
  });

  it('el botón de contraseña revela el formulario, oculto por defecto', async () => {
    render(AccountTab);
    expect(screen.queryByRole('button', { name: 'Enviar enlace al correo' })).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: 'Contraseña' }));
    expect(screen.getByRole('button', { name: 'Enviar enlace al correo' })).toBeTruthy();
  });

  it('envía el enlace de contraseña al correo y avisa a dónde (Neon no cambia la contraseña con la sesión abierta)', async () => {
    authActionsMock.sendForcedPasswordLink.mockResolvedValue({ error: null, email: 'ana@example.com' });
    render(AccountTab);
    await fireEvent.click(screen.getByRole('button', { name: 'Contraseña' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace al correo' }));

    expect(authActionsMock.sendForcedPasswordLink).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole('status')).textContent).toContain('ana@example.com');
  });

  it('si falla el envío, muestra el error', async () => {
    authActionsMock.sendForcedPasswordLink.mockResolvedValue({ error: { message: 'sin red' }, email: '' });
    render(AccountTab);
    await fireEvent.click(screen.getByRole('button', { name: 'Contraseña' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace al correo' }));

    expect((await screen.findByRole('alert')).textContent).toContain('sin red');
  });

  it('sin violaciones de accesibilidad (axe-core), con el formulario de contraseña abierto', async () => {
    const { container } = render(AccountTab);
    await screen.findByText('Ana Pérez');
    await fireEvent.click(screen.getByRole('button', { name: 'Contraseña' }));

    await expectNoA11yViolations(container);
  });
});
