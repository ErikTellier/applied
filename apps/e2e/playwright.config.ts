// Playwright for the end-to-end path (docs/specs/whiteboard-engine.md, criterion 10): the board
// of E2E_SQUARES squares opened, dragged, zoomed and resized in Chromium, against the API and the
// front of servers.ts. The infra must be up (`pnpm bootstrap`). The files are shared out among
// E2E_WORKERS workers, each on its own stand (API, front and database): a worker's tests never see
// another's board.
import { defineConfig, devices } from '@playwright/test';
import { E2E, E2E_SQUARES, E2E_STANDS, E2E_WORKERS, serversOf } from './servers.js';

export default defineConfig({
  testDir: './tests',
  // A file's tests share their worker's board: one at a time, the files in parallel
  fullyParallel: false,
  workers: E2E_WORKERS,
  forbidOnly: true,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    // Evaluated again in each worker, where E2E is that worker's stand
    baseURL: E2E.baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: E2E_STANDS.flatMap((stand) => serversOf(stand, E2E_SQUARES)),
});
