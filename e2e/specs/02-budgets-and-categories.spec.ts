import { test, expect } from '@playwright/test';
import {
  authenticateIfOnLoginScreen,
  gotoAndVerifyAppRendered,
  setupFireflyMocks,
} from '../fixtures/app-helpers';

test.describe('Caudal Budgets Section & Category Distribution', () => {
  test.beforeEach(async ({ page }) => {
    await setupFireflyMocks(page);
  });

  test('should render active monthly budgets and daily remaining pace', async ({ page }) => {
    await gotoAndVerifyAppRendered(page);
    await authenticateIfOnLoginScreen(page);

    await expect(
      page.getByText(/Presupuestos del Mes|Presupuestos|Budgets/i).first(),
    ).toBeVisible({ timeout: 15000 });

    await expect(
      page.getByText(/Comida Fuera & Restaurantes/i).first(),
    ).toBeVisible({ timeout: 15000 });

    await expect(
      page.getByText(/días restantes|\/ día|remaining/i).first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test('should render category spending breakdown from Firefly API', async ({ page }) => {
    await gotoAndVerifyAppRendered(page);
    await authenticateIfOnLoginScreen(page);

    await expect(
      page.getByText(/VIAJES|VIVIENDA|COMIDA FUERA DE CASA/i).first(),
    ).toBeVisible({ timeout: 15000 });
  });
});
