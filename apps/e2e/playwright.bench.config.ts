// Playwright for the benchmark (docs/specs/engine-optimisation.md, criteria 11 to 16): the scripted
// explorations played headed, on this machine's GPU, in Edge alone: Chrome is not installed and
// Playwright's headed Chromium does not start here; Firefox was left out (spec, Out of scope).
// The window must stay visible: a hidden page gets fewer animation frames. It opens on another screen than
// the main one (bench/window.ts), or at BENCH_WINDOW=x,y.
import { defineConfig, devices } from '@playwright/test';
import {
  BENCH_10K,
  BENCH_1M,
  BENCH_ARROWS,
  BENCH_BLURS,
  BENCH_ICONS,
  BENCH_IMAGES,
  BENCH_LOOKS,
  BENCH_BORDERS,
  BENCH_LARGE,
  BENCH_FORMULAS,
  BENCH_LINES,
  BENCH_SHADOWS,
  BENCH_STROKES,
  BENCH_STYLES,
  serversOf,
} from './servers.js';
import { VIEWPORT, windowPosition } from './bench/window.js';

// A test seeds up to a million bricks with their texts, loads them, then plays 10 s, four times
const TEST_TIMEOUT_MS = 600_000;
const position = windowPosition();

export default defineConfig({
  testDir: './bench',
  testMatch: '**/*.bench.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: TEST_TIMEOUT_MS,
  reporter: [['list']],
  use: {
    headless: false,
    viewport: VIEWPORT,
    launchOptions: { args: position === '' ? [] : [`--window-position=${position}`] },
  },
  // edge: the full measure (`pnpm bench`); edge-quick: shorter plays and fewer openings, for
  // iterating (`pnpm bench:quick`); edge-merge: the scenarios tagged @merge alone, shorter still, before a
  // merge (`pnpm bench:merge`). All are held to the same baseline. The scripts pick one.
  projects: [
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: VIEWPORT } },
    {
      name: 'edge-quick',
      metadata: { quick: true },
      use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: VIEWPORT },
    },
    {
      name: 'edge-merge',
      metadata: { quick: true, merge: true },
      grep: /@merge/,
      // Another app busy for a few seconds is no regression: a slower figure is measured once more
      retries: 1,
      // One stuck costs two minutes, not ten
      timeout: 120_000,
      use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: VIEWPORT },
    },
  ],
  // A stand a board, each kept: its board seeded by the bench only when missing
  webServer: [
    ...serversOf(BENCH_10K),
    ...serversOf(BENCH_1M),
    ...serversOf(BENCH_ARROWS),
    ...serversOf(BENCH_STROKES),
    ...serversOf(BENCH_IMAGES),
    ...serversOf(BENCH_ICONS),
    ...serversOf(BENCH_LOOKS),
    ...serversOf(BENCH_SHADOWS),
    ...serversOf(BENCH_BORDERS),
    ...serversOf(BENCH_LARGE),
    ...serversOf(BENCH_STYLES),
    ...serversOf(BENCH_BLURS),
    ...serversOf(BENCH_LINES),
    ...serversOf(BENCH_FORMULAS),
  ],
});
