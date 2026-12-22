// A plot as a rich text's line holds it (docs/specs/plots-and-algebra.md, "Sending"): its axes and its curves'
// points, in characters of Unicode's private use, two a point. The server samples the curves and writes them
// (crates/applied-contracts/src/plot.rs, where the signs are said); the page reads them here and draws them,
// calculating nothing. The shared fixture (fixtures/plots.json) holds both sides to the same places.

/**
 * Plot
 *
 * Usage:  a plot to draw: each axis's two ends and title, its unit in it ("" for none); its curves, each its
 *         stretches, a stretch being x, y, x, y… as shares of the view from its bottom-left corner; the curves'
 *         names, "" for none; and the places marked: their values, and their curve, undefined where two meet.
 */
export interface Plot {
  x: readonly [number, number];
  y: readonly [number, number];
  xTitle: string;
  yTitle: string;
  curves: Float32Array<ArrayBuffer>[][];
  names: string[];
  marks: { x: number; y: number; curve: number | undefined }[];
}

const NUMBER = 0xe100;
const NUMBERS = 4096;
// The characters of an axis's end: the bits of a number, twelve each
const DIGITS = 6;
const CURVE = '\u{E030}';
const LIFT = '\u{E031}';
const UNIT = '\u{E032}';
const NAME = '\u{E033}';
const MARK = '\u{E034}';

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
  const [xTitle = '', yTitle = ''] = head.slice(4 * DIGITS).split(UNIT);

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
    curves: curves.map((curve) =>
      (curve.split(NAME)[0] ?? '')
        .split(LIFT)
        .map(stretchOf)
        .filter((points) => points.length > 2),
    ),
    names: curves.map((curve) => curve.split(NAME)[1] ?? ''),
    marks: marks.map((mark) => {
      const curve = digit(mark, 2 * DIGITS);
      return {
        x: endOf(mark, 0),
        y: endOf(mark, DIGITS),
        curve: curve === 0 ? undefined : curve - 1,
      };
    }),
  };
}
