// A small table drawn (docs/specs/one-simple-app.md, items 21 and 22): its cells' words, each at its place,
// its cells' fills and its lines, all written by the board's texts (text-glyphs.ts, html-texts.ts), so that
// it is drawn in the same draws as the words around it, in its frame's clip and at its brick's depth. Its
// columns share its brick's width as their own widths say, and a row is as tall as its tallest cell; a
// brick taller than its rows gives each as much more. The server draws it alike (lettering.rs).
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  fontFamily,
  fontOf,
  textUnits,
} from '@applied/contracts/brick';
import { columnAlign, type Grid, readGrid } from '@applied/contracts/grid';
import { faceOf } from './text-faces.js';
import type { Measure } from './text-layout.js';

/** The space beside a cell's words, and over and under them, in board units. */
const CELL_PAD_X = 12;
const CELL_PAD_Y = 7.5;

/** The fill of the head's cells that have none of their own: Grey (BRICK_FILLS). */
export const HEAD_FILL = 1;

/** The head's weight, an index in FONT_WEIGHTS: 600. */
const HEAD_WEIGHT = 2;

// A line's thickness; and how far the fills go under the border's inner edge, so that nothing shows between them
const LINE = 1;
const UNDER_BORDER = 0.5;
// The corners of the brick's box (board-bricks.ts, RADIUS): what is filled there follows them
const CORNER = 8;

/**
 * GridRect
 *
 * Usage:  a fill or a line of a grid: its corner from the brick's centre, its size, its paint; a line is in
 *         its table's lines' colour, drawn lighter (`line`), whatever its paint.
 */
export interface GridRect {
  x: number;
  y: number;
  width: number;
  height: number;
  paint: number;
  line: boolean;
}

/** A cell's line of words: where it starts from the brick's left, and its middle from its top. */
interface GridMark {
  text: string;
  x: number;
  y: number;
}

/**
 * GridPlaces
 *
 * Usage:  where a grid's cells lie in its brick, in board units: its columns' edges and its rows', the first 0,
 *         the last the brick's; and the height its rows need.
 */
export interface GridPlaces {
  xs: number[];
  ys: number[];
  needed: number;
  /** Each cell's words, wrapped in its column. */
  lines: string[][][];
}

/** What wraps a text in a room, both at a size of 1 (text-layout.ts). */
type Wrap = (text: string, room: number, measure: Measure) => string[];

/** The face of a grid's words, those of its head apart. */
export const gridFace = (font: number, head: boolean): number =>
  faceOf(false, false, false, head ? fontOf(fontFamily(font), HEAD_WEIGHT) : font);

/**
 * placeGrid
 *
 * Args:    grid; size: its text's size code; ratio: its lines' height, a share of its size; width, height:
 *          its brick's; measure, wrap: the font's; font: its brick's
 * Returns: where its cells lie
 * Purpose: what draws it and what edits it read the same places
 */
export function placeGrid(
  grid: Grid,
  size: number,
  ratio: number,
  width: number,
  height: number,
  measure: Measure,
  wrap: Wrap,
  font: number,
): GridPlaces {
  const fontSize = textUnits(size);
  const total = grid.columns.reduce((sum, column) => sum + column.width, 0);
  const xs = [0];

  for (const column of grid.columns) {
    xs.push((xs[xs.length - 1] ?? 0) + (column.width / total) * width);
  }

  const faces = [gridFace(font, true), gridFace(font, false)].map(
    (face): Measure =>
      (text) =>
        measure(text, face),
  );
  const lines = grid.rows.map((row, r) =>
    row.map(({ text }, c) => {
      const room = Math.max((xs[c + 1] ?? 0) - (xs[c] ?? 0) - 2 * CELL_PAD_X, 0) / fontSize;
      return text === '' ? [] : wrap(text, room, faces[Math.min(r, 1)] ?? measure);
    }),
  );
  const heights = lines.map(
    (row) =>
      row.reduce((most, cell) => Math.max(most, cell.length), 1) * fontSize * ratio +
      2 * CELL_PAD_Y,
  );
  const needed = heights.reduce((sum, one) => sum + one, 0);
  const more = Math.max(height - needed, 0) / heights.length;
  const ys = [0];

  for (const one of heights) {
    ys.push((ys[ys.length - 1] ?? 0) + one + more);
  }

  return { xs, ys, needed, lines };
}

/**
 * GridDrawn
 *
 * Usage:  a grid ready to draw: its fills then its lines, within its brick's border, as wide as it is told in
 *         board units; and its words, the head's and the others'.
 */
export interface GridDrawn {
  rects: (border: number) => GridRect[];
  head: GridMark[];
  body: GridMark[];
}

/**
 * drawGrid
 *
 * Args:    text: a grid's; the others as placeGrid's
 * Returns: what is drawn of it; nothing for a text that is no grid
 */
