// The work lines' shapes (docs/specs/overlay-lines.md, Key functionality 3 to 6): whole device
// pixels for every line, at ratios 1, 1.25, 1.5 and 2; the frame's edges on the pixel grid and
// its corners square (selection-frame.md); four round handles centred on its corners; the guides
// on the grid.
import {
  brickRadius,
  crossSegments,
  FRAME_GAP_PX,
  frameOutline,
  guideBox,
  HALO_PX,
  haloOutline,
  HANDLE_PX,
  handleBoxes,
  lineWidth,
  snappedBox,
  type DeviceBox,
  figureHalo,
} from '../../src/board/overlay-geometry.js';
import {
  FIGURE_CROSS,
  FIGURE_STAR,
  FIGURE_TRIANGLE,
  lookDistance,
  packFreeLook,
} from '@applied/contracts/look';
// Imported up front, not in its test: under the load of a full check, loading the selection's
// modules took longer than a test is given
import { FRAME_OFFSET_PX } from '../../src/board/selection.js';

const RATIOS = [1, 1.25, 1.5, 2];

// A brick of 176 × 72 units, at a place that falls between pixels
const brickAt = (scale: number) => ({
  x: 100.37 * scale,
  y: 40.81 * scale,
  width: 176 * scale,
  height: 72 * scale,
});

const whole = (box: DeviceBox): boolean =>
  [box.x0, box.y0, box.x1, box.y1].every((edge) => Number.isInteger(edge));

describe('lineWidth', () => {
  it('rounds a line to whole device pixels, one at least', () => {
    expect(RATIOS.map((ratio) => lineWidth(1.5, ratio))).toEqual([2, 2, 2, 3]);
    expect(RATIOS.map((ratio) => lineWidth(1, ratio))).toEqual([1, 1, 2, 2]);
    expect(lineWidth(0.2, 1)).toBe(1);
  });
});

