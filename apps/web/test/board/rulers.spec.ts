// Rulers and guides (docs/specs/variables-and-prefabs.md, item 8): the rulers' steps and marks, a
// guide's place on the screen and from the pointer, the ruler that takes it away, and the guides
// among the snap lines, a box snapping to them as to a neighbour's edge.
import {
  guideAt,
  guideLines,
  guideScreen,
  onRuler,
  RULER_SIZE,
  rulerLabel,
  rulerMarks,
  rulerStep,
} from '../../src/board/rulers.js';
import { NO_LINES, snapLines, snapMove, snapResize, withGuides } from '../../src/board/snap.js';

const VIEWPORT = { width: 800, height: 600 };

describe('rulers', () => {
  it('numbers every 1, 2 or 5 times a power of ten, 64 pixels apart at least', () => {
    expect(rulerStep(1)).toBe(100);
    expect(rulerStep(0.5)).toBe(200);
    expect(rulerStep(2)).toBe(50);
    expect(rulerStep(10)).toBe(10);
    expect(rulerStep(0.01)).toBe(10_000);
  });

  it('marks the numbered places and the minor ones between', () => {
    const { major, minor } = rulerMarks(-120, 230, 100);
    expect(major).toEqual([-100, 0, 100, 200]);
    expect(minor).toContain(-110);
    expect(minor).toContain(150);
    expect(minor).not.toContain(100);
    // A step of 200 is cut in quarters, one of 500 in fifths
    expect(rulerMarks(0, 200, 200).minor).toEqual([50, 100, 150]);
    expect(rulerMarks(0, 500, 500).minor).toEqual([100, 200, 300, 400]);
    expect(rulerLabel(0.1 + 0.2)).toBe('0.3');
  });

  it('places a guide on the screen from the page’s origin, and back from the pointer', () => {
    const view = { centerX: 1000, centerY: 500, scale: 2 };
    const origin = { x: 900, y: 0 };
    const guide = { axis: 'x' as const, at: 150 };
    const screen = guideScreen(guide, view, VIEWPORT, origin);
    expect(screen).toBe((900 + 150 - 1000) * 2 + 400);
    expect(guideAt('x', { x: screen, y: 300 }, view, VIEWPORT, origin)).toBe(150);
    expect(guideAt('y', { x: 0, y: 300 }, view, VIEWPORT, origin)).toBe(500);
  });

  it('takes a guide away on the ruler it came out of', () => {
    expect(onRuler('y', { x: 400, y: RULER_SIZE - 1 })).toBe(true);
    expect(onRuler('y', { x: 4, y: 200 })).toBe(false);
    expect(onRuler('x', { x: 4, y: 200 })).toBe(true);
    expect(onRuler('x', { x: 400, y: 4 })).toBe(false);
  });

  it('gives the guides on the board’s plane, down apart from across', () => {
    expect(
      guideLines(
        [
          { axis: 'x', at: 10 },
          { axis: 'y', at: -5 },
          { axis: 'x', at: 30 },
        ],
        { x: 1000, y: 2000 },
      ),
    ).toEqual({ x: [1010, 1030], y: [1995] });
  });
});

describe('withGuides', () => {
  it('snaps a move and a resize to a guide as to a neighbour’s edge', () => {
    const lines = withGuides(snapLines([{ minX: 0, minY: 0, maxX: 50, maxY: 50 }]), {
      x: [203],
      y: [],
    });
    expect([...lines.x.at]).toEqual([0, 25, 50, 203]);

    const box = { minX: 200, minY: 100, maxX: 240, maxY: 140 };
    expect(snapMove(box, lines, 6).dx).toBe(3);

    const { rect } = snapResize({ ...box, minX: 100, maxX: 205 }, 'e', lines, 6);
    expect(rect.maxX).toBe(203);
  });

  it('leaves the lines as they are without guides, a guide on a line kept once', () => {
    expect(withGuides(NO_LINES, undefined)).toBe(NO_LINES);
    expect(withGuides(NO_LINES, { x: [], y: [] })).toBe(NO_LINES);
    const lines = withGuides(snapLines([{ minX: 0, minY: 0, maxX: 50, maxY: 50 }]), {
      x: [50],
      y: [7],
    });
    expect([...lines.x.at]).toEqual([0, 25, 50]);
    expect([...lines.y.at]).toEqual([0, 7, 25, 50]);
  });
});
