// The benchmark (criteria 11 to 16 of docs/specs/engine-optimisation.md, on bricks: criteria 8 and
// 9 of docs/specs/brick.md; and criteria 10 and 11 of docs/specs/live-layer.md), in Edge, headed: the
// opening timed by the marks the renderer leaves (board:preview, board:squares) from the
// navigation's start, cold (HTTP cache emptied) and warm; the frames while the chunks stream in
// and once loaded, at the full view and zoomed, with scripted moves and zooms played in the page;
// moves around zoom 100 %, the texts drawn (brick.md, 9); the bytes transferred, the GPU and
// JavaScript memory, the size of the JavaScript loaded first; bricks changed through
// `window.__board` while the frames are measured, and the time their bake takes; the pointer
// hovering the bricks, then dragging a thousand selected (criterion 10 of docs/specs/selection.md);
// a character typed every frame into a brick, growing it (criterion 8 of docs/specs/text-editing.md);
// the zoom pressed every frame through its buttons, the dots fading (criterion 13 of
// docs/specs/interface-shell.md); the pointer going from brick to brick and onto their quick-connect
// handles at 100 %, the handles and the copy's ghost drawn (criterion 9 of
// docs/specs/quick-connect.md); a line drawn with the Pencil, a move a frame, and a pan, among
// 100 000 strokes (docs/specs/pencil.md); on the variables pages, a page of 1 000 lines opened, the
// inspector's slider dragged with its curve, a whiteboard's first script against the front before
// them, and a change reaching 10 000 lines (docs/specs/variables-pages.md and formulas.md).
// Each opening is measured SAMPLES times, its median held to the threshold. Its figures are
// appended to docs/bench/<date>.md, and held to the baseline (baseline.ts): a scenario fails when
// it is clearly worse than the engine was, even within the spec. Each board has its own stand
// (servers.ts), seeded only when its database holds another one. The project edge-quick
// (`pnpm bench:quick`) plays every scenario shorter and samples the openings fewer times.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { ARROWS_VERSION } from '@applied/contracts/arrow';
import { CHUNK_SIZE, CHUNK_VERSION } from '@applied/contracts/chunk';
import { insideOrigin } from '@applied/contracts/brick';
import {
  CHILDREN_START,
  DEFAULT_LAYOUT,
  LAYOUT_ROW,
  LAYOUT_TREE,
  packLayout,
} from '@applied/contracts/layout';
import {
  chromium,
  expect,
  test as base,
  type Browser,
  type Page,
  type Request,
  type TestInfo,
} from '@playwright/test';
import {
  BENCH_10K,
  BENCH_1M,
  BENCH_ARROWS,
  BENCH_ICONS,
  BENCH_IMAGES,
  BENCH_LOOKS,
  BENCH_BORDERS,
  BENCH_BLURS,
  BENCH_LARGE,
  BENCH_FORMULAS,
  BENCH_LINES,
  BENCH_STYLES,
  BENCH_SHADOWS,
  BENCH_STROKES,
  seedBoard,
  type Stand,
} from '../servers.js';
import { call } from '../support/agents.js';
import { query } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { BOARD_CENTRE, BOARD_SHRINK, quietPage, windowPosition } from './window.js';
import {
  BASELINE_FILE,
  compare,
  comparable,
  readBenchFile,
  recordLatest,
  type Metrics,
} from './baseline.js';

// Each test's window opens without taking the keyboard from the app in use
const test = base.extend({
  page: async ({ browser, context }, use) => {
    await use(await quietPage(browser, context));
  },
});

// The bricks nearest the centre left out of the drag of snap-guides.md 7, to snap to
const SNAP_NEIGHBOURS_LEFT = 200;

// The renderer's marks (apps/web/src/board/board-renderer.ts)
const PREVIEW_MARK = 'board:preview';
const SQUARES_MARK = 'board:squares';
// The first frame with the arrows' snapshot routed (apps/web/src/board/board-renderer.ts)
const ARROWS_MARK = 'board:arrows';

// The arrows of the arrows' stand, and what they may add to the opening (docs/specs/arrows.md)
const BENCH_ARROW_COUNT = 100_000;
// The strokes among the million bricks, and the points of the line drawn over them, a move a
// frame (docs/specs/pencil.md)
const BENCH_STROKE_COUNT = 100_000;
// The pictures among the million bricks, and the memory their textures may take
// (docs/specs/images.md: the image cache's TEXTURE_BUDGET)
const BENCH_IMAGE_COUNT = 10_000;
// The icons among the million (docs/specs/icon-library.md), and the search typed in the library
const BENCH_ICON_COUNT = 10_000;
// The bricks given a look on the looks' board, one in four (docs/specs/shape-settings.md)
const BENCH_LOOK_COUNT = 250_000;
// The boxes with a shadow, and those filled with a picture: about 400 of the 3 000 bricks on screen
// at the pan's zoom (docs/specs/shadow-and-image-fill.md, criterion 3)
const BENCH_SHADOW_COUNT = 100_000;
const BENCH_BORDER_COUNT = 100_000;

// The bricks made long frames on their board (docs/specs/layouts-without-limits.md)
const BENCH_LARGE_COUNT = 10_000;
const BENCH_FILL_COUNT = 130_000;
// The boxes with a style, and the panes that blur what is behind them, some 15 on the screen at the
// pan's zoom, of which the 8 largest are blurred (docs/specs/inspector-looks.md, Performance)
const BENCH_STYLE_COUNT = 100_000;
const BENCH_BLUR_COUNT = 5_000;
const ICON_QUERY = 'database';
const TEXTURE_BUDGET_BYTES = 256 * 1024 * 1024;
const DRAWN_POINTS = 600;

// The openings measured, cold and warm, their median kept; how long a scenario plays. Fewer and
// shorter in the projects edge-quick and edge-merge (their metadata's `quick` and `merge`), set before
// every test.
const FULL_SAMPLES = 5;
const QUICK_SAMPLES = 3;
const FULL_PLAY_MS = 10_000;
const QUICK_PLAY_MS = 3_000;
const MERGE_PLAY_MS = 2_000;
// What `pnpm bench:merge` plays before a merge: a scenario for each hot path (opening, panning, arrows,
// dragging, undoing, texts, formulas, the first script), about a minute and a half in all
const MERGE = '@merge';
let SAMPLES = FULL_SAMPLES;
let PLAY_MS = FULL_PLAY_MS;

// The panel open, as the figures compared with were taken: closed by default since docs/specs/one-simple-app.md
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('applied.panel', 'shown');
  });
});

// Playwright needs the fixtures' destructuring, even empty
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, testInfo) => {
  const quick = testInfo.project.metadata['quick'] === true;
  const merge = testInfo.project.metadata['merge'] === true;
  SAMPLES = quick ? QUICK_SAMPLES : FULL_SAMPLES;
  PLAY_MS = merge ? MERGE_PLAY_MS : quick ? QUICK_PLAY_MS : FULL_PLAY_MS;
});

// A frame is dropped when the interval between two animation frames exceeds this
const DROPPED_MS = 33;

// The thresholds: the median interval, the share of frames dropped (criteria 13 and 14)
const MEDIAN_MAX_MS = 17;
const DROPPED_MAX_SHARE = 0.01;

// The opening (criteria 11 and 12), in ms from the navigation's start
const SMALL_SQUARES_MAX_MS = 200;
// The preview: 300 ms for bricks (docs/specs/brick.md, criterion 8), its atlas 4 096 px a side
const PREVIEW_MAX_MS = 300;
const COLD_SQUARES_MAX_MS = 1_000;
const WARM_SQUARES_MAX_MS = 500;
const ARROWS_ADDED_MAX_MS = 300;

// The JavaScript heap once a million bricks are loaded (criterion 15)
const HEAP_MAX_BYTES = 64 * 1024 * 1024;

// docs/specs/live-layer.md: the bricks changed at once (criterion 10); how far the brick moved
// every frame swings, in units; the bake's limits, in ms (criterion 11)
const LIVE_BATCH = 1_000;
const LIVE_SWING = 200;
const CHUNK_BAKE_MAX_MS = 500;
const PREVIEW_BAKE_MAX_MS = 2_000;
const SWAPPED_MAX_MS = 5_000;

// The wait between a batch and its bake, and between two bakes of the preview
// (crates/applied-server/src/baker.rs), and how often the bench reads the board's description
const BAKE_AFTER_BATCH_MS = 1_000;
const BETWEEN_PREVIEWS_MS = 10_000;
const DESCRIBE_EVERY_MS = 20;

// How much the scripted zoom moves in one direction, as a pinch's wheel pixels per frame (a wheel
// with Ctrl under a notch), and for how many frames before it turns back: e^(0.01 × 1.6 × 30)
// ≈ 1.6 each way
const ZOOM_WHEEL_PX = 1.6;
const ZOOM_TURN_FRAMES = 30;

// The radius of the circle the dragging pointer follows, in pixels
const PAN_RADIUS_PX = 100;

// The wheel pixels that zoom in ten times from the full view (e^(0.002 × 1151) ≈ 10): about 1 %
// of the board's area on screen, about 10 000 of a million bricks (criterion 14)
const ZOOM_TEN_TIMES_PX = 1_151;

// The wheel's zoom: e^(0.002 × px) (apps/web/src/board/board-controls.ts)
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// The bytes of one brick on the GPU: its instance (apps/web/src/board/gpu-layout.ts) and its rank,
// its order (docs/specs/stacking-order.md)
const INSTANCE_BYTES = 24;

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

const BENCH_FOLDER = fileURLToPath(new URL('../../../docs/bench/', import.meta.url));
const WEB_DIST = fileURLToPath(new URL('../../web/dist/', import.meta.url));

// The desktop app as `pnpm desktop:build` leaves it, its WebView2's profile for the bench, and
// the port that WebView2 is driven on (docs/specs/tauri-rust-sqlite.md)
const DESKTOP_APP = fileURLToPath(new URL('../../../target/release/applied.exe', import.meta.url));
const DESKTOP_PROFILE = fileURLToPath(new URL('../boards/desktop-webview', import.meta.url));
const DESKTOP_DEBUG_PORT = 4339;
const DESKTOP_START_MS = 30_000;

/**
 * Frames
 *
 * Usage:  what a scenario measured.
 * Fields: count, median and p95 interval (ms), dropped (count), droppedShare
 */
interface Frames {
  count: number;
  median: number;
  p95: number;
  dropped: number;
  droppedShare: number;
}

/**
 * ensureBoard
 *
 * Args:    on: a bench stand; count: the squares it is for; arrows: the arrows, none by default;
 *          strokes: the strokes among the squares, none by default; images: the squares made
 *          pictures, none by default
 * Returns: once its database holds a board of `count` bricks, `strokes` strokes besides, and
 * `arrows` arrows the API
 * describes, its chunks in this format: kept as it is when it does, seeded (a new version) when
 * it does not
 */
async function ensureBoard(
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
): Promise<void> {
  const response = await fetch(`${on.apiUrl}/v1/board`);
  // A board the API cannot describe (baked by an older seed) is seeded again too
  const board = response.ok
    ? ((await response.json()) as {
        version?: number;
        count?: number;
        arrows?: { count: number; rev: number };
        chunks?: { cx: number; cy: number; rev: number }[];
      })
    : {};

  if (
    (board.count !== count + strokes &&
      board.count !== count + strokes + (response.ok ? await plotsBricks(on) : 0)) ||
    (board.arrows?.count ?? 0) !== arrows ||
    !(await currentFormat(on, board)) ||
    (arrows > 0 && !(await currentArrows(on, board))) ||
    (images > 0 && (await imagesOf(on)) !== images) ||
    (icons > 0 && (await shapesOf(on, 8)) !== icons) ||
    (looks > 0 && (await looksOf(on)) !== looks) ||
    (shadows > 0 && (await shadowsOf(on)) !== shadows) ||
    (fills > 0 && (await fillsOf(on)) !== fills) ||
    (borders > 0 && (await bordersOf(on)) !== borders) ||
    (large > 0 && (await shapesOf(on, 5)) !== large) ||
    (styles + blurs > 0 && (await stylesOf(on)) !== styles + blurs)
  ) {
    seedBoard(
      count,
      on,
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
    );
  }
}

// The bricks of the page ensurePlots() adds beside a board, kept with it: counted as the board's own, they had its
// million bricks seeded again at each run
async function plotsBricks(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    `SELECT count(DISTINCT brick_formula.brick) AS count FROM brick_formula
     JOIN variable ON variable.id = brick_formula.line JOIN page ON page.id = variable.home
     WHERE page.title = ?1`,
    [PLOTS_TITLE],
    on.database,
  );
  return row?.count ?? 0;
}

// The bricks of a shape on the stand's board (8: the icons, docs/specs/icon-library.md)
async function shapesOf(on: Stand, shape: number): Promise<number> {
  const [row] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE shape = ?1',
    [shape],
    on.database,
  );
  return row?.count ?? 0;
}

// The bricks with a look on the stand's board (docs/specs/shape-settings.md)
async function looksOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE look != 0',
    [],
    on.database,
  );
  return row?.count ?? 0;
}

// The bricks with a shadow, and the boxes filled with a picture, on the stand's board
// (docs/specs/shadow-and-image-fill.md)
async function shadowsOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE shadow != 0',
    [],
    on.database,
  );
  return row?.count ?? 0;
}

async function fillsOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    "SELECT count(*) AS count FROM brick WHERE shape != 7 AND coalesce(image, '') != ''",
    [],
    on.database,
  );
  return row?.count ?? 0;
}

// The borders with a colour of their own on the stand's board (docs/specs/stroke-colour.md)
async function bordersOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE stroke_color IS NOT NULL',
    [],
    on.database,
  );
  return row?.count ?? 0;
}

// The bricks with a style on the stand's board (docs/specs/inspector-looks.md)
async function stylesOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    "SELECT count(*) AS count FROM brick WHERE style_more != ''",
    [],
    on.database,
  );
  return row?.count ?? 0;
}

// The pictures of the stand's board (docs/specs/images.md)
async function imagesOf(on: Stand): Promise<number> {
  const [row] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE shape = 7',
    [],
    on.database,
  );
  return row?.count ?? 0;
}

// Whether the board's first chunk is in the format the front reads (its version, after the
// four bytes of the magic)
async function currentFormat(
  on: Stand,
  board: { version?: number; chunks?: { cx: number; cy: number; rev: number }[] },
): Promise<boolean> {
  const first = board.chunks?.[0];

  if (board.version === undefined || !first) {
    return false;
  }

  const response = await fetch(
    `${on.apiUrl}/v1/board/${String(board.version)}/chunks/${String(first.cx)}/${String(first.cy)}/${String(first.rev)}`,
  );
  const bytes = new DataView(await response.arrayBuffer());

  return response.ok && bytes.byteLength >= 8 && bytes.getUint32(4, true) === CHUNK_VERSION;
}

// Whether the board's arrows snapshot is in the format the seed writes now (its version, after
// the magic): an older one lacks the seed's shaped arrows (docs/specs/arrow-shaping.md)
async function currentArrows(
  on: Stand,
  board: { version?: number; arrows?: { rev: number } },
): Promise<boolean> {
  if (board.version === undefined || !board.arrows) {
    return false;
  }

  const response = await fetch(
    `${on.apiUrl}/v1/board/${String(board.version)}/arrows/${String(board.arrows.rev)}`,
  );
  const bytes = new DataView(await response.arrayBuffer());

  return response.ok && bytes.byteLength >= 8 && bytes.getUint32(4, true) === ARROWS_VERSION;
}

/**
 * warmUp
 *
 * Args:    page; on: the stand
 * Returns: once the page has opened the board whole, untimed: the API's routes, its database's
 * pages and the front's server run warm, as in use; the measures that follow, cold or warm, are
 * of the browser's cache alone
 */
async function warmUp(page: Page, on: Stand): Promise<void> {
  await page.goto(`${on.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
}

/**
 * openCold
 *
 * Args:    page; on: the stand
 * Returns: once the page is asked for, its HTTP cache emptied first
 */
async function openCold(page: Page, on: Stand): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.clearBrowserCache');
  await session.detach();
  await page.goto(`${on.baseUrl}/?stats`);
}

/**
 * Openings
 *
 * Usage:  the times of SAMPLES openings, in ms from the navigation's start.
 * Fields: preview, squares (cold: every preview tile, every square), warm (every square, reloaded)
 */
interface Openings {
  preview: number[];
  squares: number[];
  warm: number[];
}

/**
 * sampleOpenings
 *
 * Args:    page; on: the stand
 * Returns: SAMPLES openings, each cold (the cache emptied) then warm (reloaded)
 */
async function sampleOpenings(page: Page, on: Stand): Promise<Openings> {
  const openings: Openings = { preview: [], squares: [], warm: [] };

  for (let sample = 0; sample < SAMPLES; sample++) {
    await openCold(page, on);
    openings.preview.push(await markTime(page, PREVIEW_MARK));
    openings.squares.push(await markTime(page, SQUARES_MARK));
    await page.reload();
    openings.warm.push(await markTime(page, SQUARES_MARK));
  }

  return openings;
}

/**
 * median
 *
 * Args:    values: at least one
 * Returns: the middle one, sorted (the upper middle for an even count)
 */
function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

function describeTimes(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);

  return `median ${median(values).toFixed(0)} ms (${(sorted[0] ?? 0).toFixed(0)}–${(sorted.at(-1) ?? 0).toFixed(0)}, ${String(values.length)} runs)`;
}

/**
 * markTime
 *
 * Args:    page; name: a mark the renderer leaves
 * Returns: once it is left, its time from the navigation's start, in ms
 */
async function markTime(page: Page, name: string): Promise<number> {
  return page.evaluate(async (mark) => {
    for (;;) {
      const entry = performance.getEntriesByName(mark, 'mark')[0];

      if (entry) {
        return entry.startTime;
      }

      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }, name);
}

/**
 * play
 *
 * Args:
 *   - page
 *   - zoomFirst:   wheel pixels played once before (negative zooms in)
 *   - untilLoaded: stop once every chunk is on the GPU, rather than after PLAY_MS
 *   - wheelPx:     the wheel pixels a frame; 0 pans only
 *
 * Returns: the frames of moves and zooms played in the page at every animation frame: the
 * pointer dragging along a circle, the wheel zooming out then in, around the start
 */
async function play(
  page: Page,
  zoomFirst: number,
  untilLoaded = false,
  wheelPx = ZOOM_WHEEL_PX,
): Promise<Frames> {
  await page.locator('canvas').waitFor();
  const intervals = await page.evaluate(
    async (options) => {
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 1,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      const wheel = (deltaY: number): void => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY,
            ctrlKey: true,
            clientX: centre.x,
            clientY: centre.y,
            bubbles: true,
            cancelable: true,
          }),
        );
      };
      const done = (now: number, start: number): boolean =>
        options.untilLoaded
          ? performance.getEntriesByName(options.mark, 'mark').length > 0
          : now - start >= options.duration;

      if (options.zoomFirst !== 0) {
        wheel(options.zoomFirst);
      }

      pointer('pointerdown', centre.x + options.radius, centre.y);
      const recorded: number[] = [];

      await new Promise<void>((resolve) => {
        const start = performance.now();
        let last = start;
        let frame = 0;
        const tick = (now: number): void => {
          recorded.push(now - last);
          last = now;
          const angle = frame * 0.05;
          pointer(
            'pointermove',
            centre.x + Math.cos(angle) * options.radius,
            centre.y + Math.sin(angle) * options.radius,
          );
          // Out first, then in: the zoom never passes its starting point inward
          if (options.wheel !== 0) {
            wheel(Math.floor(frame / options.turn) % 2 === 0 ? options.wheel : -options.wheel);
          }

          frame += 1;

          if (done(now, start)) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame((now) => {
          last = now;
          requestAnimationFrame(tick);
        });
      });
      pointer('pointerup', centre.x, centre.y);

      return recorded;
    },
    {
      zoomFirst,
      untilLoaded,
      mark: SQUARES_MARK,
      radius: PAN_RADIUS_PX,
      wheel: wheelPx,
      turn: ZOOM_TURN_FRAMES,
      duration: PLAY_MS,
    },
  );

  return summarize(intervals);
}

/**
 * summarize
 *
 * Args:    intervals: the intervals between animation frames, in ms
 * Returns: their count, median, 95th percentile and the frames dropped
 */
function summarize(intervals: number[]): Frames {
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (share: number): number => sorted[Math.floor(share * (sorted.length - 1))] ?? 0;
  const dropped = sorted.filter((interval) => interval > DROPPED_MS).length;

  return {
    count: sorted.length,
    median: at(0.5),
    p95: at(0.95),
    dropped,
    droppedShare: sorted.length === 0 ? 0 : dropped / sorted.length,
  };
}

/**
 * countBytes
 *
 * Args:    page: a page about to open
 * Returns: a function giving the bytes received over the network since, by the page and its
 * worker (whose requests the page's own timeline does not see): bodies as sent, and headers; it
 * stops counting when called
 */
function countBytes(page: Page): () => Promise<number> {
  const sizes: Promise<number>[] = [];
  const onFinished = (request: Request): void => {
    sizes.push(request.sizes().then((size) => size.responseBodySize + size.responseHeadersSize));
  };
  page.context().on('requestfinished', onFinished);

  return async () => {
    page.context().off('requestfinished', onFinished);
    return (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0);
  };
}

/**
 * heapUsed
 *
 * Args:    page
 * Returns: the JavaScript heap it uses, after a garbage collection, in bytes
 */
async function heapUsed(page: Page): Promise<number> {
  const session = await page.context().newCDPSession(page);
  let least = Infinity;

  // What a first collection lets go of is freed by the next: the least of three is what the page holds
  for (let turn = 0; turn < 3; turn += 1) {
    await session.send('HeapProfiler.collectGarbage');
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    least = Math.min(least, usedSize);
    await page.waitForTimeout(200);
  }

  await session.detach();

  return least;
}

/**
 * firstScriptBytes
 *
 * Returns: the gzipped size of the JavaScript the built page loads first: its entry module and
 * the modules it preloads, the worker left out (loaded with the board)
 */
function firstScriptBytes(): number {
  return firstScripts().reduce(
    (sum, source) => sum + gzipSync(readFileSync(WEB_DIST + source)).length,
    0,
  );
}

/**
 * firstScripts
 *
 * Returns: the JavaScript files the built page loads first, from the front's dist: its entry
 * module and the modules it preloads, as `assets/<name>.js`
 */
function firstScripts(): string[] {
  const html = readFileSync(`${WEB_DIST}index.html`, 'utf8');

  return [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((match) => match[1] ?? '');
}

// The baseline, read once per worker
const BASELINE = readBenchFile(BASELINE_FILE);

// The display's refresh rate, measured before the tests: frame intervals follow it, so the
// baseline is compared only at the rate it was measured at
let REFRESH_HZ = 0;

// The frames sampled, and the step the rate is rounded to (59.9 and 60.1 Hz are one rate)
const REFRESH_FRAMES = 60;
const REFRESH_STEP_HZ = 5;

test.beforeAll(async ({ browser }) => {
  const page = await quietPage(browser, await browser.newContext());
  const interval = await page.evaluate(
    (frames) =>
      new Promise<number>((resolve) => {
        const times: number[] = [];
        const tick = (time: number): void => {
          times.push(time);

          if (times.length <= frames) {
            requestAnimationFrame(tick);
            return;
          }

          const gaps = times.slice(1).map((at, index) => at - (times[index] ?? at));
          resolve(gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0);
        };

        requestAnimationFrame(tick);
      }),
    REFRESH_FRAMES,
  );
  await page.context().close();
  REFRESH_HZ = Math.round(1000 / interval / REFRESH_STEP_HZ) * REFRESH_STEP_HZ;

  if (BASELINE !== null && !comparable(BASELINE, REFRESH_HZ)) {
    process.stdout.write(
      `bench: the baseline was measured elsewhere or at ${String(BASELINE.refreshHz)} Hz ` +
        `(now ${String(REFRESH_HZ)} Hz): not compared; \`pnpm bench:baseline\` starts one here\n`,
    );
  }
});

/**
 * Measured
 *
 * Usage:  the figures of a scenario, for the baseline.
 * Fields: key (the scenario's name in the baseline: stable, whatever the counts in its title);
 * metrics
 */
interface Measured {
  key: string;
  metrics: Metrics;
}

/**
 * record
 *
 * Args:    testInfo: the test, for its browser; scenario: what was measured; figures: the
 *          results; measured: the same as numbers, for the baseline
 * Returns: nothing; one row appended to docs/bench/<date>.md (a header first when new), the
 * numbers written to the latest run's file and held, softly, to the baseline's
 */
function record(testInfo: TestInfo, scenario: string, figures: string, measured: Measured): void {
  const merge = testInfo.project.metadata['merge'] === true;

  // Its short plays are no baseline
  if (!merge) {
    recordLatest(measured.key, measured.metrics, REFRESH_HZ);
  }

  if (BASELINE !== null && comparable(BASELINE, REFRESH_HZ)) {
    for (const verdict of compare(BASELINE.figures[measured.key], measured.metrics, merge)) {
      const shown = `${measured.key} ${verdict.name}: ${verdict.value.toFixed(3)}, baseline ${verdict.base.toFixed(3)}`;

      expect
        .soft(verdict.value, `${shown}, worse than ${verdict.limit.toFixed(3)}`)
        .toBeLessThanOrEqual(verdict.limit);

      if (verdict.better) {
        process.stdout.write(`bench: ${shown}: better, \`pnpm bench:baseline\` keeps it\n`);
      }
    }
  }

  appendRow(testInfo, scenario, figures);
}

/**
 * appendRow
 *
 * Args:    testInfo: the test, for its browser; scenario: what was measured; figures: the results
 * Returns: nothing; one row appended to docs/bench/<date>.md (a header first when new), or printed
 *          before a merge
 */
