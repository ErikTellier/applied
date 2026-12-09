// What the end-to-end tests and the benchmark run against: their own servers and fronts, on their
// own ports, each on its own board file (boards/e2e-<i>.db, one a worker, and one a board for the
// benchmark, never the development board). The server is the Rust one, on SQLite
// (docs/specs/tauri-rust-sqlite.md). Shared by both Playwright configs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PlaywrightTestConfig } from '@playwright/test';

type WebServer = Exclude<NonNullable<PlaywrightTestConfig['webServer']>, readonly unknown[]>;

const ROOT_ENV = fileURLToPath(new URL('../../.env', import.meta.url));

if (existsSync(ROOT_ENV)) {
  process.loadEnvFile(ROOT_ENV);
}

// The stands' board files, kept from one run to the next (the benchmark's are seeded once)
const BOARDS = fileURLToPath(new URL('./boards/', import.meta.url));
mkdirSync(BOARDS, { recursive: true });

/**
 * Stand
 *
 * Usage:  an API and a front under test, on their own ports and board file.
 * Fields: database: the board's SQLite file; apiUrl (the API, for a test to ask it directly); baseUrl (the front the
 * browser opens, its proxy reaching that API); apiPort, webPort
 */
export interface Stand {
  database: string;
  apiPort: string;
  webPort: string;
  apiUrl: string;
  baseUrl: string;
}

function stand(name: string, apiPort: string, webPort: string): Stand {
  return {
    database: `${BOARDS}${name}.db`,
    apiPort,
    webPort,
    apiUrl: `http://localhost:${apiPort}`,
    baseUrl: `http://localhost:${webPort}`,
  };
}

/**
 * How many workers run the end-to-end files at once, each on its own stand: E2E_WORKERS, else
 * 6 (past that the run is as long as its longest file). One file's tests still run in turn, on
 * their worker's board.
 */
export const E2E_WORKERS = Math.max(1, Number(process.env['E2E_WORKERS'] ?? 6) || 6);

// The first stand's ports: worker i takes API 4340 + 2i and front 4341 + 2i (the benchmark's
// stands are on 4330 to 4333)
const E2E_FIRST_PORT = 4340;

/**
 * e2eStand
 *
 * Args:    index: the worker's parallel index, 0 to E2E_WORKERS - 1
 * Returns: that worker's stand: boards/e2e-<index>.db and its own two ports
 */
function e2eStand(index: number): Stand {
  const api = E2E_FIRST_PORT + 2 * index;

  return stand(`e2e-${String(index)}`, String(api), String(api + 1));
}

/** Every worker's stand, started by the config before the tests: each board seeded afresh. */
export const E2E_STANDS = Array.from({ length: E2E_WORKERS }, (_, index) => e2eStand(index));

/**
 * The stand of the worker this code runs in (Playwright sets TEST_PARALLEL_INDEX in each worker,
 * before the config and the tests are loaded there); the first one outside a worker.
 */
export const E2E = e2eStand(Number(process.env['TEST_PARALLEL_INDEX'] ?? 0));

/** The board the end-to-end path runs on (criterion 10). */
export const E2E_SQUARES = 1_000;

/**
 * The benchmark's stands, one a board, apart from the development ones: each board seeded once
 * and kept from one run to the next, so no seed runs, nor its database's aftermath, while
 * measuring.
 */
export const BENCH_10K = stand('bench-10k', '4330', '4331');
export const BENCH_1M = stand('bench-1m', '4332', '4333');
/** The million bricks again, with 100 000 arrows between neighbours (docs/specs/arrows.md). */
export const BENCH_ARROWS = stand('bench-arrows', '4334', '4335');

// The server's binary (turbo builds it before: @applied/server is a dependency)
const SERVER = fileURLToPath(
  new URL(
    `../../target/release/applied-server${process.platform === 'win32' ? '.exe' : ''}`,
    import.meta.url,
  ),
);

// How long a server may take to start
const START_TIMEOUT_MS = 120_000;

/**
 * seedBoard
 *
 * Args:    count: the number of squares; on: the stand whose board to fill (the end-to-end
 *          tests'); arrows: the arrows between neighbours, none by default
 * Returns: once the file holds a board of `count` squares and `arrows` arrows (seed 1), its
 * server still running (it reads the new version at its next request)
 * Purpose: the boards the tests need, through the server's own seed command
 */
export function seedBoard(count: number, on: Stand = E2E, arrows = 0): void {
  execFileSync(SERVER, seedArgs(on, count, arrows), { stdio: 'ignore' });
}

function seedArgs(on: Stand, count: number, arrows = 0): string[] {
  return ['seed', '--db', on.database, '--count', String(count), '--arrows', String(arrows)];
}

/**
 * serversOf
 *
 * Args:
 *   - on:   the stand, its board file created if missing
 *   - seed: the squares to fill it with first; undefined keeps its board
 *
 * Returns: the servers a config starts for it: the built server on its file, then the built
 * front served by vite preview (it proxies /v1 to that API as the dev server does; a second dev
 * server would be refused by Vite's lock)
 */
export function serversOf(on: Stand, seed?: number): WebServer[] {
  const run = (args: string[]): string => [SERVER, ...args].map((arg) => `"${arg}"`).join(' ');
  const steps = seed === undefined ? [] : [run(seedArgs(on, seed))];
  steps.push(run(['serve', '--db', on.database, '--port', on.apiPort]));

  return [
    {
      command: steps.join(' && '),
      // 200 once the API listens
      url: `${on.apiUrl}/v1/board`,
      reuseExistingServer: false,
      timeout: START_TIMEOUT_MS,
    },
    {
      // The benchmark runs two of them, on the same build, read only: Vite's lock against a second
      // preview of the project is lifted
      command: 'pnpm --dir ../web exec vite preview --bypass-lock',
      env: { API_PORT: on.apiPort, WEB_PORT: on.webPort },
      url: on.baseUrl,
      reuseExistingServer: false,
      timeout: START_TIMEOUT_MS,
    },
  ];
}
