import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import { expectNoA11yViolations } from '../../support/axe';

const authActionsMock = vi.hoisted(() => ({ sendForcedPasswordLink: vi.fn() }));
vi.mock('../../../../src/lib/actions/auth', async () => {
  const actual = await vi.importActual<typeof import('../../../../src/lib/actions/auth')>(
    '../../../../src/lib/actions/auth'
  );
  return { ...actual, sendForcedPasswordLink: authActionsMock.sendForcedPasswordLink };
});

const { default: ForcedPasswordModal } = await import('../../../../src/lib/components/auth/ForcedPasswordModal.svelte');

afterEach(() => cleanup());
beforeEach(() => vi.clearAllMocks());

describe('ForcedPasswordModal', () => {
  it('es un diálogo modal con el título y el cuerpo traducidos', () => {
    render(ForcedPasswordModal, { props: { onSaved: vi.fn() } });
    expect(screen.getByRole('dialog', { name: 'Crea tu contraseña obligatoria' })).toBeTruthy();
  });

  it('envía el enlace al correo y, una vez enviado, deja continuar', async () => {
    authActionsMock.sendForcedPasswordLink.mockResolvedValue({ error: null, email: 'yo@salon.com' });
    const onSaved = vi.fn();
    render(ForcedPasswordModal, { props: { onSaved } });

    await fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace al correo' }));

    expect(authActionsMock.sendForcedPasswordLink).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole('status')).textContent).toContain('yo@salon.com');
    expect(onSaved).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(onSaved).toHaveBeenCalled();
  });

  it('si falla el envío, muestra el error y no deja continuar', async () => {
    authActionsMock.sendForcedPasswordLink.mockResolvedValue({ error: { message: 'sin correo' }, email: '' });
    const onSaved = vi.fn();
    render(ForcedPasswordModal, { props: { onSaved } });

    await fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace al correo' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Error guardando contraseña: sin correo');
    expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('sin violaciones de accesibilidad (axe-core)', async () => {
    const { container } = render(ForcedPasswordModal, { props: { onSaved: vi.fn() } });
    await expectNoA11yViolations(container);
  });
});