function appendRow(testInfo: TestInfo, scenario: string, figures: string): void {
  // Run at every merge: its figures are read, not kept
  if (testInfo.project.metadata['merge'] === true) {
    process.stdout.write(`bench: ${scenario}: ${figures}\n`);
    return;
  }

  const file = `${BENCH_FOLDER}${new Date().toISOString().slice(0, 10)}.md`;
  mkdirSync(BENCH_FOLDER, { recursive: true });

  if (!existsSync(file)) {
    appendFileSync(
      file,
      [
        '# Whiteboard benchmark',
        '',
        'Written by `pnpm bench` (apps/e2e/bench/board.bench.ts). Viewport 1280 × 800, headed,',
        'this machine.',
        '',
        '| Time | Browser | Scenario | Figures |',
        '| --- | --- | --- | --- |',
        '',
      ].join('\n'),
    );
  }

  const time = new Date().toTimeString().slice(0, 8);
  appendFileSync(file, `| ${time} | ${testInfo.project.name} | ${scenario} | ${figures} |\n`);
}

function describeFrames(frames: Frames): string {
  return [
    `median ${frames.median.toFixed(1)} ms`,
    `p95 ${frames.p95.toFixed(1)} ms`,
    `dropped ${String(frames.dropped)}/${String(frames.count)} (${(frames.droppedShare * 100).toFixed(1)} %)`,
  ].join(', ');
}

/**
 * framesOf
 *
 * Args:    key: the scenario's name in the baseline; frames: what it measured
 * Returns: its figures for the baseline: the median and p95 intervals, the share dropped
 */
function framesOf(key: string, frames: Frames): Measured {
  return {
    key,
    metrics: {
      median: { value: frames.median, kind: 'frame' },
      p95: { value: frames.p95, kind: 'frame' },
      dropped: { value: frames.droppedShare, kind: 'share', frames: frames.count },
    },
  };
}

/**
 * timesOf
 *
 * Args:    key: the scenario's name in the baseline; values: the times of the openings, in ms
 * Returns: its figure for the baseline: their median
 */
function timesOf(key: string, values: number[]): Measured {
  return { key, metrics: { median: { value: median(values), kind: 'time' } } };
}

function expectSmooth(frames: Frames): void {
  expect.soft(frames.median).toBeLessThanOrEqual(MEDIAN_MAX_MS);
  expect.soft(frames.droppedShare).toBeLessThanOrEqual(DROPPED_MAX_SHARE);
}

const megabytes = (bytes: number): string => `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;

test('criterion 11: 10 000 bricks, cold', { tag: MERGE }, async ({ page }, testInfo) => {
  await ensureBoard(BENCH_10K, 10_000);
  await warmUp(page, BENCH_10K);
  const { squares } = await sampleOpenings(page, BENCH_10K);

  record(
    testInfo,
    '11. 10 000, cold: every brick',
    describeTimes(squares),
    timesOf('open-10k-cold', squares),
  );
  expect.soft(median(squares)).toBeLessThanOrEqual(SMALL_SQUARES_MAX_MS);
});

test(
  'criteria 12 to 15, and 9 of brick.md: 1 000 000 bricks',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_1M, 1_000_000);
    await warmUp(page, BENCH_1M);

    // 12, cold then warm
    const { preview, squares, warm } = await sampleOpenings(page, BENCH_1M);
    record(
      testInfo,
      '12. 1 000 000, cold: preview',
      describeTimes(preview),
      timesOf('open-1m-cold-preview', preview),
    );
    record(
      testInfo,
      '12. 1 000 000, cold: every brick',
      describeTimes(squares),
      timesOf('open-1m-cold', squares),
    );
    record(
      testInfo,
      '12. 1 000 000, warm: every brick',
      describeTimes(warm),
      timesOf('open-1m-warm', warm),
    );
    expect.soft(median(preview)).toBeLessThanOrEqual(PREVIEW_MAX_MS);
    expect.soft(median(squares)).toBeLessThanOrEqual(COLD_SQUARES_MAX_MS);
    expect.soft(median(warm)).toBeLessThanOrEqual(WARM_SQUARES_MAX_MS);

    // 13 and 15's bytes: moving from the first frame while the chunks arrive, cold
    const bytesSoFar = countBytes(page);
    await openCold(page, BENCH_1M);
    const loading = await play(page, 0, true);
    await markTime(page, PREVIEW_MARK);
    const bytes = await bytesSoFar();
    record(
      testInfo,
      '13. 1 000 000, moving while loading',
      describeFrames(loading),
      framesOf('1m-moving-while-loading', loading),
    );
    expectSmooth(loading);

    // 14, loaded: the full view, then zoomed ten times
    const fullView = await play(page, 0);
    record(
      testInfo,
      '14. 1 000 000 loaded, full view',
      describeFrames(fullView),
      framesOf('1m-full-view', fullView),
    );
    expectSmooth(fullView);
    const zoomed = await play(page, -ZOOM_TEN_TIMES_PX);
    record(
      testInfo,
      '14. 1 000 000 loaded, about 10 000 on screen',
      describeFrames(zoomed),
      framesOf('1m-zoomed-10k-on-screen', zoomed),
    );
    expectSmooth(zoomed);

    // brick.md 9: around zoom 100 %, the texts drawn (from the zoom reached, back to the full view
    // first)
    await openCold(page, BENCH_1M);
    await markTime(page, SQUARES_MARK);
    const fit = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
    const close = await play(page, Math.round(Math.log(fit) / WHEEL_ZOOM_PER_PIXEL));
    // By the GPU, or by the browser (docs/specs/html-texts.md)
    const gpuTexts = Number(await page.locator('[data-stat="texts"]').getAttribute('data-value'));
    const htmlTexts = Number(
      await page.locator('[data-stat="htmlTexts"]').getAttribute('data-value'),
    );
    const texts = gpuTexts + htmlTexts;
    record(
      testInfo,
      'brick.md 9. 1 000 000 loaded, around zoom 100 %',
      `${describeFrames(close)}, ${String(texts)} texts drawn at the end (${String(htmlTexts)} in HTML)`,
      framesOf('1m-around-100', close),
    );
    expectSmooth(close);
    expect.soft(texts).toBeGreaterThan(0);

    // 15, the memory and the bytes
    const gpu = Number(await page.locator('[data-stat="gpu"]').getAttribute('data-value'));
    const heap = await heapUsed(page);
    record(
      testInfo,
      '15. 1 000 000 loaded: transferred, GPU (bricks, all), JS heap',
      [
        megabytes(bytes),
        megabytes(1_000_000 * INSTANCE_BYTES),
        megabytes(gpu),
        megabytes(heap),
      ].join(', '),
      {
        key: '1m-memory',
        metrics: {
          transferred: { value: bytes, kind: 'bytes' },
          gpu: { value: gpu, kind: 'bytes' },
          heap: { value: heap, kind: 'memory' },
        },
      },
    );
    expect.soft(heap).toBeLessThan(HEAP_MAX_BYTES);
  },
);

test(
  'arrows.md 8: 100 000 arrows among 1 000 000 bricks',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_ARROWS, 1_000_000, BENCH_ARROW_COUNT);
    await warmUp(page, BENCH_ARROWS);
    await markTime(page, ARROWS_MARK);

    // The opening, cold, until every brick and then the arrows are drawn
    const squares: number[] = [];
    const arrows: number[] = [];

    for (let sample = 0; sample < SAMPLES; sample++) {
      await openCold(page, BENCH_ARROWS);
      squares.push(await markTime(page, SQUARES_MARK));
      arrows.push(await markTime(page, ARROWS_MARK));
    }

    const opened = arrows.map((at, i) => Math.max(at, squares[i] ?? 0));
    record(
      testInfo,
      'arrows 8. 1 000 000 and 100 000 arrows, cold: every brick and arrow',
      describeTimes(opened),
      timesOf('arrows-open-cold', opened),
    );
    expect.soft(median(opened)).toBeLessThanOrEqual(COLD_SQUARES_MAX_MS + ARROWS_ADDED_MAX_MS);

    // Panned and zoomed: the full view (arrows hidden), zoomed ten times, around 100 %
    const fullView = await play(page, 0);
    record(
      testInfo,
      'arrows 8. 1 000 000 and 100 000 arrows, full view',
      describeFrames(fullView),
      framesOf('arrows-full-view', fullView),
    );
    expectSmooth(fullView);
    const zoomed = await play(page, -ZOOM_TEN_TIMES_PX);
    record(
      testInfo,
      'arrows 8. 1 000 000 and 100 000 arrows, about 10 000 bricks on screen',
      describeFrames(zoomed),
      framesOf('arrows-zoomed-10k-on-screen', zoomed),
    );
    expectSmooth(zoomed);

    await openCold(page, BENCH_ARROWS);
    await markTime(page, ARROWS_MARK);
    const fit = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
    const close = await play(page, Math.round(Math.log(fit) / WHEEL_ZOOM_PER_PIXEL));
    record(
      testInfo,
      'arrows 8. 1 000 000 and 100 000 arrows, around zoom 100 %',
      describeFrames(close),
      framesOf('arrows-around-100', close),
    );
    expectSmooth(close);

    const heap = await heapUsed(page);
    record(testInfo, 'arrows 8. 1 000 000 and 100 000 arrows: JS heap', megabytes(heap), {
      key: 'arrows-memory',
      metrics: { heap: { value: heap, kind: 'memory' } },
    });
  },
);

test('arrows.md 8: dragging 1 000 selected with their arrows, among 100 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_ARROWS, 1_000_000, BENCH_ARROW_COUNT);
  await page.goto(`${BENCH_ARROWS.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  await markTime(page, ARROWS_MARK);

  // Zoomed ten times on the centre, as selection.md 10
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);

  const measured = await selectionFrames(page);

  try {
    const drag = summarize(measured.drag);
    const anchored = await page.evaluate(
      (keys) => {
        const board = (
          window as unknown as {
            __board: { arrowsAnchoredTo?: (key: string) => readonly string[] };
          }
        ).__board;
        const arrows = new Set<string>();

        for (const key of keys) {
          for (const arrow of board.arrowsAnchoredTo?.(key) ?? []) {
            arrows.add(arrow);
          }
        }

        return arrows.size;
      },
      measured.places.map(({ id }) => `#${String(id)}`),
    );
    record(
      testInfo,
      `arrows 8. 1 000 000 and 100 000 arrows: ${String(measured.selected)} selected, dragged`,
      `${describeFrames(drag)}, ${String(anchored)} arrows rerouted, ${String(measured.dragMissed)} moves not drawn at the next frame`,
      framesOf('arrows-selection-drag', drag),
    );
    expectSmooth(drag);
    expect.soft(anchored).toBeGreaterThan(0);
    expect.soft(measured.dragMissed).toBe(0);
  } finally {
    await putBack(page, BENCH_ARROWS, measured.places);
  }
});

/**
 * openDesktop
 *
 * Args:    on: the stand whose board the app opens
 * Returns: the app's window as Playwright drives it, through WebView2's debugging port, once the
 * page has left the token's address; and a close that ends the app
 * Purpose: the window the user has, measured as the browser is (docs/specs/tauri-rust-sqlite.md)
 */
async function openDesktop(on: Stand): Promise<{ page: Page; close: () => Promise<void> }> {
  const app = spawn(DESKTOP_APP, [], {
    env: {
      ...process.env,
      APPLIED_BOARD: on.database,
      APPLIED_WINDOW: windowPosition(),
      WEBVIEW2_USER_DATA_FOLDER: DESKTOP_PROFILE,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${String(DESKTOP_DEBUG_PORT)}`,
    },
    stdio: 'ignore',
  });
  const close = async (browser?: Browser): Promise<void> => {
    await browser?.close();
    app.kill();
  };
  const until = Date.now() + DESKTOP_START_MS;

  // WebView2 opens its port a moment after the window
  for (;;) {
    try {
      const browser = await chromium.connectOverCDP(
        `http://127.0.0.1:${String(DESKTOP_DEBUG_PORT)}`,
      );
      const page = browser.contexts()[0]?.pages()[0];

      if (page !== undefined) {
        await page.waitForURL((url) => url.pathname === '/');

        return { page, close: () => close(browser) };
      }

      await browser.close();
    } catch (error) {
      if (Date.now() > until) {
        await close();
        throw error;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

// Playwright needs the fixtures' destructuring, even empty: the page measured is the app's
// eslint-disable-next-line no-empty-pattern
test('tauri-rust-sqlite.md: the desktop window, 1 000 000 loaded, full view', async ({}, testInfo) => {
  test.skip(!existsSync(DESKTOP_APP), 'No desktop app: `pnpm desktop:build` first');
  await ensureBoard(BENCH_1M, 1_000_000);
  const desktop = await openDesktop(BENCH_1M);

  try {
    const origin = new URL(desktop.page.url()).origin;
    const on: Stand = { ...BENCH_1M, baseUrl: origin, apiUrl: origin };
    await openCold(desktop.page, on);
    await markTime(desktop.page, SQUARES_MARK);
    const fullView = await play(desktop.page, 0);
    record(
      testInfo,
      'tauri-rust-sqlite.md. the desktop window, 1 000 000 loaded, full view',
      describeFrames(fullView),
      framesOf('desktop-1m-full-view', fullView),
    );
    expectSmooth(fullView);
  } finally {
    await desktop.close();
  }
});

// Playwright needs the fixtures' destructuring, even empty
// eslint-disable-next-line no-empty-pattern
test('criterion 16: the JavaScript loaded first', { tag: MERGE }, ({}, testInfo) => {
  const bytes = firstScriptBytes();

  record(
    testInfo,
    '16. JavaScript loaded first, gzipped',
    `${(bytes / BYTES_PER_KB).toFixed(0)} KB`,
    { key: 'first-js', metrics: { gzipped: { value: bytes, kind: 'bytes' } } },
  );
  expect(bytes).toBeGreaterThan(0);
});

/**
 * Placed
 *
 * Usage:  a brick of the bench's board as the database holds it: its id, its place.
 */
interface Placed {
  id: number;
  x: number;
  y: number;
}

/**
 * Edited
 *
 * Usage:  what editFrames measured: the frames while one brick moved every frame, those while
 * the view moved after LIVE_BATCH bricks changed at once, and the changes not drawn at the frame
 * after them.
 */
interface Edited {
  moving: number[];
  batch: number[];
  missed: number;
  changes: number;
}

// The part of `window.__board` the bench uses (apps/web/src/board/board-editor.ts)
interface Editor {
  apply(
    changes: {
      op: 'update';
      id: number;
      fields: { x?: number; y?: number; groups?: number[]; angle?: number };
    }[],
  ): void;
  groupsOf: (key: string) => readonly number[];
  live: number;
  pending: number;
  drawn: boolean;
  edits: number;
  drawnEdits: number;
}

/**
 * nearestBricks
 *
 * Args:    on: the stand; x, y: a board point; count: how many
 * Returns: the bricks whose top-left corner is nearest that point, nearest first
 */
async function nearestBricks(on: Stand, x: number, y: number, count: number): Promise<Placed[]> {
  return query<Placed>(
    `SELECT id, x, y FROM brick
      ORDER BY (x - ?1) * (x - ?1) + (y - ?2) * (y - ?2) LIMIT ?3`,
    [x, y, count],
    on.database,
  );
}

/**
 * describeBoard
 *
 * Args:    on: the stand
 * Returns: the API's description of its board: the last change saved, the last baked, the
 * preview's revision
 */
async function describeBoard(
  on: Stand,
): Promise<{ seq: number; baked: number; preview: { rev: number } }> {
  const response = await fetch(`${on.apiUrl}/v1/board`);
  return (await response.json()) as { seq: number; baked: number; preview: { rev: number } };
}

/**
 * waitDescribed
 *
 * Args:    on: the stand; holds: what the description must show
 * Returns: once it shows it, the time then (ms since the epoch), read every DESCRIBE_EVERY_MS
 */
async function waitDescribed(
  on: Stand,
  holds: (board: Awaited<ReturnType<typeof describeBoard>>) => boolean,
): Promise<number> {
  for (;;) {
    if (holds(await describeBoard(on))) {
      return Date.now();
    }

    await new Promise((resolve) => setTimeout(resolve, DESCRIBE_EVERY_MS));
  }
}

/**
 * changeBricks
 *
 * Args:    page: a page opened with ?stats; bricks: each brick's new place
 * Returns: once they are applied through `window.__board`
 */
async function changeBricks(page: Page, bricks: Placed[]): Promise<void> {
  await page.evaluate((placed) => {
    const editor = (window as unknown as { __board: Editor }).__board;
    editor.apply(placed.map(({ id, x, y }) => ({ op: 'update', id, fields: { x, y } })));
  }, bricks);
}

/**
 * bakeTimes
 *
 * Args:    page: a page opened with ?stats on the stand; on: the stand; brick: a brick, moved by
 *          100 units within its chunk
 * Returns: the time the chunk's bake took (from the batch's answer, the bake's wait left out),
 * the preview's after it, and the time from the change to the page drawing the chunk baked again
 * in place of the live brick, in ms; each an upper bound, the description read every
 * DESCRIBE_EVERY_MS
 */
async function bakeTimes(
  page: Page,
  on: Stand,
  brick: Placed,
): Promise<{ chunk: number; preview: number; swapped: number }> {
  // Towards the middle of its chunk: one chunk baked
  const inChunk = brick.x - Math.floor(brick.x / CHUNK_SIZE) * CHUNK_SIZE;
  const x = brick.x + (inChunk < CHUNK_SIZE / 2 ? 100 : -100);
  const answered = page.waitForResponse(
    (response) => response.url().endsWith('/changes') && response.ok(),
  );
  const changedAt = Date.now();
  await changeBricks(page, [{ ...brick, x }]);
  const answer = await answered;
  const answeredAt = Date.now();
  const { seq } = (await answer.json()) as { seq: number };

  const bakedAt = await waitDescribed(on, (board) => board.baked >= seq);
  const previewAt = await waitDescribed(on, (board) => board.preview.rev >= seq);
  const swappedAt = await page.evaluate(async () => {
    const editor = (window as unknown as { __board: Editor }).__board;

    for (;;) {
      await new Promise((resolve) => requestAnimationFrame(resolve));

      if (editor.live === 0 && editor.drawn) {
        return Date.now();
      }
    }
  });

  return {
    chunk: bakedAt - answeredAt - BAKE_AFTER_BATCH_MS,
    preview: previewAt - bakedAt,
    swapped: swappedAt - changedAt,
  };
}

/**
 * editFrames
 *
 * Args:    page: a page opened with ?stats, every chunk loaded; moved: the brick moved every
 *          frame; batch: the bricks changed at once
 * Returns: the frames of PLAY_MS while `moved` swings LIVE_SWING units around its place, one
 * change a frame; then of PLAY_MS while the pointer drags the view along a circle, the batch
 * moved 50 units at its first frame; and whether each change was on the GPU at the frame after it
 */
async function editFrames(page: Page, moved: Placed, batch: Placed[]): Promise<Edited> {
  return page.evaluate(
    async (options) => {
      const editor = (window as unknown as { __board: Editor }).__board;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 1,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      let missed = 0;
      let changes = 0;
      // The live layer's edits just after the last change applied, until checked
      let expected: number | undefined;

      // A change's frame is drawn before the next animation frame's callbacks: the renderer asked
      // for it when the change was applied, before this callback asked for its next one. What
      // came after the change (another page's, a chunk swapped back) is not counted
      const check = (): void => {
        if (expected !== undefined && editor.drawnEdits < expected) {
          missed += 1;
        }

        expected = undefined;
      };
      const applied = (): void => {
        changes += 1;
        expected = editor.edits;
      };
      const frames = (each: (frame: number) => void): Promise<number[]> =>
        new Promise((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            let frame = 0;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;
              each(frame);
              frame += 1;

              if (now - first >= options.duration) {
                resolve(recorded);
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          });
        });

      const moving = await frames((frame) => {
        check();
        const angle = frame * 0.05;
        editor.apply([
          {
            op: 'update',
            id: options.moved.id,
            fields: {
              x: options.moved.x + Math.sin(angle) * options.swing,
              y: options.moved.y + Math.cos(angle) * options.swing,
            },
          },
        ]);
        applied();
      });

      pointer('pointerdown', centre.x + options.radius, centre.y);
      const batch = await frames((frame) => {
        check();

        if (frame === 0) {
          editor.apply(
            options.batch.map(({ id, x, y }) => ({
              op: 'update' as const,
              id,
              fields: { x: x + 50, y },
            })),
          );
          applied();
        }

        const angle = frame * 0.05;
        pointer(
          'pointermove',
          centre.x + Math.cos(angle) * options.radius,
          centre.y + Math.sin(angle) * options.radius,
        );
      });
      pointer('pointerup', centre.x, centre.y);

      return { moving, batch, missed, changes };
    },
    { moved, batch, swing: LIVE_SWING, radius: PAN_RADIUS_PX, duration: PLAY_MS },
  );
}

/**
 * putBack
 *
 * Args:    page: the page that changed them; on: the stand; bricks: their places before
 * Returns: once they are back there, saved and baked: the board as the openings measure it
 */
async function putBack(page: Page, on: Stand, bricks: Placed[]): Promise<void> {
  await changeBricks(page, bricks);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __board: Editor }).__board.pending), {
      timeout: 30_000,
    })
    .toBe(0);
  await expect
    .poll(
      async () => {
        const board = await describeBoard(on);
        return board.baked === board.seq;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
}

test('live-layer.md 10 and 11: bricks changed on 1 000 000', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoomed ten times on the centre, about 10 000 bricks on screen: the bricks changed are those
  // nearest the centre, in view
  const center = page.locator('[data-stat="center"]');
  const [x, y] = [
    Number(await center.getAttribute('data-x')),
    Number(await center.getAttribute('data-y')),
  ];
  const [moved, ...batch] = await nearestBricks(BENCH_1M, x, y, 1 + LIVE_BATCH);

  if (!moved) {
    throw new Error('No brick on the board');
  }

  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');

  try {
    // 11 first, the board at rest: every change baked, the preview too (the stand's API catches
    // up at its start with what the last run left), and no bake of the preview for its spacing,
    // so the bake measured waits for none
    await waitDescribed(
      BENCH_1M,
      (board) => board.baked === board.seq && board.preview.rev === board.baked,
    );
    await new Promise((resolve) => setTimeout(resolve, BETWEEN_PREVIEWS_MS));
    const bake = await bakeTimes(page, BENCH_1M, moved);
    record(
      testInfo,
      'live-layer 11. 1 000 000: one chunk baked, the preview, swapped back on the page',
      `${bake.chunk.toFixed(0)} ms, ${bake.preview.toFixed(0)} ms, ${bake.swapped.toFixed(0)} ms`,
      {
        key: 'live-bake',
        // The bakes only: the swap waits for the page's next description, asked every
        // SYNC_EVERY_MS, so it swings between about 1.9 and 3.4 s from run to run; it is held to
        // the spec's SWAPPED_MAX_MS below, not to the baseline
        metrics: {
          chunk: { value: bake.chunk, kind: 'time' },
          preview: { value: bake.preview, kind: 'time' },
        },
      },
    );
    expect.soft(bake.chunk).toBeLessThanOrEqual(CHUNK_BAKE_MAX_MS);
    expect.soft(bake.preview).toBeLessThanOrEqual(PREVIEW_BAKE_MAX_MS);
    expect.soft(bake.swapped).toBeLessThanOrEqual(SWAPPED_MAX_MS);

    // 10
    const edited = await editFrames(page, moved, batch);
    const moving = summarize(edited.moving);
    const changed = summarize(edited.batch);
    record(
      testInfo,
      'live-layer 10. 1 000 000: one brick moved every frame',
      describeFrames(moving),
      framesOf('live-one-moved', moving),
    );
    record(
      testInfo,
      `live-layer 10. 1 000 000: ${String(LIVE_BATCH)} changed at once, the view moved`,
      `${describeFrames(changed)}, ${String(edited.missed)} of ${String(edited.changes)} changes not drawn at the next frame`,
      framesOf('live-batch-changed', changed),
    );
    expectSmooth(moving);
    expectSmooth(changed);
    expect.soft(edited.missed).toBe(0);
  } finally {
    await putBack(page, BENCH_1M, [moved, ...batch]);
  }
});

/**
 * Selected
 *
 * Usage:  what selectionFrames measured: the frames while the pointer swept the board, the
 * bricks it hovered, and the hovers not drawn at the frame after them; the bricks selected; the
 * frames while they were dragged, and the moves not drawn at the frame after them; the bricks'
 * places before.
 */
interface Selected {
  hover: number[];
  hovered: number;
  hoverMissed: number;
  selected: number;
  drag: number[];
  dragMissed: number;
  places: Placed[];
  // With `group`: the time the press on a member took to select the group, and how many it
  // selected (docs/specs/groups.md)
  pressMs: number;
  pressed: number;
}

// The part of `window.__selection` the bench uses (apps/web/src/board/selection.ts)
interface SelectionHook {
  selected: Set<string>;
  hovered: string | undefined;
  // The alignment guides of the gesture under way (docs/specs/snap-guides.md)
  guides: readonly unknown[];
  version: number;
  drawnVersion: number;
  // The rotation handle of the selection (docs/specs/rotation.md)
  turnHandle: (
    scale: number,
  ) => { centre: { x: number; y: number }; handle: { x: number; y: number } } | undefined;
}

/**
 * selectionFrames
 *
 * Args:    page: a page opened with ?stats, every chunk loaded, the view still
 * Returns: the frames of PLAY_MS while the pointer sweeps the screen, a hover a frame; then, the
 * bricks of the screen selected by a rectangle (MAX_SELECTED of them), the frames of PLAY_MS while
 * one of them is dragged along a circle, all moving; whether each hover and each move was drawn
 * at the frame after it. With `group`, the bricks selected are made a group by Ctrl+G and the
 * selection emptied first: the press on one of them selects the group (docs/specs/groups.md)
 */
