// Playwright for the journey (`pnpm session`, docs/specs/session-recorder.md, items 6 and 7): the same minute
// played three times, headed, on this machine's GPU, in Edge, in a window like the bench's: visible, away from
// the main screen, and never taking the keyboard (bench/window.ts). Started by scripts/session.mjs, which
// makes the boards first and reads the recordings after.
import { defineConfig, devices } from '@playwright/test';
import { VIEWPORT, windowPosition } from './bench/window.js';
import { JOURNEY_STANDS, serversOf } from './servers.js';

const PLAY_TIMEOUT_MS = 240_000;
const position = windowPosition();

export default defineConfig({
  testDir: './session',
  testMatch: '**/*.journey.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: PLAY_TIMEOUT_MS,
  reporter: [['list']],
  outputDir: './test-results/session',
  use: {
    ...devices['Desktop Edge'],
    channel: 'msedge',
    headless: false,
    viewport: VIEWPORT,
    launchOptions: { args: position === '' ? [] : [`--window-position=${position}`] },
  },
  webServer: JOURNEY_STANDS.flatMap((stand) => serversOf(stand)),
});
