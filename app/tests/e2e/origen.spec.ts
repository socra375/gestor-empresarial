import { test, expect } from '@playwright/test';

// Quien responde en AINova que trabaja con citas llega aquí con ?origen=ainova: se salta la portada y va
// directo al acceso (ya conoce el producto). Sin ese parámetro, la primera visita sigue viendo la portada.
test.describe('Llegada desde AINova', () => {
  test('con ?origen=ainova va directo al acceso y limpia la dirección', async ({ page }) => {
    await page.goto('./?origen=ainova');
    await expect(page.getByRole('heading', { level: 1, name: 'Acceso al Gestor' })).toBeVisible();
    await expect(page.getByText('Organiza tu negocio.')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has('origen')).toBe(false);
  });

  test('sin el parámetro, la primera visita ve la portada', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Organiza tu negocio');
  });
});
