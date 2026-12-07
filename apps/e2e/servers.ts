// What the end-to-end tests and the benchmark run against: their own APIs and fronts, on their own
// ports, each on its own database (<POSTGRES_DB>_e2e, and one a board for the benchmark, next to
// the development one, never touching its board), reached with the root .env. Shared by both
// Playwright configs.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PlaywrightTestConfig } from '@playwright/test';

type WebServer = Exclude<NonNullable<PlaywrightTestConfig['webServer']>, readonly unknown[]>;

const ROOT_ENV = fileURLToPath(new URL('../../.env', import.meta.url));

if (existsSync(ROOT_ENV)) {
  process.loadEnvFile(ROOT_ENV);
}

const DEVELOPMENT_DATABASE = process.env['POSTGRES_DB'] ?? 'applied';

/**
 * Stand
 *
 * Usage:  an API and a front under test, on their own ports and database.
 * Fields: database; apiUrl (the API, for a test to ask it directly); baseUrl (the front the
 * browser opens, its proxy reaching that API); apiPort, webPort
 */
export interface Stand {
  database: string;
  apiPort: string;
  webPort: string;
  apiUrl: string;
  baseUrl: string;
}

function stand(database: string, apiPort: string, webPort: string): Stand {
  return {
    database,
    apiPort,
    webPort,
    apiUrl: `http://localhost:${apiPort}`,
    baseUrl: `http://localhost:${webPort}`,
  };
}

/** The end-to-end tests' stand: its board seeded afresh at every run. */
export const E2E = stand(`${DEVELOPMENT_DATABASE}_e2e`, '4320', '4321');

/** The board the end-to-end path runs on (criterion 10). */
export const E2E_SQUARES = 1_000;

/**
 * The benchmark's stands, one a board, apart from the development ones: each board seeded once
 * and kept from one run to the next, so no seed runs, nor its database's aftermath, while
 * measuring.
 */
export const BENCH_10K = stand(`${DEVELOPMENT_DATABASE}_bench_10k`, '4330', '4331');
export const BENCH_1M = stand(`${DEVELOPMENT_DATABASE}_bench_1m`, '4332', '4333');

// The API's built entry points (turbo builds it before: @applied/api is a dependency)
const API_DIST = fileURLToPath(new URL('../api/dist/', import.meta.url));

// How long a server may take to start
const START_TIMEOUT_MS = 120_000;

/**
 * seedBoard
 *
 * Args:    count: the number of squares; on: the stand whose database to fill (the end-to-end
 *          tests')
 * Returns: once the database holds a board of `count` squares (seed 1)
 * Purpose: the boards the tests need, through the API's own seed command
 */
export function seedBoard(count: number, on: Stand = E2E): void {
  execFileSync(process.execPath, [`${API_DIST}seed.js`, '--count', String(count)], {
    env: { ...process.env, API_PORT: on.apiPort, POSTGRES_DB: on.database },
    stdio: 'ignore',
  });
}

/**
 * serversOf
 *
 * Args:
 *   - on:   the stand, its database created if missing
 *   - seed: the squares to fill it with first; undefined keeps its board
 *
 * Returns: the servers a config starts for it: the built API on its database, then the built
 * front served by vite preview (it proxies /v1 to that API as the dev server does; a second dev
 * server would be refused by Vite's lock)
 */
export function serversOf(on: Stand, seed?: number): WebServer[] {
  const steps = ['node scripts/create-database.mjs'];

  if (seed !== undefined) {
    steps.push(`node ${API_DIST}seed.js --count ${String(seed)}`);
  }

  steps.push(`node ${API_DIST}main.js`);

  return [
    {
      command: steps.join(' && '),
      env: { API_PORT: on.apiPort, POSTGRES_DB: on.database },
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
