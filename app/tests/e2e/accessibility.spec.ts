import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Auditoría automática de accesibilidad contra el build real, en un navegador real: a diferencia de los
// chequeos con axe-core en Vitest/jsdom (uno por componente, en tests/unit/), aquí sí se evalúan las reglas que
// dependen de layout y contraste real. Sin sesión, la pantalla alcanzable es la portada; se revisa en los dos temas.
test.describe('Accesibilidad (axe-core)', () => {
  test('la portada (tema claro) no tiene violaciones', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test('la portada (tema oscuro) no tiene violaciones', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ colorScheme: 'dark', baseURL });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    await context.close();
  });
});
