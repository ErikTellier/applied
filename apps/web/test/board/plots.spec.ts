// A plot placed in its block (docs/specs/plots-and-algebra.md, item 15b): its numbers, its squares, its axes and its
// curves, and what a small block leaves out.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Plot } from '@applied/contracts/plot';
import { plotCode } from '../../src/board/plot-code.js';
import {
  CURVE_COLORS,
  FILLED,
  marksOf,
  plotAreaOf,
  plotIn,
  SEGMENT_FLOATS,
  segmentsOf,
  shownIn,
  ticksOf,
} from '../../src/board/plots.js';
import { layoutText } from '../../src/board/text-layout.js';

const [{ text: WRITTEN }] = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/plots.json', import.meta.url),
    'utf8',
  ),
) as [{ text: string }];

const plot = (more: Partial<Plot> = {}): Plot => ({
  x: [-10, 10],
  y: [-1.2, 1.2],
  xTitle: '',
  yTitle: '',
  names: [],
  marks: [],
  curves: [[Float32Array.of(0, 0, 0.5, 1, 1, 0)]],
  ...more,
});
// What lays a text out finds the plots' code there
beforeAll(() => plotCode.ask());

const BOX = { across: 1, down: 1, lower: 0 };
const texts = (one: Plot, width = 320, height = 220): string[] =>
  marksOf(one, width, height, false).map(({ text }) => text);

describe('ticksOf', () => {
  it('puts the numbers one, two or five of a power of ten apart', () => {
    expect(ticksOf(-10, 10, 6)).toEqual({ first: -10, step: 5, count: 5, parts: 5 });
    expect(ticksOf(0, 1, 6)).toMatchObject({ step: 0.2, count: 6, parts: 4 });
    expect(ticksOf(0.3, 1.7, 2)).toMatchObject({ first: 1, step: 1, count: 1 });
  });
});

describe('marksOf', () => {
  it('writes the numbers along the axes, never the corner', () => {
    expect(texts(plot())).toEqual(['−5', '5', '−1.0', '−0.5', '0.5', '1.0']);
    expect(marksOf(plot(), 320, 220, true)[3]?.text).toBe('−0,5');
  });

  it('writes the units at the ends', () => {
    expect(texts(plot({ xTitle: 's', yTitle: 'm' })).slice(-2)).toEqual(['s', 'm']);
  });

  it('keeps every number inside, the axes out of the view too', () => {
    for (const y of [[5, 9] as const, [-9, -5] as const, [0, 4] as const]) {
      for (const mark of marksOf(plot({ x: [3, 8], y }), 320, 220)) {
        expect(mark.x).toBeGreaterThan(0);
        expect(mark.y).toBeGreaterThan(4);
        expect(mark.y).toBeLessThan(216);
      }
    }
  });

  it('writes none in a small block', () => {
    expect(texts(plot(), 100, 60)).toEqual([]);
  });

  it('writes the very large and the very small by their powers', () => {
    expect(texts(plot({ y: [0, 4e7] }))).toContain('2e7');
  });
});

