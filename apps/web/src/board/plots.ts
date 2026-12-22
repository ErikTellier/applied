// A plot placed in its block (docs/specs/plots-and-algebra.md, item 15b, "squared paper"): where the squares, the
// axes, their numbers and the curves go, in board units from the block's top-left corner. Apart from PixiJS, so it is
// unit tested without a GPU; board-plots.ts draws the lines, the texts' two painters the numbers.
import { LINE_NAME, parseLines, PLOT_MARK } from '@applied/contracts/rich-text';
import { readPlot, type Plot } from '@applied/contracts/plot';

/** The colours of the curves in their order: blue, orange, green, violet (the plots' own palette). */
export const CURVE_COLORS = [0x3366d6, 0xe8590c, 0x2f9e5b, 0x7048e8] as const;
const SQUARE = 0xd5d9df;
const LIGHT_SQUARE = 0xf0f2f4;
const AXIS = 0x1d2128;

/** The words in a plot, in board units. */
export const NUMBER_SIZE = 11;

// The widths of its lines
const CURVE_WIDTH = 2.75;
const AXIS_WIDTH = 1.5;
// The least room between two numbers, across and up
const ROOM_ACROSS = 52;
const ROOM_UP = 38;
// Under these sides a plot has no numbers, then no squares
const LEAST_NUMBERED = 130;
const LEAST_SQUARED = 70;
// How far a number stands from its axis, and from the block's edge
const GAP = 5;

/** The numbers of a segment of a line: its two ends, its width, and its colour as 0xrrggbb. */
export const SEGMENT_FLOATS = 6;

/** Where a plot is in its block: its left and its top from the block's corner, and its sides. */
export interface PlotArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A number, a title or a name written in a plot: its text, its middle down and, across, its start, middle or end. */
export interface PlotMark {
  text: string;
  x: number;
  y: number;
  /** The share of its width that is left of `x`: 0, a half or 1. */
  anchor: number;
  /** For a curve's name, which curve: a dash of its colour is drawn before it. */
  curve?: number;
}

// The dash before a curve's name, and the room after it
const DASH = 10;
const DASH_GAP = 5;
// A mark's dot, and the white ring around it
const DOT = 7;
const RING = 11;

// About how wide words are: the painters measure them, this only finds them room
const widthOf = (text: string): number => text.length * NUMBER_SIZE * 0.56;

const PLOTS = new Map<string, Plot | undefined>();
const MOST_READ = 500;

/**
 * plotIn
 *
 * Args:    text: a rich brick's text
 * Returns: the plot it holds, read once for the same text; undefined for none
 */
export function plotIn(text: string): Plot | undefined {
  const at = text.indexOf(PLOT_MARK);

  if (at < 0) {
    return undefined;
  }

  const end = text.indexOf('\n', at);
  const line = text.slice(at + 1, end < 0 ? undefined : end);

  if (!PLOTS.has(line)) {
    if (PLOTS.size >= MOST_READ) {
      PLOTS.clear();
    }

    PLOTS.set(line, readPlot(line));
  }

  return PLOTS.get(line);
}

/**
 * plotAreaOf
 *
 * Args:
 *   - text:          a block's text that holds a plot
 *   - width, height: the block's sides
 *   - fontSize:      its text's size, in board units
 *   - shares:        its shape's room for a text (textSharesOf): the whole of a box
 *   - inset:         how far its border comes in, so that the squares stop at it
 *
 * Returns: where the plot is in the block: all of its room, under its title when it has one
 */
