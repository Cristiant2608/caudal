import { expect, Page } from '@playwright/test';
import {
  MOCK_ABOUT,
  MOCK_ABOUT_USER,
  MOCK_ACCOUNTS,
  MOCK_BUDGETS,
  MOCK_CATEGORIES,
  MOCK_SUMMARY_BASIC,
} from './mock-firefly';

export function getE2EBaseUrl(): string {
  return process.env.E2E_BASE_URL || 'http://localhost:8081';
}

/**
 * Intercept Firefly III API calls with deterministic fixture responses so E2E
 * specs test the real rendered app UI without depending on a live bank/Firefly instance.
 */
export async function setupFireflyMocks(page: Page): Promise<void> {
  await page.route('**/api/v1/about/user*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_ABOUT_USER),
    });
  });

  await page.route('**/api/v1/about', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_ABOUT),
    });
  });

  await page.route('**/api/v1/summary/basic*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_SUMMARY_BASIC),
    });
  });

  await page.route('**/api/v1/accounts*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_ACCOUNTS),
    });
  });

  await page.route('**/api/v1/budgets*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_BUDGETS),
    });
  });

  await page.route('**/api/v1/categories*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_CATEGORIES),
    });
  });
}

/**
 * Navigate to the live Caudal web app and fail loudly with an actionable error
 * if the server is unreachable, returns an HTTP error, crashes at runtime, or
 * mounts an empty screen. Never falls back to mock-only assertions.
 */
export async function gotoAndVerifyAppRendered(page: Page): Promise<void> {
  const targetUrl = getE2EBaseUrl();
  const pageErrors: string[] = [];

  page.on('pageerror', (error) => {
    pageErrors.push(error.message || String(error));
  });

  let response;
  try {
    response = await page.goto(targetUrl, {
      timeout: 15000,
      waitUntil: 'domcontentloaded',
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Caudal E2E target is not reachable at "${targetUrl}". `
      + 'Start the web app (e.g. "npx expo start --web --port 8081") or set E2E_BASE_URL '
      + `to a running instance before executing Playwright E2E tests. Original error: ${detail}`,
    );
  }

  if (!response) {
    throw new Error(
      `Navigation to "${targetUrl}" returned no HTTP response. `
      + 'Verify that the Caudal web server is running and serving the app.',
    );
  }

  if (!response.ok()) {
    throw new Error(
      `Caudal E2E target "${targetUrl}" responded with HTTP ${response.status()} ${response.statusText()}. `
      + 'Expected a 2xx response from the running web application.',
    );
  }

  // Wait for React / Expo Web to render non-empty visible content
  const body = page.locator('body');
  await expect(
    body,
    `Caudal web app at "${targetUrl}" rendered an empty document body.`,
  ).not.toBeEmpty({ timeout: 10000 });

  await expect
    .poll(
      async () => (await body.innerText()).trim().length,
      {
        timeout: 10000,
        message: `Caudal web app at "${targetUrl}" mounted without any visible text content.`,
      },
    )
    .toBeGreaterThan(0);

  expect(
    pageErrors,
    `Uncaught runtime error(s) while rendering Caudal at "${targetUrl}": ${pageErrors.join(' | ')}`,
  ).toEqual([]);
}

/**
 * If the fresh browser session lands on the OAuth/PAT setup screen, sign in
 * with a mocked Firefly III URL and Personal Access Token so subsequent specs
 * assert the authenticated dashboard UI.
 */
export async function authenticateIfOnLoginScreen(page: Page): Promise<void> {
  const urlInput = page.getByTestId('auth_form_url_input');
  const isLoginVisible = await urlInput.isVisible({ timeout: 3000 }).catch(() => false);

  if (!isLoginVisible) {
    return;
  }

  const patToggle = page.getByTestId('toggle_is_oauth');
  await expect(patToggle).toBeVisible();
  await patToggle.click();

  const tokenInput = page.getByTestId('auth_form_personal_access_token_input');
  await expect(tokenInput).toBeVisible();

  await urlInput.fill('https://firefly.mock.local');
  await tokenInput.fill('e2e-mock-personal-access-token');

  const submitButton = page.getByTestId('auth_form_submit_button_initial');
  await expect(submitButton).toBeVisible();
  await submitButton.click();

  await expect(urlInput).toBeHidden({ timeout: 15000 });
}
