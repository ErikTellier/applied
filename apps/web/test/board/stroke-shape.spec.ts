// The Pencil's lines (docs/specs/pencil.md): kept smoothed and thinned in a box of their own,
// split in pieces past the points a stroke holds, met near their line, and written as a strip the
// GPU reads; the Pencil's line under way from press to release.
import { SHAPE_STROKE } from '@applied/contracts/brick';
import {
  decodeStroke,
  MAX_STROKE_POINTS,
  STROKE_MEDIUM,
  STROKE_PEN,
} from '@applied/contracts/stroke';
import { Pencil } from '../../src/board/pencil.js';
import {
  keepStroke,
  StrokeStrip,
  strokeDistance,
  strokeVertexCount,
  STROKE_VERTEX_BYTES,
  type RawPoint,
} from '../../src/board/stroke-shape.js';

const raw = (points: [number, number][]): RawPoint[] =>
  points.map(([x, y], i) => ({ x, y, pressure: 0.5, time: i * 16 }));

describe('keepStroke', () => {
  it('keeps a straight line as few points, in a box that holds them', () => {
    const line = raw(Array.from({ length: 50 }, (_, i) => [100 + i * 4, 200] as [number, number]));
    const [stroke, ...rest] = keepStroke(line, STROKE_MEDIUM, STROKE_PEN, 1);

    expect(rest).toEqual([]);
    expect(stroke).toBeDefined();
    expect(stroke?.x).toBeCloseTo(100, 0);
    expect(stroke?.width).toBeCloseTo(196, 0);
    expect(stroke?.height).toBeGreaterThanOrEqual(1);
    expect(decodeStroke(stroke?.points ?? new Uint8Array()).x.length).toBeLessThan(10);
  });

  it('keeps a dot, and nothing for no point', () => {
    expect(keepStroke(raw([[10, 10]]), STROKE_MEDIUM, STROKE_PEN, 1)).toHaveLength(1);
    expect(keepStroke([], STROKE_MEDIUM, STROKE_PEN, 1)).toEqual([]);
  });

  it('splits a line of too many points in pieces following on from one another', () => {
    // A zigzag no thinning can keep under the points a stroke holds
    const zigzag = raw(
      Array.from({ length: 3000 }, (_, i) => [i * 3, (i % 2) * 30] as [number, number]),
    );
    const strokes = keepStroke(zigzag, STROKE_MEDIUM, STROKE_PEN, 1);

    expect(strokes.length).toBeGreaterThan(1);

    for (const stroke of strokes) {
      expect(decodeStroke(stroke.points).x.length).toBeLessThanOrEqual(MAX_STROKE_POINTS);
      expect(stroke.width).toBeLessThanOrEqual(2046);
    }
  });
});

describe('strokeDistance', () => {
  it('is near nought on the line and grows away from it', () => {
    const [stroke] = keepStroke(
      raw([
        [0, 0],
        [100, 0],
      ]),
      STROKE_MEDIUM,
      STROKE_PEN,
      1,
    );

    if (!stroke) {
      throw new Error('no stroke');
    }

    expect(strokeDistance(50, 0, stroke, stroke.points)).toBeLessThanOrEqual(0);
    expect(strokeDistance(50, 30, stroke, stroke.points)).toBeGreaterThan(25);
  });
});

describe('StrokeStrip', () => {
  it('writes each stroke whole, its vertices counted, growing as needed', () => {
    const strip = new StrokeStrip();
    const strokes = keepStroke(
      raw(Array.from({ length: 400 }, (_, i) => [i, Math.sin(i / 10) * 50] as [number, number])),
      STROKE_MEDIUM,
      STROKE_PEN,
      4,
    );
    let vertices = 0;

    for (let i = 0; i < 20; i += 1) {
      for (const stroke of strokes) {
        strip.add(stroke, stroke.points, 2, i);
        vertices += strokeVertexCount(stroke.points);
      }
    }

    expect(strip.vertices().length).toBe((vertices * STROKE_VERTEX_BYTES) / 4);
    strip.reset();
    expect(strip.vertices().length).toBe(0);
  });
});

describe('Pencil', () => {
  it('draws a line from press to release, the strokes it gives a stroke shape apart', () => {
    const pencil = new Pencil();
    const changed = vi.fn();
    pencil.onChange = changed;

    pencil.press({ x: 0, y: 0, pressure: undefined, time: 0 });
    pencil.add(
      raw([
        [0, 0],
        [10, 5],
        [20, 0],
      ]),
    );

    expect(pencil.busy).toBe(true);
    // The repeated first point is left out
    expect(pencil.drawing).toHaveLength(3);
    expect(changed).toHaveBeenCalledTimes(2);

    const strokes = pencil.release(1);

    expect(pencil.busy).toBe(false);
    expect(strokes).toHaveLength(1);
    expect(SHAPE_STROKE).toBe(6);
    expect(pencil.release(1)).toEqual([]);
  });

  it('forgets a line cancelled', () => {
    const pencil = new Pencil();
    pencil.press({ x: 0, y: 0, pressure: 0.3, time: 0 });
    pencil.cancel();

    expect(pencil.busy).toBe(false);
    expect(pencil.release(1)).toEqual([]);
  });
});
