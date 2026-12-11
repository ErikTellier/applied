// The view on the board (criteria 1 to 3 of docs/specs/whiteboard-engine.md, and functionality
// 3 to 5): zooming keeps the point under the pointer, within the limits; fitting shows the whole
// board, centred; moving follows the pointer; resizing keeps the centre.
import {
  boardToScreen,
  fitRect,
  fitView,
  MAX_SCALE,
  openingView,
  pan,
  screenToBoard,
  visibleRect,
  zoomAt,
  zoomLimits,
  type View,
  type Viewport,
} from '../../src/board/camera.js';
import type { Rect } from '../../src/board/rect.js';
import { seeded } from './random.harness.js';

const viewport: Viewport = { width: 1600, height: 900 };

// A board of 60 000 × 30 000 units: wider than the screen's ratio
const bounds: Rect = { minX: -10_000, minY: 5_000, maxX: 50_000, maxY: 35_000 };

const limits = zoomLimits(bounds, viewport);

describe('screenToBoard and boardToScreen', () => {
  it('are each the other one undone', () => {
    const view: View = { centerX: 120, centerY: -40, scale: 3.5 };
    const point = { x: 431, y: 77 };

    const back = boardToScreen(view, viewport, screenToBoard(view, viewport, point));

    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  });

  it('put the view centre at the screen centre', () => {
    const view: View = { centerX: 120, centerY: -40, scale: 3.5 };

    expect(screenToBoard(view, viewport, { x: 800, y: 450 })).toEqual({ x: 120, y: -40 });
  });
});

describe('zoomAt (criterion 1)', () => {
  it('keeps the board point under the pointer, for any view, point and factor', () => {
    const random = seeded(1);

    for (let run = 0; run < 1_000; run++) {
      const view: View = {
        centerX: (random() - 0.5) * 100_000,
        centerY: (random() - 0.5) * 100_000,
        scale: limits.minScale + random() * (MAX_SCALE - limits.minScale),
      };
      const point = { x: random() * viewport.width, y: random() * viewport.height };
      const factor = 0.2 + random() * 5;
      const before = screenToBoard(view, viewport, point);

      const after = screenToBoard(zoomAt(view, viewport, point, factor, limits), viewport, point);

      expect(Math.abs(after.x - before.x)).toBeLessThan(1e-6);
      expect(Math.abs(after.y - before.y)).toBeLessThan(1e-6);
    }
  });

  it('changes the scale by the factor within the limits', () => {
    const view: View = { centerX: 0, centerY: 0, scale: 2 };

    expect(zoomAt(view, viewport, { x: 10, y: 10 }, 1.5, limits).scale).toBe(3);
  });
});

