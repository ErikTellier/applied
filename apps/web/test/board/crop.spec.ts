// A picture's crop (docs/specs/inspector-looks.md, item 5) as numbers: how large the whole picture is
// around its box, where a drag takes it, never leaving the box uncovered, and what a zoom keeps in
// the middle.
import { cropMoved, cropSize, cropZoomed, WHOLE_CROP } from '../../src/board/crop.js';

const BOX = { width: 200, height: 100 };
// A picture three times as wide as high
const sizeOf = (zoom: number): { width: number; height: number } => cropSize(200, 100, 3, zoom);

describe('a crop', () => {
  it('covers the box at 100 %, or is stretched over a picture of its own', () => {
    expect(sizeOf(100)).toEqual({ width: 300, height: 100 });
    expect(cropSize(200, 100, 1, 200)).toEqual({ width: 400, height: 400 });
    expect(cropSize(200, 100, undefined, 150)).toEqual({ width: 300, height: 150 });
  });

  it('follows the drag, to the edges of the picture', () => {
    // 100 units hang over across: half of them is half the way
    expect(cropMoved(WHOLE_CROP, 25, 40, BOX, sizeOf(100))).toEqual({ x: 250, y: 500, zoom: 100 });
    expect(cropMoved(WHOLE_CROP, 900, 0, BOX, sizeOf(100)).x).toBe(0);
    expect(cropMoved(WHOLE_CROP, -900, 0, BOX, sizeOf(100)).x).toBe(1000);
  });

  it('zooms about the middle of the box, from 100 to 800 %', () => {
    expect(cropZoomed(WHOLE_CROP, 200, sizeOf, BOX)).toEqual({ x: 500, y: 500, zoom: 200 });
    expect(cropZoomed(WHOLE_CROP, 5000, sizeOf, BOX).zoom).toBe(800);
    expect(cropZoomed(WHOLE_CROP, 20, sizeOf, BOX).zoom).toBe(100);
    // At the picture's start, the middle of the box is a third of it: it stays so
    const near = cropZoomed({ x: 0, y: 500, zoom: 100 }, 200, sizeOf, BOX);
    expect((near.x / 1000) * (600 - 200) + 100).toBeCloseTo(200);
  });
});
