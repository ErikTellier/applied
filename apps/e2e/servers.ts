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
 * Usage:  a server under test, serving the built front and the API on one port, on its board
 * file.
 * Fields: database: the board's SQLite file; port; baseUrl: the front the browser opens; apiUrl:
 * the same origin, for a test to ask the API directly
 */
export interface Stand {
  database: string;
  port: string;
  apiUrl: string;
  baseUrl: string;
}

function stand(name: string, port: string): Stand {
  const url = `http://127.0.0.1:${port}`;

  return { database: `${BOARDS}${name}.db`, port, apiUrl: url, baseUrl: url };
}

/**
 * How many workers run the end-to-end files at once, each on its own stand: E2E_WORKERS, else
 * 6 (past that the run is as long as its longest file). One file's tests still run in turn, on
 * their worker's board.
 */
export const E2E_WORKERS = Math.max(1, Number(process.env['E2E_WORKERS'] ?? 6) || 6);

// The first stand's port: worker i takes E2E_FIRST_PORT + i, 4340 unless .env or the shell says
// otherwise, so two checkouts of the project can run their suites at once on ports apart (the
// benchmark's stands are on 4330 to 4332)
const E2E_FIRST_PORT = Number(process.env['E2E_FIRST_PORT'] ?? 4340) || 4340;

/**
 * e2eStand
 *
 * Args:    index: the worker's parallel index, 0 to E2E_WORKERS - 1
 * Returns: that worker's stand: boards/e2e-<index>.db and its own port
 */