async function selectionFrames(page: Page, group = false, turn = false): Promise<Selected> {
  return page.evaluate(
    async (options) => {
      const hooks = window as unknown as {
        __board: Editor & {
          fieldsOf: (key: string) => (Placed & { width: number; height: number }) | undefined;
        };
        __selection: SelectionHook;
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      const frames = (each: (frame: number) => void): Promise<number[]> =>
        new Promise((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            let frame = 0;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;
              each(frame);
              frame += 1;

              if (now - first >= options.duration) {
                resolve(recorded);
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          });
        });

      // The hover: a sweep over the screen, a move a frame; its halo drawn at the next frame
      let hoverMissed = 0;
      let hovered = 0;
      let expected: number | undefined;
      const hover = await frames((frame) => {
        if (expected !== undefined && selection.drawnVersion < expected) {
          hoverMissed += 1;
        }

        pointer(
          'pointermove',
          centre.x + Math.cos(frame * 0.031) * rect.width * 0.45,
          centre.y + Math.sin(frame * 0.047) * rect.height * 0.45,
        );
        hovered += selection.hovered === undefined ? 0 : 1;
        expected = selection.version;
      });

      // The view, once the overlay shows it
      await new Promise((resolve) => setTimeout(resolve, 300));
      const stat = (name: string, attribute: string): number =>
        Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
      const view = {
        x: stat('center', 'data-x'),
        y: stat('center', 'data-y'),
        scale: stat('scale', 'data-scale'),
      };
      const toScreen = (x: number, y: number): { x: number; y: number } => ({
        x: centre.x + (x - view.x) * view.scale,
        y: centre.y + (y - view.y) * view.scale,
      });

      // A rectangle from a point of the empty board (no brick hovered there) to the far corner;
      // a point on an arrow's line selects the arrow instead, so the next point is tried until
      // the rectangle has selected bricks
      let keys: string[] = [];

      for (let step = 0; step < 400 && !keys.some((key) => editor.fieldsOf(key)); step++) {
        const from = {
          x: rect.left + 10 + ((step * 37) % 20) * ((rect.width - 20) / 20),
          y: rect.top + 10 + Math.floor(step / 20) * ((rect.height - 20) / 20),
        };
        pointer('pointermove', from.x, from.y);

        if (selection.hovered !== undefined) {
          continue;
        }

        const to = {
          x: from.x < centre.x ? rect.right - 2 : rect.left + 2,
          y: from.y < centre.y ? rect.bottom - 2 : rect.top + 2,
        };
        pointer('pointerdown', from.x, from.y);
        pointer('pointermove', (from.x + to.x) / 2, (from.y + to.y) / 2);
        pointer('pointermove', to.x, to.y);
        pointer('pointerup', to.x, to.y);
        keys = [...selection.selected];
      }

      if (!keys.some((key) => editor.fieldsOf(key))) {
        throw new Error('No rectangle on the screen selected bricks');
      }

      const places = keys.flatMap((key) => {
        const fields = editor.fieldsOf(key);
        return fields ? [{ id: Number(key.slice(1)), x: fields.x, y: fields.y }] : [];
      });

      // A selected brick on top at its centre (nothing hovered there), pressed and dragged
      let start: { x: number; y: number } | undefined;

      for (const key of keys) {
        const fields = editor.fieldsOf(key);

        if (fields) {
          const point = toScreen(fields.x + fields.width / 2, fields.y + fields.height / 2);
          pointer('pointermove', point.x, point.y);

          if (selection.hovered === undefined) {
            start = point;
            break;
          }
        }
      }

      if (!start) {
        throw new Error('No selected brick on top');
      }

      const key = (init: KeyboardEventInit): void => {
        canvas.dispatchEvent(
          new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }),
        );
      };

      if (options.group) {
        // Ctrl+G, its id reserved ahead; then the selection emptied
        key({ key: 'g', code: 'KeyG', ctrlKey: true });

        for (let wait = 0; wait < 100 && editor.groupsOf(keys[0] ?? '').length === 0; wait++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }

        key({ key: 'Escape', code: 'Escape' });
      }

      // With `turn`: the rotation handle pressed, and taken round the selection's centre
      const handle = options.turn ? selection.turnHandle(view.scale) : undefined;

      if (options.turn && !handle) {
        throw new Error('No rotation handle');
      }

      const pressed = handle ? toScreen(handle.handle.x, handle.handle.y) : start;
      const about = handle ? toScreen(handle.centre.x, handle.centre.y) : pressed;
      const reach = Math.hypot(pressed.x - about.x, pressed.y - about.y);
      let dragMissed = 0;
      let moved: number | undefined;
      const pressAt = performance.now();
      pointer('pointerdown', pressed.x, pressed.y);
      const pressMs = performance.now() - pressAt;
      const pressedCount = selection.selected.size;
      const drag = await frames((frame) => {
        if (moved !== undefined && editor.drawnEdits < moved) {
          dragMissed += 1;
        }

        const angle = frame * 0.05;

        if (handle) {
          pointer(
            'pointermove',
            about.x + Math.sin(angle) * reach,
            about.y - Math.cos(angle) * reach,
          );
        } else {
          pointer(
            'pointermove',
            pressed.x + Math.sin(angle) * options.radius,
            pressed.y + (1 - Math.cos(angle)) * options.radius,
          );
        }

        moved = editor.edits;
      });
      pointer('pointerup', pressed.x, pressed.y);

      return {
        hover,
        hovered,
        hoverMissed,
        selected: keys.length,
        drag,
        dragMissed,
        places,
        pressMs,
        pressed: pressedCount,
      };
    },
    { radius: PAN_RADIUS_PX, duration: PLAY_MS, group, turn },
  );
}

test(
  'selection.md 10: hovering and dragging 1 000 selected on 1 000 000',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_1M, 1_000_000);
    await page.goto(`${BENCH_1M.baseUrl}/?stats`);
    await markTime(page, SQUARES_MARK);

    // Zoomed ten times on the centre, about 10 000 bricks on screen
    await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
    await page.keyboard.up('Control');
    // The pointer off the canvas: the sweep is the page's own
    await page.mouse.move(0, 0);

    const measured = await selectionFrames(page);

    try {
      const hover = summarize(measured.hover);
      const drag = summarize(measured.drag);
      record(
        testInfo,
        'selection 10. 1 000 000: the pointer sweeping, a hover a frame',
        `${describeFrames(hover)}, ${String(measured.hovered)} frames over a brick, ${String(measured.hoverMissed)} hovers not drawn at the next frame`,
        framesOf('selection-hover', hover),
      );
      record(
        testInfo,
        `selection 10. 1 000 000: ${String(measured.selected)} selected, dragged`,
        `${describeFrames(drag)}, ${String(measured.dragMissed)} moves not drawn at the next frame`,
        framesOf('selection-drag', drag),
      );
      expectSmooth(hover);
      expectSmooth(drag);
      expect.soft(measured.hovered).toBeGreaterThan(0);
      expect.soft(measured.selected).toBe(LIVE_BATCH);
      expect.soft(measured.hoverMissed).toBe(0);
      expect.soft(measured.dragMissed).toBe(0);
    } finally {
      await putBack(page, BENCH_1M, measured.places);
    }
  },
);

test('groups.md: a group of 1 000 pressed and dragged on 1 000 000', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoomed ten times on the centre, about 10 000 bricks on screen
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);

  const measured = await selectionFrames(page, true);

  try {
    const drag = summarize(measured.drag);
    record(
      testInfo,
      `groups: a group of ${String(measured.pressed)} pressed on a member, then dragged`,
      `press ${measured.pressMs.toFixed(1)} ms, ${describeFrames(drag)}, ${String(measured.dragMissed)} moves not drawn at the next frame`,
      {
        key: 'group-drag',
        metrics: {
          ...framesOf('group-drag', drag).metrics,
          press: { value: measured.pressMs, kind: 'time' },
        },
      },
    );
    expectSmooth(drag);
    expect.soft(measured.pressed).toBe(LIVE_BATCH);
    expect.soft(measured.dragMissed).toBe(0);
  } finally {
    // Out of the group, then back where they were
    await page.evaluate((placed) => {
      const editor = (window as unknown as { __board: Editor }).__board;
      editor.apply(placed.map(({ id }) => ({ op: 'update', id, fields: { groups: [] } })));
    }, measured.places);
    await putBack(page, BENCH_1M, measured.places);
  }
});

test('rotation.md: 1 000 selected turned by the handle on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoomed ten times on the centre, about 10 000 bricks on screen
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);

  const measured = await selectionFrames(page, false, true);

  try {
    const turn = summarize(measured.drag);
    record(
      testInfo,
      `rotation: ${String(measured.selected)} selected turned by the handle`,
      `${describeFrames(turn)}, ${String(measured.dragMissed)} moves not drawn at the next frame`,
      framesOf('rotate', turn),
    );
    expectSmooth(turn);
    expect.soft(measured.dragMissed).toBe(0);
  } finally {
    // Straight again, then back where they were
    await page.evaluate((placed) => {
      const editor = (window as unknown as { __board: Editor }).__board;
      editor.apply(placed.map(({ id }) => ({ op: 'update', id, fields: { angle: 0 } })));
    }, measured.places);
    await putBack(page, BENCH_1M, measured.places);
  }
});

/**
 * Connected
 *
 * Usage:  what connectFrames measured: the frames while the pointer went from brick to brick and
 * onto their handles, the frames with a handle under the pointer, and the changes of the overlay
 * not drawn at the frame after them.
 */
interface Connected {
  frames: number[];
  onHandle: number;
  missed: number;
}

/**
 * connectFrames
 *
 * Args:    page: a page opened with ?stats at 100 %, every chunk near the centre loaded
 * Returns: the frames of PLAY_MS while the pointer sweeps the screen, a move a frame, every other
 * frame onto the right quick-connect handle of the brick it last hovered (its ghost found and
 * drawn); whether each change of the overlay was drawn at the frame after it
 */
async function connectFrames(page: Page): Promise<Connected> {
  return page.evaluate(
    async (options) => {
      const hooks = window as unknown as {
        __board: {
          fieldsOf: (
            key: string,
          ) => { x: number; y: number; width: number; height: number } | undefined;
        };
        __selection: SelectionHook & { connecting: string | undefined; connectSide: number };
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const stat = (name: string, attribute: string): number =>
        Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
      const view = {
        x: stat('center', 'data-x'),
        y: stat('center', 'data-y'),
        scale: stat('scale', 'data-scale'),
      };
      const pointer = (x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: y, bubbles: true }),
        );
      };
      let onHandle = 0;
      let missed = 0;
      let expected: number | undefined;
      const frames: number[] = await new Promise((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          let frame = 0;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (expected !== undefined && selection.drawnVersion < expected) {
              missed += 1;
            }

            const key = selection.connecting;
            const fields = key === undefined ? undefined : editor.fieldsOf(key);

            if (frame % 2 === 1 && fields) {
              // Onto the right handle, 24 CSS px off the right side's middle
              pointer(
                centre.x + (fields.x + fields.width - view.x) * view.scale + options.offset,
                centre.y + (fields.y + fields.height / 2 - view.y) * view.scale,
              );
              onHandle += selection.connectSide >= 0 ? 1 : 0;
            } else {
              pointer(
                centre.x + Math.cos(frame * 0.031) * rect.width * 0.45,
                centre.y + Math.sin(frame * 0.047) * rect.height * 0.45,
              );
            }

            expected = selection.version;
            frame += 1;

            if (now - first >= options.duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });

      return { frames, onHandle, missed };
    },
    { duration: PLAY_MS, offset: 24 },
  );
}

test('quick-connect.md 9: the pointer on bricks and their handles on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // At 100 % on the centre (Ctrl+0), its chunks loaded
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.press('Control+0');
  await page.waitForTimeout(1_000);
  // The pointer off the canvas: the sweep is the page's own
  await page.mouse.move(0, 0);

  const measured = await connectFrames(page);
  const frames = summarize(measured.frames);
  record(
    testInfo,
    'quick-connect 9. 1 000 000 at 100 %: the pointer on bricks and their handles',
    `${describeFrames(frames)}, ${String(measured.onHandle)} frames on a handle, ${String(measured.missed)} changes not drawn at the next frame`,
    framesOf('quick-connect-hover', frames),
  );
  expectSmooth(frames);
  expect.soft(measured.onHandle).toBeGreaterThan(0);
  expect.soft(measured.missed).toBe(0);
});

/**
 * Typed
 *
 * Usage:  what typingFrames measured: the frames while a character was typed every frame, the
 * changes not drawn at the frame after them, the brick's height before and after.
 */
interface Typed {
  frames: number[];
  changes: number;
  missed: number;
  height: number;
  grown: number;
}

// The text typed into the brick, a character a frame; cut back to its first TYPED_KEEP characters
// once TYPED_MOST long, the brick's text holding MAX_TEXT_LENGTH (500) at most
const TYPED = 'Service de paiement en ligne ';
const TYPED_MOST = 480;
const TYPED_KEEP = 400;
// The bricks nearest the centre tried for one to type in, and the tallest kept: the text typed
// must make it grow
const TYPED_CANDIDATES = 40;
const TYPED_MOST_HEIGHT = 100;

/**
 * typingFrames
 *
 * Args:    page: a page opened with ?stats, a brick's text open in its field
 * Returns: the frames of PLAY_MS while a character is typed into the field every frame (an
 * input event, as the browser sends for a key), the brick growing; whether each change was drawn
 * at the frame after it
 */
async function typingFrames(page: Page, key: string): Promise<Typed> {
  return page.evaluate(
    async (options) => {
      const editor = (
        window as unknown as {
          __board: Editor & { fieldsOf: (key: string) => { height: number } | undefined };
        }
      ).__board;
      const field = document.querySelector('textarea');

      if (!field) {
        throw new Error('No text open');
      }

      const height = editor.fieldsOf(options.key)?.height ?? 0;
      let missed = 0;
      let changes = 0;
      let expected: number | undefined;
      let typed = 0;
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));

      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (expected !== undefined && editor.drawnEdits < expected) {
              missed += 1;
            }

            const text =
              field.value.length >= options.most ? field.value.slice(0, options.keep) : field.value;
            field.value = text + options.typed.charAt(typed % options.typed.length);
            typed += 1;
            field.dispatchEvent(new Event('input', { bubbles: true }));
            changes += 1;
            expected = editor.edits;

            if (now - first >= options.duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });

      return { frames, changes, missed, height, grown: editor.fieldsOf(options.key)?.height ?? 0 };
    },
    { key, typed: TYPED, most: TYPED_MOST, keep: TYPED_KEEP, duration: PLAY_MS },
  );
}

test('text-editing.md 8: typing a character a frame on 1 000 000', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoom 100 %, around the screen's centre
  const fit = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, Math.round(Math.log(fit) / WHEEL_ZOOM_PER_PIXEL));
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale')))
    .toBeCloseTo(1, 1);

  // The brick nearest the view's centre that nothing covers and its text can grow, double clicked
  // at its centre. A brick drawn above takes the click, and a large one holds the text typed
  // without growing: the board is random, so the nearest few are tried in turn.
  const stat = async (attribute: string): Promise<number> =>
    Number(
      await page
        .locator(`[data-stat="${attribute === 'data-scale' ? 'scale' : 'center'}"]`)
        .getAttribute(attribute),
    );
  const view = {
    x: await stat('data-x'),
    y: await stat('data-y'),
    scale: await stat('data-scale'),
  };
  const fieldsOf = (
    asked: string,
  ): Promise<{ width: number; height: number; text: string } | undefined> =>
    page.evaluate(
      (asked) =>
        (
          window as unknown as {
            __board: {
              fieldsOf: (
                key: string,
              ) => { width: number; height: number; text: string } | undefined;
            };
          }
        ).__board.fieldsOf(asked),
      asked,
    );
  const hovered = (): Promise<string | undefined> =>
    page.evaluate(
      () => (window as unknown as { __selection?: { hovered?: string } }).__selection?.hovered,
    );
  const box = await page.locator('canvas').boundingBox();
  const centre = {
    x: (box?.x ?? 0) + (box?.width ?? 0) / 2,
    y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
  };
  let picked: { key: string; x: number; y: number; placed: Placed } | undefined;

  for (const near of await nearestBricks(BENCH_1M, view.x, view.y, TYPED_CANDIDATES)) {
    const key = `#${String(near.id)}`;
    const fields = await fieldsOf(key);

    if (!fields || fields.height > TYPED_MOST_HEIGHT) {
      continue;
    }

    const point = {
      x: centre.x + (near.x + fields.width / 2 - view.x) * view.scale,
      y: centre.y + (near.y + fields.height / 2 - view.y) * view.scale,
    };
    await page.mouse.move(point.x, point.y);

    if ((await hovered()) === key) {
      picked = { key, ...point, placed: near };
      break;
    }
  }

  if (!picked) {
    throw new Error('No brick uncovered near the centre');
  }

  const key = picked.key;
  const before = await fieldsOf(key);

  if (!before) {
    throw new Error(`No brick ${key} on the page`);
  }

  await page.mouse.dblclick(picked.x, picked.y);
  await expect(page.locator('textarea')).toBeFocused();

  try {
    const typed = await typingFrames(page, key);
    const frames = summarize(typed.frames);
    record(
      testInfo,
      'text-editing 8. 1 000 000: a character typed every frame, the brick growing',
      `${describeFrames(frames)}, ${String(typed.missed)} of ${String(typed.changes)} changes not drawn at the next frame, height ${String(typed.height)} → ${String(typed.grown)}`,
      framesOf('text-typing', frames),
    );
    expectSmooth(frames);
    expect.soft(typed.missed).toBe(0);
    expect.soft(typed.grown).toBeGreaterThan(typed.height);
  } finally {
    await page.keyboard.press('Escape');
    await page.evaluate(
      (put) => {
        (
          window as unknown as {
            __board: {
              apply: (changes: unknown[]) => void;
            };
          }
        ).__board.apply([
          { op: 'update', id: put.id, fields: { text: put.text, height: put.height } },
        ]);
      },
      { id: picked.placed.id, text: before.text, height: before.height },
    );
    await putBack(page, BENCH_1M, [picked.placed]);
  }
});

// The zoom by the buttons (criterion 13 of docs/specs/interface-shell.md): a press a frame, out
// for ZOOM_BUTTON_TURN frames from 100 % (1.25^-10, some 11 %: the dots fading out at 50 % and
// gone at 25 %), then in as many, and so on
const ZOOM_BUTTON_TURN = 10;

/**
 * zoomButtonFrames
 *
 * Args:    page: a page opened with ?stats at zoom 100 %
 * Returns: the frames of PLAY_MS while − or + is pressed every frame, as a person's click does
 * (the button's own handler: the engine's zoom, the store, the percent shown); the percents shown
 * at the end, and the view's
 */
async function zoomButtonFrames(
  page: Page,
): Promise<{ frames: number[]; shown: string; expected: string }> {
  return page.evaluate(
    async (options) => {
      const button = (name: string): HTMLButtonElement => {
        const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);

        if (!found) {
          throw new Error(`No button ${name}`);
        }

        return found;
      };
      const out = button('Zoom out');
      const into = button('Zoom in');

      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          let frame = 0;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;
            (Math.floor(frame / options.turn) % 2 === 0 ? out : into).click();
            frame += 1;

            if (now - first >= options.duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });

      // The percent shown once React has rendered the last press, and the stats overlay (it
      // refreshes every 250 ms) the view after it
      await new Promise((resolve) => setTimeout(resolve, 600));
      const scale = Number(
        document.querySelector('[data-stat="scale"]')?.getAttribute('data-scale') ?? 0,
      );

      return {
        frames,
        shown: document.querySelector('.zoom-percent')?.textContent ?? '',
        expected: `${String(Math.round(scale * 100))}%`,
      };
    },
    { turn: ZOOM_BUTTON_TURN, duration: PLAY_MS },
  );
}

test('interface-shell.md 13: zooming by the buttons on 1 000 000', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoom 100 % (Shift+0), the board given the keyboard by a click on the tool already active
  await page.getByRole('button', { name: 'Select (V)' }).click();
  await page.keyboard.press('Shift+Digit0');
  await expect
    .poll(async () => Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale')))
    .toBeCloseTo(1, 2);
  await page.mouse.move(0, 0);

  // − and + are in the zoom menu (docs/specs/zoom-menu.md): opened by its pill
  await page.getByRole('button', { name: 'Zoom 100%, menu' }).click();
  await page.mouse.move(0, 0);

  const zoomed = await zoomButtonFrames(page);
  const frames = summarize(zoomed.frames);
  record(
    testInfo,
    'interface-shell 13. 1 000 000: − or + pressed every frame, the dots fading in and out',
    `${describeFrames(frames)}, percent shown ${zoomed.shown} (view ${zoomed.expected})`,
    framesOf('shell-zoom-buttons', frames),
  );
  expectSmooth(frames);
  expect.soft(zoomed.shown).toBe(zoomed.expected);
});

/**
 * Restyled
 *
 * Usage:  what inspectorFrames measured: the frames while a fill was pressed every frame, the
 * presses not drawn at the frame after them, the bricks selected and their fills before.
 */
interface Restyled {
  frames: number[];
  presses: number;
  missed: number;
  fills: { id: number; fill: number; order: number }[];
}

// What a play presses every frame: a fill, undo and redo, or to the front and to the back
type Restyling = 'fill' | 'undo' | 'stack';

/**
 * inspectorFrames
 *
 * Args:    page: a page opened with ?stats, every chunk loaded, the view still
 *          mode: 'fill' alternates two fills; 'undo' presses a fill once, then alternates Ctrl+Z
 *          and Ctrl+Maj+Z (undo-redo.md 9); 'stack' alternates Ctrl+Shift+] and Ctrl+Shift+[
 *          (stacking-order.md)
 * Returns: the bricks of the screen selected by a rectangle (MAX_SELECTED of them), with their
 * fills and orders, then the frames of PLAY_MS while the inspector's swatches are pressed by their
 * own click(), one a frame (or the keys sent to the canvas); whether each press was drawn at the
 * frame after it
 */
async function inspectorFrames(page: Page, mode: Restyling = 'fill'): Promise<Restyled> {
  return page.evaluate(
    async ([duration, mode]) => {
      const undoing = mode === 'undo';
      const hooks = window as unknown as {
        __board: Editor & {
          fieldsOf: (key: string) => { fill: number; order: number } | undefined;
        };
        __selection: SelectionHook;
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };

      // A rectangle from a point of the empty board to the far corner
      let from: { x: number; y: number } | undefined;

      for (let step = 0; step < 400 && !from; step++) {
        const point = {
          x: rect.left + 10 + ((step * 37) % 20) * ((rect.width - 20) / 20),
          y: rect.top + 10 + Math.floor(step / 20) * ((rect.height - 20) / 20),
        };
        pointer('pointermove', point.x, point.y);

        if (selection.hovered === undefined) {
          from = point;
        }
      }

      if (!from) {
        throw new Error('No empty point on the screen');
      }

      const to = {
        x: from.x < centre.x ? rect.right - 2 : rect.left + 2,
        y: from.y < centre.y ? rect.bottom - 2 : rect.top + 2,
      };
      pointer('pointerdown', from.x, from.y);
      pointer('pointermove', (from.x + to.x) / 2, (from.y + to.y) / 2);
      pointer('pointermove', to.x, to.y);
      pointer('pointerup', to.x, to.y);
      pointer('pointerleave', to.x, to.y);
      const fills = [...selection.selected].flatMap((key) => {
        const fields = editor.fieldsOf(key);
        return fields ? [{ id: Number(key.slice(1)), fill: fields.fill, order: fields.order }] : [];
      });

      // The ribbon's Fill panel opened, its swatches shown
      await new Promise((resolve) => setTimeout(resolve, 300));
      document
        .querySelector<HTMLButtonElement>(
          '[aria-label="Inspector"] [aria-haspopup][aria-label^="Fill"]',
        )
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 100));
      const swatches = ['Fill blue', 'Fill green'].map((name) =>
        document.querySelector<HTMLButtonElement>(
          `[aria-label="Inspector"] [aria-label="${name}"]`,
        ),
      );

      if (swatches.some((swatch) => !swatch)) {
        throw new Error('No inspector');
      }

      // To the front (]) or to the back ([), with Shift
      const stackKey = (front: boolean): void => {
        canvas.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: front ? '}' : '{',
            code: front ? 'BracketRight' : 'BracketLeft',
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      };

      const undoKey = (shift: boolean): void => {
        canvas.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: shift ? 'Z' : 'z',
            code: 'KeyZ',
            ctrlKey: true,
            shiftKey: shift,
            bubbles: true,
            cancelable: true,
          }),
        );
      };

      if (undoing) {
        // One step to undo and redo: a fill pressed, drawn
        swatches[0]?.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        canvas.focus();
      }

      let missed = 0;
      let presses = 0;
      let pressed: number | undefined;
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (pressed !== undefined && editor.drawnEdits < pressed) {
              missed += 1;
            }

            if (mode === 'stack') {
              stackKey(presses % 2 === 0);
            } else if (undoing) {
              undoKey(presses % 2 === 1);
            } else {
              swatches[presses % 2]?.click();
            }

            presses += 1;
            pressed = editor.edits;

            if (now - first >= duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });

      return { frames, presses, missed, fills };
    },
    [PLAY_MS, mode] as const,
  );
}

// The inspector's fill, or its undo and redo, every frame on 1 000 selected of 1 000 000
async function restyleBench(page: Page, testInfo: TestInfo, mode: Restyling): Promise<void> {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Zoomed ten times on the centre, about 10 000 bricks on screen
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);

  const measured = await inspectorFrames(page, mode);
  const count = String(measured.fills.length);

  try {
    const frames = summarize(measured.frames);
    record(
      testInfo,
      {
        fill: `inspector 10. 1 000 000: ${count} selected, a fill pressed every frame`,
        undo: `undo-redo 9. 1 000 000: ${count} selected and filled, undone and redone every frame`,
        stack: `stacking-order. 1 000 000: ${count} selected, to the front and to the back every frame`,
      }[mode],
      `${describeFrames(frames)}, ${String(measured.presses)} ${{ fill: 'presses', undo: 'undos and redos', stack: 'commands' }[mode]}, ${String(measured.missed)} not drawn at the next frame`,
      framesOf({ fill: 'inspector-fill', undo: 'undo-redo', stack: 'stacking' }[mode], frames),
    );
    expectSmooth(frames);
    expect.soft(measured.fills.length).toBe(LIVE_BATCH);
    expect.soft(measured.missed).toBe(0);
  } finally {
    // Every brick's fill and order put back, saved and baked
    await page.evaluate((fills) => {
      const editor = (
        window as unknown as {
          __board: { apply: (changes: unknown[]) => void };
        }
      ).__board;
      editor.apply(
        fills.map(({ id, fill, order }) => ({ op: 'update', id, fields: { fill, order } })),
      );
    }, measured.fills);
    await putBack(page, BENCH_1M, []);
  }
}