describe("the curves' names and the marks", () => {
  const down = [Float32Array.of(0, 1, 1, 0)];
  const up = [Float32Array.of(0, 0, 1, 1)];
  const two = plot({
    curves: [down, up],
    names: ['f', 'sin(x)'],
    marks: [{ x: 0, y: 0, curve: undefined }],
  });
  const labels = marksOf(two, 320, 220, false).slice(-3);

  it('writes a value beside its mark, then each name, one over none other', () => {
    expect(labels.map(({ text }) => text)).toEqual(['(0, 0)', 'f', 'sin(x)']);
    expect(labels.map(({ curve }) => curve)).toEqual([undefined, 0, 1]);
    const all = marksOf(two, 320, 220, false);

    all.forEach((one, i) => {
      for (const other of all.slice(i + 1)) {
        const left = ({ text, x, anchor }: typeof one) => x - anchor * text.length * 6;
        const apart =
          Math.abs(one.y - other.y) >= 11 ||
          left(one) + one.text.length * 6 <= left(other) ||
          left(other) + other.text.length * 6 <= left(one);
        expect(apart, `${one.text} and ${other.text}`).toBe(true);
      }
    });
  });

  it('puts a name beside its own curve, not on it', () => {
    const name = labels[1];
    const x = (name?.x ?? 0) / 320;
    const far = Math.abs((name?.y ?? 0) - x * 220);
    expect(far).toBeGreaterThan(6);
    expect(far).toBeLessThan(40);
  });

  it('lays a long name on several lines, and cuts it only without the room', () => {
    const name = 'sin(x)·cos(2x) + 3sin(x / 2) - cos(x)² + ln(x² + 1)·cos(3x)';
    const words = (width: number) =>
      marksOf(plot({ curves: [down], names: [name] }), width, 220, false).filter(
        ({ text, curve }) => curve === 0 || /[a-z]/u.test(text),
      );
    const lines = words(320);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(({ text }) => text).join(' ')).toBe(name);
    // One dash of its colour, before the first line, and the others under it
    expect(lines.map(({ curve }) => curve)).toEqual([0, ...lines.slice(1).map(() => undefined)]);
    expect(new Set(lines.map(({ x }) => x)).size).toBe(1);
    const fit = 'y = 0.00417x⁴ - 0.0503x³ + 0.387x² - 0.154x + 2.53, R² = 1';
    const last = marksOf(plot({ curves: [down], names: [fit] }), 320, 220, false).at(-1);
    expect(last?.text).toMatch(/R² = 1$/u);
    // Cut, not left out, in a narrow block
    const narrow = words(130);
    expect(narrow).toHaveLength(3);
    expect(narrow.at(-1)?.text).toMatch(/…$/u);
  });

  it('names bars of whole numbers over their tallest', () => {
    // One run of corners, two a bar
    const bars = (from: number) => [
      Float32Array.of(
        ...[from, 0, from + 0.1, 0.3],
        ...[from + 0.1, 0, from + 0.2, 0.7],
        ...[from + 0.2, 0, from + 0.3, 0.2],
      ),
    ];
    const both = plot({
      curves: [bars(0.1), bars(0.6)],
      names: ['one', 'other'],
      shapes: [
        { kind: 'boxes', color: 0 },
        { kind: 'boxes', color: 1 },
      ],
    });
    const [one, other] = marksOf(both, 320, 220, false).slice(-2);
    expect([one?.text, other?.text]).toEqual(['one', 'other']);
    expect(Math.abs((one?.x ?? 0) - 0.25 * 320)).toBeLessThan(50);
    expect(Math.abs((other?.x ?? 0) - 0.75 * 320)).toBeLessThan(50);
    expect(Math.max(one?.y ?? 220, other?.y ?? 220)).toBeLessThan(0.3 * 220);
  });

  it('writes the values finer than the axes, with this PC its comma', () => {
    const one = plot({ marks: [{ x: 1.41421, y: -0.3028, curve: 0 }] });
    expect(texts(one).at(-1)).toBe('(1.41, −0.303)');
    expect(marksOf(one, 320, 220, true).at(-1)?.text).toBe('(1,41; −0,303)');
  });

  it('writes a value known exactly as it is', () => {
    const marks = [{ x: 1.41421, y: 0, curve: 0, exact: ['√2', ''] as [string, string] }];
    expect(texts(plot({ marks })).at(-1)).toMatch(/^\(√2, 0/u);
  });

  it('draws a dot ringed in white, and no words in a small block', () => {
    const all = segmentsOf(two, { x: 0, y: 0, width: 100, height: 60 });
    const last = [...all.subarray(-2 * SEGMENT_FLOATS)];
    expect(last.slice(0, 4)).toEqual([50, 30, 50, 30]);
    expect(last[5]).toBe(0xffffff);
    expect(texts(two, 100, 60)).toEqual([]);
  });
});

