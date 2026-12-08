// The selection's frames moved rather than built again (docs/specs/selection.md, As built): a drag
// or a pan moves every frame by the same offset, their Graphics only moved; a frame resized,
// added or removed builds them again.
import { framesMoved, type ScreenRect } from '../../src/board/selection-overlay.js';

const BUILT: ScreenRect[] = [
  { x: 10.25, y: 20.5, width: 160, height: 64 },
  { x: 300.1, y: -40.7, width: 80, height: 32 },
  { x: -12, y: 500, width: 1.5, height: 2 },
];

const packed = (rects: readonly ScreenRect[]): Float64Array =>
  Float64Array.from(rects.flatMap((rect) => [rect.x, rect.y, rect.width, rect.height]));

const shifted = (dx: number, dy: number): ScreenRect[] =>
  BUILT.map((rect) => ({ ...rect, x: rect.x + dx, y: rect.y + dy }));

describe('framesMoved', () => {
  it('gives the offset when every frame moved by it, their sizes the same', () => {
    expect(framesMoved(packed(BUILT), shifted(0, 0))).toEqual({ x: 0, y: 0 });

    const moved = framesMoved(packed(BUILT), shifted(13.37, -0.1));

    expect(moved?.x).toBeCloseTo(13.37, 9);
    expect(moved?.y).toBeCloseTo(-0.1, 9);
  });

  it('builds again when a frame moved apart, or was resized', () => {
    const apart = shifted(5, 5).map((rect, i) => (i === 1 ? { ...rect, x: rect.x + 1 } : rect));
    const resized = shifted(5, 5).map((rect, i) => (i === 2 ? { ...rect, width: 3 } : rect));

    expect(framesMoved(packed(BUILT), apart)).toBeUndefined();
    expect(framesMoved(packed(BUILT), resized)).toBeUndefined();
  });

  it('builds again when a frame was added or removed, or there is none', () => {
    expect(framesMoved(packed(BUILT), BUILT.slice(0, 2))).toBeUndefined();
    expect(
      framesMoved(packed(BUILT), [...BUILT, { x: 0, y: 0, width: 10, height: 10 }]),
    ).toBeUndefined();
    expect(framesMoved(packed([]), [])).toBeUndefined();
  });
});
