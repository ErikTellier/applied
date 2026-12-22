// The plots' code, out of a whiteboard's first script (docs/specs/plots-and-algebra.md, "As built", the plots' code):
// few boards hold a plot, and what draws one is several kilobytes. It is asked for as soon as one is seen in the data (a
// chunk that arrives, a block written, a formula being typed), once for the page; until it is there, plotCode() gives nothing and a
// plot is left out, never drawn wrong. Kept apart from what it loads, so that whoever meets a text can ask.
import { PLOT_MARK } from '@applied/contracts/rich-text';

/** What draws, places and reads the plots (plot-drawing.ts). */
export type PlotCode = typeof import('./plot-drawing.js');

// The bytes a plot starts with in a chunk's texts: PLOT_MARK, in UTF-8
const MARK = [0xee, 0x80, 0x88] as const;

// How long after a failure a code is asked for again: at first, and at most
const RETRY_MS = 1_000;
const RETRY_MOST_MS = 30_000;

// The longest a chunk with plots waits for their code, its tile being shown meanwhile
const PATIENCE_MS = 2_000;

let code: PlotCode | undefined;
let asked = false;
let arrive: () => void = () => undefined;

/** Once the plots' code is there: it does not ask for it. */
export const plotsArrived = /* @__PURE__ */ new Promise<void>((resolve) => {
  arrive = resolve;
});

/** The plots' code, undefined until it is there: read at a frame, it costs nothing. */
export const plotCode = (): PlotCode | undefined => code;

/**
 * untilLoaded
 *
 * Args:    load: imports a code; onFailure: told of each failure
 * Returns: the code, asked for again after each failure, later and later: never rejected
 */
export async function untilLoaded<T>(load: () => Promise<T>, onFailure?: () => void): Promise<T> {
  for (let wait = RETRY_MS; ; wait = Math.min(wait * 2, RETRY_MOST_MS)) {
    try {
      return await load();
    } catch {
      onFailure?.();
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
}

// Those who wait for the code or for its first failure, whichever comes first
let release: () => void = () => undefined;
const answered = /* @__PURE__ */ new Promise<void>((resolve) => {
  release = resolve;
});

/**
 * askPlots
 *
 * Returns: once the plots' code is there, asked for at the first call alone
 */
export function askPlots(): Promise<void> {
  if (!asked) {
    asked = true;
    void untilLoaded(() => import('./plot-drawing.js'), release).then((loaded) => {
      code = loaded;
      arrive();
      release();
    });
  }

  return plotsArrived;
}

/** Whether a text holds a plot. */
export const holdsPlot = (text: string): boolean => text.includes(PLOT_MARK);

/**
 * nextPlot
 *
 * Args:    bytes: a chunk's texts; from: where to look from
 * Returns: where the next plot starts in them, -1 for none
 */
export function nextPlot(bytes: Uint8Array, from: number): number {
  let at = bytes.indexOf(MARK[0], from);

  while (at >= 0 && !(bytes[at + 1] === MARK[1] && bytes[at + 2] === MARK[2])) {
    at = bytes.indexOf(MARK[0], at + 1);
  }

  return at;
}

/**
 * withPlots
 *
 * Args:    chunk: one that has just arrived
 * Returns: the chunk, once what draws its plots is there too, so that its tile gives way to whole blocks; at once when it
 *          holds none, and all the same when the code fails or takes PATIENCE_MS
 */
export function withPlots<T extends { texts: { bytes: Uint8Array } }>(chunk: T): T | Promise<T> {
  if (code || nextPlot(chunk.texts.bytes, 0) < 0) {
    return chunk;
  }

  void askPlots();
  const late = new Promise<void>((resolve) => {
    setTimeout(resolve, PATIENCE_MS);
  });

  return Promise.race([answered, late]).then(() => chunk);
}