describe('segmentsOf', () => {
  const lines = (one: Plot, width: number, height: number): number[][] => {
    const all = segmentsOf(one, { x: 10, y: 20, width, height });
    return Array.from({ length: all.length / SEGMENT_FLOATS }, (_, i) => [
      ...all.subarray(i * SEGMENT_FLOATS, (i + 1) * SEGMENT_FLOATS),
    ]);
  };

  it('draws the curves last, upwards, from the area corner', () => {
    const drawn = lines(plot(), 300, 200);
    expect(drawn.at(-2)).toEqual([10, 220, 160, 20, 2.75, CURVE_COLORS[0]]);
    expect(drawn.at(-1)).toEqual([160, 20, 310, 220, 2.75, CURVE_COLORS[0]]);
  });

  it('leaves the squares out of a tiny block', () => {
    // The two axes and the curve's two segments
    expect(lines(plot(), 60, 40)).toHaveLength(4);
    expect(lines(plot(), 300, 200).length).toBeGreaterThan(20);
  });

  it('gives each curve its colour', () => {
    const one = [Float32Array.of(0, 0, 1, 1)];
    const colors = lines(plot({ curves: [one, one, one] }), 60, 40).map((line) => line[5]);
    expect(colors.slice(-3)).toEqual(CURVE_COLORS.slice(0, 3));
  });
});

describe("a block's plot", () => {
  const text = `\u{E001}Wave\n\u{E008}${WRITTEN}`;

  it('is read from its text, once', () => {
    expect(plotIn('Wave')).toBeUndefined();
    expect(plotIn(text)?.x).toEqual([-10, 10]);
    expect(plotIn(text)).toBe(plotIn(text));
  });

  it('fills its block, under its title', () => {
    const bare = plotAreaOf(`\u{E008}${WRITTEN}`, 300, 200, 16, BOX, 1);
    expect(bare).toEqual({ x: 1, y: 1, width: 298, height: 198 });
    const titled = plotAreaOf(text, 300, 200, 16, BOX, 1);
    expect(titled).toEqual({ x: 1, y: 32, width: 298, height: 167 });
  });

  it('has its title and its numbers laid out over the whole block', () => {
    const layout = layoutText(text, 1, 320, 220, (one) => one.length / 2, 0, 1, true);
    expect(layout.rows?.map((row) => row.text)).toEqual(['Wave', '']);
    expect(layout.blockHeight).toBeCloseTo(220);
    expect(layout.rows?.[1]?.marks?.length).toBeGreaterThan(4);
  });
});

// What is drawn of lists: how the server says it, in shares of the view
const stats = (own: Partial<Plot>): Plot => ({
  x: [0, 4],
  y: [0, 10],
  xTitle: '',
  yTitle: '',
  curves: [],
  names: own.curves?.map(() => '') ?? [],
  marks: [],
  ...own,
});
const rowsOf = (plot: Plot): number[][] => {
  const segments = segmentsOf(plot, { x: 10, y: 20, width: 300, height: 200 });
  return Array.from({ length: segments.length / SEGMENT_FLOATS }, (_, i) => [
    ...segments.subarray(i * SEGMENT_FLOATS, (i + 1) * SEGMENT_FLOATS),
  ]);
};

