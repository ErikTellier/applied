// The benchmark (criteria 11 to 16 of docs/specs/engine-optimisation.md, on bricks: criteria 8 and
// 9 of docs/specs/brick.md), in Edge, headed: the
// opening timed by the marks the renderer leaves (board:preview, board:squares) from the
// navigation's start, cold (HTTP cache emptied) and warm; the frames while the chunks stream in
// and once loaded, at the full view and zoomed, with scripted moves and zooms played in the page;
// moves around zoom 100 %, the texts drawn (brick.md, 9); the bytes transferred, the GPU and
// JavaScript memory, the size of the JavaScript loaded first.
// Each opening is measured SAMPLES times, its median held to the threshold. Its figures are
// appended to docs/bench/<date>.md. Each board has its own stand (servers.ts), seeded only when
// its database holds another one.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CHUNK_VERSION } from '@applied/contracts/chunk';
import { expect, test, type Page, type Request, type TestInfo } from '@playwright/test';
import { BENCH_10K, BENCH_1M, seedBoard, type Stand } from '../servers.js';

// The renderer's marks (apps/web/src/board/board-renderer.ts)
const PREVIEW_MARK = 'board:preview';
const SQUARES_MARK = 'board:squares';

// The openings measured, cold and warm, their median kept
const SAMPLES = 5;

// How long a scenario plays
const PLAY_MS = 10_000;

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

// The JavaScript heap once a million bricks are loaded (criterion 15)
const HEAP_MAX_BYTES = 64 * 1024 * 1024;

// How much the scripted zoom moves in one direction, as wheel pixels per frame, and for how many
// frames before it turns back: e^(0.002 × 8 × 30) ≈ 1.6 each way
const ZOOM_WHEEL_PX = 8;
const ZOOM_TURN_FRAMES = 30;

// The radius of the circle the dragging pointer follows, in pixels
const PAN_RADIUS_PX = 100;

// The wheel pixels that zoom in ten times from the full view (e^(0.002 × 1151) ≈ 10): about 1 %
// of the board's area on screen, about 10 000 of a million bricks (criterion 14)
const ZOOM_TEN_TIMES_PX = 1_151;

// The wheel's zoom: e^(0.002 × px) (apps/web/src/board/board-controls.ts)
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// The bytes of one brick on the GPU (apps/web/src/board/gpu-layout.ts)
const INSTANCE_BYTES = 20;

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

const BENCH_FOLDER = fileURLToPath(new URL('../../../docs/bench/', import.meta.url));
const WEB_DIST = fileURLToPath(new URL('../../web/dist/', import.meta.url));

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
 * Args:    on: a bench stand; count: the squares it is for
 * Returns: once its database holds a board of `count` bricks the API describes, its chunks in
 * this format: kept as it is when it does, seeded (a new version) when it does not
 */
async function ensureBoard(on: Stand, count: number): Promise<void> {
  const response = await fetch(`${on.apiUrl}/v1/board`);
  // A board the API cannot describe (baked by an older seed) is seeded again too
  const board = response.ok
    ? ((await response.json()) as {
        version?: number;
        count?: number;
        chunks?: { cx: number; cy: number }[];
      })
    : {};

  if (board.count !== count || !(await currentFormat(on, board))) {
    seedBoard(count, on);
  }
}

// Whether the board's first chunk is in the format the front reads (its version, after the
// four bytes of the magic)
async function currentFormat(
  on: Stand,
  board: { version?: number; chunks?: { cx: number; cy: number }[] },
): Promise<boolean> {
  const first = board.chunks?.[0];

  if (board.version === undefined || !first) {
    return false;
  }

  const response = await fetch(
    `${on.apiUrl}/v1/board/${String(board.version)}/chunks/${String(first.cx)}/${String(first.cy)}`,
  );
  const bytes = new DataView(await response.arrayBuffer());

  return response.ok && bytes.byteLength >= 8 && bytes.getUint32(4, true) === CHUNK_VERSION;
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
 *
 * Returns: the frames of moves and zooms played in the page at every animation frame: the
 * pointer dragging along a circle, the wheel zooming out then in, around the start
 */
async function play(page: Page, zoomFirst: number, untilLoaded = false): Promise<Frames> {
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
            button: 0,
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
          wheel(Math.floor(frame / options.turn) % 2 === 0 ? options.wheel : -options.wheel);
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
      wheel: ZOOM_WHEEL_PX,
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
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize } = await session.send('Runtime.getHeapUsage');
  await session.detach();

  return usedSize;
}

/**
 * firstScriptBytes
 *
 * Returns: the gzipped size of the JavaScript the built page loads first: its entry module and
 * the modules it preloads, the worker left out (loaded with the board)
 */