describe('frameOutline', () => {
  it('puts every edge on the pixel grid, its line the same on four sides, at every zoom', () => {
    for (const ratio of RATIOS) {
      for (const scale of [0.63, 1, 1.37, 2.5]) {
        const rect = brickAt(scale);
        const frame = frameOutline(rect, ratio);

        expect(whole(frame.box)).toBe(true);
        expect(frame.line).toBe(lineWidth(1.5, ratio));
        // Its inner edge FRAME_GAP_PX outside the brick, within half a device pixel
        expect(
          Math.abs(rect.x * ratio - (frame.box.x0 + frame.line) - FRAME_GAP_PX * ratio),
        ).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(
            frame.box.y1 - frame.line - (rect.y + rect.height) * ratio - FRAME_GAP_PX * ratio,
          ),
        ).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('has square corners, whatever the zoom', () => {
    for (const scale of [0.5, 1, 2.5]) {
      expect(frameOutline(brickAt(scale), 1).radius).toBe(0);
    }
  });

  it('keeps a small brick’s corners at half its side', () => {
    const rect = { x: 0, y: 0, width: 10, height: 6 };
    expect(brickRadius(rect, 1)).toBe(3);
  });
});

describe('handleBoxes', () => {
  it('gives four discs on whole pixels, centred on the frame’s line at its corners', () => {
    for (const ratio of RATIOS) {
      const rect = brickAt(1.37);
      const frame = frameOutline(rect, ratio);
      const handles = handleBoxes(frame, ratio);

      expect(handles).toHaveLength(4);

      for (const box of handles) {
        expect(whole(box)).toBe(true);
        expect(box.x1 - box.x0).toBe(box.y1 - box.y0);
        expect(Math.abs(box.x1 - box.x0 - HANDLE_PX * ratio)).toBeLessThanOrEqual(1);
      }

      // The north-west square's centre on the line's centre, exactly
      const [nw] = handles;
      expect(((nw?.x0 ?? 0) + (nw?.x1 ?? 0)) / 2).toBe(frame.box.x0 + frame.line / 2);
      expect(((nw?.y0 ?? 0) + (nw?.y1 ?? 0)) / 2).toBe(frame.box.y0 + frame.line / 2);
    }
  });

  it('puts them at the corners only, in the order nw, ne, se, sw', () => {
    const frame = frameOutline(brickAt(1), 1);
    const centres = handleBoxes(frame, 1).map((box) => [
      (box.x0 + box.x1) / 2,
      (box.y0 + box.y1) / 2,
    ]);
    const left = frame.box.x0 + frame.line / 2;
    const right = frame.box.x1 - frame.line / 2;
    const top = frame.box.y0 + frame.line / 2;
    const bottom = frame.box.y1 - frame.line / 2;

    expect(centres).toEqual([
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ]);
  });
});

describe('haloOutline', () => {
  it('hugs the brick exactly, HALO_PX around it', () => {
    const rect = brickAt(1.37);
    const halo = haloOutline(rect, brickRadius(rect, 1.37), 1.5);

    expect(halo.box.x0).toBeCloseTo(rect.x * 1.5 - HALO_PX * 1.5, 9);
    expect(halo.line).toBeCloseTo(HALO_PX * 1.5, 9);
    expect(halo.radius).toBeCloseTo((8 * 1.37 + HALO_PX) * 1.5, 9);
  });
});

describe('guides', () => {
  it('draws a guide on whole pixels, its width the thin line’s', () => {
    for (const ratio of RATIOS) {
      const box = guideBox('y', 120.3, 10.6, 400.2, ratio);

      expect(whole(box)).toBe(true);
      expect(box.y1 - box.y0).toBe(lineWidth(1, ratio));
      expect(Math.abs((box.y0 + box.y1) / 2 - 120.3 * ratio)).toBeLessThanOrEqual(0.5);
    }

    const vertical = guideBox('x', 50, 300, 20, 1);
    expect(vertical).toEqual({ x0: 50, y0: 20, x1: 51, y1: 300 });
  });

  it('crosses a mark with two strokes of its size', () => {
    const [a, b] = crossSegments(10, 20, 2);
    expect(a).toEqual([5, 15, 15, 25]);
    expect(b).toEqual([5, 25, 15, 15]);
  });

  it('snaps a rectangle’s edges to the grid', () => {
    expect(snappedBox({ x: 1.2, y: 2.6, width: 10.5, height: 3 }, 2)).toEqual({
      x0: 2,
      y0: 5,
      x1: 23,
      y1: 11,
    });
  });
});

describe('the frame’s gap', () => {
  it('is the one the handles are hit at (selection.ts)', () => {
    expect(FRAME_GAP_PX).toBe(FRAME_OFFSET_PX);
  });
});

describe('figureHalo (docs/specs/more-shapes.md)', () => {
  const box = { x: 100, y: 200, width: 200, height: 100 };
  const look = packFreeLook({
    radius: 8,
    slant: 0,
    points: 0,
    opacity: 100,
    figure: FIGURE_TRIANGLE,
  });

  it("runs its line's middle HALO_PX / 2 outside a triangle, its edges and its rounded corners", () => {
    // At scale 1, a CSS pixel a board unit and a device pixel
    const segments = figureHalo(box, look, box, 1);

    // Three edges, each with the corner after it in six steps
    expect(segments).toHaveLength(21);

    for (const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] of segments) {
      expect(lookDistance(box, look, { x: x0, y: y0 })).toBeCloseTo(HALO_PX / 2, 6);
      expect(lookDistance(box, look, { x: x1, y: y1 })).toBeCloseTo(HALO_PX / 2, 6);
    }
  });

  it("joins a star's edges in its valleys, its line's middle HALO_PX / 2 outside it", () => {
    const star = packFreeLook({
      radius: 4,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: FIGURE_STAR,
    });
    const segments = figureHalo(box, star, box, 1);

    // Ten edges, and an arc after each of the five points
    expect(segments).toHaveLength(10 + 5 * 6);

    for (const [x0 = 0, y0 = 0] of segments) {
      expect(lookDistance(box, star, { x: x0, y: y0 })).toBeCloseTo(HALO_PX / 2, 6);
    }
  });

  it("joins a cross's edges at its inner corners, rounds its outer ones", () => {
    const cross = packFreeLook({
      radius: 4,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: FIGURE_CROSS,
    });
    const segments = figureHalo(box, cross, box, 1);

    // Twelve edges, and an arc at each of the eight outer corners
    expect(segments).toHaveLength(12 + 8 * 6);

    for (const [x0 = 0, y0 = 0] of segments) {
      expect(lookDistance(box, cross, { x: x0, y: y0 })).toBeCloseTo(HALO_PX / 2, 6);
    }
  });

  it('flips with its figure, across or down', () => {
    const still = figureHalo(box, look, box, 1).flat();
    const across = figureHalo(box, look, box, 1, 0, 1).flat();
    const middle = 2 * box.x + box.width;
    expect(across).toHaveLength(still.length);
    expect(across[0]).toBeCloseTo(middle - (still[0] ?? 0));
    expect(across[1]).toBeCloseTo(still[1] ?? 0);
  });

  it('turns with its brick about its centre', () => {
    const [still] = figureHalo(box, look, box, 1);
    const [turned] = figureHalo(box, look, box, 1, 0.5);
    // Half a turn: each point mirrored through the centre (200, 250)
    expect(turned?.[0]).toBeCloseTo(400 - (still?.[0] ?? 0), 6);
    expect(turned?.[1]).toBeCloseTo(500 - (still?.[1] ?? 0), 6);
  });
});