test('inspector.md 10: a fill pressed every frame on 1 000 selected of 1 000 000', async ({
  page,
}, testInfo) => {
  await restyleBench(page, testInfo, 'fill');
});

test(
  'undo-redo.md 9: undo and redo every frame on 1 000 selected of 1 000 000',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await restyleBench(page, testInfo, 'undo');
  },
);

test('stacking-order.md: to the front and to the back every frame on 1 000 selected of 1 000 000', async ({
  page,
}, testInfo) => {
  await restyleBench(page, testInfo, 'stack');
});

/**
 * htmlDragFrames
 *
 * Args:    page: a page opened with ?stats at zoom 100 %, the view still; keys: the bricks to select
 * Returns: the frames of PLAY_MS while they are selected and one of them on the screen is dragged
 * along a circle, all moving; the moves not drawn at the frame after them; the HTML texts shown
 * at the end (docs/specs/html-texts.md, criterion 8)
 */
async function htmlDragFrames(
  page: Page,
  keys: string[],
): Promise<{
  frames: number[];
  missed: number;
  selected: number;
  htmlTexts: number;
  drawMean: number;
  guided: number;
}> {
  return page.evaluate(
    async (options) => {
      const hooks = window as unknown as {
        __board: Editor & {
          fieldsOf: (key: string) => (Placed & { width: number; height: number }) | undefined;
        };
        __selection: SelectionHook & { selectOnly: (keys: string[]) => void };
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      const stat = (name: string, attribute: string): number =>
        Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
      const view = {
        x: stat('center', 'data-x'),
        y: stat('center', 'data-y'),
        scale: stat('scale', 'data-scale'),
      };
      selection.selectOnly(options.keys);

      // A selected brick on the screen, on top at its centre (nothing hovered there)
      let start: { x: number; y: number } | undefined;

      for (const key of options.keys) {
        const fields = editor.fieldsOf(key);

        if (!fields) {
          continue;
        }

        const point = {
          x: centre.x + (fields.x + fields.width / 2 - view.x) * view.scale,
          y: centre.y + (fields.y + fields.height / 2 - view.y) * view.scale,
        };

        if (
          point.x < rect.left + 60 ||
          point.x > rect.right - 60 ||
          point.y < rect.top + 60 ||
          point.y > rect.bottom - 60
        ) {
          continue;
        }

        pointer('pointermove', point.x, point.y);

        if (selection.hovered === undefined) {
          start = point;
          break;
        }
      }

      if (!start) {
        throw new Error('No selected brick on the screen');
      }

      const pressed = start;
      let missed = 0;
      let guided = 0;
      let moved: number | undefined;
      pointer('pointerdown', pressed.x, pressed.y);
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          let frame = 0;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (moved !== undefined && editor.drawnEdits < moved) {
              missed += 1;
            }

            const angle = frame * 0.05;
            pointer(
              'pointermove',
              pressed.x + Math.sin(angle) * options.radius,
              pressed.y + (1 - Math.cos(angle)) * options.radius,
            );
            moved = editor.edits;
            guided += selection.guides.length > 0 ? 1 : 0;
            frame += 1;

            if (now - first >= options.duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });
      pointer('pointerup', pressed.x, pressed.y);
      await new Promise((resolve) => setTimeout(resolve, 300));

      return {
        frames,
        missed,
        selected: selection.selected.size,
        htmlTexts: stat('htmlTexts', 'data-value'),
        drawMean: stat('draw-ms', 'data-mean'),
        guided,
      };
    },
    { keys, radius: PAN_RADIUS_PX, duration: PLAY_MS },
  );
}

test(
  'html-texts.md 8: the texts in HTML at zoom 100 % on 1 000 000',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_1M, 1_000_000);
    await page.goto(`${BENCH_1M.baseUrl}/?stats`);
    await markTime(page, SQUARES_MARK);
    const stat = async (name: string, attribute = 'data-value'): Promise<number> =>
      Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));

    // Zoom 100 % on the board's centre
    await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(
      0,
      Math.round(Math.log(await stat('scale', 'data-scale')) / WHEEL_ZOOM_PER_PIXEL),
    );
    await page.keyboard.up('Control');
    await page.mouse.move(0, 0);
    await expect
      .soft(page.locator('[data-stat="htmlTexts"]'))
      .toHaveAttribute('data-mode', 'html', { timeout: 5_000 });
    const shown = await stat('htmlTexts');

    // Panned every frame, then panned and zoomed every frame
    const panned = await play(page, 0, false, 0);
    record(
      testInfo,
      `html-texts 8. 1 000 000 at 100 %: panned, ${String(shown)} texts in HTML`,
      describeFrames(panned),
      framesOf('html-panned', panned),
    );
    expectSmooth(panned);
    const zoomed = await play(page, 0);
    record(
      testInfo,
      'html-texts 8. 1 000 000 at 100 %: panned and zoomed',
      describeFrames(zoomed),
      framesOf('html-panned-zoomed', zoomed),
    );
    expectSmooth(zoomed);
    expect.soft(shown).toBeGreaterThan(0);

    // 1 000 selected around the centre, one on the screen dragged
    await page.waitForTimeout(500);
    const near = await nearestBricks(
      BENCH_1M,
      await stat('center', 'data-x'),
      await stat('center', 'data-y'),
      LIVE_BATCH,
    );
    const measured = await htmlDragFrames(
      page,
      near.map((placed) => `#${String(placed.id)}`),
    );

    try {
      const frames = summarize(measured.frames);
      record(
        testInfo,
        `html-texts 8. 1 000 000 at 100 %: ${String(measured.selected)} selected, dragged`,
        `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame, ${String(measured.htmlTexts)} texts in HTML, draw ${measured.drawMean.toFixed(1)} ms a frame`,
        framesOf('html-drag', frames),
      );
      expectSmooth(frames);
      expect.soft(measured.selected).toBe(LIVE_BATCH);
      expect.soft(measured.missed).toBe(0);
      expect.soft(measured.htmlTexts).toBeGreaterThan(0);
    } finally {
      await putBack(page, BENCH_1M, near);
    }
  },
);

/**
 * pasteFrames
 *
 * Args:    page: a page opened with ?stats, every chunk loaded, the view still; keys: the bricks
 *          to copy
 * Returns: the frames of PLAY_MS while they are selected, copied through the browser's copy
 * event, then pasted through its paste event halfway, under the pointer at the screen's centre
 * (docs/specs/copy-paste.md, criterion 8); the bricks copied and pasted, the paste's time in the
 * event, the frame after it, and whether the copies were drawn at that frame
 */
async function pasteFrames(
  page: Page,
  keys: string[],
): Promise<{
  frames: number[];
  copied: number;
  pasted: number;
  pasteMs: number;
  nextFrameMs: number;
  drawnNext: boolean;
}> {
  return page.evaluate(
    async ([duration, keys]) => {
      const hooks = window as unknown as {
        __board: Editor;
        __selection: SelectionHook & { selectOnly: (keys: string[]) => void };
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          bubbles: true,
        }),
      );
      canvas.focus();
      selection.selectOnly(keys);
      const clipboard = (type: string, data: DataTransfer): void => {
        canvas.dispatchEvent(
          new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }),
        );
      };
      const copied = new DataTransfer();
      clipboard('copy', copied);
      const text = copied.getData('text/plain');
      const copiedCount = text ? (JSON.parse(text) as { bricks: unknown[] }).bricks.length : 0;

      let pasteMs = 0;
      let nextFrameMs = 0;
      let drawnNext = false;
      let pastedAt: { edits: number; frame: number } | undefined;
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (pastedAt && recorded.length === pastedAt.frame + 2) {
              nextFrameMs = recorded[recorded.length - 1] ?? 0;
              drawnNext = editor.drawnEdits >= pastedAt.edits;
            }

            if (!pastedAt && now - first >= duration / 2) {
              const data = new DataTransfer();
              data.setData('text/plain', text);
              const start = performance.now();
              clipboard('paste', data);
              pasteMs = performance.now() - start;
              pastedAt = { edits: editor.edits, frame: recorded.length - 1 };
            }

            if (now - first >= duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });

      return {
        frames,
        copied: copiedCount,
        pasted: selection.selected.size,
        pasteMs,
        nextFrameMs,
        drawnNext,
      };
    },
    [PLAY_MS, keys] as const,
  );
}

test('copy-paste.md 8: 1 000 copied and pasted on 1 000 000', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  const stat = async (name: string, attribute: string): Promise<number> =>
    Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));

  // Zoomed ten times on the centre, about 10 000 bricks on screen
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -ZOOM_TEN_TIMES_PX);
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  const near = await nearestBricks(
    BENCH_1M,
    await stat('center', 'data-x'),
    await stat('center', 'data-y'),
    LIVE_BATCH,
  );
  const measured = await pasteFrames(
    page,
    near.map((placed) => `#${String(placed.id)}`),
  );

  try {
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `copy-paste 8. 1 000 000: ${String(measured.copied)} copied, then pasted`,
      `${describeFrames(frames)}, paste ${measured.pasteMs.toFixed(1)} ms in its event, the frame after it ${measured.nextFrameMs.toFixed(1)} ms, ${String(measured.pasted)} copies ${measured.drawnNext ? '' : 'not '}drawn at the next frame`,
      {
        key: 'copy-paste',
        metrics: {
          ...framesOf('copy-paste', frames).metrics,
          paste: { value: measured.pasteMs, kind: 'time' },
        },
      },
    );
    expectSmooth(frames);
    expect.soft(measured.copied).toBe(LIVE_BATCH);
    expect.soft(measured.pasted).toBe(LIVE_BATCH);
    expect.soft(measured.drawnNext).toBe(true);
  } finally {
    // The copies deleted, saved and baked
    await page.evaluate(() => {
      (
        window as unknown as { __selection: { deleteSelected: () => void } }
      ).__selection.deleteSelected();
    });
    await putBack(page, BENCH_1M, []);
  }
});

/**
 * firstUncovered
 *
 * Args:    page: a page opened with ?stats; bricks: candidates, nearest the view's centre first
 * Returns: the first whose centre, on the screen, shows it on top (the pointer hovers it there),
 *          far enough from the canvas's edges for htmlDragFrames to grab it
 * Purpose: a brick to grab or open on a random board, where a larger one drawn later may cover
 *          the nearest; the pointer is left on it
 */
async function firstUncovered(page: Page, bricks: Placed[]): Promise<Placed | undefined> {
  return page.evaluate((candidates) => {
    const hooks = window as unknown as {
      __board: { fieldsOf: (key: string) => { width: number; height: number } | undefined };
      __selection: { hovered?: string };
    };
    const canvas = document.querySelector('canvas');

    if (!canvas) {
      throw new Error('No canvas');
    }

    const rect = canvas.getBoundingClientRect();
    const stat = (name: string, attribute: string): number =>
      Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
    const view = {
      x: stat('center', 'data-x'),
      y: stat('center', 'data-y'),
      scale: stat('scale', 'data-scale'),
    };

    for (const brick of candidates) {
      const key = `#${String(brick.id)}`;
      const fields = hooks.__board.fieldsOf(key);

      if (!fields) {
        continue;
      }

      const x = rect.left + rect.width / 2 + (brick.x + fields.width / 2 - view.x) * view.scale;
      const y = rect.top + rect.height / 2 + (brick.y + fields.height / 2 - view.y) * view.scale;

      if (
        x < rect.left + 150 ||
        x > rect.right - 150 ||
        y < rect.top + 150 ||
        y > rect.bottom - 250
      ) {
        continue;
      }

      canvas.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: y, bubbles: true }),
      );

      if (hooks.__selection.hovered === key) {
        return brick;
      }
    }

    return undefined;
  }, bricks);
}

test('snap-guides.md 7: 1 000 selected dragged at zoom 100 %, snapping, on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  const stat = async (name: string, attribute: string): Promise<number> =>
    Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));

  // Zoom 100 % on the board's centre
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(
    0,
    Math.round(Math.log(await stat('scale', 'data-scale')) / WHEEL_ZOOM_PER_PIXEL),
  );
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);

  // The brick nearest the centre that nothing covers (the drag grabs it), and 999 beyond the 200
  // nearest: the screen's other bricks are the neighbours the drag snaps to
  const near = await nearestBricks(
    BENCH_1M,
    await stat('center', 'data-x'),
    await stat('center', 'data-y'),
    LIVE_BATCH + SNAP_NEIGHBOURS_LEFT,
  );
  const grabbed = await firstUncovered(page, near.slice(0, SNAP_NEIGHBOURS_LEFT));

  if (!grabbed) {
    throw new Error('No brick uncovered near the centre');
  }

  const dragged = [grabbed, ...near.slice(SNAP_NEIGHBOURS_LEFT + 1)];
  const measured = await htmlDragFrames(
    page,
    dragged.map((placed) => `#${String(placed.id)}`),
  );

  try {
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `snap-guides 7. 1 000 000 at 100 %: ${String(measured.selected)} selected, dragged, snapping`,
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame, guides shown on ${String(measured.guided)} of ${String(frames.count)} frames`,
      framesOf('snap-drag', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.selected).toBe(LIVE_BATCH);
    expect.soft(measured.missed).toBe(0);
    expect.soft(measured.guided).toBeGreaterThan(0);
  } finally {
    await putBack(page, BENCH_1M, dragged);
  }
});

// A frame of the frame scenario (docs/specs/frames.md): its side, the scale it is dragged at
// (the whole frame and its title on the screen), the grid its bricks are laid in, and how far its
// place may be looked for around the view's centre
const FRAME_SIDE = 2_000;
const FRAME_SCALE = 0.3;
const FRAME_GRID = { columns: 32, pitch: 50, margin: 20 };
const FRAME_SEARCH = { reach: 200, step: 20 };
// The strip above a frame its title takes (units): left clear of every brick, so a press finds it
const FRAME_TITLE_STRIP = { width: 300, height: 45 };
const FRAME_REF = 'bench-frame';

/**
 * frameDragFrames
 *
 * Args:    page: a page opened with ?stats at FRAME_SCALE, the view still; frame: the frame's
 *          top-left corner, the frame created with that reference and its bricks inside it
 * Returns: the frames of PLAY_MS while the frame is dragged by its title along a circle, its
 * contents carried; the moves not drawn at the frame after them; how many bricks it carried
 */
async function frameDragFrames(
  page: Page,
  frame: { x: number; y: number },
): Promise<{ frames: number[]; missed: number; carried: number }> {
  return page.evaluate(
    async (options) => {
      const hooks = window as unknown as {
        __board: Editor & { fieldsOf: (key: string) => { shape: number } | undefined };
        __selection: SelectionHook & {
          contentsOf: (keys: string[]) => { bricks: string[]; arrows: string[] };
        };
      };
      const editor = hooks.__board;
      const selection = hooks.__selection;
      const canvas = document.querySelector('canvas');

      if (!canvas) {
        throw new Error('No canvas');
      }

      const rect = canvas.getBoundingClientRect();
      const stat = (name: string, attribute: string): number =>
        Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
      const view = {
        x: stat('center', 'data-x'),
        y: stat('center', 'data-y'),
        scale: stat('scale', 'data-scale'),
      };
      const pointer = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            button: 0,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      // The title's line, a little in from the frame's left edge
      const pressed = {
        x: rect.left + rect.width / 2 + (options.frame.x + 20 - view.x) * view.scale,
        y: rect.top + rect.height / 2 + (options.frame.y - 16 - view.y) * view.scale,
      };
      let missed = 0;
      let moved: number | undefined;
      pointer('pointermove', pressed.x, pressed.y);
      pointer('pointerdown', pressed.x, pressed.y);
      // The frame, by its reference or, once saved, by its id
      const keys = [...selection.selected];

      if (keys.length !== 1 || editor.fieldsOf(keys[0] ?? '')?.shape !== 5) {
        pointer('pointerup', pressed.x, pressed.y);
        throw new Error('The press missed the frame’s title');
      }

      const carried = selection.contentsOf(keys).bricks.length;

      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          let step = 0;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (moved !== undefined && editor.drawnEdits < moved) {
              missed += 1;
            }

            const angle = step * 0.05;
            pointer(
              'pointermove',
              pressed.x + Math.sin(angle) * options.radius,
              pressed.y + (1 - Math.cos(angle)) * options.radius,
            );
            moved = editor.edits;
            step += 1;

            if (now - first >= options.duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });
      pointer('pointerup', pressed.x, pressed.y);
      await new Promise((resolve) => setTimeout(resolve, 300));

      return { frames, missed, carried };
    },
    { frame, radius: PAN_RADIUS_PX, duration: PLAY_MS },
  );
}

test('frames.md: a frame with 1 000 bricks dragged by its title on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  // A frame left by a run that failed, deleted first
  const left = await query<{ id: number }>(
    'SELECT id FROM brick WHERE shape = 5',
    [],
    BENCH_1M.database,
  );
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  if (left.length > 0) {
    await page.evaluate((ids) => {
      (window as unknown as { __board: { apply: (changes: unknown[]) => void } }).__board.apply(
        ids.map(({ id }) => ({ op: 'delete', id })),
      );
    }, left);
    await putBack(page, BENCH_1M, []);
  }

  const stat = async (name: string, attribute: string): Promise<number> =>
    Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));

  // Zoomed on the centre to FRAME_SCALE
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(
    0,
    Math.round(Math.log((await stat('scale', 'data-scale')) / FRAME_SCALE) / WHEEL_ZOOM_PER_PIXEL),
  );
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  const centre = { x: await stat('center', 'data-x'), y: await stat('center', 'data-y') };
  const near = await nearestBricks(BENCH_1M, centre.x, centre.y, LIVE_BATCH);

  // The frame's place: centred on the view but for a step, where no brick but the ones moved
  // into it lies over its title's strip
  const [place] = await query<{ x: number; y: number }>(
    `WITH RECURSIVE ds(d) AS (SELECT -?3 UNION ALL SELECT d + ?4 FROM ds WHERE d < ?3),
          near AS (SELECT id FROM brick
                    ORDER BY (x - ?1) * (x - ?1) + (y - ?2) * (y - ?2) LIMIT ?5),
          -- The few bricks a strip may meet, read once: looked for at each spot, they took 3 minutes
          around AS MATERIALIZED (
            SELECT x, y, width, height FROM brick
             WHERE id NOT IN (SELECT id FROM near)
               AND x < ?1 - ?6 / 2 + ?3 + ?7 AND x + width > ?1 - ?6 / 2 - ?3 - 5
               AND y < ?2 - ?6 / 2 + ?3 AND y + height > ?2 - ?6 / 2 - ?3 - ?8),
          spots AS (SELECT ?1 - ?6 / 2 + dx.d AS x, ?2 - ?6 / 2 + dy.d AS y,
                           abs(dx.d) + abs(dy.d) AS far FROM ds dx, ds dy)
     SELECT s.x, s.y FROM spots s
      WHERE NOT EXISTS (
        SELECT 1 FROM around b
         WHERE b.x < s.x + ?7 AND b.x + b.width > s.x - 5
           AND b.y < s.y AND b.y + b.height > s.y - ?8)
      ORDER BY s.far LIMIT 1`,
    [
      centre.x,
      centre.y,
      FRAME_SEARCH.reach,
      FRAME_SEARCH.step,
      LIVE_BATCH,
      FRAME_SIDE,
      FRAME_TITLE_STRIP.width,
      FRAME_TITLE_STRIP.height,
    ],
    BENCH_1M.database,
  );

  if (!place) {
    throw new Error('No place for the frame with its title clear');
  }

  // The 1 000 bricks laid in a grid inside it, then the frame created behind them
  await page.evaluate(
    ({ ids, place, side, grid, ref }) => {
      const editor = (window as unknown as { __board: { apply: (changes: unknown[]) => void } })
        .__board;
      editor.apply(
        ids.map((id, i) => ({
          op: 'update',
          id,
          fields: {
            x: place.x + grid.margin + (i % grid.columns) * grid.pitch,
            y: place.y + grid.margin + Math.floor(i / grid.columns) * grid.pitch,
          },
        })),
      );
      editor.apply([
        {
          op: 'create',
          ref,
          brick: {
            x: place.x,
            y: place.y,
            width: side,
            height: side,
            fill: 0,
            color: 1,
            border: 1,
            dashed: false,
            text: 'Bench frame',
            textSize: 1,
            align: 1,
            shape: 5,
            handSized: false,
          },
        },
      ]);
    },
    { ids: near.map(({ id }) => id), place, side: FRAME_SIDE, grid: FRAME_GRID, ref: FRAME_REF },
  );
  await page.waitForTimeout(500);

  // The other bricks wholly inside it go with it too: their places kept to put them back
  const others = await query<Placed>(
    `SELECT id, x, y FROM brick
      WHERE x >= ?1 AND y >= ?2 AND x + width <= ?1 + ?3 AND y + height <= ?2 + ?3 AND shape <> 5`,
    [place.x, place.y, FRAME_SIDE],
    BENCH_1M.database,
  );
  const nearIds = new Set(near.map(({ id }) => id));
  const moved = [...near, ...others.filter(({ id }) => !nearIds.has(id))];
  const measured = await frameDragFrames(page, place);

  try {
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `frames: 1 000 000, a frame carrying ${String(measured.carried)} bricks dragged by its title`,
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame`,
      framesOf('frame-drag', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.carried).toBeGreaterThanOrEqual(LIVE_BATCH);
    expect.soft(measured.missed).toBe(0);
  } finally {
    // The frame deleted alone (by its id: a delete of the selection would take its contents),
    // the bricks put back where they were
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __board: Editor }).__board.pending))
      .toBe(0);
    const frames = await query<{ id: number }>(
      'SELECT id FROM brick WHERE shape = 5',
      [],
      BENCH_1M.database,
    );
    await page.evaluate((ids) => {
      (window as unknown as { __board: { apply: (changes: unknown[]) => void } }).__board.apply(
        ids.map(({ id }) => ({ op: 'delete', id })),
      );
    }, frames);
    await putBack(page, BENCH_1M, moved);
  }
});

// The layout scenarios (docs/specs/container-layout.md, Bench): LAYOUT_CELLS bricks of the board,
// LAYOUT_CELL each, in a grid frame of LAYOUT_COLUMNS columns at gap 0, its children filling their
// cells. A column holds about 50 rows at most (a brick's 2 047 units, 40 at least each), so the 500
// children the spec asks for are a grid's: the most a layout can hold
const LAYOUT_CELLS = 500;
const LAYOUT_COLUMNS = 12;
const LAYOUT_CELL = { width: 160, height: 40 };
// Grid (3), gap 0, padding 0, columns − 2 at bit 7, children Fill (board.layout.ts)
const LAYOUT_GRID = 3 | ((LAYOUT_COLUMNS - 2) << 7);
const LAYOUT_TEXT = 'Bench layout';

// What a layout scenario makes: count bricks in columns cells, in a frame of that layout
interface LayoutMade {
  count: number;
  columns: number;
  cell: { width: number; height: number };
  layout: number;
  layoutMore: string;
  // The frame keeps the width it is given
  handSized: boolean;
}

const CELLS_GRID: LayoutMade = {
  count: LAYOUT_CELLS,
  columns: LAYOUT_COLUMNS,
  cell: LAYOUT_CELL,
  layout: LAYOUT_GRID,
  layoutMore: '',
  handSized: false,
};

// The wrapping scenario (docs/specs/layouts-without-limits.md, step 4): 1 000 chips in a row that
// wraps, gap 8 and padding 16, the children at the start
const CHIPS_ROW: LayoutMade = {
  count: 1_000,
  columns: 30,
  cell: { width: 90, height: 28 },
  layout: packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_ROW, gap: 1, children: CHILDREN_START }),
  layoutMore: 'wrap:1',
  handSized: true,
};
// The Ctrl+Right presses timed, each undone before the next
const SIBLING_PRESSES = 10;

interface Sized extends Placed {
  width: number;
  height: number;
}

interface LayoutHooks {
  __board: Editor & {
    apply: (changes: unknown[]) => void;
    fieldsOf: (
      key: string,
    ) => { x: number; y: number; width: number; height: number; shape: number } | undefined;
    edits: number;
    drawnEdits: number;
  };
  __selection: SelectionHook & {
    selectOnly: (keys: string[]) => void;
    editing: string | undefined;
  };
}

// The frame made (a grid of cells, else a row of chips): its bricks, taken near the view's centre sized as cells and moved left of the
// board, where nothing lies, the frame created around them (laid out by the page), the view zoomed
// on it; returns the bricks as they were, to put back
async function makeLayoutGrid(page: Page, made = CELLS_GRID): Promise<Sized[]> {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  // A grid left by a run that failed, deleted first
  const left = await query<{ id: number }>(
    'SELECT id FROM brick WHERE shape = 5',
    [],
    BENCH_1M.database,
  );

  if (left.length > 0) {
    await page.evaluate((ids) => {
      (window as unknown as LayoutHooks).__board.apply(ids.map(({ id }) => ({ op: 'delete', id })));
    }, left);
    await putBack(page, BENCH_1M, []);
  }

  const stat = async (name: string, attribute: string): Promise<number> =>
    Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(
    0,
    Math.round(Math.log((await stat('scale', 'data-scale')) / FRAME_SCALE) / WHEEL_ZOOM_PER_PIXEL),
  );
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  const centre = { x: await stat('center', 'data-x'), y: await stat('center', 'data-y') };
  const near = await query<Sized>(
    `SELECT id, x, y, width, height FROM brick
      ORDER BY (x - ?1) * (x - ?1) + (y - ?2) * (y - ?2) LIMIT ?3`,
    [centre.x, centre.y, made.count],
    BENCH_1M.database,
  );
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  const corner = { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };

  await page.evaluate(
    ({ ids, corner, cell, columns, layout, layoutMore, handSized, text }) => {
      const hooks = window as unknown as LayoutHooks;
      hooks.__board.apply(
        ids.map((id, i) => ({
          op: 'update',
          id,
          fields: {
            x: corner.x + (i % columns) * cell.width,
            y: corner.y + Math.floor(i / columns) * cell.height,
            width: cell.width,
            height: cell.height,
            angle: 0,
          },
        })),
      );
      hooks.__board.apply([
        {
          op: 'create',
          ref: 'bench-layout',
          brick: {
            x: corner.x,
            y: corner.y,
            width: columns * cell.width,
            height: Math.ceil(ids.length / columns) * cell.height,
            fill: 0,
            color: 1,
            border: 1,
            dashed: false,
            text,
            textSize: 1,
            align: 1,
            shape: 5,
            handSized,
            layout,
            layoutMore,
          },
        },
      ]);
      hooks.__selection.selectOnly(['bench-layout']);
    },
    {
      ids: near.map(({ id }) => id),
      corner,
      ...made,
      text: LAYOUT_TEXT,
    },
  );
  // The view on the grid
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(800);
  return near;
}