export function plotAreaOf(
  text: string,
  width: number,
  height: number,
  fontSize: number,
  shares: { across: number; down: number; lower: number },
  inset: number,
): PlotArea {
  const roomWidth = width * shares.across;
  const roomHeight = height * shares.down;
  const titled = parseLines(text).some((line) => line.kind === LINE_NAME && line.text !== '');
  // A title that would leave the plot no room is not shown
  const wanted = titled ? fontSize * 1.25 + 12 : 0;
  const title = wanted < roomHeight / 2 ? wanted : 0;
  const top = height * (0.5 + shares.lower) - roomHeight / 2;

  return {
    x: (width - roomWidth) / 2 + inset,
    y: top + Math.max(title, inset),
    width: Math.max(roomWidth - 2 * inset, 0),
    height: Math.max(roomHeight - Math.max(title, inset) - inset, 0),
  };
}

/** The numbers of an axis: the first, the step from one to the next, how many, and the squares between two. */
export interface Ticks {
  first: number;
  step: number;
  count: number;
  parts: number;
}

/**
 * ticksOf
 *
 * Args:    from, to: an axis's ends; most: how many numbers have room on it
 * Returns: its numbers, one, two or five of a power of ten apart
 */
export function ticksOf(from: number, to: number, most: number): Ticks {
  const rough = (to - from) / Math.max(most, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const times = [1, 2, 5, 10].find((one) => one * power >= rough * (1 - 1e-9)) ?? 10;
  const step = times * power;
  const first = Math.ceil(from / step - 1e-9);

  return {
    first: first * step,
    step,
    count: Math.floor(to / step + 1e-9) - first + 1,
    parts: times === 2 ? 4 : 5,
  };
}

// A number as an axis writes it, with the digits its step asks for
function written(value: number, step: number, comma: boolean): string {
  const size = Math.max(Math.abs(value), step);

  if (size >= 1e6 || size < 1e-4) {
    const [digits = '', power = ''] = value.toExponential(2).split('e');
    const own = `${String(Number(digits))}e${String(Number(power))}`;
    return (comma ? own.replace('.', ',') : own).replace(/-/gu, '−');
  }

  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const text = value.toFixed(digits).replace('-', '−');
  return comma ? text.replace('.', ',') : text;
}

/** Whether this PC writes 0,5: the numbers of the page's own are written as the server's are. */
const writesComma = (): boolean => (0.5).toLocaleString().includes(',');

// Where an axis stands: at zero, or at the side of the view that is nearest to it
const zeroIn = ([from, to]: readonly [number, number]): number =>
  Math.min(Math.max(-from / (to - from), 0), 1);

/**
 * marksOf
 *
 * Args:    plot; width, height: its area's sides; comma: whether its numbers have one, this PC's way when left out
 * Returns: the numbers along its axes and their titles, its marks' values and its curves' names, from the area's top-left corner; none when it is small
 */
export function marksOf(
  plot: Plot,
  width: number,
  height: number,
  comma = writesComma(),
): PlotMark[] {
  if (Math.min(width, height * 1.4) < LEAST_NUMBERED) {
    return [];
  }

  const marks: PlotMark[] = [];
  const titleRoom = plot.xTitle === '' ? 12 : widthOf(plot.xTitle) + 22;
  const half = NUMBER_SIZE / 2;
  const acrossY = height * (1 - zeroIn(plot.y));
  const upX = width * zeroIn(plot.x);
  // Under the axis, or over it when there is no room under
  const under = acrossY + GAP + half;
  const rowY = under + half > height - 2 ? acrossY - GAP - half : under;
  // At its left, or at its right when there is no room
  const right = upX < 30;
  const columnX = right ? upX + GAP : upX - GAP;
  const x = ticksOf(plot.x[0], plot.x[1], width / ROOM_ACROSS);
  const y = ticksOf(plot.y[0], plot.y[1], height / ROOM_UP);

  for (let i = 0; i < x.count; i++) {
    const value = x.first + i * x.step;
    const at = ((value - plot.x[0]) / (plot.x[1] - plot.x[0])) * width;

    // Not the corner's, where the axes cross, nor one the edge would cut
    if (Math.abs(at - upX) > 8 && at > 12 && at < width - titleRoom) {
      marks.push({ text: written(value, x.step, comma), x: at, y: rowY, anchor: 0.5 });
    }
  }

  for (let i = 0; i < y.count; i++) {
    const value = y.first + i * y.step;
    const at = (1 - (value - plot.y[0]) / (plot.y[1] - plot.y[0])) * height;

    if (
      Math.abs(at - acrossY) > 8 &&
      Math.abs(at - rowY) > NUMBER_SIZE &&
      at > (plot.yTitle === '' ? half + 2 : 24) &&
      at < height - half - 2
    ) {
      marks.push({
        text: written(value, y.step, comma),
        x: columnX,
        y: at,
        anchor: right ? 0 : 1,
      });
    }
  }

  if (plot.xTitle !== '') {
    marks.push({ text: plot.xTitle, x: width - 8, y: rowY, anchor: 1 });
  }

  if (plot.yTitle !== '') {
    // At the axis's left when there is no room at its right
    const left = upX + GAP + widthOf(plot.yTitle) > width;
    const x = left ? upX - GAP : upX + GAP;
    marks.push({ text: plot.yTitle, x, y: half + 5, anchor: left ? 1 : 0 });
  }

  return [...marks, ...labelsOf(plot, width, height, marks, { x, y }, comma)];
}

/**
 * valueWords
 *
 * Args:    value; step: how far apart the numbers of its axis are; comma: as marksOf's
 * Returns: the value as a mark says it, two digits finer than its axis's numbers, and no needless zero
 */
export function valueWords(value: number, step: number, comma = writesComma()): string {
  const text = written(Math.abs(value) < step * 1e-6 ? 0 : value, step / 100, comma);
  return text.includes('e') ? text : text.replace(/([.,]\d*?)0+$/u, '$1').replace(/[.,]$/u, '');
}

// The plot in small squares, each with how much a label over it would hide
const CELL = 4;
const HIDES_AXIS = 1;
const HIDES_CURVE = 6;
const HIDES_WORDS = 1000;

class Room {
  private readonly across: number;
  private readonly down: number;
  private readonly cells: Uint16Array;

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {
    this.across = Math.ceil(width / CELL);
    this.down = Math.ceil(height / CELL);
    this.cells = new Uint16Array(this.across * this.down);
  }

  line(x0: number, y0: number, x1: number, y1: number, hides: number): void {
    const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / CELL) + 1;

    for (let i = 0; i <= steps; i++) {
      const x = Math.floor((x0 + ((x1 - x0) * i) / steps) / CELL);
      const y = Math.floor((y0 + ((y1 - y0) * i) / steps) / CELL);

      if (x >= 0 && y >= 0 && x < this.across && y < this.down) {
        const at = y * this.across + x;
        this.cells[at] = Math.max(this.cells[at] ?? 0, hides);
      }
    }
  }

  // Words, from their left and around their middle
  words(left: number, middle: number, width: number): void {
    for (let y = middle - NUMBER_SIZE / 2; y <= middle + NUMBER_SIZE / 2; y += CELL / 2) {
      this.line(left, y, left + width, y, HIDES_WORDS);
    }
  }

  // What words there would hide; Infinity for words that would be cut
  cost(left: number, middle: number, width: number): number {
    const half = NUMBER_SIZE / 2 + 2;

    if (left < 4 || left + width > this.width - 4 || middle < half + 2) {
      return Infinity;
    }

    if (middle > this.height - half - 2) {
      return Infinity;
    }

    let sum = 0;

    for (let y = Math.floor((middle - half) / CELL); y <= (middle + half) / CELL; y++) {
      for (let x = Math.floor(left / CELL); x <= (left + width) / CELL; x++) {
        sum += this.cells[y * this.across + x] ?? 0;
      }
    }

    return sum;
  }
}

