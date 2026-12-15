import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/specs',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:8081',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
  },
  projects: [
    {
      name: 'Mobile (iPhone Emulation)',
      use: {
        ...devices['iPhone 14 Pro'],
        defaultBrowserType: 'chromium',
      },
    },
    {
      name: 'Desktop Chromium',
      use: {
        ...devices['Desktop Chrome'],
        defaultBrowserType: 'chromium',
      },
    },
  ],
});
