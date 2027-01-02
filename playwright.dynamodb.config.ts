import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser-api', workers: 1, timeout: process.env.CI ? 120000 : 30000,
  expect: { timeout: process.env.CI ? 10000 : 5000 }, retries: 0, forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { outputFolder: 'playwright-report-dynamodb', open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:4183', timezoneId: 'America/Argentina/Buenos_Aires', locale: 'es-AR', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'dynamodb-desktop', use: { ...devices['Desktop Chrome'] } }, { name: 'dynamodb-mobile', use: { ...devices['Pixel 7'] } }],
  webServer: { command: 'npx tsx scripts/e2e-dynamo-server.ts', url: 'http://127.0.0.1:4183/api/config', reuseExistingServer: false, timeout: 120000 },
});