// How far a label stands from the place it is about
const BESIDE = 8;
// The places tried along a curve for its name
const TRIED = 24;

// The marks' values and the curves' names, each where it hides the least of the plot
function labelsOf(
  plot: Plot,
  width: number,
  height: number,
  numbers: readonly PlotMark[],
  steps: { x: Ticks; y: Ticks },
  comma: boolean,
): PlotMark[] {
  if (plot.marks.length === 0 && plot.names.every((name) => name === '')) {
    return [];
  }

  const room = new Room(width, height);
  room.line(0, height * (1 - zeroIn(plot.y)), width, height * (1 - zeroIn(plot.y)), HIDES_AXIS);
  room.line(width * zeroIn(plot.x), 0, width * zeroIn(plot.x), height, HIDES_AXIS);

  for (const points of plot.curves.flat()) {
    for (let at = 0; at + 3 < points.length; at += 2) {
      room.line(
        (points[at] ?? 0) * width,
        (1 - (points[at + 1] ?? 0)) * height,
        (points[at + 2] ?? 0) * width,
        (1 - (points[at + 3] ?? 0)) * height,
        HIDES_CURVE,
      );
    }
  }

  for (const { text, x, y, anchor } of numbers) {
    room.words(x - anchor * widthOf(text), y, widthOf(text));
  }

  const dots = plot.marks.map((mark) => dotOf(plot, mark, width, height));

  for (const [x, y] of dots) {
    room.words(x - RING / 2, y, RING);
  }

  const labels: PlotMark[] = [];
  // The best of the places around each point, the first ones preferred
  const place = (points: readonly (readonly [number, number])[], wide: number, most: number) => {
    let best: { left: number; y: number } | undefined;
    let least = most;

    points.forEach(([x, y], order) => {
      const up = NUMBER_SIZE / 2 + BESIDE;
      const around = [
        [x - wide / 2, y - up],
        [x + BESIDE, y - up],
        [x - BESIDE - wide, y - up],
        [x + BESIDE + 2, y],
        [x - BESIDE - 2 - wide, y],
        [x - wide / 2, y + up],
        [x + BESIDE, y + up],
        [x - BESIDE - wide, y + up],
      ] as const;

      around.forEach(([left, middle], turn) => {
        const cost = room.cost(left, middle, wide) + order * 0.5 + turn * 0.1;

        if (cost < least) {
          least = cost;
          best = { left, y: middle };
        }
      });
    });

    if (best) {
      room.words(best.left, best.y, wide);
    }

    return best;
  };

  plot.marks.forEach((mark, i) => {
    const between = comma ? '; ' : ', ';
    const text = `(${valueWords(mark.x, steps.x.step, comma)}${between}${valueWords(mark.y, steps.y.step, comma)})`;
    // Over other words it would be unread: its dot alone is left
    const at = place([dots[i] ?? [0, 0]], widthOf(text), HIDES_WORDS);

    if (at) {
      labels.push({ text, x: at.left, y: at.y, anchor: 0 });
    }
  });

  plot.names.forEach((name, curve) => {
    if (name === '') {
      return;
    }

    const lead = DASH + DASH_GAP;
    const at = place(
      placesOn(plot.curves[curve] ?? [], width, height),
      lead + widthOf(name),
      Infinity,
    );

    if (at) {
      labels.push({ text: name, x: at.left + lead, y: at.y, anchor: 0, curve });
    }
  });

  return labels;
}

