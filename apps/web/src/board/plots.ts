// A plot placed in its block (docs/specs/plots-and-algebra.md, item 15b, "squared paper"): where the squares, the
// axes, their numbers and the curves go, in board units from the block's top-left corner. Apart from PixiJS, so it is
// unit tested without a GPU; board-plots.ts draws the lines, the texts' two painters the numbers.
import { LINE_NAME, parseLines, PLOT_MARK } from '@applied/contracts/rich-text';
import { INK, readPlot, type Plot, type PlotShape } from '@applied/contracts/plot';

/** The colours of the curves in their order: blue, orange, green, violet (the plots' own palette), then paler. */
export const CURVE_COLORS = [
  0x3366d6, 0xe8590c, 0x2f9e5b, 0x7048e8, 0x8fabe8, 0xf3a878, 0x86cba1, 0xb09af1,
] as const;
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

/**
 * The numbers of a segment of a line: its two ends, its width, and its colour as 0xrrggbb. A width under zero is a
 * filled shape: FILLED, a box between its two ends; FILLED_SLICE less a share of a turn, a slice of a disc of that
 * share, its two ends being its centre, then its radius and where it starts, clockwise from the top, in turns.
 */
export const SEGMENT_FLOATS = 6;
export const FILLED = -0.5;
export const FILLED_SLICE = -1;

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

// A dot of a cloud: with a ring when there are few of them, smaller when there are many
const CLOUD_DOT = 6.5;
const FEW_DOTS = 200;
// How much of its colour a box is filled with, and the line around it
const TINT = 0.32;
const OUTLINE = 1.5;
// The slanted lines that fill a region
const HATCH_TINT = 0.5;
const HATCH_WIDTH = 1.25;
// A curve's name: how wide a line of it is before the next, unless the plot is wide, how many, and from one to the next
const NAME_WIDTH = 180;
const NAME_LINES = 3;
const NAME_STEP = NUMBER_SIZE + 3;
// The names around a pie: how far, and the least room for them
const SLICE_GAP = 8;

const shapeOf = (plot: Plot, curve: number): PlotShape =>
  plot.shapes?.[curve] ?? { kind: 'line', color: curve };

/** The colour of a curve, as 0xrrggbb. */
export const colorOf = (plot: Plot, curve: number): number => {
  const { color } = shapeOf(plot, curve);
  return color === INK ? AXIS : (CURVE_COLORS[color % CURVE_COLORS.length] ?? AXIS);
};

/** Whether a plot is a pie, which has no axes: nothing in it is zoomed. */
export const isPie = (plot: Plot): boolean =>
  plot.shapes?.some(({ kind }) => kind === 'slices') ?? false;

// A colour on white, as opaque
function tinted(color: number, share: number): number {
  const mix = (shift: number): number =>
    Math.round(255 + (((color >> shift) & 255) - 255) * share) << shift;
  return mix(16) | mix(8) | mix(0);
}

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
 * shownIn
 *
 * Args:    plot; width, height: the sides of where it is drawn
 * Returns: it as it is seen there: itself, or, when a step across is as long as one up, the part it asks for and what
 *          the place's shape adds around, its points shares of that, some of them past its sides (plot.rs's shown_in
 *          does the same for the thumbnails)
 */
export function shownIn(plot: Plot, width: number, height: number): Plot {
  const part = partShown(plot, width, height);

  if (!part) {
    return plot;
  }

  const [left, right, bottom, top] = part;
  const rest = { ...plot };
  delete rest.focus;
  const ends = ([from, to]: readonly [number, number], low: number, high: number) =>
    [from + (to - from) * low, from + (to - from) * high] as const;

  return {
    ...rest,
    x: ends(plot.x, left, right),
    y: ends(plot.y, bottom, top),
    curves: plot.curves.map((curve) =>
      curve.map((points) =>
        points.map((share, i) =>
          i % 2 === 0 ? (share - left) / (right - left) : (share - bottom) / (top - bottom),
        ),
      ),
    ),
  };
}

/**
 * partShown
 *
 * Args:    plot; width, height: the sides of where it is drawn
 * Returns: the part of a round plot seen there, left, right, bottom and top as shares of the whole; undefined for a
 *          plot that is shown whole, stretched to its place
 */
