// The dotted board's geometry (docs/specs/interface-shell.md, criterion 4): the dots on the
// multiples of GRID_STEP, their gap the view's, fully shown from a 10 px gap, fading to nothing at
// 5 px, hidden under.
import { gridOf } from '../../src/board/board-grid.js';
import { boardToScreen, type View } from '../../src/board/camera.js';
import { GRID_STEP } from '../../src/board/page-look.js';

const VIEWPORT = { width: 1280, height: 800 };

// Whether the screen point is a whole number of gaps from the grid's offset
function onGrid(x: number, offset: number, gap: number): boolean {
  const steps = (x - offset) / gap;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

describe('gridOf', () => {
  it('puts the dots on the multiples of the step, wherever the view is', () => {
    const views: View[] = [
      { centerX: 0, centerY: 0, scale: 1 },
      { centerX: 13.5, centerY: -7.25, scale: 1 },
      { centerX: 1_234_567.3, centerY: -987_654.9, scale: 2.5 },
      { centerX: -45, centerY: 33, scale: 0.6 },
    ];

    for (const view of views) {
      const look = gridOf(view, VIEWPORT);

      expect(look.gap).toBeCloseTo(GRID_STEP * view.scale, 9);
      expect(look.offsetX).toBeGreaterThanOrEqual(0);
      expect(look.offsetX).toBeLessThan(look.gap);
      expect(look.offsetY).toBeGreaterThanOrEqual(0);
      expect(look.offsetY).toBeLessThan(look.gap);

      // A multiple of the step near the centre falls on a dot; a half step does not
      const x = Math.round(view.centerX / GRID_STEP) * GRID_STEP;
      const y = Math.round(view.centerY / GRID_STEP) * GRID_STEP;
      const dot = boardToScreen(view, VIEWPORT, { x, y });
      const between = boardToScreen(view, VIEWPORT, { x: x + GRID_STEP / 2, y });

      expect(onGrid(dot.x, look.offsetX, look.gap)).toBe(true);
      expect(onGrid(dot.y, look.offsetY, look.gap)).toBe(true);
      expect(onGrid(between.x, look.offsetX, look.gap)).toBe(false);
    }
  });

  it('puts the board origin at 100 % on the dot at the screen centre', () => {
    const look = gridOf({ centerX: 0, centerY: 0, scale: 1 }, VIEWPORT);

    expect(look).toEqual({ gap: 20, offsetX: 0, offsetY: 0, alpha: 1 });
  });

  it('shows the dots fully from a 10 px gap, fades them to nothing at 5 px', () => {
    const alpha = (scale: number) => gridOf({ centerX: 0, centerY: 0, scale }, VIEWPORT).alpha;

    expect(alpha(1)).toBe(1);
    expect(alpha(0.5)).toBe(1);
    expect(alpha(0.375)).toBeCloseTo(0.5, 9);
    expect(alpha(0.25)).toBe(0);
    expect(alpha(0.1)).toBe(0);
  });

  it('puts a page’s grid on its step and its origin', () => {
    const look = gridOf({ centerX: 5, centerY: 5, scale: 2 }, VIEWPORT, { step: 8, x: 3, y: 1 });

    // The line at 3 lies 4 px left of the centre, the one at 1 lies 8 px above
    expect(look.gap).toBe(16);
    expect(onGrid(640 - 4, look.offsetX, look.gap)).toBe(true);
    expect(onGrid(400 - 8, look.offsetY, look.gap)).toBe(true);
  });
});