// The grid deleted alone, by its id, and its bricks put back as they were
async function removeLayoutGrid(page: Page, bricks: Sized[]): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
      timeout: 30_000,
    })
    .toBe(0);
  const frames = await query<{ id: number }>(
    'SELECT id FROM brick WHERE shape = 5',
    [],
    BENCH_1M.database,
  );
  await page.evaluate(
    ({ frames, bricks }) => {
      const editor = (window as unknown as LayoutHooks).__board;
      editor.apply(frames.map(({ id }) => ({ op: 'delete', id })));
      editor.apply(
        bricks.map(({ id, x, y, width, height }) => ({
          op: 'update',
          id,
          fields: { x, y, width, height },
        })),
      );
    },
    { frames, bricks },
  );
  await putBack(page, BENCH_1M, []);
}

test('container-layout.md: a cell dragged across a grid of 500 on 1 000 000', async ({
  page,
}, testInfo) => {
  const bricks = await makeLayoutGrid(page);

  try {
    const measured = await page.evaluate(
      async (options) => {
        const hooks = window as unknown as LayoutHooks;
        const editor = hooks.__board;
        const canvas = document.querySelector('canvas');

        if (!canvas) {
          throw new Error('No canvas');
        }

        const rect = canvas.getBoundingClientRect();
        const pointer = (type: string, x: number, y: number): void => {
          canvas.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 1,
              button: 0,
              clientX: x,
              clientY: y,
              bubbles: true,
            }),
          );
        };
        // The grid left unselected: a drag from inside a frame selected moves it whole
        hooks.__selection.selectOnly([]);
        // A cell at the grid's middle, the screen's centre once zoomed on it
        const pressed = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        pointer('pointermove', pressed.x, pressed.y);
        pointer('pointerdown', pressed.x, pressed.y);
        const [key] = [...hooks.__selection.selected];

        if (key === undefined || editor.fieldsOf(key)?.shape === 5) {
          pointer('pointerup', pressed.x, pressed.y);
          throw new Error('The press missed the cells');
        }

        let missed = 0;
        let moved: number | undefined;
        const frames = await new Promise<number[]>((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            let step = 0;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;

              if (moved !== undefined && editor.drawnEdits < moved) {
                missed += 1;
              }

              // Along a circle: the slot opened under it changes cell as it goes
              const angle = step * 0.05;
              pointer(
                'pointermove',
                pressed.x + Math.sin(angle) * options.radius,
                pressed.y + (1 - Math.cos(angle)) * options.radius,
              );
              moved = editor.edits;
              step += 1;

              if (now - first >= options.duration) {
                resolve(recorded);
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          });
        });
        pointer('pointerup', pressed.x, pressed.y);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return { frames, missed };
      },
      { radius: PAN_RADIUS_PX * 2, duration: PLAY_MS },
    );
    const frames = summarize(measured.frames);
    record(
      testInfo,
      'layouts: 1 000 000, a cell dragged across a grid of 500, its slot open under the pointer',
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame`,
      framesOf('layout-drag', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.missed).toBe(0);
  } finally {
    await removeLayoutGrid(page, bricks);
  }
});

test('container-layout.md: Ctrl+Right on the last cell of a grid of 500 on 1 000 000', async ({
  page,
}, testInfo) => {
  const bricks = await makeLayoutGrid(page);
  const times: number[] = [];

  try {
    for (let press = 0; press < SIBLING_PRESSES; press += 1) {
      // The last cell in reading order: the lowest row's rightmost
      await page.evaluate(
        (ids) => {
          const hooks = window as unknown as LayoutHooks;
          const keys = ids.map((id) => `#${String(id)}`);
          const last = keys.reduce((best, key) => {
            const a = hooks.__board.fieldsOf(key);
            const b = hooks.__board.fieldsOf(best);
            return a && b && (a.y > b.y || (a.y === b.y && a.x > b.x)) ? key : best;
          });
          hooks.__selection.selectOnly([last]);
        },
        bricks.map(({ id }) => id),
      );
      const start = Date.now();
      await page.keyboard.press('Control+ArrowRight');
      await page.waitForFunction(
        () => {
          const hooks = window as unknown as LayoutHooks;
          return (
            hooks.__selection.editing !== undefined &&
            hooks.__board.drawnEdits >= hooks.__board.edits
          );
        },
        undefined,
        { polling: 'raf' },
      );
      times.push(Date.now() - start);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(200);
    }

    record(
      testInfo,
      'layouts: 1 000 000, Ctrl+Right on the last cell of a grid of 500, the sibling drawn',
      describeTimes(times),
      timesOf('layout-sibling', times),
    );
  } finally {
    await removeLayoutGrid(page, bricks);
  }
});

test('layouts-without-limits.md: a row of 1 000 chips that wraps resized at every frame on 1 000 000', async ({
  page,
}, testInfo) => {
  const bricks = await makeLayoutGrid(page, CHIPS_ROW);

  try {
    const stat = async (name: string, attribute: string): Promise<number> =>
      Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));
    const view = {
      scale: await stat('scale', 'data-scale'),
      x: await stat('center', 'data-x'),
      y: await stat('center', 'data-y'),
    };
    const measured = await page.evaluate(
      async ({ view, duration }) => {
        const hooks = window as unknown as LayoutHooks;
        const editor = hooks.__board;
        const canvas = document.querySelector('canvas');
        const [key] = [...hooks.__selection.selected];
        const before = key === undefined ? undefined : editor.fieldsOf(key);

        if (!canvas || key === undefined || !before) {
          throw new Error('No canvas, or no frame selected');
        }

        const rect = canvas.getBoundingClientRect();
        const pointer = (type: string, x: number, y: number): void => {
          canvas.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 1,
              button: 0,
              clientX: x,
              clientY: y,
              bubbles: true,
            }),
          );
        };
        // The frame's right side, at its middle
        const pressed = {
          x: rect.left + rect.width / 2 + (before.x + before.width - view.x) * view.scale,
          y: rect.top + rect.height / 2 + (before.y + before.height / 2 - view.y) * view.scale,
        };
        const reach = before.width * view.scale * 0.35;
        pointer('pointermove', pressed.x, pressed.y);
        pointer('pointerdown', pressed.x, pressed.y);
        let missed = 0;
        let narrowest = before.width;
        let moved: number | undefined;
        const frames = await new Promise<number[]>((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            let step = 0;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;

              if (moved !== undefined && editor.drawnEdits < moved) {
                missed += 1;
              }

              // Narrower then as wide again: the lines break elsewhere at every frame
              step += 1;
              pointer(
                'pointermove',
                pressed.x - ((1 - Math.cos(step * 0.02)) / 2) * reach * 2,
                pressed.y,
              );
              moved = editor.edits;
              narrowest = Math.min(narrowest, editor.fieldsOf(key)?.width ?? narrowest);

              if (now - first >= duration) {
                resolve(recorded);
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          });
        });
        pointer('pointerup', pressed.x, pressed.y);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return { frames, missed, narrowed: narrowest / before.width };
      },
      { view, duration: PLAY_MS },
    );
    // The side was the one held: the frame went down to a third of its width
    expect(measured.narrowed).toBeLessThan(0.5);
    const frames = summarize(measured.frames);
    record(
      testInfo,
      'layouts: 1 000 000, a row of 1 000 chips that wraps resized at every frame',
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame`,
      framesOf('layout-wrap', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.missed).toBe(0);
  } finally {
    await removeLayoutGrid(page, bricks);
  }
});

// The tree scenario (docs/specs/auto-layout.md, Performance): a Tree frame left of the board
// holding a root and TREE_BRANCHES branches of TREE_DEPTH bricks each, TREE_BOX square (a box's
// least), an arrow from each brick to the next. A frame is 2 047 units at most and the gap 16 at
// least, so a tree of 300 fits only this lean: 30 leaves side by side, 11 levels deep
const TREE_BRANCHES = 30;
const TREE_DEPTH = 10;
const TREE_BOX = 40;
const TREE_TEXT = 'Bench tree';
// The Ctrl+Down presses timed, each undone before the next
const TREE_PRESSES = 10;

// The bench's tree deleted, its changes all saved first: the arrows from or to its bricks, then
// the bricks and the frames
async function removeTree(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
      timeout: 30_000,
    })
    .toBe(0);
  const bricks = await query<{ id: number }>(
    'SELECT id FROM brick WHERE text = ?1 OR shape = 5',
    [TREE_TEXT],
    BENCH_1M.database,
  );
  const arrows = await query<{ id: number }>(
    `SELECT id FROM arrow WHERE start_brick IN (SELECT value FROM json_each(?1))
      OR end_brick IN (SELECT value FROM json_each(?1))`,
    [bricks.map(({ id }) => id)],
    BENCH_1M.database,
  );

  if (bricks.length === 0) {
    return;
  }

  await page.evaluate(
    ({ arrows, bricks }) => {
      const editor = (window as unknown as LayoutHooks).__board;
      editor.apply(arrows.map(({ id }) => ({ op: 'delete', kind: 'arrow', id })));
      editor.apply(bricks.map(({ id }) => ({ op: 'delete', id })));
    },
    { arrows, bricks },
  );
  await putBack(page, BENCH_1M, []);
}

test('auto-layout.md: Ctrl+Down on a leaf of a Tree of 300 on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  // A tree left by a run that failed, deleted first
  await removeTree(page);
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  const corner = { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };
  const times: number[] = [];

  await page.evaluate(
    ({ corner, branches, depth, box, text, layout }) => {
      const hooks = window as unknown as LayoutHooks;
      const brick = (ref: string, x: number, y: number) => ({
        op: 'create',
        ref,
        brick: {
          x,
          y,
          width: box,
          height: box,
          fill: 2,
          color: 0,
          border: 1,
          dashed: false,
          text,
          textSize: 1,
          align: 1,
          shape: 0,
          handSized: false,
        },
      });
      const link = (i: number, from: string, to: string) => ({
        op: 'create',
        kind: 'arrow',
        ref: `a:bench-t${String(i)}`,
        arrow: {
          start: { brick: from, side: 2, at: 0.5, x: 0, y: 0 },
          end: { brick: to, side: 0, at: 0.5, x: 0, y: 0 },
          width: 1,
          dashed: false,
          startHead: 0,
          endHead: 1,
          route: 0,
          bends: [],
        },
      });
      // The bricks scattered on a grid, the tree's order only in its links
      const changes: unknown[] = [brick('bench-root', corner.x, corner.y)];
      let links = 0;

      for (let b = 0; b < branches; b += 1) {
        for (let d = 0; d < depth; d += 1) {
          const ref = `bench-t${String(b)}-${String(d)}`;
          changes.push(
            brick(ref, corner.x + ((b * 7 + d * 13) % 30) * 64, corner.y + 64 * (d + 1)),
          );
          changes.push(
            link(
              (links += 1),
              d === 0 ? 'bench-root' : `bench-t${String(b)}-${String(d - 1)}`,
              ref,
            ),
          );
        }
      }

      changes.push({
        op: 'create',
        ref: 'bench-tree',
        brick: {
          x: corner.x - 16,
          y: corner.y - 16,
          width: 2_000,
          height: 800,
          fill: 0,
          color: 1,
          border: 1,
          dashed: false,
          text: '',
          textSize: 1,
          align: 1,
          shape: 5,
          handSized: false,
        },
      });
      hooks.__board.apply(changes);
      hooks.__board.apply([{ op: 'update', id: 'bench-tree', fields: { layout } }]);
      hooks.__selection.selectOnly(['bench-tree']);
    },
    {
      corner,
      branches: TREE_BRANCHES,
      depth: TREE_DEPTH,
      box: TREE_BOX,
      text: TREE_TEXT,
      layout: packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_TREE, gap: 0, padding: 0 }),
    },
  );
  // The view on the tree, then nothing selected
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
      timeout: 30_000,
    })
    .toBe(0);

  try {
    // The leaves, saved: the bricks of the tree no arrow leaves
    const leaves = await query<{ id: number }>(
      `SELECT id FROM brick WHERE text = ?1
        AND id NOT IN (SELECT start_brick FROM arrow WHERE start_brick IS NOT NULL) ORDER BY id`,
      [TREE_TEXT],
      BENCH_1M.database,
    );
    expect(leaves).toHaveLength(TREE_BRANCHES);

    for (let press = 0; press < TREE_PRESSES; press += 1) {
      // A different leaf each time
      await page.evaluate(
        (id) => {
          const hooks = window as unknown as LayoutHooks & {
            __board: { keysOf: (key: string) => string[] };
          };
          // The page's key for it: its reference while it is live, keyOf(id) once baked
          const keys = hooks.__board.keysOf(`#${String(id)}`);
          hooks.__selection.selectOnly([
            keys.find((key) => !key.startsWith('#')) ?? `#${String(id)}`,
          ]);
        },
        leaves[press * 3]?.id ?? 0,
      );
      const start = Date.now();
      await page.keyboard.press('Control+ArrowDown');
      await page.waitForFunction(
        () => {
          const hooks = window as unknown as LayoutHooks;
          return (
            hooks.__selection.editing !== undefined &&
            hooks.__board.drawnEdits >= hooks.__board.edits
          );
        },
        undefined,
        { polling: 'raf', timeout: 10_000 },
      );
      times.push(Date.now() - start);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
    }

    record(
      testInfo,
      'auto layout: 1 000 000, Ctrl+Down on a leaf of a Tree of 300, the child drawn',
      describeTimes(times),
      timesOf('graph-child', times),
    );
  } finally {
    await removeTree(page);
  }
});

// The board of the strokes' stand opened at zoom 100 %, on its centre, every chunk in view loaded
async function strokesAtFullSize(page: Page): Promise<void> {
  await ensureBoard(BENCH_STROKES, 1_000_000, 0, BENCH_STROKE_COUNT);
  await page.goto(`${BENCH_STROKES.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  const scale = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
  await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, Math.round(Math.log(scale) / WHEEL_ZOOM_PER_PIXEL));
  await page.keyboard.up('Control');
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => {
      const stats = await readStats(page);
      return stats.chunks > 0 && stats.loadedChunks === stats.chunks;
    })
    .toBe(true);
  await page.waitForTimeout(500);
}

// The ids of the bricks after the board's last, as made by a scenario
async function madeAfter(on: Stand, last: number): Promise<{ id: number }[]> {
  return query<{ id: number }>('SELECT id FROM brick WHERE id > ?1', [last], on.database);
}

/**
 * pencilFrames
 *
 * Args:    page: the board at the Pencil, zoom 100 %
 * Returns: the intervals between frames while a line of DRAWN_POINTS points is drawn, a move a
 * frame along a spiral, and the moves not drawn at the next frame
 */
async function pencilFrames(page: Page): Promise<{ frames: number[]; missed: number }> {
  return page.evaluate(async (points) => {
    const pencil = (window as unknown as { __pencil: { version: number; drawn: number } }).__pencil;
    const canvas = document.querySelector('canvas');

    if (!canvas) {
      throw new Error('No canvas');
    }

    const rect = canvas.getBoundingClientRect();
    const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const at = (i: number): { x: number; y: number } => {
      const turn = i * 0.06;
      const radius = 20 + i * 0.4;
      return { x: centre.x + Math.cos(turn) * radius, y: centre.y + Math.sin(turn) * radius };
    };
    const pointer = (type: string, i: number): void => {
      const { x, y } = at(i);
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: x,
          clientY: y,
          bubbles: true,
        }),
      );
    };
    let missed = 0;
    let moved: number | undefined;
    pointer('pointermove', 0);
    pointer('pointerdown', 0);

    const frames = await new Promise<number[]>((resolve) => {
      const recorded: number[] = [];
      requestAnimationFrame((first) => {
        let last = first;
        let step = 1;
        const tick = (now: number): void => {
          recorded.push(now - last);
          last = now;

          if (moved !== undefined && pencil.drawn < moved) {
            missed += 1;
          }

          pointer('pointermove', step);
          moved = pencil.version;
          step += 1;

          if (step >= points) {
            resolve(recorded);
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });
    });
    pointer('pointerup', points - 1);

    return { frames, missed };
  }, DRAWN_POINTS);
}

// The sequence scenario (docs/specs/free-anchors.md, Performance): SEQUENCE_LIFELINES participants
// in a row left of the board, a dashed lifeline carried below each, SEQUENCE_MESSAGES messages
// between neighbouring lifelines, each end on its lifeline; the middle participant dragged, its
// lifeline and the messages on it following at each frame
const SEQUENCE_LIFELINES = 10;
const SEQUENCE_MESSAGES = 200;
const SEQUENCE_TEXT = 'Bench participant';
const SEQUENCE_GAP = 280;
const SEQUENCE_STEP = 10;

test('free-anchors.md: a participant dragged across 10 lifelines and 200 messages on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  const [highest] = await query<{ id: number | null }>(
    'SELECT max(id) AS id FROM arrow',
    [],
    BENCH_1M.database,
  );
  const firstArrow = (highest?.id ?? 0) + 1;
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  // As far left of the board as the other scenarios go: further, the preview's atlas outgrows its
  // limit
  const corner = { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };
  const length = 100 + SEQUENCE_MESSAGES * SEQUENCE_STEP;

  await page.evaluate(
    ({ corner, count, messages, gap, step, length, text }) => {
      const hooks = window as unknown as LayoutHooks;
      const free = (x: number, y: number, carried = false) => ({
        brick: null,
        side: 0,
        at: 0,
        x,
        y,
        ...(carried ? { carried } : {}),
      });
      const line = (start: unknown, end: unknown, dashed: boolean, endHead: number) => ({
        start,
        end,
        width: 1,
        dashed,
        startHead: 0,
        endHead,
        route: 1,
        bends: [],
      });
      const changes: unknown[] = [];

      for (let i = 0; i < count; i += 1) {
        changes.push({
          op: 'create',
          ref: `bench-p${String(i)}`,
          brick: {
            x: corner.x + i * gap,
            y: corner.y,
            width: 160,
            height: 60,
            fill: 2,
            color: 0,
            border: 1,
            dashed: false,
            text: `${text} ${String(i)}`,
            textSize: 1,
            align: 1,
            shape: 0,
            handSized: false,
          },
        });
        changes.push({
          op: 'create',
          kind: 'arrow',
          ref: `a:bench-l${String(i)}`,
          arrow: line(
            { brick: `bench-p${String(i)}`, side: 2, at: 0.5, x: 0, y: 0 },
            free(0, length, true),
            true,
            0,
          ),
        });
      }

      for (let k = 0; k < messages; k += 1) {
        const from = k % (count - 1);
        const down = 40 + k * step;
        const on = (i: number) => ({
          brick: null,
          side: 0,
          at: down / length,
          x: corner.x + i * gap + 80,
          y: corner.y + 60 + down,
          arrow: `a:bench-l${String(i)}`,
        });
        changes.push({
          op: 'create',
          kind: 'arrow',
          ref: `a:bench-m${String(k)}`,
          arrow: line(on(from), on(from + 1), k % 2 === 1, 1),
        });
      }

      hooks.__board.apply(changes);
      hooks.__selection.selectOnly([
        ...Array.from({ length: count }, (_, i) => `bench-p${String(i)}`),
        ...Array.from({ length: count }, (_, i) => `a:bench-l${String(i)}`),
      ]);
    },
    {
      corner,
      count: SEQUENCE_LIFELINES,
      messages: SEQUENCE_MESSAGES,
      gap: SEQUENCE_GAP,
      step: SEQUENCE_STEP,
      length,
      text: SEQUENCE_TEXT,
    },
  );
  // The view on the sequence, then nothing selected
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
      timeout: 30_000,
    })
    .toBe(0);

  try {
    const stat = async (name: string, attribute: string): Promise<number> =>
      Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));
    const view = {
      x: await stat('center', 'data-x'),
      y: await stat('center', 'data-y'),
      scale: await stat('scale', 'data-scale'),
    };
    const middle = Math.floor(SEQUENCE_LIFELINES / 2);
    const measured = await page.evaluate(
      async (options) => {
        const hooks = window as unknown as LayoutHooks;
        const editor = hooks.__board;
        const canvas = document.querySelector('canvas');

        if (!canvas) {
          throw new Error('No canvas');
        }

        const rect = canvas.getBoundingClientRect();
        const pointer = (type: string, x: number, y: number): void => {
          canvas.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 1,
              button: 0,
              clientX: x,
              clientY: y,
              bubbles: true,
            }),
          );
        };
        // The middle participant's centre on the screen
        const pressed = {
          x: rect.left + rect.width / 2 + (options.at.x - options.view.x) * options.view.scale,
          y: rect.top + rect.height / 2 + (options.at.y - options.view.y) * options.view.scale,
        };
        pointer('pointermove', pressed.x, pressed.y);
        pointer('pointerdown', pressed.x, pressed.y);
        const [key] = [...hooks.__selection.selected];

        if (key === undefined || !editor.fieldsOf(key)) {
          pointer('pointerup', pressed.x, pressed.y);
          throw new Error('The press missed the participant');
        }

        let missed = 0;
        let moved: number | undefined;
        const frames = await new Promise<number[]>((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            let step = 0;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;

              if (moved !== undefined && editor.drawnEdits < moved) {
                missed += 1;
              }

              const angle = step * 0.05;
              pointer(
                'pointermove',
                pressed.x + Math.sin(angle) * options.radius,
                pressed.y + (1 - Math.cos(angle)) * options.radius,
              );
              moved = editor.edits;
              step += 1;

              if (now - first >= options.duration) {
                resolve(recorded);
              } else {
                requestAnimationFrame(tick);
              }
            };
            requestAnimationFrame(tick);
          });
        });
        pointer('pointerup', pressed.x, pressed.y);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return { frames, missed };
      },
      {
        radius: PAN_RADIUS_PX,
        duration: PLAY_MS,
        view,
        at: { x: corner.x + middle * SEQUENCE_GAP + 80, y: corner.y + 30 },
      },
    );
    const frames = summarize(measured.frames);
    record(
      testInfo,
      'free anchors: 1 000 000, a participant dragged across 10 lifelines and 200 messages',
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame`,
      framesOf('sequence-drag', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.missed).toBe(0);
  } finally {
    // The arrows made deleted, messages first, then the participants
    await expect
      .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
        timeout: 30_000,
      })
      .toBe(0);
    const made = await query<{ id: number }>(
      'SELECT id FROM arrow WHERE id >= ?1 ORDER BY id DESC',
      [firstArrow],
      BENCH_1M.database,
    );
    const participants = await query<{ id: number }>(
      "SELECT id FROM brick WHERE text LIKE 'Bench participant%'",
      [],
      BENCH_1M.database,
    );
    await page.evaluate(
      ({ arrows, bricks }) => {
        const editor = (window as unknown as LayoutHooks).__board;
        editor.apply(arrows.map(({ id }) => ({ op: 'delete', kind: 'arrow', id })));
        editor.apply(bricks.map(({ id }) => ({ op: 'delete', id })));
      },
      { arrows: made, bricks: participants },
    );
    await putBack(page, BENCH_1M, []);
  }
});

// The clipping scenario (docs/specs/layouts-without-limits.md, step 3): CLIP_FRAMES rounded frames
// that clip, left of the board, CLIP_COLUMNS a row, each holding CLIP_BRICKS bricks a side, those
// round its edge running past it: 10 000 clipped bricks, all on screen once fitted
const CLIP_FRAMES = 100;
const CLIP_COLUMNS = 10;
const CLIP_BRICKS = 10;
const CLIP_STEP = 27;
const CLIP_SIDE = CLIP_BRICKS * CLIP_STEP - 14;
const CLIP_TEXT = 'Bench clip';

// Every brick of a run of the scenario deleted, what the frames hold first
async function removeClipped(page: Page): Promise<void> {
  const made = await query<{ id: number }>(
    `SELECT id FROM brick WHERE parent IN (SELECT id FROM brick WHERE text = ?1)
      UNION ALL SELECT id FROM brick WHERE text = ?1`,
    [CLIP_TEXT],
    BENCH_1M.database,
  );

  if (made.length > 0) {
    await page.evaluate((ids) => {
      (window as unknown as LayoutHooks).__board.apply(ids.map(({ id }) => ({ op: 'delete', id })));
    }, made);
    await putBack(page, BENCH_1M, []);
  }
}