export function drawGrid(
  text: string,
  size: number,
  ratio: number,
  width: number,
  height: number,
  measure: Measure,
  wrap: Wrap,
  font: number,
): GridDrawn {
  const grid = readGrid(text);
  const drawn: GridDrawn = { rects: () => [], head: [], body: [] };

  if (!grid) {
    return drawn;
  }

  const { xs, ys, lines } = placeGrid(grid, size, ratio, width, height, measure, wrap, font);
  const fontSize = textUnits(size);
  const lineHeight = fontSize * ratio;
  const aligns = grid.columns.map((_, column) => columnAlign(grid, column));
  drawn.rects = (border) => rectsOf(grid, xs, ys, border);
  const faces = [gridFace(font, true), gridFace(font, false)];

  grid.rows.forEach((row, r) => {
    const top = ys[r] ?? 0;
    const bottom = ys[r + 1] ?? 0;

    row.forEach((_, c) => {
      const left = xs[c] ?? 0;
      const right = xs[c + 1] ?? 0;

      const words = lines[r]?.[c] ?? [];
      const face = faces[Math.min(r, 1)] ?? 0;
      const align = aligns[c] ?? ALIGN_LEFT;

      words.forEach((said, i) => {
        const free = right - left - 2 * CELL_PAD_X - measure(said, face) * fontSize;
        const share = align === ALIGN_RIGHT ? 1 : align === ALIGN_CENTER ? 0.5 : 0;
        // The words in the middle of a row taller than they need
        const over = (bottom - top - words.length * lineHeight) / 2;
        (r === 0 ? drawn.head : drawn.body).push({
          text: said,
          x: left + CELL_PAD_X + free * share,
          y: top + over + (i + 0.5) * lineHeight,
        });
      });
    });
  });

  return drawn;
}

// The fills of a grid's cells, then its lines, within a border so wide
function rectsOf(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  border: number,
): GridRect[] {
  const rects: GridRect[] = [];
  const [width = 0, height = 0] = [xs[xs.length - 1], ys[ys.length - 1]];
  const edge = Math.max(LINE, border - UNDER_BORDER);

  grid.rows.forEach((row, r) => {
    row.forEach(({ fill = r === 0 ? HEAD_FILL : undefined }, c) => {
      if (fill !== undefined) {
        const [left = 0, right = 0] = [xs[c], xs[c + 1]];
        const [top = 0, bottom = 0] = [ys[r], ys[r + 1]];
        fillCell(rects, { left, top, right, bottom }, width, height, fill, edge);
      }
    });
  });

  const line = { paint: 0, line: true };

  for (const x of xs.slice(1, -1)) {
    rects.push({ x: x - LINE / 2, y: edge, width: LINE, height: height - 2 * edge, ...line });
  }

  for (const y of ys.slice(1, -1)) {
    rects.push({ x: edge, y: y - LINE / 2, width: width - 2 * edge, height: LINE, ...line });
  }

  for (const rect of rects) {
    rect.x -= width / 2;
    rect.y -= height / 2;
  }

  return rects;
}

// A cell's fill within the brick's border, a unit high at a time where the brick's corner is round
function fillCell(
  rects: GridRect[],
  cell: { left: number; top: number; right: number; bottom: number },
  width: number,
  height: number,
  paint: number,
  edge: number,
): void {
  const left = Math.max(cell.left, edge);
  const right = Math.min(cell.right, width - edge);
  const top = Math.max(cell.top, edge);
  const bottom = Math.min(cell.bottom, height - edge);
  const round = Math.max(CORNER - edge, 0);
  const outer = { left: cell.left <= 0, right: cell.right >= width - 0.01 };
  const above = cell.top <= 0 && (outer.left || outer.right) ? round : 0;
  const below = cell.bottom >= height - 0.01 && (outer.left || outer.right) ? round : 0;
  const slice = (y: number, tall: number, inset: number): void => {
    const from = left + (outer.left ? inset : 0);
    const to = right - (outer.right ? inset : 0);

    // Nothing is seen of a cell its border covers
    if (to > from && tall > 0) {
      rects.push({ x: from, y, width: to - from, height: tall, paint, line: false });
    }
  };

  for (let step = 0; step < above; step += 1) {
    slice(top + step, 1, insetAt(round, step));
  }

  slice(top + above, bottom - below - top - above, 0);

  for (let step = 0; step < below; step += 1) {
    slice(bottom - step - 1, 1, insetAt(round, step));
  }
}

// How far a round corner is from its square, in the middle of that unit from its top
function insetAt(radius: number, step: number): number {
  const rise = radius - step - 0.5;
  return radius - Math.sqrt(radius * radius - rise * rise);
}
