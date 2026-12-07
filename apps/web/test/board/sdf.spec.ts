// A glyph's signed distance field: the outline at 255 × (1 - cutoff), the value falling by
// 255 / radius a pixel outward, rising inward, saturated past the range (radius × cutoff inside,
// radius × (1 - cutoff) outside).
import { signedDistanceField } from '../../src/board/sdf.js';

const RADIUS = 8;
const CUTOFF = 0.25;
// The value on the outline, and the change a pixel
const EDGE = 255 * (1 - CUTOFF);
const STEP = 255 / RADIUS;

// A 41 × 41 raster, a square of 21 × 21 covered pixels in its middle (10 to 30)
const SIDE = 41;
const square = Uint8ClampedArray.from({ length: SIDE * SIDE }, (_, i) => {
  const x = i % SIDE;
  const y = Math.floor(i / SIDE);
  return x >= 10 && x <= 30 && y >= 10 && y <= 30 ? 255 : 0;
});
const field = signedDistanceField(square, SIDE, SIDE, RADIUS, CUTOFF);
const at = (x: number, y: number): number => field[y * SIDE + x] ?? Number.NaN;

describe('signedDistanceField', () => {
  it('falls by a step a pixel outward from the outline, rises inward', () => {
    // Along the middle row: the first pixel outside is 1 pixel from the nearest covered one
    expect(at(9, 20)).toBe(Math.round(EDGE - STEP));
    expect(at(6, 20)).toBe(Math.round(EDGE - 4 * STEP));
    // Inside, 1 pixel from the nearest uncovered one
    expect(at(10, 20)).toBe(Math.round(EDGE + STEP));
    // Saturated past radius × cutoff inside: 2 pixels
    expect(at(12, 20)).toBe(255);
  });

  it('measures the true distance, diagonally too', () => {
    // From the corner (10, 10), 3 pixels left and 4 up: 5 pixels away
    expect(at(7, 6)).toBe(Math.round(EDGE - 5 * STEP));
  });

  it('saturates past the range', () => {
    expect(at(0, 0)).toBe(0);
    expect(at(20, 20)).toBe(255);
  });

  it('starts a pixel partly covered at its distance from the edge within it', () => {
    // One pixel half covered, alone: on the outline itself
    const half = new Uint8ClampedArray(9);
    half[4] = 128;

    const value = signedDistanceField(half, 3, 3, RADIUS, CUTOFF)[4] ?? 0;

    expect(Math.abs(value - EDGE)).toBeLessThanOrEqual(1);
  });
});