test('layouts-without-limits.md: panning and zooming over 10 000 clipped bricks on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  await removeClipped(page);
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  // As far left of the board as the other scenarios go
  const corner = { x: Math.round((bounds?.x ?? 0) - 3_000), y: Math.round(bounds?.y ?? 0) };
  const saved = async (): Promise<void> => {
    await expect
      .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
        timeout: 60_000,
      })
      .toBe(0);
  };

  try {
    const look = {
      color: 0,
      border: 1,
      dashed: false,
      textSize: 1,
      align: 1,
      handSized: false,
    };
    await page.evaluate(
      ({ corner, count, columns, side, text, look }) => {
        (window as unknown as LayoutHooks).__board.apply(
          Array.from({ length: count }, (_, i) => ({
            op: 'create',
            ref: `bench-clip${String(i)}`,
            brick: {
              ...look,
              x: corner.x + (i % columns) * (side + 24),
              y: corner.y + Math.floor(i / columns) * (side + 24),
              width: side,
              height: side,
              fill: 0,
              text,
              shape: 5,
              clip: true,
            },
          })),
        );
      },
      { corner, count: CLIP_FRAMES, columns: CLIP_COLUMNS, side: CLIP_SIDE, text: CLIP_TEXT, look },
    );
    await saved();
    const frames = await query<{ id: number; x: number; y: number }>(
      'SELECT id, x, y FROM brick WHERE text = ?1',
      [CLIP_TEXT],
      BENCH_1M.database,
    );
    expect(frames).toHaveLength(CLIP_FRAMES);
    await page.evaluate(
      ({ frames, bricks, step, look }) => {
        (window as unknown as LayoutHooks).__board.apply(
          frames.flatMap(({ id, x, y }) =>
            Array.from({ length: bricks * bricks }, (_, i) => ({
              op: 'create',
              ref: `bench-clip${String(id)}-${String(i)}`,
              brick: {
                ...look,
                x: x - 7 + (i % bricks) * step,
                y: y - 7 + Math.floor(i / bricks) * step,
                width: step - 2,
                height: step - 2,
                fill: 1 + (i % 7),
                text: '',
                shape: 0,
                parent: id,
              },
            })),
          ),
        );
      },
      { frames, bricks: CLIP_BRICKS, step: CLIP_STEP, look },
    );
    await saved();
    await putBack(page, BENCH_1M, []);

    // Opened again, as baked, the view on the frames
    await page.goto(`${BENCH_1M.baseUrl}/?stats`);
    await markTime(page, SQUARES_MARK);
    await page.evaluate(
      (keys) => {
        (window as unknown as LayoutHooks).__selection.selectOnly(keys);
      },
      frames.map(({ id }) => `#${String(id)}`),
    );
    await page.keyboard.press('Shift+2');
    await page.waitForTimeout(1_500);
    await page.keyboard.press('Escape');
    const moved = await play(page, 0, false, 0);
    const drawn = Number(await page.locator('[data-stat="drawn"]').getAttribute('data-value'));
    record(
      testInfo,
      'clipping: panning, 10 000 clipped bricks on screen among 1 000 000',
      `${describeFrames(moved)}, ${String(drawn)} bricks drawn`,
      framesOf('clip-pan', moved),
    );
    expectSmooth(moved);
    expect.soft(drawn).toBeGreaterThanOrEqual(CLIP_FRAMES * CLIP_BRICKS * CLIP_BRICKS);
    const zoomed = await play(page, 0);
    record(
      testInfo,
      'clipping: zooming out and in over them',
      describeFrames(zoomed),
      framesOf('clip-zoom', zoomed),
    );
    expectSmooth(zoomed);
  } finally {
    await saved();
    await removeClipped(page);
  }
});

test('pencil.md: a stroke of 600 points drawn on 1 000 000 bricks and 100 000 strokes', async ({
  page,
}, testInfo) => {
  await strokesAtFullSize(page);
  const [last] = await query<{ id: number }>(
    'SELECT max(id) AS id FROM brick',
    [],
    BENCH_STROKES.database,
  );
  await page.keyboard.press('p');
  const measured = await pencilFrames(page);

  try {
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `pencil: ${String(DRAWN_POINTS)} points drawn among 1 000 000 bricks and 100 000 strokes`,
      `${describeFrames(frames)}, ${String(measured.missed)} moves not drawn at the next frame`,
      framesOf('pencil-draw', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.missed).toBe(0);
    await expect.poll(async () => (await madeAfter(BENCH_STROKES, last?.id ?? 0)).length).toBe(1);
  } finally {
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __board: Editor }).__board.pending))
      .toBe(0);
    const made = await madeAfter(BENCH_STROKES, last?.id ?? 0);
    await page.evaluate((ids) => {
      (window as unknown as { __board: { apply: (changes: unknown[]) => void } }).__board.apply(
        ids.map(({ id }) => ({ op: 'delete', id })),
      );
    }, made);
    await putBack(page, BENCH_STROKES, []);
  }
});

test('pencil.md: panning over 100 000 strokes at zoom 100 %', async ({ page }, testInfo) => {
  await strokesAtFullSize(page);
  const frames = await play(page, 0, false, 0);
  record(
    testInfo,
    'pencil: panning at zoom 100 % among 1 000 000 bricks and 100 000 strokes',
    describeFrames(frames),
    framesOf('strokes-pan', frames),
  );
  expectSmooth(frames);
});

test('images.md: panning and zooming over 10 000 pictures among 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_IMAGES, 1_000_000, 0, 0, BENCH_IMAGE_COUNT);
  await warmUp(page, BENCH_IMAGES);

  // About 3 000 bricks on screen, some thirty of them pictures about 24 pixels wide, drawn with
  // their textures: a pan, then the zoom out and in played over it
  // The view opens fitted to the board, smaller since the notebook's shell took the window's
  // sides: zoomed in by as much more, the pictures as wide as they were measured at
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'images: panning, about 3 000 on screen of which 1 % pictures',
    describeFrames(panned),
    framesOf('images-pan', panned),
  );
  expectSmooth(panned);
  // Counted after the pan, at its zoom: the zoom's play ends farther out, where pictures are
  // too small for their textures
  const shown = page.locator('[data-stat="images"]');
  const textured = Number(await shown.getAttribute('data-textured'));
  const zoomed = await play(page, 0);
  const textures = Number(await shown.getAttribute('data-value'));
  record(
    testInfo,
    'images: zooming out and in over them; textures held, pictures drawn with theirs',
    `${describeFrames(zoomed)}, ${megabytes(textures)}, ${String(textured)} textured`,
    {
      ...framesOf('images-zoom', zoomed),
      metrics: {
        ...framesOf('images-zoom', zoomed).metrics,
        textures: { value: textures, kind: 'bytes' },
      },
    },
  );
  expectSmooth(zoomed);
  expect.soft(textures).toBeLessThanOrEqual(TEXTURE_BUDGET_BYTES);
  expect.soft(textured).toBeGreaterThan(0);
});

test('icon-library.md: panning and zooming over 10 000 icons among 1 000 000; the search', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_ICONS, 1_000_000, 0, 0, 0, BENCH_ICON_COUNT);
  await warmUp(page, BENCH_ICONS);

  // The pan, then the zoom out and in, as over the pictures: about thirty icons on screen
  // The view opens fitted to the board, smaller since the notebook's shell took the window's
  // sides: zoomed in by as much more, the pictures as wide as they were measured at
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  const shown = page.locator('[data-stat="icons"]');
  const drawn = Number(await shown.getAttribute('data-value'));
  record(
    testInfo,
    'icons: panning, about 3 000 on screen of which 1 % icons',
    `${describeFrames(panned)}, ${String(drawn)} icons drawn`,
    framesOf('icons-pan', panned),
  );
  expectSmooth(panned);
  expect.soft(drawn).toBeGreaterThan(0);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'icons: zooming out and in over them',
    `${describeFrames(zoomed)}, ${String(await shown.getAttribute('data-cells'))} cells held`,
    framesOf('icons-zoom', zoomed),
  );
  expectSmooth(zoomed);

  // The library opened, then the query typed a key at a time: from each key to the next frame,
  // its results rendered in between (React renders a typed key at once)
  await page.locator('canvas').focus();
  await page.keyboard.press('i');
  const search = page.getByRole('textbox', { name: 'Search icons' });
  await expect(page.locator('.icon-count')).toBeVisible();
  const times = await search.evaluate(async (input: HTMLInputElement, query: string) => {
    // React reads the value through the prototype's setter, not the one it puts on the input
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const keyed: number[] = [];

    for (let i = 1; i <= query.length; i++) {
      const start = performance.now();
      value?.set?.call(input, query.slice(0, i));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      keyed.push(performance.now() - start);
    }

    return keyed;
  }, ICON_QUERY);
  const sorted = [...times].sort((a, b) => a - b);
  const longest = sorted.at(-1) ?? 0;
  record(
    testInfo,
    `icons: "${ICON_QUERY}" typed in the library, from each key to the frame showing its results`,
    `${(sorted[Math.floor(sorted.length / 2)] ?? 0).toFixed(1)} ms median, ${longest.toFixed(1)} ms longest`,
    timesOf('icons-search', times),
  );
  await expect(page.getByRole('button', { name: 'database', exact: true })).toBeVisible();
  expect.soft(longest).toBeLessThanOrEqual(MEDIAN_MAX_MS * 2);
});

test('shape-settings.md: panning and zooming over 1 000 000 bricks, one in four with a look', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_LOOKS, 1_000_000, 0, 0, 0, 0, BENCH_LOOK_COUNT);
  await warmUp(page, BENCH_LOOKS);

  // About 3 000 bricks on screen, some 750 of them pills, parallelograms, hexagons or seen
  // through: their outlines worked out by the vertex shader, then the zoom out and in over them
  // The view opens fitted to the board, smaller since the notebook's shell took the window's
  // sides: zoomed in by as much more, the pictures as wide as they were measured at
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'looks: panning, about 3 000 on screen, one in four with a look',
    describeFrames(panned),
    framesOf('looks-pan', panned),
  );
  expectSmooth(panned);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'looks: zooming out and in over them',
    describeFrames(zoomed),
    framesOf('looks-zoom', zoomed),
  );
  expectSmooth(zoomed);
});

test('shadow-and-image-fill.md 3: panning and zooming over 100 000 shadows and 130 000 picture fills among 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_SHADOWS, 1_000_000, 0, 0, 0, 0, 0, BENCH_SHADOW_COUNT, BENCH_FILL_COUNT);
  await warmUp(page, BENCH_SHADOWS);

  // About 3 000 bricks on screen, some 300 of them with a shadow and 400 filled with a picture
  // drawn with its texture: a pan, then the zoom out and in over them
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  const textured = Number(await page.locator('[data-stat="images"]').getAttribute('data-textured'));
  record(
    testInfo,
    'shadows: panning, about 3 000 on screen, 10 % with a shadow and 13 % filled with a picture',
    `${describeFrames(panned)}, ${String(textured)} textured`,
    framesOf('shadows-pan', panned),
  );
  expectSmooth(panned);
  expect.soft(textured).toBeGreaterThan(0);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'shadows: zooming out and in over them',
    describeFrames(zoomed),
    framesOf('shadows-zoom', zoomed),
  );
  expectSmooth(zoomed);
});

test('stroke-colour.md 7: panning and zooming over 100 000 borders of their own colour among 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_BORDERS, 1_000_000, 0, 0, 0, 0, 0, 0, 0, BENCH_BORDER_COUNT);
  await warmUp(page, BENCH_BORDERS);

  // About 3 000 bricks on screen, one in ten with a border apart from its text: a pan, whose
  // texts' colours are read from the chunks' lists, then the zoom out and in over them
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'borders: panning, about 3 000 on screen, one in ten with a border of its own colour',
    describeFrames(panned),
    framesOf('borders-pan', panned),
  );
  expectSmooth(panned);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'borders: zooming out and in over them',
    describeFrames(zoomed),
    framesOf('borders-zoom', zoomed),
  );
  expectSmooth(zoomed);
});

test('layouts-without-limits.md: panning and zooming over 10 000 frames of 5 000 to 32 000 units among 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_LARGE, 1_000_000, 0, 0, 0, 0, 0, 0, 0, 0, BENCH_LARGE_COUNT);
  await warmUp(page, BENCH_LARGE);

  // About 3 000 bricks on screen over some ten long frames, most of them from chunks whose corner
  // is off the screen: a pan, then the zoom out and in over them
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'large: panning, about 3 000 on screen, 10 000 frames of 5 000 to 32 000 units',
    describeFrames(panned),
    framesOf('large-pan', panned),
  );
  expectSmooth(panned);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'large: zooming out and in over them',
    describeFrames(zoomed),
    framesOf('large-zoom', zoomed),
  );
  expectSmooth(zoomed);
});

test('inspector-looks.md: panning and zooming over 100 000 styles among 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_STYLES, 1_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, BENCH_STYLE_COUNT);
  await warmUp(page, BENCH_STYLES);

  // About 3 000 bricks on screen, some 100 with a gradient, 100 with corners and sides of their own
  // and 100 with two shadows: a pan, then the zoom out and in over them
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'styles: panning, about 3 000 on screen, one in ten with a style',
    describeFrames(panned),
    framesOf('styles-pan', panned),
  );
  expectSmooth(panned);
  const zoomed = await play(page, 0);
  record(
    testInfo,
    'styles: zooming out and in over them',
    describeFrames(zoomed),
    framesOf('styles-zoom', zoomed),
  );
  expectSmooth(zoomed);
});

test('inspector-looks.md: panning over 8 blurred backgrounds on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_BLURS, 1_000_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, BENCH_BLUR_COUNT);
  await warmUp(page, BENCH_BLURS);

  // The page is drawn in parts, each copied and blurred for the pane over it, at every frame
  const shrunk = Math.log(BOARD_SHRINK) / WHEEL_ZOOM_PER_PIXEL;
  const panned = await play(page, -Math.round(ZOOM_TEN_TIMES_PX * 1.25 + shrunk), false, 0);
  record(
    testInfo,
    'blurs: panning, about 3 000 on screen, the 8 largest panes blurred',
    describeFrames(panned),
    framesOf('blurs-pan', panned),
  );
  expectSmooth(panned);
});

// The layers' scenarios (docs/specs/layers-and-modes.md, Performance): the browser with the
// page's layers open, before the page opens
async function withLayers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('applied.layers', 'open');
  });
}

// A block of layers is aimed at under this (the spec's Performance)
const LAYERS_BLOCK_MAX_MS = 50;

test('layers-and-modes.md: the layers of a page of 1 000 000 scrolled from top to bottom', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await withLayers(page);
  await warmUp(page, BENCH_1M);

  // Opened as fast as without them, which the first scenarios measure
  const { squares } = await sampleOpenings(page, BENCH_1M);
  record(
    testInfo,
    'layers. 1 000 000, cold, its layers open: every brick',
    describeTimes(squares),
    timesOf('layers-open-cold', squares),
  );
  expect.soft(median(squares)).toBeLessThanOrEqual(COLD_SQUARES_MAX_MS);

  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  const tree = page.getByRole('tree', { name: 'Layers of the page' });
  await expect(tree.getByRole('treeitem').first()).toBeVisible();

  const measured = await page.evaluate(async (duration) => {
    const list = document.querySelector('[aria-label="Layers of the page"]');

    if (!list) {
      throw new Error('No layers');
    }

    performance.clearResourceTimings();
    performance.setResourceTimingBufferSize(10_000);
    const bottom = list.scrollHeight - list.clientHeight;
    const frames = await new Promise<number[]>((resolve) => {
      const recorded: number[] = [];
      requestAnimationFrame((first) => {
        let last = first;
        const tick = (now: number): void => {
          recorded.push(now - last);
          last = now;
          list.scrollTop = bottom * Math.min(1, (now - first) / duration);

          if (now - first >= duration) {
            resolve(recorded);
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });
    });
    // At rest at the bottom: how long until its rows are there
    const still = performance.now();

    while (list.querySelector('.layers-waiting') || !list.querySelector('[role="treeitem"]')) {
      if (performance.now() - still > 10_000) {
        throw new Error('The last rows never came');
      }

      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    const filled = performance.now() - still;
    // Single blocks then, one at a time, across the page
    const blocks: number[] = [];
    const [asked] = performance
      .getEntriesByType('resource')
      .filter(({ name }) => name.includes('/layers?'));

    if (!asked) {
      throw new Error('No block read');
    }

    for (let at = 0; at < 20; at += 1) {
      const url = new URL(asked.name);
      url.searchParams.set('from', String(at * 50_000));
      const start = performance.now();
      await (await fetch(url)).json();
      blocks.push(performance.now() - start);
    }

    return { frames, filled, blocks, rows: list.scrollHeight };
  }, PLAY_MS);

  const frames = summarize(measured.frames);
  record(
    testInfo,
    'layers. 1 000 000: the layers scrolled from top to bottom',
    `${describeFrames(frames)}, the last rows ${measured.filled.toFixed(0)} ms after the scroll stopped`,
    framesOf('layers-scroll', frames),
  );
  record(
    testInfo,
    'layers. 1 000 000: one block of 200 rows read, anywhere on the page',
    describeTimes(measured.blocks),
    timesOf('layers-block', measured.blocks),
  );
  expectSmooth(frames);
  expect.soft(median(measured.blocks)).toBeLessThanOrEqual(LAYERS_BLOCK_MAX_MS);
});

// A frame with no layout, 1 000 bricks in it
const HIDDEN_FRAME: LayoutMade = {
  count: LIVE_BATCH,
  columns: 25,
  cell: { width: 80, height: 40 },
  layout: 0,
  layoutMore: '',
  handSized: true,
};

test('layers-and-modes.md: a frame of 1 000 hidden and shown at every frame on 1 000 000', async ({
  page,
}, testInfo) => {
  await withLayers(page);
  const bricks = await makeLayoutGrid(page, HIDDEN_FRAME);

  try {
    await expect
      .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
        timeout: 30_000,
      })
      .toBe(0);
    const measured = await page.evaluate(async (duration) => {
      const hooks = window as unknown as LayoutHooks & {
        __board: { childrenOf: (key: string) => string[]; idOf: (key: string) => number };
      };
      const editor = hooks.__board;
      const [key = ''] = hooks.__selection.selected;
      const id = editor.idOf(key);
      const held = editor.childrenOf(key).length;
      let missed = 0;
      let hidden = false;
      let pressed: number | undefined;
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (pressed !== undefined && editor.drawnEdits < pressed) {
              missed += 1;
            }

            if (now - first >= duration) {
              resolve(recorded);
              return;
            }

            hidden = !hidden;
            editor.apply([{ op: 'update', id, fields: { hidden } }]);
            pressed = editor.edits;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      });

      return { frames, missed, held };
    }, PLAY_MS);

    const frames = summarize(measured.frames);
    record(
      testInfo,
      `layers. 1 000 000: a frame of ${String(measured.held)} bricks hidden and shown every frame`,
      `${describeFrames(frames)}, ${String(measured.missed)} not drawn at the next frame`,
      framesOf('layers-hide', frames),
    );
    expectSmooth(frames);
    expect.soft(measured.held).toBe(LIVE_BATCH);
    expect.soft(measured.missed).toBe(0);
  } finally {
    await removeLayoutGrid(page, bricks);
  }
});

// The theme's fills the bench's bricks are drawn in (BRICK_FILLS), each recoloured to one colour
// of the board's own, so that a colour variable made of it is followed by every filled brick
const THEME_FILLS = [0, 1, 2, 3, 4, 5, 6, 7];
const VARIABLE_HEX = '#7C3AED';
// The page's colours listed within 100 ms (docs/specs/variables-and-prefabs.md, Performance)
const COLOURS_LISTED_MAX_MS = 100;

// The API's answer to a request of the bench's, refused when it is not OK
async function benchApi<T>(on: Stand, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${on.apiUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  // What the server refused, in the failure's message
  const refused = response.ok ? '' : (await response.text()).slice(0, 300);
  expect(response.ok, `${method} ${path} ${refused}`).toBe(true);
  return (await response.json()) as T;
}

// The page holding the bench's bricks: the board's own, region 0
async function benchPage(on: Stand): Promise<number> {
  const { notebook } = await benchApi<{ notebook: { pages: { id: number; region: number }[] } }>(
    on,
    'GET',
    '/v1/board',
  );
  return notebook.pages.find((page) => page.region === 0)?.id ?? 1;
}

/**
 * colourDragFrames
 *
 * Args:    page: a page opened with ?stats, the view still; target: the Colours section's colour
 *          changed (a variable, or a theme's fill of the page); duration: how long
 * Returns: the frames while that colour is given another value at every frame, as its picker
 *          dragged gives it (docs/specs/variables-and-prefabs.md, item 17), then let go on its last
 */
async function colourDragFrames(
  page: Page,
  target: unknown,
  duration: number,
): Promise<{ frames: number[]; moves: number }> {
  return page.evaluate(
    async ({ target, duration }) => {
      const actions = (
        window as unknown as {
          __variables: {
            live: (target: unknown, rgba: number) => void;
            apply: (target: unknown, rgba: number) => void;
          };
        }
      ).__variables;
      let moves = 0;
      let rgba = 0x7c3aedff;
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (now - first >= duration) {
              resolve(recorded);
              return;
            }

            // A hue a frame further, as a drag along the picker's square gives
            rgba = (((rgba >>> 8) + 0x010305) & 0xffffff) * 256 + 0xff;
            actions.live(target, rgba >>> 0);
            moves += 1;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      });
      actions.apply(target, rgba >>> 0);

      return { frames, moves };
    },
    { target, duration },
  );
}

test('variables-and-prefabs.md: a colour variable changed at 1 000 000 linked bricks', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  const pageId = await benchPage(BENCH_1M);
  // Every filled brick drawn in one colour of the board's own, then that colour made a variable:
  // all of them follow it, linked without a brick written again
  let paint: number | undefined;

  try {
    for (const fill of THEME_FILLS) {
      const done = await benchApi<{ paint: number }>(
        BENCH_1M,
        'POST',
        `/v1/pages/${String(pageId)}/recolour`,
        { paint: fill, row: 'fill', to: VARIABLE_HEX },
      );
      paint = done.paint;
    }

    const made = await benchApi<{ variables: { id: number; name: string; colour?: number }[] }>(
      BENCH_1M,
      'POST',
      '/v1/variables',
      { variables: [{ name: 'Bench/Brand', kind: 'colour', value: VARIABLE_HEX, colour: paint }] },
    );
    const variable = made.variables.find((one) => one.name === 'Bench/Brand');
    expect(variable?.colour).toBe(paint);
    const [linked] = await query<{ count: number }>(
      'SELECT count(*) AS count FROM brick WHERE fill = ?1',
      [paint],
      BENCH_1M.database,
    );

    // The bricks' page asked for: the variable made a variables page, which comes first in the tree
    await page.goto(`${BENCH_1M.baseUrl}/?stats&page=${String(pageId)}`);
    await markTime(page, SQUARES_MARK);
    const measured = await colourDragFrames(page, { kind: 'variable', variable }, PLAY_MS);

    // Let go: one row of the board's colours written, timed apart
    const started = performance.now();
    await benchApi(BENCH_1M, 'POST', '/v1/variables', {
      variables: [{ id: variable?.id, value: '#16A34A' }],
    });
    const kept = performance.now() - started;

    const frames = summarize(measured.frames);
    record(
      testInfo,
      `variables. 1 000 000: a colour variable followed by ${String(linked?.count ?? 0)} bricks changed at every frame`,
      `${describeFrames(frames)}, ${String(measured.moves)} values shown, kept in ${kept.toFixed(0)} ms`,
      framesOf('variable-colour', frames),
    );
    expectSmooth(frames);
    expect.soft(linked?.count ?? 0).toBeGreaterThan(900_000);
    expect.soft(kept).toBeLessThanOrEqual(ARROWS_ADDED_MAX_MS);
  } finally {
    // The variable deleted, its bricks given back their theme's fills by the seed's own values
    const { variables = [] } = await benchApi<{ variables?: { id: number; name: string }[] }>(
      BENCH_1M,
      'GET',
      '/v1/variables',
    );
    const ours = variables.filter((one) => one.name.startsWith('Bench/'));

    if (ours.length > 0) {
      await benchApi(BENCH_1M, 'POST', '/v1/variables', { delete: ours.map((one) => one.id) });
    }

    // Seeded again: the bench's board is the seed's, whatever the scenario left
    seedBoard(1_000_000, BENCH_1M);
  }
});

test('variables-and-prefabs.md: the colours of a page of 1 000 000 bricks listed and dragged', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  const pageId = await benchPage(BENCH_1M);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);

  // Listed: the first reading counts them, the next ones as the inspector reads them again
  const listings: number[] = [];
  let listed: { paint: number; row: string; count: number }[] = [];

  for (let at = 0; at < FULL_SAMPLES; at += 1) {
    const started = performance.now();
    listed = (
      await benchApi<{ colours: { paint: number; row: string; count: number }[] }>(
        BENCH_1M,
        'GET',
        `/v1/pages/${String(pageId)}/colours`,
      )
    ).colours;
    listings.push(performance.now() - started);
  }

  const first = listed[0];
  expect(first).toBeDefined();
  // The most used colour dragged on the whole page: its texel at every frame, then written
  const colour = { paint: first?.paint ?? 3, row: first?.row ?? 'fill' };

  try {
    const measured = await colourDragFrames(
      page,
      { kind: 'page', colour, rgba: 0x7c3aedff },
      PLAY_MS,
    );
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `variables. 1 000 000: the page's ${String(listed.length)} colours listed, its most used (${String(first?.count ?? 0)} bricks) dragged`,
      `listed in ${listings.map((ms) => ms.toFixed(0)).join(', ')} ms; ${describeFrames(frames)}, ${String(measured.moves)} values shown`,
      framesOf('page-colours-drag', frames),
    );
    recordLatest(
      'page-colours-listed',
      timesOf('page-colours-listed', listings).metrics,
      REFRESH_HZ,
    );
    expectSmooth(frames);
    expect.soft(listings[0] ?? Infinity).toBeLessThanOrEqual(COLOURS_LISTED_MAX_MS);
  } finally {
    // The colour written on the page let settle, then the board seeded again as the seed made it
    await page.waitForTimeout(2_000);
    seedBoard(1_000_000, BENCH_1M);
  }
});

// An original's change carried to its copies (docs/specs/variables-and-prefabs.md, Performance):
// 1 000 copies of a prefab of 20 objects, made far left of the million bricks
const PREFAB_COPIES = 1_000;
const PREFAB_OBJECTS = 20;
// The copies' grid, in units: a copy is 280 × 180, set 320 × 220 apart, 40 to a row
const PREFAB_STEP = { x: 320, y: 220 };
const PREFAB_COLUMNS = 40;
// The copies whole in one batch: 25 of 20 objects
const PREFAB_BATCH = 500;
// Saved within 2 s, every copy's brick with the original's new value
const PREFAB_SAVED_MAX_MS = 2_000;

interface Template {
  original: number;
  bricks: { source: number; fields: Record<string, unknown> & { parent?: number } }[];
}

// The stand's API, as the page calls it, answered in JSON
async function standCall<T>(on: Stand, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${on.apiUrl}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`${path} answered ${String(response.status)}: ${await response.text()}`);
  }

  return (await response.json()) as T;
}

// A batch of changes saved on the stand, with the copies' parts; the ids made, by reference
async function standChanges(
  on: Stand,
  changes: unknown[],
  parts?: Record<string, number>,
): Promise<Record<string, number>> {
  const { version } = await standCall<{ version: number }>(on, '/v1/board');
  const saved = await standCall<{ ids: Record<string, number> }>(
    on,
    `/v1/board/${String(version)}/changes`,
    { method: 'POST', body: JSON.stringify(parts ? { changes, parts } : { changes }) },
  );
  return saved.ids;
}

