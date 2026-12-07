// Playwright for the end-to-end path (docs/specs/whiteboard-engine.md, criterion 10): the board
// of E2E_SQUARES squares opened, dragged, zoomed and resized in Chromium, against the API and the
// front of servers.ts. The infra must be up (`pnpm infra`).
import { defineConfig, devices } from '@playwright/test';
import { E2E, E2E_SQUARES, serversOf } from './servers.js';

export default defineConfig({
  testDir: './tests',
  // The tests share one database: one at a time
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E.baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: serversOf(E2E, E2E_SQUARES),
});
