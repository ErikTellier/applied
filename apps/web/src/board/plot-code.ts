// The plots' code, out of a whiteboard's first script (docs/specs/plots-and-algebra.md, "As built", the plots' code):
// few boards hold a plot, and what draws one is several kilobytes; fewer still hold a surface, whose code comes apart. Each
// is asked for as soon as one is seen in the data (a chunk that arrives, a block written, a formula being typed), once
// for the page; until it is there, codeOf() gives nothing and a plot is left out, never drawn wrong. Kept apart from
// what it loads, so that whoever meets a text can ask. The database pages' code (docs/specs/database-diagram.md) is
// fetched the same way: for a page of that kind, or at the first table met on another.
import { PLOT_MARK } from '@applied/contracts/rich-text';

/** What draws, places and reads the plots (plot-drawing.ts), and the surfaces (surface-drawing.ts). */
export type PlotCode = typeof import('./plot-drawing.js');
export type SurfaceCode = typeof import('./surface-drawing.js');

/** What a surface's text starts with, after PLOT_MARK (SURFACE_MARK, board.surface.ts: importing it would bring its
 * code). */
export const SURFACE_SIGN = '\u{E038}';

// The bytes a plot starts with in a chunk's texts: PLOT_MARK, in UTF-8; and those a surface has next
const MARK = [0xee, 0x80, 0x88] as const;
const NEXT = [0xee, 0x80, 0xb8] as const;

// How long after a failure a code is asked for again: at first, and at most
const RETRY_MS = 1_000;
const RETRY_MOST_MS = 30_000;

// The longest a chunk with plots waits for their code, its tile being shown meanwhile
const PATIENCE_MS = 2_000;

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

/**
 * LateCode
 *
 * Usage:  a code of the plots: `now` is it, undefined until it is there, read at a frame at no cost; `arrived` is kept once
 *         it is there, `answered` once it is or once it failed; ask() asks for it, at the first call alone.
 */
class LateCode<T> {
  now: T | undefined;
  private arrive: () => void = () => undefined;
  private answer: () => void = () => undefined;
  readonly arrived = new Promise<void>((resolve) => {
    this.arrive = resolve;
  });
  readonly answered = new Promise<void>((resolve) => {
    this.answer = resolve;
  });
  private asked = false;

  constructor(private readonly load: () => Promise<T>) {}

  ask(): Promise<void> {
    if (!this.asked) {
      this.asked = true;
      void untilLoaded(this.load, this.answer).then((loaded) => {
        this.now = loaded;
        this.arrive();
        this.answer();
      });
    }

    return this.arrived;
  }
}

/** The curves' code. */
export const plotCode = /* @__PURE__ */ new LateCode(() => import('./plot-drawing.js'));

/** The surfaces' code. */
export const surfaceCode = /* @__PURE__ */ new LateCode(() => import('./surface-drawing.js'));

/** What a page with tables needs: its model, its drawing, its edits (src/database/). */
export const databaseCode = /* @__PURE__ */ new LateCode(() => import('../database/index.js'));

// The functions that draw, as they are typed
const DRAWS_CURVES = /\b(?:plot|polar|points|line|scatter|histogram|bars|boxplot|pie)\s*\(/iu;
const DRAWS_SURFACE = /\bplot3d\s*\(/iu;

/** Whether a formula typed draws curves, or a chart: no need of the server's answer to fetch what draws it. */
export const drawsCurves = (input: string): boolean => DRAWS_CURVES.test(input);

/** Whether a formula typed draws surfaces. */
export const drawsSurface = (input: string): boolean => DRAWS_SURFACE.test(input);

/** Whether a formula typed draws, whatever it is; undefined does not. */
export const draws = (input: string | undefined): boolean =>
  input !== undefined && (drawsCurves(input) || drawsSurface(input));

/** Whether a text holds a plot, its curves or its surfaces. */
export const holdsPlot = (text: string): boolean => text.includes(PLOT_MARK);

/** Whether a text holds the surfaces of a plot3d. */
export const holdsSurface = (text: string): boolean => text.includes(PLOT_MARK + SURFACE_SIGN);

/** The code of the plot a text holds, whether it is there or not. */
export const codeOf = (text: string): LateCode<PlotCode> | LateCode<SurfaceCode> =>
  holdsSurface(text) ? surfaceCode : plotCode;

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
 * Returns: the chunk, once what draws its plots and its tables is there too, so that its tile gives way to whole blocks; at once when it
 *          holds none, and all the same when the code fails or takes PATIENCE_MS
 */
export function withPlots<
  T extends {
    texts: { bytes: Uint8Array };
    parents?: { definition: readonly string[] } | undefined;
  },
>(chunk: T): T | Promise<T> {
  const { bytes } = chunk.texts;
  const awaited = new Set<Promise<void>>();

  if (!databaseCode.now && chunk.parents?.definition.some((definition) => definition !== '')) {
    void databaseCode.ask();
    awaited.add(databaseCode.answered);
  }

  for (
    let at = plotCode.now && surfaceCode.now ? -1 : nextPlot(bytes, 0);
    at >= 0;
    at = nextPlot(bytes, at + 1)
  ) {
    const code = NEXT.every((byte, i) => bytes[at + 3 + i] === byte) ? surfaceCode : plotCode;

    if (!code.now) {
      void code.ask();
      awaited.add(code.answered);
    }
  }

  if (awaited.size === 0) {
    return chunk;
  }

  const late = new Promise<void>((resolve) => {
    setTimeout(resolve, PATIENCE_MS);
  });

  return Promise.race([Promise.all(awaited), late]).then(() => chunk);
}
