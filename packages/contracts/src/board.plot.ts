// A plot as a rich text's line holds it (docs/specs/plots-and-algebra.md, "Sending"): its axes and its curves'
// points, in characters of Unicode's private use, two a point. The server samples the curves and writes them
// (crates/applied-contracts/src/plot.rs, where the signs are said); the page reads them here and draws them,
// calculating nothing. The shared fixture (fixtures/plots.json) holds both sides to the same places.

/**
 * Plot
 *
 * Usage:  a plot to draw: each axis's two ends and title, its unit in it ("" for none); its curves, each its
 *         stretches, a stretch being x, y, x, y… as shares of the view from its bottom-left corner; the curves'
 *         names, "" for none; the places marked: their values, and their curve, undefined where two meet; how each
 *         curve is drawn and its colour's place in the plots' palette, a line in its own when left out; and the places
 *         named along x, which take the place of its numbers; and, when a step across is as long as one up, the part
 *         asked for, as shares of the whole: what is shown is it and what its block's shape adds around.
 */
export interface Plot {
  x: readonly [number, number];
  y: readonly [number, number];
  xTitle: string;
  yTitle: string;
  curves: Float32Array<ArrayBuffer>[][];
  names: string[];
  marks: { x: number; y: number; curve: number | undefined; exact?: [x: string, y: string] }[];
  shapes?: PlotShape[];
  labels?: { x: number; text: string }[];
  focus?: readonly [left: number, right: number, bottom: number, top: number];
}

/** How the server says a curve is drawn, in its order: boxes are two corners each, a slice its start and its share. */
const KINDS = ['line', 'dots', 'boxes', 'slices', 'hatch'] as const;

/** How a curve's points are drawn, and its colour: a place in the palette, INK for what is no data's own. */
export interface PlotShape {
  kind: (typeof KINDS)[number];
  color: number;
}

/** The colour of the axes: a median, a whisker. */
export const INK = 15;

const NUMBER = 0xe100;
const NUMBERS = 4096;
// The characters of an axis's end: the bits of a number, twelve each
const DIGITS = 6;
const CURVE = '\u{E030}';
const LIFT = '\u{E031}';
const UNIT = '\u{E032}';
const NAME = '\u{E033}';
const MARK = '\u{E034}';
const SHAPE = '\u{E035}';
const LABEL = '\u{E036}';
const FOCUS = '\u{E037}';

const digit = (text: string, at: number): number =>
  Math.min(Math.max((text.charCodeAt(at) || NUMBER) - NUMBER, 0), NUMBERS - 1);

function endOf(text: string, from: number): number {
  let bits = 0n;

  for (let i = DIGITS - 1; i >= 0; i--) {
    bits = (bits << 12n) | BigInt(digit(text, from + i));
  }

  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt.asUintN(64, bits));
  return view.getFloat64(0);
}

function stretchOf(text: string): Float32Array<ArrayBuffer> {
  const points = new Float32Array(text.length - (text.length % 2));

  for (let i = 0; i < points.length; i++) {
    points[i] = digit(text, i) / (NUMBERS - 1);
  }

  return points;
}

/**
 * readPlot
 *
 * Args:    text: what the server wrote of a plot
 * Returns: the plot; undefined for one that cannot be read
 */
export function readPlot(text: string): Plot | undefined {
  const [drawn = '', ...marks] = text.split(MARK);
  const [head = '', ...curves] = drawn.split(CURVE);
  const [x0, x1, y0, y1] = [0, 1, 2, 3].map((end) => endOf(head, end * DIGITS));
  const [said = '', ...labels] = head.slice(4 * DIGITS).split(LABEL);
  const [titles = '', focus] = said.split(FOCUS);
  const [xTitle = '', yTitle = ''] = titles.split(UNIT);
  const shapes = curves.map((curve, at): PlotShape =>
    curve.startsWith(SHAPE)
      ? { kind: KINDS[digit(curve, 1)] ?? 'line', color: digit(curve, 2) }
      : { kind: 'line', color: at },
  );

  if (
    x0 === undefined ||
    x1 === undefined ||
    y0 === undefined ||
    y1 === undefined ||
    !(x0 < x1 && y0 < y1 && Number.isFinite(x1 - x0) && Number.isFinite(y1 - y0))
  ) {
    return undefined;
  }

  return {
    x: [x0, x1],
    y: [y0, y1],
    xTitle,
    yTitle,
    curves: curves.map((curve, at) =>
      (curve.slice(curve.startsWith(SHAPE) ? 3 : 0).split(NAME)[0] ?? '')
        .split(LIFT)
        .map(stretchOf)
        .filter((points) => points.length > (shapes[at]?.kind === 'line' ? 2 : 0)),
    ),
    names: curves.map((curve) => curve.split(NAME)[1] ?? ''),
    shapes,
    ...(focus === undefined
      ? {}
      : {
          focus: [0, 1, 2, 3].map(
            (at) => digit(focus, at) / (NUMBERS - 1),
          ) as unknown as NonNullable<Plot['focus']>,
        }),
    labels: labels.map((label) => ({ x: endOf(label, 0), text: label.slice(DIGITS) })),
    marks: marks.map((mark) => {
      const curve = digit(mark, 2 * DIGITS);
      // What its values are exactly, √2, "" for one whose figures say it
      const [exactX = '', exactY = ''] = mark.slice(2 * DIGITS + 1).split(NAME);
      return {
        x: endOf(mark, 0),
        y: endOf(mark, DIGITS),
        curve: curve === 0 ? undefined : curve - 1,
        ...(mark.includes(NAME) ? { exact: [exactX, exactY] } : {}),
      };
    }),
  };
}