describe('what is drawn of lists', () => {
  const bars = stats({
    curves: [[Float32Array.of(0.25, 0, 0.5, 0.5)]],
    shapes: [{ kind: 'boxes', color: 0 }],
    labels: [
      { x: 1.5, text: 'Red' },
      { x: 3, text: 'A very long name for so small a bar' },
    ],
  });

  it('fills a box, lines it, and names its place instead of numbering it', () => {
    const rows = rowsOf(bars);
    expect(rows.filter(([, , , , width = 0]) => width < 0)).toEqual([
      [85, 120, 160, 220, FILLED, expect.any(Number)],
    ]);
    expect(rows.filter((row) => row[5] === CURVE_COLORS[0])).toHaveLength(4);
    const marks = marksOf(bars, 300, 200, false);
    expect(marks.slice(0, 2).map(({ text }) => text)).toEqual(['Red', 'A very lon…']);
    expect(marks.map(({ text }) => text)).not.toContain('1');
  });

  it('draws a dot alone, in the ink when it is no data', () => {
    const cloud = stats({
      curves: [[Float32Array.of(0.5, 0.5)]],
      shapes: [{ kind: 'dots', color: 15 }],
    });
    expect(rowsOf(cloud).at(-1)?.slice(0, 4)).toEqual([160, 120, 160, 120]);
    expect(rowsOf(cloud).at(-1)?.[5]).toBe(0x1d2128);
  });

  it('draws a pie without axes, its names around it with their shares', () => {
    const pie = stats({
      curves: [[Float32Array.of(0, 0.75)], [Float32Array.of(0.75, 0.25)]],
      names: ['Rent', 'Food'],
      shapes: [
        { kind: 'slices', color: 0 },
        { kind: 'slices', color: 1 },
      ],
    });
    const rows = rowsOf(pie);
    expect(rows.slice(0, 2).map((row) => row[4])).toEqual([-1.75, -1.25]);
    expect(rows[0]?.slice(0, 2)).toEqual([160, 120]);
    // Two slices, and the white between them
    expect(rows).toHaveLength(4);
    expect(marksOf(pie, 300, 200).map(({ text }) => text)).toEqual(['Rent: 75 %', 'Food: 25 %']);
  });

  it('leaves room for the shares too, in a narrow block', () => {
    const pie = stats({
      curves: [[Float32Array.of(0, 0.5)], [Float32Array.of(0.5, 0.5)]],
      names: ['Red ones', 'Blue ones'],
      shapes: [
        { kind: 'slices', color: 0 },
        { kind: 'slices', color: 1 },
      ],
    });

    for (const { text, x, anchor } of marksOf(pie, 260, 220)) {
      const wide = text.length * 6;
      expect(x - anchor * wide).toBeGreaterThan(0);
      expect(x + (1 - anchor) * wide).toBeLessThan(260);
    }
  });

  it('says a slice too thin for a percent', () => {
    const thin = stats({
      curves: [[Float32Array.of(0, 0.999)], [Float32Array.of(0.999, 0.001)]],
      names: ['Most', 'Rest'],
      shapes: [
        { kind: 'slices', color: 0 },
        { kind: 'slices', color: 1 },
      ],
    });
    expect(marksOf(thin, 300, 200).map(({ text }) => text)).toEqual(['Most: 100 %', 'Rest: < 1 %']);
  });
});

describe('shownIn', () => {
  // A circle of radius 1, twice as wide a view around it
  const round = plot({
    x: [-2, 2],
    y: [-2, 2],
    focus: [0.25, 0.75, 0.25, 0.75],
    curves: [[Float32Array.of(0.25, 0.5, 0.5, 0.75, 0.75, 0.5, 0.5, 0.25, 0.25, 0.5)]],
  });

  it('keeps a circle round whatever the shape of its block', () => {
    for (const [width, height] of [
      [320, 220],
      [200, 200],
      [150, 290],
    ] as const) {
      const seen = shownIn(round, width, height);
      const points = seen.curves[0]?.[0] ?? new Float32Array();
      const across = ((points[4] ?? 0) - (points[0] ?? 0)) * width;
      const up = ((points[3] ?? 0) - (points[7] ?? 0)) * height;
      expect(across).toBeCloseTo(up, 3);
      expect(across).toBeCloseTo(Math.min(width, height), 3);
      expect((seen.x[1] - seen.x[0]) / width).toBeCloseTo((seen.y[1] - seen.y[0]) / height, 9);
    }
  });

  it('leaves the other plots as they are', () => {
    const one = plot();
    expect(shownIn(one, 320, 220)).toBe(one);
  });

  it('draws what fills a region thin, under its border', () => {
    const region = plot({
      curves: [[Float32Array.of(0, 0, 1, 1)], [Float32Array.of(0, 0.5, 0.5, 1)]],
      shapes: [
        { kind: 'line', color: 0 },
        { kind: 'hatch', color: 0 },
      ],
    });
    const segments = segmentsOf(region, { x: 0, y: 0, width: 60, height: 60 });
    const widths = Array.from({ length: segments.length / SEGMENT_FLOATS }, (_, i) =>
      Number(segments[i * SEGMENT_FLOATS + 4]),
    );
    expect(widths[0]).toBeLessThan(widths.at(-1) ?? 0);
  });
});