/**
 * makePrefabCopies
 *
 * Args:    on: the stand; corner: where the original goes, the copies to its right
 * Returns: the prefab, its original's frame, label and bricks, and every copy's brick, made through the
 * stand's API as the page makes them: the original drawn, made a prefab, then placed
 * PREFAB_COPIES times
 */
async function makePrefabCopies(
  on: Stand,
  corner: { x: number; y: number },
): Promise<{
  prefab: number;
  frame: number;
  label: number;
  original: number[];
  made: number[];
}> {
  const box = (i: number, x: number, y: number, w: number, h: number, text = '') => ({
    op: 'create',
    ref: `o${String(i)}`,
    brick: {
      x,
      y,
      width: w,
      height: h,
      fill: i === 0 ? 0 : 2,
      border: 1,
      dashed: false,
      text,
      textSize: 1,
      align: 0,
      shape: i === 0 ? 5 : 0,
      handSized: false,
      color: 0,
      points: '',
      groups: [],
      angle: 0,
      locked: false,
      image: '',
      ...(i === 0 ? {} : { parent: 'o0' }),
      ...(i === 1 ? { name: 'Label' } : {}),
    },
  });
  const original = [
    box(0, corner.x, corner.y, 280, 180, 'Bench prefab'),
    box(1, corner.x + 10, corner.y + 10, 260, 30, 'Label'),
    ...Array.from({ length: PREFAB_OBJECTS - 2 }, (_, k) =>
      box(k + 2, corner.x + 10 + (k % 6) * 44, corner.y + 50 + Math.floor(k / 6) * 40, 36, 30),
    ),
  ];
  const ids = await standChanges(on, original);
  const frame = ids['o0'] ?? 0;
  const label = ids['o1'] ?? 0;
  const { prefab } = await standCall<{ prefab: number }>(on, '/v1/prefabs', {
    method: 'POST',
    body: JSON.stringify({ bricks: [frame], name: 'Bench prefab' }),
  });
  const template = await standCall<Template>(on, `/v1/prefabs/${String(prefab)}/template`);
  const made: number[] = [];
  let changes: unknown[] = [];
  let parts: Record<string, number> = {};

  for (let copy = 0; copy < PREFAB_COPIES; copy += 1) {
    const dx = (1 + (copy % PREFAB_COLUMNS)) * PREFAB_STEP.x;
    const dy = Math.floor(copy / PREFAB_COLUMNS) * PREFAB_STEP.y;
    const refOf = (source: number): string => `c${String(copy)}-${String(source)}`;

    for (const { source, fields } of template.bricks) {
      const { parent, ...rest } = fields;
      changes.push({
        op: 'create',
        ref: refOf(source),
        brick: {
          ...rest,
          x: Number(rest['x']) + dx,
          y: Number(rest['y']) + dy,
          // No order, as an agent creates one: the server puts it over the board's top
          order: undefined,
          groups: [],
          ...(parent === undefined || source === template.original
            ? {}
            : { parent: refOf(parent) }),
        },
      });
      parts[refOf(source)] = source;
    }

    if (changes.length >= PREFAB_BATCH || copy === PREFAB_COPIES - 1) {
      made.push(...Object.values(await standChanges(on, changes, parts)));
      changes = [];
      parts = {};
    }
  }

  return { prefab, frame, label, original: Object.values(ids), made };
}

test('variables-and-prefabs.md: an original changed with 1 000 copies of 20 objects on 1 000 000', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await ensureBoard(BENCH_1M, 1_000_000);
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  const corner = {
    x: Math.round((bounds?.x ?? 0) - (PREFAB_COLUMNS + 2) * PREFAB_STEP.x),
    y: Math.round(bounds?.y ?? 0),
  };
  const kit = await makePrefabCopies(BENCH_1M, corner);

  try {
    await page.goto(`${BENCH_1M.baseUrl}/?stats`);
    await markTime(page, SQUARES_MARK);
    // The original in view, the copies beside it on screen
    await page.evaluate((frame) => {
      (
        window as unknown as { __selection: { selectOnly: (keys: string[]) => void } }
      ).__selection.selectOnly([`#${String(frame)}`]);
    }, kit.frame);
    await page.locator('canvas').focus();
    await page.keyboard.press('Shift+Digit2');
    await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 600);
    await page.keyboard.up('Control');
    await page.waitForTimeout(1_000);

    // The original's label recoloured: the frames measured meanwhile, the copies the page holds
    // read at the next frame, and the server asked all along until every copy's brick holds it, so
    // that the time counted is from the change itself (the page and this process share a clock)
    const colour = 6;
    const played = page.evaluate(
      async ({ label, colour, duration }) => {
        const editor = (
          window as unknown as {
            __board: {
              apply: (changes: unknown[]) => void;
              fieldsOf: (key: string) => { color: number } | undefined;
              prefabs: { copiesOf: (source: number) => readonly number[] };
            };
          }
        ).__board;
        const copies = editor.prefabs.copiesOf(label);
        let appliedAt = 0;
        const frames = await new Promise<number[]>((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;

              if (now - first >= duration) {
                resolve(recorded);
                return;
              }

              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          appliedAt = Date.now();
          editor.apply([{ op: 'update', id: label, fields: { color: colour } }]);
        });
        const shown = copies.filter((id) => editor.fieldsOf(`#${String(id)}`)?.color === colour);

        return { frames, appliedAt, copies: copies.length, shown: shown.length };
      },
      { label: kit.label, colour, duration: Math.max(PLAY_MS, PREFAB_SAVED_MAX_MS + 1_000) },
    );
    let savedAt = 0;
    await expect
      .poll(
        async () => {
          const [row] = await query<{ left: number }>(
            `SELECT count(*) AS left FROM prefab_part part JOIN brick ON brick.id = part.brick
              WHERE part.source = ?1 AND brick.color <> ?2`,
            [kit.label, colour],
            BENCH_1M.database,
          );
          savedAt = Date.now();
          return row?.left ?? -1;
        },
        { timeout: 30_000, intervals: [50] },
      )
      .toBe(0);
    const measured = await played;
    const savedMs = savedAt - measured.appliedAt;
    const frames = summarize(measured.frames);
    record(
      testInfo,
      `prefabs. 1 000 000: an original changed with ${String(PREFAB_COPIES)} copies of ${String(PREFAB_OBJECTS)}`,
      `${describeFrames(frames)}, ${String(measured.shown)} of ${String(measured.copies)} copies on the page at the next frame, all saved ${String(savedMs)} ms after`,
      {
        key: 'prefab-carried',
        metrics: {
          ...framesOf('prefab-carried', frames).metrics,
          saved: { value: savedMs, kind: 'time' },
        },
      },
    );
    expect.soft(frames.dropped).toBe(0);
    expect.soft(measured.shown).toBe(measured.copies);
    expect.soft(savedMs).toBeLessThanOrEqual(PREFAB_SAVED_MAX_MS);
  } finally {
    // The prefab undone and its bricks deleted, the stand as it was for the other scenarios
    await standCall(BENCH_1M, `/v1/prefabs/${String(kit.prefab)}`, { method: 'DELETE' }).catch(
      () => undefined,
    );

    for (let start = 0; start < kit.made.length; start += PREFAB_BATCH) {
      await standChanges(
        BENCH_1M,
        kit.made.slice(start, start + PREFAB_BATCH).map((id) => ({ op: 'delete', id })),
      ).catch(() => undefined);
    }

    await standChanges(
      BENCH_1M,
      kit.original.map((id) => ({ op: 'delete', id })),
    ).catch(() => undefined);
  }
});

// The scrolling scenario (docs/specs/variables-and-prefabs.md, Performance): a phone-sized frame
// that clips and scrolls up and down, left of the board, holding SCROLL_COLUMNS × SCROLL_ROWS
// bricks, played and scrolled by the wheel at every frame. A scroll writes one shift in the clip
// table: nothing is uploaded but that texel, whatever the frame holds.
const SCROLL_COLUMNS = 20;
const SCROLL_ROWS = 500;
const SCROLL_STEP = 19;
const SCROLL_TEXT = 'Bench scroll';
const SCROLL_WHEEL_PX = 40;

// Every brick of a run of the scenario deleted, what the frame holds first
async function removeScrolled(page: Page): Promise<void> {
  const made = await query<{ id: number }>(
    `SELECT id FROM brick WHERE parent IN (SELECT id FROM brick WHERE text = ?1)
      UNION ALL SELECT id FROM brick WHERE text = ?1`,
    [SCROLL_TEXT],
    BENCH_1M.database,
  );

  if (made.length > 0) {
    await page.evaluate((ids) => {
      (window as unknown as LayoutHooks).__board.apply(ids.map(({ id }) => ({ op: 'delete', id })));
    }, made);
    await putBack(page, BENCH_1M, []);
  }
}

test('variables-and-prefabs.md: a frame holding 10 000 bricks scrolls in Play on 1 000 000', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await page.goto(`${BENCH_1M.baseUrl}/?stats`);
  await markTime(page, SQUARES_MARK);
  await removeScrolled(page);
  const [bounds] = await query<{ x: number; y: number }>(
    'SELECT min(x) AS x, min(y) AS y FROM brick',
    [],
    BENCH_1M.database,
  );
  const corner = { x: Math.round((bounds?.x ?? 0) - 6_000), y: Math.round(bounds?.y ?? 0) };
  const saved = async (): Promise<void> => {
    await expect
      .poll(() => page.evaluate(() => (window as unknown as LayoutHooks).__board.pending), {
        timeout: 60_000,
      })
      .toBe(0);
  };
  const look = { color: 0, border: 1, dashed: false, textSize: 1, align: 1, handSized: true };

  try {
    await page.evaluate(
      ({ corner, text, look, width }) => {
        (window as unknown as LayoutHooks).__board.apply([
          {
            op: 'create',
            ref: 'bench-scroll',
            brick: {
              ...look,
              ...corner,
              width,
              height: 800,
              fill: 0,
              text,
              shape: 5,
              clip: true,
              layoutMore: 'scroll:y',
            },
          },
        ]);
      },
      { corner, text: SCROLL_TEXT, look, width: SCROLL_COLUMNS * SCROLL_STEP + 10 },
    );
    await saved();
    const [frame] = await query<{ id: number; x: number; y: number }>(
      'SELECT id, x, y FROM brick WHERE text = ?1',
      [SCROLL_TEXT],
      BENCH_1M.database,
    );

    if (!frame) {
      throw new Error('The scrolling frame was not saved');
    }

    const id = frame.id;
    await page.evaluate(
      ({ frame, columns, rows, step, look }) => {
        (window as unknown as LayoutHooks).__board.apply(
          Array.from({ length: columns * rows }, (_, i) => ({
            op: 'create',
            ref: `bench-scroll-${String(i)}`,
            brick: {
              ...look,
              x: frame.x + 5 + (i % columns) * step,
              y: frame.y + 40 + Math.floor(i / columns) * step,
              width: step - 3,
              height: step - 3,
              fill: 1 + (i % 7),
              text: '',
              shape: 0,
              parent: frame.id,
            },
          })),
        );
      },
      { frame, columns: SCROLL_COLUMNS, rows: SCROLL_ROWS, step: SCROLL_STEP, look },
    );
    await saved();
    await putBack(page, BENCH_1M, []);

    // Opened again, as baked, and played from the frame
    await page.goto(`${BENCH_1M.baseUrl}/?stats`);
    await markTime(page, SQUARES_MARK);
    await page.evaluate(
      (key) => {
        (window as unknown as LayoutHooks).__selection.selectOnly([key]);
      },
      `#${String(id)}`,
    );
    await page.keyboard.press('Control+Alt+P');
    await expect(page.locator('canvas.play-layer')).toBeVisible();
    await page.waitForTimeout(1_000);

    const measured = await page.evaluate(
      async ({ duration, wheel }) => {
        const layer = document.querySelector<HTMLCanvasElement>('canvas.play-layer');

        if (!layer) {
          return { frames: [], turns: 0 };
        }

        const box = layer.getBoundingClientRect();
        const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
        let turns = 0;
        let down = true;
        const frames = await new Promise<number[]>((resolve) => {
          const recorded: number[] = [];
          requestAnimationFrame((first) => {
            let last = first;
            const tick = (now: number): void => {
              recorded.push(now - last);
              last = now;

              if (now - first >= duration) {
                resolve(recorded);
                return;
              }

              // Down to the end and back up, a wheel turn at every frame
              turns += 1;

              if (turns % 200 === 0) {
                down = !down;
              }

              layer.dispatchEvent(
                new WheelEvent('wheel', {
                  ...at,
                  deltaY: down ? wheel : -wheel,
                  bubbles: true,
                  cancelable: true,
                }),
              );
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
        });

        return { frames, turns };
      },
      { duration: PLAY_MS, wheel: SCROLL_WHEEL_PX },
    );

    const frames = summarize(measured.frames);
    record(
      testInfo,
      `play. 1 000 000: a frame holding ${String(SCROLL_COLUMNS * SCROLL_ROWS)} bricks scrolled every frame`,
      `${describeFrames(frames)}, ${String(measured.turns)} wheel turns`,
      framesOf('play-scroll', frames),
    );
    expectSmooth(frames);
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toHaveCount(0);
  } finally {
    await saved();
    await removeScrolled(page);
  }
});

// A version of the project of 1 000 000 bricks saved while the view pans
// (docs/specs/variables-and-prefabs.md, Performance): the copy is made by SQLite in the
// background, on a connection of the server's own, so the page keeps its frames; the version is
// deleted after, its file with it
test('variables-and-prefabs.md: a version of 1 000 000 saved while panning', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await warmUp(page, BENCH_1M);
  const started = performance.now();
  let savedMs = 0;
  const saving = fetch(`${BENCH_1M.apiUrl}/v1/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bench: saved while panning' }),
  }).then(async (response) => {
    savedMs = performance.now() - started;
    expect(response.ok).toBe(true);
    return ((await response.json()) as { id: number; size: number }).id;
  });

  try {
    const panned = await play(page, 0, false, 0);
    const id = await saving;
    record(
      testInfo,
      'versions. 1 000 000: panning while a version is saved',
      `${describeFrames(panned)}, saved in ${savedMs.toFixed(0)} ms`,
      {
        key: 'version-save-pan',
        metrics: {
          ...framesOf('version-save-pan', panned).metrics,
          saved: { value: savedMs, kind: 'time' },
        },
      },
    );
    expectSmooth(panned);
    expect.soft(panned.dropped).toBe(0);
    await fetch(`${BENCH_1M.apiUrl}/v1/versions/${String(id)}`, { method: 'DELETE' });
  } finally {
    await saving.catch(() => undefined);
  }
});

// The variables pages (docs/specs/variables-pages.md and formulas.md, Performance), on a stand of
// their own: 10 000 bricks and two variables pages. "Bench chain" holds 1 000 lines, each the one
// before plus one, the chain's end placed first on the page so that the inspector opens on it, its
// curve drawn against the chain's start. "Bench reach" holds 10 000 lines, each the one before
// times 1.0001, the width of 1 000 bricks following its last 1 000.
const CHAIN_TITLE = 'Bench chain';
const REACH_TITLE = 'Bench reach';
const CHAIN_LINES = 1_000;
const REACH_LINES = 10_000;
const REACH_BRICKS = 1_000;
const LINES_BRICKS = 10_000;
const REACH_START = 100;
const REACH_FACTOR = 1.0001;

// The figures the two specs ask for: a page of 1 000 lines opened within 200 ms; the slider
// dragged on it with its curve, no frame over 33 ms (DROPPED_MS); a trial over 1 000 lines answered
// within 8 ms; a change reaching 10 000 lines calculated within 50 ms, its bricks saved within 2 s
const VARIABLES_OPEN_MAX_MS = 200;
const LINES_TRIAL_MAX_MS = 8;
// The drag played before the one measured
const WARM_UP_MS = 500;
const REACH_CALCULATED_MAX_MS = 50;
const REACH_SAVED_MAX_MS = 2_000;
// Enough of them that a program busy beside the bench moves no median
const REACH_SAMPLES = 15;

// A whiteboard's first script not larger by more than 2 kB (variables-pages.md, Performance) than
// it was before the variables pages: the gzipped size firstScriptBytes() gives for the front built
// at 79146bf ("Formulas and variables pages: the specs approved"), the last commit before them,
// measured on 2026-12-18 with the same lockfile's Vite
const FIRST_JS_BEFORE_VARIABLES_PAGES = 450_548;
const FIRST_JS_GROWTH_MAX_BYTES = 2 * BYTES_PER_KB;
// Words only the variables page's module holds (its classes): found in a lazy chunk, never in
// the scripts loaded first
const VARIABLES_PAGE_MARKERS = ['vp-add-section', 'try-range-curve'];

/**
 * BenchLines
 *
 * Usage:  the variables pages of the lines' stand, as ensureLines finds them.
 * Fields: whiteboard (the page of the bricks); chain, reach (the two variables pages); chainStart
 * (the line the chain's other lines follow); reachStart, reachEnd (the first and last lines of the
 * reach); linked (a brick following the reach's last line)
 */
interface BenchLines {
  whiteboard: number;
  chain: number;
  reach: number;
  chainStart: number;
  reachStart: number;
  reachEnd: number;
  linked: number;
}

// A line as GET /v1/variables gives it
interface BenchLine {
  id: number;
  name: string;
  line?: string;
  home?: number;
}

/**
 * linesOf
 *
 * Args:    on: the lines' stand
 * Returns: its variables pages when both are whole (their lines all there, the reach's last 1 000
 *          each followed by one brick), else undefined
 */
async function linesOf(on: Stand): Promise<BenchLines | undefined> {
  const { notebook } = await benchApi<{
    notebook: { pages: { id: number; region: number; title: string; kind?: string }[] };
  }>(on, 'GET', '/v1/board');
  const titled = (title: string): number | undefined =>
    notebook.pages.find((one) => one.kind === 'variables' && one.title === title)?.id;
  const chain = titled(CHAIN_TITLE);
  const reach = titled(REACH_TITLE);

  if (chain === undefined || reach === undefined) {
    return undefined;
  }

  const { variables, links } = await benchApi<{
    variables: BenchLine[];
    links: Record<string, number>;
  }>(on, 'GET', '/v1/variables');
  const homed = (page: number): Map<string, number> =>
    new Map(
      variables
        .filter((one) => one.home === page)
        .map((one) => [one.line ?? one.name, one.id] as const),
    );
  const chainLines = homed(chain);
  const reachLines = homed(reach);
  const followed = [...reachLines.values()].reduce((sum, id) => sum + (links[String(id)] ?? 0), 0);
  const chainStart = chainLines.get('x0');
  const reachStart = reachLines.get('y0');
  const reachEnd = reachLines.get(`y${String(REACH_LINES - 1)}`);

  if (
    chainLines.size !== CHAIN_LINES ||
    reachLines.size !== REACH_LINES ||
    followed !== REACH_BRICKS ||
    chainStart === undefined ||
    reachStart === undefined ||
    reachEnd === undefined
  ) {
    return undefined;
  }

  const [brick] = await benchApi<{ bricks: number[] }>(
    on,
    'GET',
    `/v1/variables/${String(reachEnd)}/bricks`,
  ).then((answer) => answer.bricks);

  return {
    whiteboard: await benchPage(on),
    chain,
    reach,
    chainStart,
    reachStart,
    reachEnd,
    linked: brick ?? 0,
  };
}

/**
 * ensureLines
 *
 * Args:    on: the lines' stand
 * Returns: once its board holds LINES_BRICKS bricks and its two variables pages are whole: kept as
 *          they are when they are, made again (any half-made one deleted first) when they are not
 * Purpose: the variables pages' scenarios start from the same pages at every run, made through the
 *          API as a person's paste would make them
 */
async function ensureLines(on: Stand): Promise<BenchLines> {
  await ensureBoard(on, LINES_BRICKS);
  const found = await linesOf(on);

  if (found) {
    return found;
  }

  const { notebook } = await benchApi<{
    notebook: { pages: { id: number; region: number; title: string; section: number }[] };
  }>(on, 'GET', '/v1/board');

  for (const old of notebook.pages.filter(
    (one) => one.title === CHAIN_TITLE || one.title === REACH_TITLE,
  )) {
    await benchApi(on, 'DELETE', `/v1/pages/${String(old.id)}`);
  }

  const section = notebook.pages.find((one) => one.region === 0)?.section ?? 1;
  const made = async (title: string): Promise<number> =>
    (await benchApi<{ id: number }>(on, 'POST', '/v1/pages', { section, title, kind: 'variables' }))
      .id;
  const chain = await made(CHAIN_TITLE);
  const reach = await made(REACH_TITLE);

  // The chain's end first on its page: the inspector opens on the first line
  await benchApi(on, 'POST', '/v1/variables', {
    variables: Array.from({ length: CHAIN_LINES }, (_, n) => ({
      home: chain,
      text: n === 0 ? 'x0 = 1' : `x${String(n)} = x${String(n - 1)} + 1`,
      ord: CHAIN_LINES - n,
    })),
  });
  const { variables } = await benchApi<{ variables: BenchLine[] }>(on, 'POST', '/v1/variables', {
    variables: Array.from({ length: REACH_LINES }, (_, n) => ({
      home: reach,
      text:
        n === 0
          ? `y0 = ${String(REACH_START)}`
          : `y${String(n)} = y${String(n - 1)} * ${String(REACH_FACTOR)}`,
    })),
  });

  // The width of the board's first 1 000 bricks following the reach's last 1 000 lines
  const ids = new Map(
    variables.filter((one) => one.home === reach).map((one) => [one.line ?? one.name, one.id]),
  );
  const bricks = await query<{ id: number }>(
    'SELECT id FROM brick ORDER BY id LIMIT ?1',
    [REACH_BRICKS],
    on.database,
  );
  await benchApi(on, 'POST', '/v1/links', {
    set: bricks.map((brick, at) => ({
      brick: brick.id,
      field: 'width',
      variable: ids.get(`y${String(REACH_LINES - REACH_BRICKS + at)}`),
    })),
  });

  const lines = await linesOf(on);

  if (!lines) {
    throw new Error('The variables pages of the lines stand were not made whole');
  }

  return lines;
}

/**
 * openFromTree
 *
 * Args:    page: a whiteboard opened, its bricks loaded; title: a variables page's, in the tree
 * Returns: the time from its name pressed in the tree to the frame after its first rows are in the
 *          document (drawn), in ms, and how many rows the document then holds
 */
async function openFromTree(page: Page, title: string): Promise<{ ms: number; rows: number }> {
  return page.evaluate(async (title) => {
    const rows = (): NodeListOf<Element> =>
      document.querySelectorAll('[data-testid="variables-page"] [data-line]');
    const name = [
      ...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Notebook"] button'),
    ].find((button) => button.textContent.trim() === title);

    if (!name) {
      throw new Error(`No page "${title}" in the tree`);
    }

    const frame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
    const started = performance.now();
    name.click();

    while (rows().length === 0) {
      await frame();

      if (performance.now() - started > 10_000) {
        throw new Error(`"${title}" showed no row in 10 s`);
      }
    }

    // The frame that holds them drawn: the next one starts once it is painted
    await frame();

    return { ms: performance.now() - started, rows: rows().length };
  }, title);
}

/**
 * sliderFrames
 *
 * Args:    page: a variables page opened, the inspector's Try a range shown; duration: in ms; selector: the slider,
 *          that range's when left out
 * Returns: the frames while its slider is moved at every frame, from one end to the other and
 *          back in 120 frames each way, as a drag moves it (each move a trial of the page's), then
 *          let go (one change kept); and the moves made
 */
async function sliderFrames(
  page: Page,
  duration: number,
  selector = 'aside[aria-label="Line"] input[type="range"]',
): Promise<{ frames: number[]; moves: number }> {
  return page.evaluate(
    async ({ duration, selector }) => {
      const slider = document.querySelector<HTMLInputElement>(selector);
      // React keeps its own copy of an input's value: only the prototype's setter is seen as typed
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

      if (!slider || !set) {
        throw new Error('No slider');
      }

      const sweep = 120;
      const min = Number(slider.min);
      const max = Number(slider.max);
      let moves = 0;
      slider.focus();
      slider.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
      const frames = await new Promise<number[]>((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;

            if (now - first >= duration) {
              resolve(recorded);
              return;
            }

            // The value React reads as typed: set through the element's own setter, then told
            const phase = moves % (2 * sweep);
            const share = phase < sweep ? phase / sweep : 2 - phase / sweep;
            set.call(slider, String(min + (max - min) * share));
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            moves += 1;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      });
      slider.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));

      return { frames, moves };
    },
    { duration, selector },
  );
}

/**
 * timed
 *
 * Args:    asked: a request of the bench's, sent when called
 * Returns: the time its answer took, read whole, in ms, and the answer
 */
async function timed<T>(asked: () => Promise<T>): Promise<{ ms: number; answer: T }> {
  const started = performance.now();
  const answer = await asked();
  return { ms: performance.now() - started, answer };
}

test('variables-pages.md: the slider dragged with its curve, at the end of 1 000 chained lines', async ({
  page,
}, testInfo) => {
  const lines = await ensureLines(BENCH_LINES);

  try {
    // formulas.md: a trial over 1 000 lines, as the slider asks for one, answered within 8 ms
    const trials: number[] = [];

    for (let at = 0; at < 4 * FULL_SAMPLES; at += 1) {
      const tried = await timed(() =>
        benchApi<{ results: Record<string, unknown> }>(BENCH_LINES, 'POST', '/v1/variables/trial', {
          lines: [{ id: lines.chainStart, input: String(2 + at) }],
        }),
      );
      expect(Object.keys(tried.answer.results).length).toBeGreaterThanOrEqual(CHAIN_LINES);
      trials.push(tried.ms);
    }

    // "Try a range" is under the inspector's line "More", left open
    await page.addInitScript(() => {
      localStorage.setItem('applied.formula-more', 'open');
    });
    await page.goto(`${BENCH_LINES.baseUrl}/?page=${String(lines.chain)}&stats`);
    const inspector = page.locator('aside[aria-label="Line"]');
    // The page reads every line of the project first: 11 000 on this stand
    await expect(inspector).toContainText(`x${String(CHAIN_LINES - 1)}`, { timeout: 30_000 });
    await expect(inspector.locator('svg.try-range-curve polyline.try-range-line')).toHaveCount(1);
    await expect(inspector.locator('input[type="range"]')).toHaveCount(1);

    // A short drag first, not measured: the bench's browser starts with no shader kept, and Edge takes
    // about 95 ms of its GPU process to compile those of a panel it never drew (a trace of 2026-12-19);
    // a person's browser keeps them on its disk
    await sliderFrames(page, WARM_UP_MS);
    let answered = 0;
    const onTrial = (request: Request): void => {
      if (request.url().endsWith('/v1/variables/trial')) {
        answered += 1;
      }
    };
    page.on('requestfinished', onTrial);
    const measured = await sliderFrames(page, PLAY_MS);
    page.off('requestfinished', onTrial);
    const frames = summarize(measured.frames);
    const longest = Math.max(...measured.frames);

    record(
      testInfo,
      `variables pages. The slider of a line at the end of ${String(CHAIN_LINES)} chained lines, its curve shown`,
      `${describeFrames(frames)}, longest ${longest.toFixed(1)} ms, ${String(measured.moves)} moves, ${String(answered)} trials answered; a trial over 1 000 lines from the bench: ${describeTimes(trials)}`,
      {
        key: 'variables-slider',
        metrics: {
          ...framesOf('variables-slider', frames).metrics,
          trial: { value: median(trials), kind: 'time' },
        },
      },
    );
    expectSmooth(frames);
    // No frame over 33 ms (variables-pages.md, Performance)
    expect.soft(frames.dropped).toBe(0);
    expect.soft(answered).toBeGreaterThan(0);
    expect.soft(median(trials)).toBeLessThanOrEqual(LINES_TRIAL_MAX_MS);
  } finally {
    // The chain's start given back its value: the release kept the slider's last one
    await benchApi(BENCH_LINES, 'POST', '/v1/variables', {
      variables: [{ id: lines.chainStart, input: '1' }],
    });
  }
});

test('variables-pages.md: a page of 1 000 lines opened from the tree', async ({
  page,
}, testInfo) => {
  const lines = await ensureLines(BENCH_LINES);
  const opened: number[] = [];
  let rows = 0;

  // The first opening with the HTTP cache emptied: the page's module fetched and read; the next
  // ones from the cache, each in a page loaded afresh, as the first variables page of a session
  for (let sample = 0; sample < SAMPLES; sample += 1) {
    if (sample === 0) {
      const session = await page.context().newCDPSession(page);
      await session.send('Network.clearBrowserCache');
      await session.detach();
    }

    await page.goto(`${BENCH_LINES.baseUrl}/?page=${String(lines.whiteboard)}&stats`);
    await markTime(page, SQUARES_MARK);
    const open = await openFromTree(page, CHAIN_TITLE);
    opened.push(open.ms);
    rows = open.rows;
  }

  record(
    testInfo,
    `variables pages. A page of ${String(CHAIN_LINES)} lines opened from the tree, to its first rows drawn`,
    `cache emptied ${(opened[0] ?? 0).toFixed(0)} ms; ${describeTimes(opened)}; ${String(rows)} rows in the document`,
    {
      key: 'variables-open',
      metrics: {
        median: { value: median(opened), kind: 'time' },
        cold: { value: opened[0] ?? 0, kind: 'time' },
      },
    },
  );
  expect.soft(median(opened)).toBeLessThanOrEqual(VARIABLES_OPEN_MAX_MS);
});

// The formulas set on the million bricks, around where the view looks (docs/specs/formulas-for-people.md, Performance), and
// how far the view zooms out of 100 % to have about a hundred of them on the screen
const SET_FORMULAS = 10_000;
const FORMULA_BATCH = 500;
const HUNDRED_ZOOM = 3.2;
const SET_FIXTURE = new URL(
  '../../../packages/contracts/fixtures/set-formulas.json',
  import.meta.url,
);

/**
 * ensureFormulas
 *
 * Args:    on: the formulas' stand; x, y: the board point the view looks at
 * Returns: once the 10 000 boxes of its million nearest that point show a formula set as on paper, the fixtures'
 *          twenty in turn, kept between the runs; whether they were made now
 */
async function ensureFormulas(on: Stand, x: number, y: number): Promise<boolean> {
  const [held] = await query<{ count: number }>(
    'SELECT count(*) AS count FROM brick WHERE rich = 1 AND text LIKE ?1',
    ['\u{E004}%'],
    on.database,
  );

  if (held?.count === SET_FORMULAS) {
    return false;
  }

  const formulas = JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { text: string; set: string }[];
  const boxes = await nearestBricks(on, x, y, SET_FORMULAS);
  const { version } = await benchApi<{ version: number }>(on, 'GET', '/v1/board');

  for (let from = 0; from < boxes.length; from += FORMULA_BATCH) {
    await benchApi(on, 'POST', `/v1/board/${String(version)}/changes`, {
      changes: boxes.slice(from, from + FORMULA_BATCH).map(({ id }, at) => {
        const formula = formulas[(from + at) % formulas.length];
        const text = `\u{E004}${formula?.set ?? ''}\u{E005}${formula?.text ?? ''}`;
        return { op: 'update', id, fields: { text, rich: true } };
      }),
    });
  }

  return true;
}

test(
  'formulas-for-people.md: panning, zooming and dragging over 10 000 formulas set among 1 000 000',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_FORMULAS, 1_000_000);
    const stat = async (name: string, attribute: string): Promise<number> =>
      Number(await page.locator(`[data-stat="${name}"]`).getAttribute(attribute));
    // About a hundred on the screen, around its middle
    const open = async (): Promise<{ x: number; y: number }> => {
      await warmUp(page, BENCH_FORMULAS);
      // The figures shown are up to a quarter of a second late: the scale read would be the one before the view was fitted
      await page.waitForTimeout(400);
      await page.mouse.move(BOARD_CENTRE.x, BOARD_CENTRE.y);
      await page.keyboard.down('Control');
      await page.mouse.wheel(
        0,
        Math.round(
          Math.log((await stat('scale', 'data-scale')) * HUNDRED_ZOOM) / WHEEL_ZOOM_PER_PIXEL,
        ),
      );
      await page.keyboard.up('Control');
      await page.mouse.move(0, 0);
      await page.waitForTimeout(1_000);
      return { x: await stat('center', 'data-x'), y: await stat('center', 'data-y') };
    };
    let middle = await open();

    if (await ensureFormulas(BENCH_FORMULAS, middle.x, middle.y)) {
      middle = await open();
    }

    // Those the screen holds, counted where they are: the bench is worth nothing over other texts
    const scale = await stat('scale', 'data-scale');
    const canvas = await page.locator('canvas').boundingBox();
    const [seen] = await query<{ count: number }>(
      `SELECT count(*) AS count FROM brick
      WHERE rich = 1 AND text LIKE ?1 AND abs(x - ?2) < ?4 AND abs(y - ?3) < ?5`,
      [
        '\u{E004}%',
        middle.x,
        middle.y,
        (canvas?.width ?? 0) / scale / 2,
        (canvas?.height ?? 0) / scale / 2,
      ],
      BENCH_FORMULAS.database,
    );
    const shown = seen?.count ?? 0;
    await testInfo.attach('formulas', { body: await page.screenshot(), contentType: 'image/png' });
    const panned = await play(page, 0, false, 0);
    record(
      testInfo,
      `formulas set: panning, ${String(shown)} on the screen`,
      describeFrames(panned),
      framesOf('formulas-set-pan', panned),
    );
    expectSmooth(panned);
    expect.soft(shown).toBeGreaterThanOrEqual(80);

    const zoomed = await play(page, 0);
    record(
      testInfo,
      'formulas set: zooming out and in over them',
      describeFrames(zoomed),
      framesOf('formulas-set-zoom', zoomed),
    );
    expectSmooth(zoomed);

    // A hundred of them dragged
    await page.waitForTimeout(500);
    const near = await nearestBricks(
      BENCH_FORMULAS,
      await stat('center', 'data-x'),
      await stat('center', 'data-y'),
      100,
    );

    try {
      const dragged = await htmlDragFrames(
        page,
        near.map(({ id }) => `#${String(id)}`),
      );
      const frames = summarize(dragged.frames);
      record(
        testInfo,
        `formulas set: ${String(dragged.selected)} dragged`,
        describeFrames(frames),
        framesOf('formulas-set-drag', frames),
      );
      expectSmooth(frames);
    } finally {
      await putBack(page, BENCH_FORMULAS, near);
    }
  },
);

