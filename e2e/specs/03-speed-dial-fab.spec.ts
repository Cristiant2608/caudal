import { test, expect } from '@playwright/test';
import {
  authenticateIfOnLoginScreen,
  gotoAndVerifyAppRendered,
  setupFireflyMocks,
} from '../fixtures/app-helpers';

const EXPECTED_PRESET_LABELS = [
  'Combustible',
  'Almuerzo',
  'Supermercado',
  'Café',
];

test.describe('Caudal Quick Speed-Dial FAB', () => {
  test.beforeEach(async ({ page }) => {
    await setupFireflyMocks(page);
  });

  test('should render the primary create-transaction FAB and open quick presets', async ({ page }) => {
    await gotoAndVerifyAppRendered(page);
    await authenticateIfOnLoginScreen(page);

    const createFab = page.getByTestId('navigation_create_transaction');
    await expect(createFab).toBeVisible({ timeout: 15000 });

    await createFab.click();

    // Verify at least one rendered quick preset or transaction creation flow opens
    const presetLocator = page.getByText(
      new RegExp(EXPECTED_PRESET_LABELS.join('|'), 'i'),
    ).first();
    await expect(presetLocator).toBeVisible({ timeout: 10000 });
  });
});