export function partShown(
  { focus, x, y }: Plot,
  width: number,
  height: number,
): readonly [number, number, number, number] | undefined {
  if (!focus || !(width > 0 && height > 0)) {
    return undefined;
  }

  const [left, right, bottom, top] = focus;
  const wide = x[1] - x[0];
  const tall = y[1] - y[0];
  const across = Math.max((right - left) * wide, ((top - bottom) * tall * width) / height);
  const half = across / wide / 2;
  const up = (across * height) / width / tall / 2;
  const [middle, level] = [(left + right) / 2, (bottom + top) / 2];
  return [middle - half, middle + half, level - up, level + up];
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
export const writesComma = (): boolean => (0.5).toLocaleString().includes(',');

// Where an axis stands: at zero, or at the side of the view that is nearest to it
const zeroIn = ([from, to]: readonly [number, number]): number =>
  Math.min(Math.max(-from / (to - from), 0), 1);

// Named places are no numbers: the axis beside them is at the left
const uprightAt = (plot: Plot): number => (plot.labels?.length ? 0 : zeroIn(plot.x));

/**
 * shortened
 *
 * Args:    text; room: how wide it may be, in board units; size: its letters'
 * Returns: the text, its end left out behind an ellipsis when it is wider
 */
export function shortened(text: string, room: number, size = NUMBER_SIZE): string {
  const most = Math.max(Math.floor((room / widthOf('n')) * (NUMBER_SIZE / size)), 1);
  return text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;
}

// A name on as few lines as its room allows, cut between its words when it can; the last one is shortened
function linesOf(name: string, room: number): string[] {
  const most = Math.max(Math.floor(room / widthOf('n')), 1);
  const lines: string[] = [];
  // How good a fit is stays in one piece
  let rest = name.replace('R² = ', 'R²\u00A0=\u00A0');

  while (rest.length > most && lines.length < NAME_LINES - 1) {
    const space = rest.lastIndexOf(' ', most);
    const end = space > most / 2 ? space : most;
    lines.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }

  return [...lines, shortened(rest, room)].map((line) => line.replaceAll('\u00A0', ' '));
}

// A slice as it is written: its name and its share
const sliceText = (name: string, share: number): string => {
  const percent = share < 0.005 ? '< 1 %' : `${String(Math.round(share * 100))} %`;
  return name === '' ? percent : `${name}: ${percent}`;
};

const sliceOf = (plot: Plot, curve: number): readonly [start: number, share: number] => {
  const [start = 0, share = 0] = plot.curves[curve]?.[0] ?? [];
  return [start, share];
};

// A pie's disc, with room for its names around
function discOf(plot: Plot, width: number, height: number): { x: number; y: number; r: number } {
  const named = Math.min(width, height * 1.4) >= LEAST_NUMBERED;
  const texts = plot.names.map((name, curve) => sliceText(name, sliceOf(plot, curve)[1]));
  const longest = Math.max(...texts.map((text) => widthOf(text)), 0) + SLICE_GAP + 4;
  const whole = Math.min(width, height) / 2 - 6;
  const r = named ? Math.min(height / 2 - NUMBER_SIZE - SLICE_GAP - 2, width / 2 - longest) : whole;
  return { x: width / 2, y: height / 2, r: Math.max(r, whole * 0.45) };
}

// The names of a pie's slices with their shares, around it, those without room left out
function sliceNames(plot: Plot, width: number, height: number): PlotMark[] {
  const { x, y, r } = discOf(plot, width, height);
  const marks: PlotMark[] = [];

  plot.names.forEach((name, curve) => {
    const [start, share] = sliceOf(plot, curve);
    const turn = (start + share / 2) * 2 * Math.PI;
    const [across, down] = [Math.sin(turn), -Math.cos(turn)];
    const anchor = across > 0.2 ? 0 : across < -0.2 ? 1 : 0.5;
    const left = x + across * (r + SLICE_GAP);
    const room = anchor === 0.5 ? width : anchor === 0 ? width - left : left;
    const mark = {
      // In a narrow block a long name is cut, and its share is kept
      text: sliceText(shortened(name, room - 4 - widthOf(sliceText(' ', share))), share),
      x: left,
      y: y + down * (r + SLICE_GAP + (anchor === 0.5 ? NUMBER_SIZE / 2 : 0)),
      anchor,
    };

    if (share > 0 && marks.every((other) => !overlap(mark, other))) {
      marks.push(mark);
    }
  });

  return marks;
}

function overlap(a: PlotMark, b: PlotMark): boolean {
  const left = ({ text, x, anchor }: PlotMark): number => x - widthOf(text) * anchor;
  return (
    Math.abs(a.y - b.y) < NUMBER_SIZE + 2 &&
    left(a) < left(b) + widthOf(b.text) + 6 &&
    left(b) < left(a) + widthOf(a.text) + 6
  );
}

// The names of the places along x, cut to the room from one to the next
function placeNames(plot: Plot, width: number, height: number): PlotMark[] {
  const labels = plot.labels ?? [];
  const wide = plot.x[1] - plot.x[0];
  const room = width / wide - 6;
  const most = Math.max(Math.floor(room / widthOf('n')), 3);
  const under = height * (1 - zeroIn(plot.y)) + GAP + NUMBER_SIZE / 2;
  // At the foot when bars go down, or when there is no room under the axis
  const down = plot.curves.some(
    (curve, at) =>
      shapeOf(plot, at).kind === 'boxes' &&
      curve.some((points) => points.some((y, i) => i % 4 === 1 && y < zeroIn(plot.y) - 1e-3)),
  );
  const foot = height - GAP - NUMBER_SIZE / 2;
  const marks: PlotMark[] = [];

  for (const { x, text } of labels) {
    const at = ((x - plot.x[0]) / wide) * width;
    const letters = Array.from(text);
    const mark = {
      text: letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : text,
      x: at,
      y: down ? foot : Math.min(under, foot),
      anchor: 0.5,
    };
    const last = marks.at(-1);

    if (text !== '' && at > 0 && at < width && !(last && overlap(mark, last))) {
      marks.push(mark);
    }
  }

  return marks;
}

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

  if (isPie(plot)) {
    return sliceNames(plot, width, height);
  }

  const marks: PlotMark[] = placeNames(plot, width, height);
  const titleRoom = plot.xTitle === '' ? 12 : widthOf(plot.xTitle) + 22;
  const half = NUMBER_SIZE / 2;
  const acrossY = height * (1 - zeroIn(plot.y));
  const upX = width * uprightAt(plot);
  // Under the axis, or over it when there is no room under
  const under = acrossY + GAP + half;
  const rowY = under + half > height - 2 ? acrossY - GAP - half : under;
  // At its left, or at its right when there is no room
  const right = upX < 30;
  const columnX = right ? upX + GAP : upX - GAP;
  const x = ticksOf(plot.x[0], plot.x[1], width / ROOM_ACROSS);
  const y = ticksOf(plot.y[0], plot.y[1], height / ROOM_UP);

  for (let i = 0; i < (plot.labels?.length ? 0 : x.count); i++) {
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

/** Words around a plot, of one size and face: `medium` for a weight of 500, not the text's, `italic` for a letter. */
export interface PlotWords {
  size: number;
  medium: boolean;
  italic: boolean;
  marks: PlotMark[];
}

/**
 * wordsIn
 *
 * Args:    text, place: as plotAreaOf's
 * Returns: the plot's place and its words, for the texts' painters; undefined for a text that holds none
 */
export function wordsIn(
  text: string,
  ...place: Parameters<typeof plotAreaOf> extends [string, ...infer Rest] ? Rest : never
): { area: PlotArea; words: PlotWords[] } | undefined {
  const plot = plotIn(text);

  if (!plot) {
    return undefined;
  }

  const area = plotAreaOf(text, ...place);
  const marks = marksOf(shownIn(plot, area.width, area.height), area.width, area.height);
  return { area, words: [{ size: NUMBER_SIZE, medium: false, italic: false, marks }] };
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
  room.line(width * uprightAt(plot), 0, width * uprightAt(plot), height, HIDES_AXIS);

  for (const [curve, points] of plot.curves.flatMap((each, at) =>
    each.map((points) => [at, points] as const),
  )) {
    if (shapeOf(plot, curve).kind === 'hatch') {
      continue;
    }

    if (shapeOf(plot, curve).kind === 'boxes') {
      for (const { left, right, top, foot } of boxesOf(points, width, height)) {
        for (let y = top; y <= foot; y += CELL) {
          room.line(left, y, right, y, HIDES_CURVE);
        }
      }

      continue;
    }

    if (shapeOf(plot, curve).kind === 'dots') {
      for (let at = 0; at < points.length; at += 2) {
        const [x, y] = [(points[at] ?? 0) * width, (1 - (points[at + 1] ?? 0)) * height];
        room.line(x - DOT / 2, y, x + DOT / 2, y, HIDES_CURVE);
      }

      continue;
    }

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
  const place = (
    points: readonly (readonly [number, number])[],
    wide: number,
    most: number,
    lines = 1,
  ) => {
    const middles = Array.from({ length: lines }, (_, i) => (i - (lines - 1) / 2) * NAME_STEP);
    let best: { left: number; y: number } | undefined;
    let least = most;

    points.forEach(([x, y], order) => {
      const up = NUMBER_SIZE / 2 + BESIDE + ((lines - 1) / 2) * NAME_STEP;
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
        const hidden = middles.reduce((sum, by) => sum + room.cost(left, middle + by, wide), 0);
        const cost = hidden + order * 0.5 + turn * 0.1;

        if (cost < least) {
          least = cost;
          best = { left, y: middle };
        }
      });
    });

    if (best) {
      for (const by of middles) {
        room.words(best.left, best.y + by, wide);
      }

      best.y += middles[0] ?? 0;
    }

    return best;
  };

  plot.marks.forEach((mark, i) => {
    const between = comma ? '; ' : ', ';
    const [across = '', up = ''] = mark.exact ?? [];
    const text = `(${across || valueWords(mark.x, steps.x.step, comma)}${between}${up || valueWords(mark.y, steps.y.step, comma)})`;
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
    const lines = linesOf(name, Math.min(Math.max(NAME_WIDTH, width / 2), width - 10 - lead));
    const own = plot.curves[curve] ?? [];
    const at = place(
      shapeOf(plot, curve).kind === 'boxes'
        ? placesOver(own, width, height)
        : placesOn(own, width, height),
      lead + Math.max(...lines.map(widthOf)),
      Infinity,
      lines.length,
    );

    if (at) {
      lines.forEach((text, i) => {
        // The first one is after the dash of its colour
        const mark = { text, x: at.left + lead, y: at.y + i * NAME_STEP, anchor: 0 };
        labels.push(i === 0 ? { ...mark, curve } : mark);
      });
    }
  });

  return labels;
}

// The boxes of a run of corners, two each, from the area's top-left corner
function boxesOf(
  points: Float32Array<ArrayBuffer>,
  width: number,
  height: number,
): { left: number; right: number; top: number; foot: number }[] {
  return Array.from({ length: Math.floor(points.length / 4) }, (_, i) => {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points.subarray(4 * i, 4 * i + 4);
    return {
      left: Math.min(x0, x1) * width,
      right: Math.max(x0, x1) * width,
      top: (1 - Math.max(y0, y1)) * height,
      foot: (1 - Math.min(y0, y1)) * height,
    };
  });
}

// Places over bars, from the tallest
const placesOver = (
  bars: readonly Float32Array<ArrayBuffer>[],
  width: number,
  height: number,
): [number, number][] =>
  bars
    .flatMap((points) => boxesOf(points, width, height))
    .sort((a, b) => a.top - b.top)
    .slice(0, TRIED)
    .map(({ left, right, top }) => [(left + right) / 2, top]);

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

        if ((x0 <= share && share < x1) || (x1 <= share && share < x0)) {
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

  if (Math.min(width, height) >= LEAST_SQUARED && !isPie(plot)) {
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

      for (const at of plot.labels?.length ? [] : each(x, plot.x, width)) {
        line(at, 0, at, height, 1, color);
      }

      for (const at of each(y, plot.y, height)) {
        line(0, height - at, width, height - at, 1, color);
      }
    }
  }

  const across = height * (1 - zeroIn(plot.y));
  const up = width * uprightAt(plot);

  if (isPie(plot)) {
    const { x, y, r } = discOf(plot, width, height);
    plot.curves.forEach((curve, i) => {
      const [start = 0, share = 0] = curve[0] ?? [];
      line(x, y, r, start, FILLED_SLICE - share, colorOf(plot, i));
      // A slice's radius is no place: the area's corner is not added to it
      out[out.length - SEGMENT_FLOATS + 2] = r;
      out[out.length - SEGMENT_FLOATS + 3] = start;
    });

    // White between two slices
    for (const [start = 0, share = 0] of plot.curves.map((curve) => curve[0] ?? [])) {
      if (share > 0 && share < 1) {
        const turn = start * 2 * Math.PI;
        line(x, y, x + Math.sin(turn) * r, y - Math.cos(turn) * r, 2, 0xffffff);
      }
    }

    return Float32Array.from(out);
  }

  // A region's slanted lines, thin and pale, under everything
  plot.curves.forEach((curve, i) => {
    for (const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] of shapeOf(plot, i).kind === 'hatch' ? curve : []) {
      const color = tinted(colorOf(plot, i), HATCH_TINT);
      line(x0 * width, (1 - y0) * height, x1 * width, (1 - y1) * height, HATCH_WIDTH, color);
    }
  });

  // The boxes under the axes, each filled then lined
  plot.curves.forEach((curve, i) => {
    if (shapeOf(plot, i).kind !== 'boxes') {
      return;
    }

    const color = colorOf(plot, i);

    for (const points of curve) {
      for (let at = 0; at + 3 < points.length; at += 4) {
        const [left = 0, low = 0, right = 0, high = 0] = points.subarray(at, at + 4);
        const [x0, x1] = [left * width, right * width];
        const [y0, y1] = [(1 - high) * height, (1 - low) * height];

        if (y1 - y0 > 0.5) {
          line(x0, y0, x1, y1, FILLED, tinted(color, TINT));
          line(x0, y1, x0, y0, OUTLINE, color);
          line(x0, y0, x1, y0, OUTLINE, color);
          line(x1, y0, x1, y1, OUTLINE, color);
          line(x1, y1, x0, y1, OUTLINE, color);
        }
      }
    }
  });
  line(0, across, width, across, AXIS_WIDTH, AXIS);
  line(up, 0, up, height, AXIS_WIDTH, AXIS);

  // A small plot's curve is thinner, so that its shape shows
  const thick = Math.min(CURVE_WIDTH, Math.max(Math.min(width, height) / 40, 1.25));

  plot.curves.forEach((curve, i) => {
    const { kind } = shapeOf(plot, i);
    const color = colorOf(plot, i);

    if (kind === 'dots') {
      const few = curve.reduce((sum, points) => sum + points.length / 2, 0) <= FEW_DOTS;
      const size = Math.min(Math.max(Math.min(width, height) / 30, 2), few ? CLOUD_DOT : 4);

      for (const points of curve) {
        for (let at = 0; at + 1 < points.length; at += 2) {
          const [x, y] = [(points[at] ?? 0) * width, (1 - (points[at + 1] ?? 0)) * height];

          if (few) {
            line(x, y, x, y, size + 2, 0xffffff);
          }

          line(x, y, x, y, size, color);
        }
      }
    }

    for (const points of kind === 'line' ? curve : []) {
      for (let at = 0; at + 3 < points.length; at += 2) {
        line(
          (points[at] ?? 0) * width,
          (1 - (points[at + 1] ?? 0)) * height,
          (points[at + 2] ?? 0) * width,
          (1 - (points[at + 3] ?? 0)) * height,
          shapeOf(plot, i).color === INK ? Math.min(thick, 2) : thick,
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
      const color = colorOf(plot, curve);
      line(start + 1.5, top + y, start + DASH - 1.5, top + y, 3, color);
    }
  }

  const small = Math.min(1, Math.max(Math.min(width, height) / 100, 0.4));

  for (const mark of plot.marks) {
    const [x, y] = dotOf(plot, mark, width, height);
    const color = mark.curve === undefined ? AXIS : colorOf(plot, mark.curve);
    line(x, y, x, y, RING * small, 0xffffff);
    line(x, y, x, y, DOT * small, color);
  }

  return Float32Array.from(out);
}
