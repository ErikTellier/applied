// A stroke's points (docs/specs/pencil.md, Technical requirements): encoded then decoded the same
// to a step of the box, their header's width and kind read and set, base64 both ways, and the
// rule refusing what is not a stroke's points.
import {
  decodeStroke,
  encodeStroke,
  fromBase64,
  MAX_STROKE_POINTS,
  STROKE_HIGHLIGHTER,
  STROKE_MEDIUM,
  STROKE_PEN,
  strokeLook,
  strokeRule,
  toBase64,
  withLook,
} from '../src/board.stroke.js';

const line = (count: number, kind = STROKE_PEN) =>
  encodeStroke({
    width: STROKE_MEDIUM,
    kind,
    x: Float32Array.from({ length: count }, (_, i) => i / Math.max(1, count - 1)),
    y: Float32Array.from({ length: count }, (_, i) => (i % 2) / 2),
    pressure: Float32Array.from({ length: count }, () => 0.5),
  });

describe('stroke points', () => {
  it('decodes what it encoded, to a step of the box', () => {
    const bytes = line(5);
    const stroke = decodeStroke(bytes);

    expect(bytes.length).toBe(4 + 5 * 5);
    expect(stroke.x.length).toBe(5);
    expect(stroke.x[4]).toBeCloseTo(1, 4);
    expect(stroke.y[1]).toBeCloseTo(0.5, 4);
    expect(stroke.pressure[2]).toBeCloseTo(0.5, 2);
    expect(strokeRule(bytes)).toBeUndefined();
  });

  it('reads and sets the width and the kind in the header alone', () => {
    const bytes = line(3);
    const thick = withLook(bytes, 2, STROKE_HIGHLIGHTER);

    expect(strokeLook(bytes)).toEqual({ width: STROKE_MEDIUM, kind: STROKE_PEN });
    expect(strokeLook(thick)).toEqual({ width: 2, kind: STROKE_HIGHLIGHTER });
    expect(thick.subarray(4)).toEqual(bytes.subarray(4));
    expect(strokeLook(withLook(bytes, undefined, STROKE_HIGHLIGHTER)).width).toBe(STROKE_MEDIUM);
  });

  it('carries the bytes through base64, refusing what is not base64', () => {
    const bytes = line(7);

    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(fromBase64('not base64!')).toBeUndefined();
  });

  it('refuses no point, too many, a broken point, another format, an unknown width', () => {
    const bytes = line(2);

    expect(strokeRule(bytes.subarray(0, 4))).toMatch(/not 1 to 1024 points/);
    expect(strokeRule(line(MAX_STROKE_POINTS))).toBeUndefined();
    expect(() => line(MAX_STROKE_POINTS + 1)).toThrow(RangeError);
    expect(strokeRule(bytes.subarray(0, 12))).toMatch(/not whole points/);
    expect(strokeRule(Uint8Array.from([2, ...bytes.subarray(1)]))).toMatch(/format 1/);
    expect(strokeRule(withLook(bytes, 3))).toMatch(/no such width or kind/);
  });
});