function firstScriptBytes(): number {
  const html = readFileSync(`${WEB_DIST}index.html`, 'utf8');
  const sources = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map(
    (match) => match[1] ?? '',
  );

  return sources.reduce((sum, source) => sum + gzipSync(readFileSync(WEB_DIST + source)).length, 0);
}

/**
 * record
 *
 * Args:    testInfo: the test, for its browser; scenario: what was measured; figures: the results
 * Returns: nothing; one row appended to docs/bench/<date>.md (a header first when new)
 */
function record(testInfo: TestInfo, scenario: string, figures: string): void {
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

function expectSmooth(frames: Frames): void {
  expect.soft(frames.median).toBeLessThanOrEqual(MEDIAN_MAX_MS);
  expect.soft(frames.droppedShare).toBeLessThanOrEqual(DROPPED_MAX_SHARE);
}

const megabytes = (bytes: number): string => `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;

test('criterion 11: 10 000 bricks, cold', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_10K, 10_000);
  await warmUp(page, BENCH_10K);
  const { squares } = await sampleOpenings(page, BENCH_10K);

  record(testInfo, '11. 10 000, cold: every brick', describeTimes(squares));
  expect.soft(median(squares)).toBeLessThanOrEqual(SMALL_SQUARES_MAX_MS);
});

test('criteria 12 to 15, and 9 of brick.md: 1 000 000 bricks', async ({ page }, testInfo) => {
  await ensureBoard(BENCH_1M, 1_000_000);
  await warmUp(page, BENCH_1M);

  // 12, cold then warm
  const { preview, squares, warm } = await sampleOpenings(page, BENCH_1M);
  record(testInfo, '12. 1 000 000, cold: preview', describeTimes(preview));
  record(testInfo, '12. 1 000 000, cold: every brick', describeTimes(squares));
  record(testInfo, '12. 1 000 000, warm: every brick', describeTimes(warm));
  expect.soft(median(preview)).toBeLessThanOrEqual(PREVIEW_MAX_MS);
  expect.soft(median(squares)).toBeLessThanOrEqual(COLD_SQUARES_MAX_MS);
  expect.soft(median(warm)).toBeLessThanOrEqual(WARM_SQUARES_MAX_MS);

  // 13 and 15's bytes: moving from the first frame while the chunks arrive, cold
  const bytesSoFar = countBytes(page);
  await openCold(page, BENCH_1M);
  const loading = await play(page, 0, true);
  await markTime(page, PREVIEW_MARK);
  const bytes = await bytesSoFar();
  record(testInfo, '13. 1 000 000, moving while loading', describeFrames(loading));
  expectSmooth(loading);

  // 14, loaded: the full view, then zoomed ten times
  const fullView = await play(page, 0);
  record(testInfo, '14. 1 000 000 loaded, full view', describeFrames(fullView));
  expectSmooth(fullView);
  const zoomed = await play(page, -ZOOM_TEN_TIMES_PX);
  record(testInfo, '14. 1 000 000 loaded, about 10 000 on screen', describeFrames(zoomed));
  expectSmooth(zoomed);

  // brick.md 9: around zoom 100 %, the texts drawn (from the zoom reached, back to the full view
  // first)
  await openCold(page, BENCH_1M);
  await markTime(page, SQUARES_MARK);
  const fit = Number(await page.locator('[data-stat="scale"]').getAttribute('data-scale'));
  const close = await play(page, Math.round(Math.log(fit) / WHEEL_ZOOM_PER_PIXEL));
  const texts = Number(await page.locator('[data-stat="texts"]').getAttribute('data-value'));
  record(
    testInfo,
    'brick.md 9. 1 000 000 loaded, around zoom 100 %',
    `${describeFrames(close)}, ${String(texts)} texts drawn at the end`,
  );
  expectSmooth(close);
  expect.soft(texts).toBeGreaterThan(0);

  // 15, the memory and the bytes
  const gpu = Number(await page.locator('[data-stat="gpu"]').getAttribute('data-value'));
  const heap = await heapUsed(page);
  record(
    testInfo,
    '15. 1 000 000 loaded: transferred, GPU (bricks, all), JS heap',
    [megabytes(bytes), megabytes(1_000_000 * INSTANCE_BYTES), megabytes(gpu), megabytes(heap)].join(
      ', ',
    ),
  );
  expect.soft(heap).toBeLessThan(HEAP_MAX_BYTES);
});

// Playwright needs the fixtures' destructuring, even empty
// eslint-disable-next-line no-empty-pattern
test('criterion 16: the JavaScript loaded first', ({}, testInfo) => {
  const bytes = firstScriptBytes();

  record(
    testInfo,
    '16. JavaScript loaded first, gzipped',
    `${(bytes / BYTES_PER_KB).toFixed(0)} KB`,
  );
  expect(bytes).toBeGreaterThan(0);
});