// Places along a curve, from its right end
function placesOn(
  curve: readonly Float32Array<ArrayBuffer>[],
  width: number,
  height: number,
): [number, number][] {
  const places: [number, number][] = [];

  for (let i = 0; i < TRIED; i++) {
    const share = 1 - (i + 0.5) / TRIED;

    for (const points of curve) {
      for (let at = 0; at + 3 < points.length; at += 2) {
        const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points.subarray(at, at + 4);

        if (x0 <= share && share < x1) {
          const y = y0 + ((y1 - y0) * (share - x0)) / (x1 - x0);
          places.push([share * width, (1 - y) * height]);
        }
      }
    }
  }

  return places;
}

// Where a mark's dot is, from the area's top-left corner
const dotOf = (
  plot: Plot,
  mark: { x: number; y: number },
  width: number,
  height: number,
): [number, number] => [
  ((mark.x - plot.x[0]) / (plot.x[1] - plot.x[0])) * width,
  (1 - (mark.y - plot.y[0]) / (plot.y[1] - plot.y[0])) * height,
];

/**
 * segmentsOf
 *
 * Args:    plot; area: where it is in its block; words: where its words are, the same but for its border
 * Returns: its lines in the order they are drawn, SEGMENT_FLOATS a segment: the light squares, the squares, the axes,
 *          the curves, the dashes before their names, then the marks
 */
