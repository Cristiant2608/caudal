import { test, expect } from '@playwright/test';
import {
  authenticateIfOnLoginScreen,
  gotoAndVerifyAppRendered,
  setupFireflyMocks,
} from '../fixtures/app-helpers';

test.describe('Caudal Financial Dashboard & Cash Flow Card', () => {
  test.beforeEach(async ({ page }) => {
    await setupFireflyMocks(page);
  });

  test('should render financial metrics and cash flow card from the live app', async ({ page }) => {
    await gotoAndVerifyAppRendered(page);
    await authenticateIfOnLoginScreen(page);

    // Explicitly assert key financial dashboard headings are rendered (never guard with isVisible())
    await expect(
      page.getByText(/Net Worth|Valor Neto|Patrimonio/i).first(),
    ).toBeVisible({ timeout: 15000 });

    await expect(
      page.getByText(/Income|Ingresos|Ganado/i).first(),
    ).toBeVisible({ timeout: 15000 });

    await expect(
      page.getByText(/Expenses|Gastos|Gastado/i).first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test('should display cash flow pacing status without horizontal viewport overflow', async ({ page }) => {
    await gotoAndVerifyAppRendered(page);
    await authenticateIfOnLoginScreen(page);

    await expect(
      page.getByText(/A buen ritmo|En presupuesto|On track|ritmo/i).first(),
    ).toBeVisible({ timeout: 15000 });

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});