function e2eStand(index: number): Stand {
  return stand(`e2e-${String(index)}`, String(E2E_FIRST_PORT + index));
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
export const BENCH_10K = stand('bench-10k', '4330');
export const BENCH_1M = stand('bench-1m', '4331');
/** The million bricks again, with 100 000 arrows between neighbours (docs/specs/arrows.md). */
export const BENCH_ARROWS = stand('bench-arrows', '4332');
/** The million bricks again, with 100 000 strokes among them (docs/specs/pencil.md). */
export const BENCH_STROKES = stand('bench-strokes', '4333');
/** The million bricks again, 10 000 of them pictures (docs/specs/images.md). */
export const BENCH_IMAGES = stand('bench-images', '4334');
/** The million bricks again, 10 000 of them icons (docs/specs/icon-library.md). */
export const BENCH_ICONS = stand('bench-icons', '4335');
/** The million bricks again, one in four given a look (docs/specs/shape-settings.md). */
export const BENCH_LOOKS = stand('bench-looks', '4336');
/** The million bricks again, with shadows and picture fills (docs/specs/shadow-and-image-fill.md). */
export const BENCH_SHADOWS = stand('bench-shadows', '4337');
/** The million bricks again, 100 000 borders in their own colour (docs/specs/stroke-colour.md). */
export const BENCH_BORDERS = stand('bench-borders', '4338');
/** The million bricks again, 10 000 of them long frames (docs/specs/layouts-without-limits.md). */
export const BENCH_LARGE = stand('bench-large', '4329');
/** The million bricks again, 100 000 with a style (docs/specs/inspector-looks.md). */
export const BENCH_STYLES = stand('bench-styles', '4328');
/** The million bricks again, 5 000 of them panes that blur what is behind them (same spec). */
export const BENCH_BLURS = stand('bench-blurs', '4327');
/**
 * 10 000 bricks and two variables pages, of 1 000 and 10 000 chained lines, 1 000 bricks following
 * the second (docs/specs/variables-pages.md and formulas.md, Performance).
 */
export const BENCH_LINES = stand('bench-lines', '4326');
/** The million bricks again, 10 000 of them formulas set as on paper (docs/specs/formulas-for-people.md, step 4). */
export const BENCH_FORMULAS = stand('bench-formulas', '4325');

/**
 * The journey's stands (`pnpm session`, docs/specs/session-recorder.md), one a play so that each begins on the
 * same board: scripts/journey-boards.mjs makes their files before each run. After the ports of the
 * end-to-end workers, whose ten they end.
 */
export const JOURNEY_STANDS = [1, 2, 3].map((play) =>
  stand(`journey-${String(play)}`, String(E2E_FIRST_PORT + 6 + play)),
);

// The server's binary and the built front it serves (turbo builds both before: @applied/server and
// @applied/web are dependencies)
const SERVER = fileURLToPath(
  new URL(
    `../../target/release/applied-server${process.platform === 'win32' ? '.exe' : ''}`,
    import.meta.url,
  ),
);
// No trailing separator: a backslash before the closing quote would escape it on Windows
const FRONT = fileURLToPath(new URL('../web/dist', import.meta.url));

// How long a server may take to start
const START_TIMEOUT_MS = 120_000;

/**
 * seedBoard
 *
 * Args:    count: the number of squares; on: the stand whose board to fill (the end-to-end
 *          tests'); arrows: the arrows between neighbours, none by default; strokes: the
 *          strokes among them (docs/specs/pencil.md), none by default; images: the
 *          squares made pictures (docs/specs/images.md); icons: the squares made icons
 *          (docs/specs/icon-library.md), none by default; looks: the boxes given a look; shadows,
 *          fills: the boxes given a shadow, and filled with a picture
 *          (docs/specs/shadow-and-image-fill.md), none by default; borders: the boxes whose border
 *          is given a colour of its own (docs/specs/stroke-colour.md), none by default; large: the
 *          boxes made frames of 5 000 units or more (docs/specs/layouts-without-limits.md); styles,
 *          blurs: the boxes given a style, and made panes that blur what is behind them
 *          (docs/specs/inspector-looks.md)
 * Returns: once the file holds a board of `count` squares, `arrows` arrows and `strokes`
 * strokes (seed 1), its
 * server still running (it reads the new version at its next request)
 * Purpose: the boards the tests need, through the server's own seed command
 */
export function seedBoard(
  count: number,
  on: Stand = E2E,
  arrows = 0,
  strokes = 0,
  images = 0,
  icons = 0,
  looks = 0,
  shadows = 0,
  fills = 0,
  borders = 0,
  large = 0,
  styles = 0,
  blurs = 0,
): void {
  execFileSync(
    SERVER,
    seedArgs(
      on,
      count,
      arrows,
      strokes,
      images,
      icons,
      looks,
      shadows,
      fills,
      borders,
      large,
      styles,
      blurs,
    ),
    { stdio: 'ignore' },
  );
}

/**
 * seedGallery
 *
 * Args:    on: the stand whose board to fill with the gallery (`--kind diagrams`)
 * Returns: once the file holds it, its server still running
 * Purpose: the board a spec of the gallery plays on; the spec gives its worker's board back with
 * seedBoard(E2E_SQUARES)
 */
export function seedGallery(on: Stand = E2E): void {
  execFileSync(SERVER, ['seed', '--db', on.database, '--kind', 'diagrams'], { stdio: 'ignore' });
}

function seedArgs(
  on: Stand,
  count: number,
  arrows = 0,
  strokes = 0,
  images = 0,
  icons = 0,
  looks = 0,
  shadows = 0,
  fills = 0,
  borders = 0,
  large = 0,
  styles = 0,
  blurs = 0,
): string[] {
  return [
    'seed',
    '--db',
    on.database,
    '--count',
    String(count),
    '--arrows',
    String(arrows),
    '--strokes',
    String(strokes),
    '--images',
    String(images),
    '--icons',
    String(icons),
    '--looks',
    String(looks),
    '--shadows',
    String(shadows),
    '--fills',
    String(fills),
    '--border-colours',
    String(borders),
    '--large',
    String(large),
    '--styles',
    String(styles),
    '--blurs',
    String(blurs),
  ];
}

/**
 * serversOf
 *
 * Args:
 *   - on:   the stand, its board file created if missing
 *   - seed: the squares to fill it with first; undefined keeps its board
 *
 * Returns: the server a config starts for it: the built server on its file, serving the built
 * front too (one origin, as the desktop app's)
 */
export function serversOf(on: Stand, seed?: number): WebServer[] {
  const run = (args: string[]): string => [SERVER, ...args].map((arg) => `"${arg}"`).join(' ');
  const steps = seed === undefined ? [] : [run(seedArgs(on, seed))];
  steps.push(run(['serve', '--db', on.database, '--port', on.port, '--static', FRONT]));

  return [
    {
      command: steps.join(' && '),
      // 200 once the server listens
      url: `${on.apiUrl}/v1/board`,
      reuseExistingServer: false,
      timeout: START_TIMEOUT_MS,
    },
  ];
}