export function segmentsOf(
  plot: Plot,
  area: PlotArea,
  words: PlotArea = area,
): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  const { width, height } = area;
  const line = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thick: number,
    color: number,
  ): void => {
    out.push(area.x + x0, area.y + y0, area.x + x1, area.y + y1, thick, color);
  };

  if (Math.min(width, height) >= LEAST_SQUARED) {
    const x = ticksOf(plot.x[0], plot.x[1], width / ROOM_ACROSS);
    const y = ticksOf(plot.y[0], plot.y[1], height / ROOM_UP);

    for (const light of [true, false]) {
      const each = (ticks: Ticks, [from, to]: readonly [number, number], side: number) => {
        const step = light ? ticks.step / ticks.parts : ticks.step;
        const places: number[] = [];

        for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i++) {
          if (!light || i % ticks.parts !== 0) {
            places.push(((i * step - from) / (to - from)) * side);
          }
        }

        return places;
      };
      const color = light ? LIGHT_SQUARE : SQUARE;

      for (const at of each(x, plot.x, width)) {
        line(at, 0, at, height, 1, color);
      }

      for (const at of each(y, plot.y, height)) {
        line(0, height - at, width, height - at, 1, color);
      }
    }
  }

  const across = height * (1 - zeroIn(plot.y));
  const up = width * zeroIn(plot.x);
  line(0, across, width, across, AXIS_WIDTH, AXIS);
  line(up, 0, up, height, AXIS_WIDTH, AXIS);

  // A small plot's curve is thinner, so that its shape shows
  const thick = Math.min(CURVE_WIDTH, Math.max(Math.min(width, height) / 40, 1.25));

  plot.curves.forEach((curve, i) => {
    const color = CURVE_COLORS[i % CURVE_COLORS.length] ?? AXIS;

    for (const points of curve) {
      for (let at = 0; at + 3 < points.length; at += 2) {
        line(
          (points[at] ?? 0) * width,
          (1 - (points[at + 1] ?? 0)) * height,
          (points[at + 2] ?? 0) * width,
          (1 - (points[at + 3] ?? 0)) * height,
          thick,
          color,
        );
      }
    }
  });

  // The dashes stand where the words are laid out
  const [left, top] = [words.x - area.x, words.y - area.y];

  for (const { x, y, curve } of plot.names.some((name) => name !== '')
    ? marksOf(plot, words.width, words.height)
    : []) {
    if (curve !== undefined) {
      const start = left + x - DASH - DASH_GAP;
      const color = CURVE_COLORS[curve % CURVE_COLORS.length] ?? AXIS;
      line(start + 1.5, top + y, start + DASH - 1.5, top + y, 3, color);
    }
  }

  const small = Math.min(1, Math.max(Math.min(width, height) / 100, 0.4));

  for (const mark of plot.marks) {
    const [x, y] = dotOf(plot, mark, width, height);
    const color = mark.curve === undefined ? AXIS : CURVE_COLORS[mark.curve % CURVE_COLORS.length];
    line(x, y, x, y, RING * small, 0xffffff);
    line(x, y, x, y, DOT * small, color ?? AXIS);
  }

  return Float32Array.from(out);
}