// The plots (docs/specs/plots-and-algebra.md, Performance), on a page of the formulas' stand: 1 000 of them, one in a hundred
// reading the same value, whose slider is dragged
const PLOTS_TITLE = 'Bench plots';
const PLOTS = 1_000;
const PLOTS_BATCH = 100;
// How long the plots may take to be on the screen, once the view is fitted
const PLOTS_WAIT_MS = 10_000;
const PLOTS_COLUMNS = 40;
const PLOT_TRIAL_MAX_MS = 20;

/**
 * ensurePlots
 *
 * Args:    on: the formulas' stand
 * Returns: once its page of plots is whole, kept between the runs: the page and the first plot's brick
 */
async function ensurePlots(on: Stand): Promise<{ page: number; first: number }> {
  const { notebook } = await benchApi<{
    notebook: { pages: { id: number; region: number; title: string; section: number }[] };
  }>(on, 'GET', '/v1/board');
  const found = notebook.pages.find((one) => one.title === PLOTS_TITLE);
  const held = async (page: number): Promise<number[]> =>
    (
      await query<{ brick: number }>(
        `SELECT brick_formula.brick FROM brick_formula JOIN variable ON variable.id = brick_formula.line
         WHERE variable.home = ?1 AND variable.formula LIKE 'plot(%' ORDER BY brick_formula.brick`,
        [page],
        on.database,
      )
    ).map((row) => row.brick);
  const kept = found ? await held(found.id) : [];

  if (found && kept.length === PLOTS) {
    return { page: found.id, first: kept[0] ?? 0 };
  }

  if (found) {
    await benchApi(on, 'DELETE', `/v1/pages/${String(found.id)}`);
  }

  const { id, region } = await benchApi<{ id: number; region: number }>(on, 'POST', '/v1/pages', {
    section: notebook.pages[0]?.section ?? 1,
    title: PLOTS_TITLE,
  });
  const at = insideOrigin(region);
  const look = { color: 0, fill: 0, border: 1, dashed: false, textSize: 1, align: 0, shape: 0 };
  const box = (ref: string, column: number, row: number) => ({
    op: 'create',
    ref,
    brick: {
      ...look,
      x: at.x + column * 340,
      y: at.y + row * 240,
      width: 320,
      height: 220,
      text: '',
      handSized: true,
    },
  });
  const boxes = await standChanges(on, [box('a', -1, 0)]);
  await benchApi(on, 'POST', '/v1/blocks', {
    blocks: [{ brick: boxes['a'], input: '1', name: 'a' }],
  });

  for (let from = 0; from < PLOTS; from += PLOTS_BATCH) {
    Object.assign(
      boxes,
      await standChanges(
        on,
        Array.from({ length: PLOTS_BATCH }, (_, n) =>
          box(
            `p${String(from + n)}`,
            (from + n) % PLOTS_COLUMNS,
            Math.floor((from + n) / PLOTS_COLUMNS),
          ),
        ),
      ),
    );
    await benchApi(on, 'POST', '/v1/blocks', {
      blocks: Array.from({ length: PLOTS_BATCH }, (_, n) => {
        const i = from + n;
        const times = i % 100 === 0 ? 'a * ' : '';
        return {
          brick: boxes[`p${String(i)}`],
          input: `= plot(${times}sin(x + ${String(i)}), cos(${String(1 + (i % 4))} x))`,
        };
      }),
    });
  }

  return { page: id, first: (await held(id))[0] ?? 0 };
}

test(
  'plots-and-algebra.md: panning and zooming over 1 000 plots, a slider that moves 10 of them',
  { tag: MERGE },
  async ({ page }, testInfo) => {
    await ensureBoard(BENCH_FORMULAS, 1_000_000);
    const plots = await ensurePlots(BENCH_FORMULAS);
    await page.goto(`${BENCH_FORMULAS.baseUrl}/?page=${String(plots.page)}&stats`);
    await markTime(page, SQUARES_MARK);
    await page.keyboard.press('Shift+1');
    await page.waitForTimeout(1_500);
    // Its last chunks may come later on a busy PC: waited for, and too few after that is said below
    const blocks = page.locator('[data-stat="drawn"]');
    await expect
      .poll(async () => Number(await blocks.getAttribute('data-value')), { timeout: PLOTS_WAIT_MS })
      .toBeGreaterThanOrEqual(PLOTS)
      .catch(() => undefined);
    await testInfo.attach('plots', { body: await page.screenshot(), contentType: 'image/png' });
    const drawn = Number(await blocks.getAttribute('data-value'));
    const panned = await play(page, 0, false, 0);
    record(
      testInfo,
      `plots: panning, ${String(drawn)} blocks on the screen`,
      describeFrames(panned),
      framesOf('plots-pan', panned),
    );
    expectSmooth(panned);
    expect.soft(drawn).toBeGreaterThanOrEqual(PLOTS);
    const zoomed = await play(page, 0);
    record(
      testInfo,
      'plots: zooming out and in over them',
      describeFrames(zoomed),
      framesOf('plots-zoom', zoomed),
    );
    expectSmooth(zoomed);

    // One of those that read the value, near enough to be read, its slider beside it
    await page.evaluate(
      (key) => {
        (window as unknown as LayoutHooks).__selection.selectOnly([key]);
      },
      `#${String(plots.first)}`,
    );
    await page.keyboard.press('Shift+2');
    const slider = '.block-slider input[type="range"]';
    await page.locator(slider).waitFor();
    await page.waitForTimeout(1_000);
    await sliderFrames(page, WARM_UP_MS, slider);
    const measured = await sliderFrames(page, PLAY_MS, slider);
    const frames = summarize(measured.frames);
    const trials = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.endsWith('/v1/variables/trial'))
        .map((entry) => entry.duration),
    );
    record(
      testInfo,
      'plots: a slider dragged that moves 10 plots of 1 000',
      `${describeFrames(frames)}, ${String(measured.moves)} moves; a trial ${describeTimes(trials)}`,
      {
        key: 'plot-slider',
        metrics: {
          ...framesOf('plot-slider', frames).metrics,
          trial: { value: median(trials), kind: 'time' },
        },
      },
    );
    expectSmooth(frames);
    expect.soft(trials.length).toBeGreaterThan(0);
    expect.soft(median(trials)).toBeLessThanOrEqual(PLOT_TRIAL_MAX_MS);
  },
);

// Playwright needs the fixtures' destructuring, even empty
test(
  "variables-pages.md: a whiteboard's first script, the variables page left out of it",
  { tag: MERGE },
  // eslint-disable-next-line no-empty-pattern
  ({}, testInfo) => {
    const bytes = firstScriptBytes();
    const first = firstScripts();
    const holds = (source: string): boolean => {
      const text = readFileSync(WEB_DIST + source, 'utf8');
      return VARIABLES_PAGE_MARKERS.some((marker) => text.includes(marker));
    };
    const lazy = readdirSync(`${WEB_DIST}assets`)
      .filter((name) => name.endsWith('.js'))
      .map((name) => `assets/${name}`)
      .filter((source) => !first.includes(source) && holds(source));
    const growth = bytes - FIRST_JS_BEFORE_VARIABLES_PAGES;

    appendRow(
      testInfo,
      "variables pages. A whiteboard's first script, gzipped, against the front before them",
      `${(bytes / BYTES_PER_KB).toFixed(1)} KB, ${(growth / BYTES_PER_KB).toFixed(1)} KB more than before (${(FIRST_JS_BEFORE_VARIABLES_PAGES / BYTES_PER_KB).toFixed(1)} KB); the page in ${lazy.join(', ') || 'no chunk'}`,
    );
    // The markers name the page's module: found in a chunk of its own, in none loaded first
    expect(lazy.length, 'a lazy chunk holds the variables page').toBeGreaterThan(0);
    expect(first.filter(holds), 'the first scripts hold no part of the variables page').toEqual([]);
    expect.soft(growth).toBeLessThanOrEqual(FIRST_JS_GROWTH_MAX_BYTES);
  },
);

// Playwright needs the fixtures' destructuring, even empty
test(
  'formulas.md: a change reaching 10 000 lines, 1 000 bricks following them',
  { tag: MERGE },
  // eslint-disable-next-line no-empty-pattern
  async ({}, testInfo) => {
    const lines = await ensureLines(BENCH_LINES);
    const calculated: number[] = [];
    const saved: number[] = [];
    const widths: number[] = [];

    try {
      for (let sample = 0; sample < REACH_SAMPLES; sample += 1) {
        const input = String(REACH_START + 1 + (sample % 2));
        // Calculated: a trial reaches every line, and writes nothing
        const tried = await timed(() =>
          benchApi<{ results: Record<string, unknown> }>(
            BENCH_LINES,
            'POST',
            '/v1/variables/trial',
            {
              lines: [{ id: lines.reachStart, input }],
            },
          ),
        );
        expect(tried.answer.results[String(lines.reachEnd)]).toBeDefined();
        calculated.push(tried.ms);
        // Saved: the same change kept, the bricks following the last lines written with it
        const kept = await timed(() =>
          benchApi(BENCH_LINES, 'POST', '/v1/variables', {
            variables: [{ id: lines.reachStart, input }],
          }),
        );
        saved.push(kept.ms);
        const [brick] = await query<{ width: number }>(
          'SELECT width FROM brick WHERE id = ?1',
          [lines.linked],
          BENCH_LINES.database,
        );
        widths.push(brick?.width ?? 0);
      }

      record(
        testInfo,
        `formulas. A change reaching ${String(REACH_LINES)} lines, ${String(REACH_BRICKS)} bricks following the last ones`,
        `calculated (a trial) ${describeTimes(calculated)}; saved with the bricks ${describeTimes(saved)}`,
        {
          key: 'lines-reach',
          metrics: {
            calculated: { value: median(calculated), kind: 'time' },
            saved: { value: median(saved), kind: 'time' },
          },
        },
      );
      // The brick followed the change: its width differs between two values of the start
      expect.soft(new Set(widths).size).toBeGreaterThan(1);
      expect.soft(median(calculated)).toBeLessThanOrEqual(REACH_CALCULATED_MAX_MS);
      expect.soft(median(saved)).toBeLessThanOrEqual(REACH_SAVED_MAX_MS);
    } finally {
      await benchApi(BENCH_LINES, 'POST', '/v1/variables', {
        variables: [{ id: lines.reachStart, input: String(REACH_START) }],
      });
    }
  },
);

// The page of docs/specs/database-diagram.md's performance: its tables, their columns, how many of them
// point at another, and the tables made in one call
const DATABASE_TITLE = 'Bench: a database';
const DATABASE_TABLES = 200;
const DATABASE_COLUMNS = 15;
const DATABASE_LINKS = 2;
const DATABASE_BATCH = 50;
const DATABASE_ACROSS = 20;
// The zoom its rows are read at, some forty tables in view
const DATABASE_SCALE = 0.56;

// A page of tables tied together made on a stand by the agents' tools, as in use; `drop` puts the stand back
async function makeDatabase(on: Stand): Promise<{ page: number; drop: () => Promise<void> }> {
  const agents = async (mode: string): Promise<void> => {
    await benchApi(on, 'PUT', '/v1/agents', { mode });
  };
  const ask = async (name: string, args: Record<string, unknown>) => {
    const { error, value } = await call(name, args, on.apiUrl);

    if (error) {
      throw new Error(`${name}: ${JSON.stringify(value)}`);
    }

    return value;
  };
  await agents('write');
  const page = Number(
    (await ask('create_page', { title: DATABASE_TITLE, kind: 'database' }))['page'],
  );
  const drop = async (): Promise<void> => {
    await fetch(`${on.apiUrl}/v1/pages/${String(page)}`, { method: 'DELETE' });
    await agents('off');
  };

  try {
    for (let first = 0; first < DATABASE_TABLES; first += DATABASE_BATCH) {
      await ask('edit_database', {
        page,
        changes: Array.from({ length: DATABASE_BATCH }, (_, i) => {
          const table = first + i;
          return {
            op: 'add_table',
            name: `table_${String(table)}`,
            purpose: 'What a table of the bench is for, on one line',
            x: (table % DATABASE_ACROSS) * 320,
            y: Math.floor(table / DATABASE_ACROSS) * 560,
            columns: Array.from({ length: DATABASE_COLUMNS }, (_unused, column) =>
              column === 0
                ? { name: 'id', type: 'uuid', key: true }
                : column <= DATABASE_LINKS && table > 0
                  ? {
                      name: `link_${String(column)}`,
                      references: `table_${String(Math.floor((table * column) / (column + 1.5)))}`,
                    }
                  : { name: `column_${String(column)}`, type: 'varchar', empty: column % 3 === 0 },
            ),
          };
        }),
      });
    }
  } catch (error) {
    await drop();
    throw error;
  }

  return { page, drop };
}

/**
 * databaseFrames
 *
 * Args:    page: a database page opened with ?stats, its tables in view
 * Returns: the frames of PLAY_MS while the pointer sweeps the tables, what each is tied to lighting up, and
 *          how many frames had one under it; those while a table is dragged round, its relations following
 */
async function databaseFrames(
  page: Page,
): Promise<{ hover: number[]; pointed: number; drag: number[]; moved: number }> {
  return page.evaluate(async (duration) => {
    interface Placed {
      block: { x: number; y: number };
      layout: { width: number };
    }
    const hooks = window as unknown as {
      __database: () => {
        model: { tables: Map<string, unknown> };
        view: { pointed: unknown; placed: (key: string) => Placed | undefined };
      };
    };
    const database = hooks.__database();
    const canvas = document.querySelector('canvas');

    if (!canvas) {
      throw new Error('No canvas');
    }

    const rect = canvas.getBoundingClientRect();
    const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const pointer = (type: string, x: number, y: number, buttons = 0): void => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          button: 0,
          buttons,
          clientX: x,
          clientY: y,
          bubbles: true,
        }),
      );
    };
    const frames = (each: (frame: number) => void): Promise<number[]> =>
      new Promise((resolve) => {
        const recorded: number[] = [];
        requestAnimationFrame((first) => {
          let last = first;
          let frame = 0;
          const tick = (now: number): void => {
            recorded.push(now - last);
            last = now;
            each(frame);
            frame += 1;

            if (now - first >= duration) {
              resolve(recorded);
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      });
    let pointed = 0;
    const hover = await frames((frame) => {
      pointer(
        'pointermove',
        centre.x + Math.cos(frame * 0.031) * rect.width * 0.4,
        centre.y + Math.sin(frame * 0.047) * rect.height * 0.35,
      );
      pointed += database.view.pointed === undefined ? 0 : 1;
    });

    // The table nearest the centre, taken by its name
    const stat = (name: string, attribute: string): number =>
      Number(document.querySelector(`[data-stat="${name}"]`)?.getAttribute(attribute));
    const scale = stat('scale', 'data-scale');
    const [x, y] = [stat('center', 'data-x'), stat('center', 'data-y')];
    const placed = [...database.model.tables.keys()].flatMap((key) => {
      const one = database.view.placed(key);
      const across = one ? one.block.x + one.layout.width / 2 - x : 0;
      const down = one ? one.block.y + 10 - y : 0;
      return one ? [{ key, across, down, far: Math.hypot(across, down) }] : [];
    });
    const [near] = placed.sort((a, b) => a.far - b.far);

    if (!near) {
      throw new Error('No table in view');
    }

    const before = database.view.placed(near.key)?.block.x ?? 0;
    const from = { x: centre.x + near.across * scale, y: centre.y + near.down * scale };
    pointer('pointermove', from.x, from.y);
    pointer('pointerdown', from.x, from.y, 1);
    let moved = 0;
    const drag = await frames((frame) => {
      const angle = frame * 0.05;
      pointer(
        'pointermove',
        from.x + Math.sin(angle) * 100,
        from.y + (1 - Math.cos(angle)) * 100,
        1,
      );
      moved = Math.max(moved, Math.abs((database.view.placed(near.key)?.block.x ?? 0) - before));
    });
    pointer('pointermove', from.x, from.y, 1);
    pointer('pointerup', from.x, from.y);

    return { hover, pointed, drag, moved };
  }, PLAY_MS);
}

test('database-diagram.md: a page of 200 tables opened, panned, pointed at and dragged', async ({
  page,
}, testInfo) => {
  await ensureBoard(BENCH_10K, 10_000);
  const { page: id, drop } = await makeDatabase(BENCH_10K);

  try {
    const opened: number[] = [];

    for (let sample = 0; sample < SAMPLES; sample++) {
      await page.goto('about:blank');
      await page.goto(`${BENCH_10K.baseUrl}/?stats&page=${String(id)}`);
      opened.push(await markTime(page, SQUARES_MARK));
    }

    await page.waitForFunction(() => {
      const { __database } = window as unknown as {
        __database?: () => { model: { tables: Map<string, unknown> } } | undefined;
      };
      return (__database?.()?.model.tables.size ?? 0) > 0;
    });
    record(
      testInfo,
      `database: ${String(DATABASE_TABLES)} tables of ${String(DATABASE_COLUMNS)} columns, opened`,
      describeTimes(opened),
      timesOf('database-open', opened),
    );
    const far = await play(page, 0);
    // Close enough for the rows to be read
    const fit = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
    const near = await play(
      page,
      Math.round(Math.log(fit / DATABASE_SCALE) / WHEEL_ZOOM_PER_PIXEL),
    );
    const measured = await databaseFrames(page);
    const hover = summarize(measured.hover);
    const drag = summarize(measured.drag);

    for (const [key, what, frames] of [
      ['database-pan-far', 'panned, whole in view', far],
      ['database-pan', 'panned, the rows read', near],
      ['database-hover', `pointed at, ${String(measured.pointed)} frames over one`, hover],
      ['database-drag', 'a table dragged with its relations', drag],
    ] as const) {
      record(testInfo, `database: ${what}`, describeFrames(frames), framesOf(key, frames));
      expectSmooth(frames);
    }

    expect.soft(measured.pointed).toBeGreaterThan(0);
    expect.soft(measured.moved).toBeGreaterThan(0);
  } finally {
    await drop();
  }
});