describe('zoom limits (criterion 2)', () => {
  const point = { x: 300, y: 200 };

  it('stop zooming out at half the view of the whole board', () => {
    const fit = fitView(bounds, viewport);
    const atLimit = { ...fit, scale: fit.scale / 2 };

    expect(limits.minScale).toBeCloseTo(fit.scale / 2, 12);
    expect(zoomAt(atLimit, viewport, point, 0.5, limits).scale).toBe(limits.minScale);
  });

  it('stop zooming in at 100 screen pixels per board unit', () => {
    const atLimit: View = { centerX: 0, centerY: 0, scale: MAX_SCALE };

    expect(limits.maxScale).toBe(100);
    expect(zoomAt(atLimit, viewport, point, 2, limits).scale).toBe(MAX_SCALE);
  });

  it('keep the point under the pointer when the zoom is stopped by a limit', () => {
    const near: View = { centerX: 5, centerY: 5, scale: 80 };
    const before = screenToBoard(near, viewport, point);

    const after = screenToBoard(zoomAt(near, viewport, point, 10, limits), viewport, point);

    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('allow from half of 100 % on a board smaller than the screen, so it can open at 100 %', () => {
    const tiny: Rect = { minX: 0, minY: 0, maxX: 1, maxY: 1 };

    expect(zoomLimits(tiny, viewport)).toEqual({ minScale: 0.5, maxScale: MAX_SCALE });
  });

  it('allow from half the default zoom on an empty board', () => {
    expect(zoomLimits(undefined, viewport).minScale).toBe(0.5);
  });
});

describe('fitView (criterion 3)', () => {
  it('shows every square, the board centred', () => {
    const view = fitView(bounds, viewport);
    const shown = visibleRect(view, viewport);

    // Within a millionth of a unit: the rounding of floating point, far below a pixel
    expect(shown.minX).toBeLessThanOrEqual(bounds.minX + 1e-6);
    expect(shown.minY).toBeLessThanOrEqual(bounds.minY + 1e-6);
    expect(shown.maxX).toBeGreaterThanOrEqual(bounds.maxX - 1e-6);
    expect(shown.maxY).toBeGreaterThanOrEqual(bounds.maxY - 1e-6);
    expect(view.centerX).toBe(20_000);
    expect(view.centerY).toBe(20_000);
  });

  it('fills the screen along the board side that limits it', () => {
    const view = fitView(bounds, viewport);

    // 60 000 units wide on 1 600 pixels: the width limits it
    expect(view.scale).toBeCloseTo(1_600 / 60_000, 12);
  });

  it('does not zoom past the largest zoom on a tiny board', () => {
    expect(fitView({ minX: 0, minY: 0, maxX: 2, maxY: 2 }, viewport).scale).toBe(MAX_SCALE);
  });

  it('shows the origin at the default zoom on an empty board', () => {
    expect(fitView(undefined, viewport)).toEqual({ centerX: 0, centerY: 0, scale: 1 });
  });
});

describe('pan (functionality 3)', () => {
  it('moves the board with the pointer exactly', () => {
    const view: View = { centerX: 100, centerY: 100, scale: 4 };
    const grabbed = screenToBoard(view, viewport, { x: 500, y: 300 });

    const moved = pan(view, 200, -50);

    expect(screenToBoard(moved, viewport, { x: 700, y: 250 })).toEqual(grabbed);
  });
});

describe('a resized window (functionality 5)', () => {
  it('keeps the centre of the view at the centre of the screen', () => {
    const view: View = { centerX: 321, centerY: 654, scale: 2 };
    const smaller: Viewport = { width: 800, height: 600 };

    expect(screenToBoard(view, smaller, { x: 400, y: 300 })).toEqual({ x: 321, y: 654 });
  });
});

describe('openingView', () => {
  it('fits a board larger than the window, as fitView does', () => {
    expect(openingView(bounds, viewport)).toEqual(fitView(bounds, viewport));
  });

  it('opens a small board at 100 %, centred on it, not blown up to fill the window', () => {
    expect(openingView({ minX: 100, minY: 100, maxX: 300, maxY: 200 }, viewport)).toEqual({
      centerX: 200,
      centerY: 150,
      scale: 1,
    });
  });

  it('shows the origin at 100 % on an empty board', () => {
    expect(openingView(undefined, viewport)).toEqual({ centerX: 0, centerY: 0, scale: 1 });
  });
});

describe('fitRect (zoom-menu.md, "Zoom to selection")', () => {
  it('centres the rectangle, as large as it fits within the margin', () => {
    const rect = { minX: 100, minY: 200, maxX: 300, maxY: 300 };
    const view = fitRect(rect, viewport, 50, MAX_SCALE);

    expect(view.centerX).toBe(200);
    expect(view.centerY).toBe(250);
    // The limiting side keeps exactly its margin
    const shown = boardToScreen(view, viewport, { x: rect.minX, y: rect.minY });
    const far = boardToScreen(view, viewport, { x: rect.maxX, y: rect.maxY });
    expect(Math.min(shown.x, shown.y, viewport.width - far.x, viewport.height - far.y)).toBeCloseTo(
      50,
      6,
    );
  });

  it('never zooms past its largest scale', () => {
    expect(fitRect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, viewport, 48, 4).scale).toBe(4);
  });

  it('keeps a rectangle of no size at the largest scale, a window smaller than its margins too', () => {
    expect(fitRect({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, viewport, 48, 4).scale).toBe(4);
    expect(
      fitRect({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, { width: 50, height: 50 }, 48, 4).scale,
    ).toBeCloseTo(0.01, 9);
  });

  describe('fitView and openingView within insets', () => {
    const viewport = { width: 1000, height: 800 };
    const insets = { top: 100, right: 0, bottom: 100, left: 200 };

    it('fits the bounds in the room the insets leave, centred in it', () => {
      const view = fitView({ minX: 0, minY: 0, maxX: 400, maxY: 300 }, viewport, insets);

      // The room is 800 × 600: the bounds fit at 2, their middle at the room's middle
      expect(view.scale).toBe(2);
      expect(screenToBoard(view, viewport, { x: 600, y: 400 })).toEqual({ x: 200, y: 150 });
    });

    it('opens a small board at 100 %, still centred in the room', () => {
      const view = openingView({ minX: 0, minY: 0, maxX: 40, maxY: 30 }, viewport, insets);

      expect(view.scale).toBe(1);
      expect(screenToBoard(view, viewport, { x: 600, y: 400 })).toEqual({ x: 20, y: 15 });
    });
  });
});
