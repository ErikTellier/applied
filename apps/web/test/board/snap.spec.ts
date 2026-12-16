// Alignment guides (docs/specs/snap-guides.md, criteria 1 to 3): the neighbours' lines sorted,
// shared lines merged; a moved box snapped onto the nearest line of each axis within the reach,
// its guides from the box to every brick on the line; the sides a handle moves snapped, the
// opposite ones in place, the brick's limits kept.
import { MIN_HAND_SIDE } from '@applied/contracts/brick';
import { NO_LINES, snapLines, snapMove, snapResize } from '../../src/board/snap.js';
import type { Rect } from '../../src/board/rect.js';

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  minX: x,
  minY: y,
  maxX: x + width,
  maxY: y + height,
});

describe('snapLines', () => {
  it('holds every brick’s edges and centre in each axis, sorted, shared lines merged', () => {
    const lines = snapLines([
      rect(200, 0, 100, 50),
      rect(0, 100, 100, 50),
      rect(100, 300, 100, 20),
    ]);

    expect([...lines.x.at]).toEqual([0, 50, 100, 150, 200, 250, 300]);
    // x = 100: the right edge of the second, the left edge of the third
    expect(lines.x.ends[2]).toEqual([100, 150, 300, 320]);
    expect([...lines.y.at]).toEqual([0, 25, 50, 100, 125, 150, 300, 310, 320]);
    expect(lines.y.ends[0]).toEqual([200, 300]);
    expect([...snapLines([]).x.at]).toEqual([]);
  });
});

describe('snapMove', () => {
  const lines = snapLines([rect(0, 0, 200, 100)]);

  it('snaps a top to a top, the guide from the box to the neighbour, its ends marked', () => {
    // 4 units below the neighbour's top, far right of it
    const snapped = snapMove(rect(400, 4, 100, 60), lines, 6);

    expect(snapped).toMatchObject({ dx: 0, dy: -4 });
    expect(snapped.guides).toEqual([
      { axis: 'y', at: 0, from: 0, to: 500, marks: [400, 500, 0, 200] },
    ]);
  });

  it('snaps a centre to a centre, a right edge to a left edge, the nearest winning', () => {
    // Centre 103 against the neighbour's centre 100: 3 units
    expect(snapMove(rect(53, 300, 100, 50), lines, 6)).toMatchObject({ dx: -3, dy: 0 });
    // Right edge -2 against the left edge 0: 2 units, nearer than any other
    expect(snapMove(rect(-102, 300, 100, 50), lines, 6)).toMatchObject({ dx: 2, dy: 0 });
    // Left edge 198 (2 off the right edge 200), centre 248: the right edge wins
    expect(snapMove(rect(198, 300, 100, 50), lines, 6).dx).toBe(2);
  });

  it('snaps in x and y apart, both together, and not past the reach', () => {
    const both = snapMove(rect(5, 104, 180, 50), lines, 6);
    expect(both).toMatchObject({ dx: -5, dy: -4 });
    // Snapped left (a tie with its centre, the first kept): its top on the bottom
    expect(both.guides.map((guide) => [guide.axis, guide.at])).toEqual([
      ['x', 0],
      ['y', 100],
    ]);

    expect(snapMove(rect(7, 300, 50, 50), lines, 6)).toEqual({ dx: 0, dy: 0, guides: [] });
    expect(snapMove(rect(3, 300, 50, 50), NO_LINES, 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('shows a guide for each line of the box on a line, the same width on both edges', () => {
    const snapped = snapMove(rect(2, 300, 200, 50), lines, 6);

    expect(snapped.dx).toBe(-2);
    expect(snapped.guides.map((guide) => guide.at)).toEqual([0, 100, 200]);
  });
});

describe('snapResize', () => {
  const lines = snapLines([rect(0, 0, 200, 100)]);

  it('snaps the east side to a right edge, the west side in place', () => {
    const snapped = snapResize(rect(0, 300, 196, 50), 'e', lines, 6);

    expect(snapped.rect).toEqual(rect(0, 300, 200, 50));
    expect(snapped.guides).toEqual([
      { axis: 'x', at: 200, from: 0, to: 350, marks: [300, 350, 0, 100] },
    ]);
  });

  it('snaps a corner in both axes, and only the sides the handle moves', () => {
    const snapped = snapResize(rect(-100, -200, 197, 298), 'se', lines, 6);
    expect(snapped.rect).toEqual({ minX: -100, minY: -200, maxX: 100, maxY: 100 });

    // The west side near the left edge 0, the east side untouched though near the centre 100
    const west = snapResize(rect(3, 300, 99, 50), 'w', lines, 6);
    expect(west.rect).toEqual({ minX: 0, minY: 300, maxX: 102, maxY: 350 });
  });

  it('keeps a side where it was when snapping would make the brick too small', () => {
    // East side at 103: snapping to 100 would make it narrower than the least
    const tiny = rect(103 - MIN_HAND_SIDE, 300, MIN_HAND_SIDE, 50);
    const snapped = snapResize(tiny, 'e', lines, 6);
    expect(snapped.rect).toEqual(tiny);
    expect(snapped.guides).toEqual([]);
  });
});

describe('a page’s grid (docs/specs/page-settings.md)', () => {
  // Lines at 3, 11, 19…
  const grid = { step: 8, x: 3, y: 3 };
  const lines = snapLines([rect(0, 0, 200, 100)]);

  it('brings a moved box’s left and top sides onto it, however far', () => {
    expect(snapMove(rect(306, 404, 50, 50), NO_LINES, 6, grid)).toMatchObject({ dx: 1, dy: -1 });
    expect(snapMove(rect(307, 403, 50, 50), NO_LINES, 6, grid)).toMatchObject({ dx: 0, dy: 0 });
  });

  it('gives way to a neighbour’s line that is nearer', () => {
    // Left side 198: the neighbour's right edge 200 at 2, the grid's 195 at 3
    const near = snapMove(rect(198, 300, 50, 50), lines, 6, grid);
    expect(near.dx).toBe(2);
    expect(near.guides.map((guide) => guide.at)).toEqual([200]);
    // Left side 196: the grid's 195 at 1, the neighbour's 200 at 4
    const onGrid = snapMove(rect(196, 300, 50, 50), lines, 6, grid);
    expect(onGrid.dx).toBe(-1);
    expect(onGrid.guides).toEqual([]);
  });

  it('brings the sides a handle moves onto it, the others in place', () => {
    const snapped = snapResize(rect(10, 10, 100, 100), 'se', NO_LINES, 6, grid);
    expect(snapped.rect).toEqual({ minX: 10, minY: 10, maxX: 107, maxY: 107 });
    expect(snapResize(rect(10, 10, 100, 100), 'w', NO_LINES, 6, grid).rect.minX).toBe(11);
  });

  it('keeps a brick from being too small, a step further', () => {
    const wide = { step: 64, x: 0, y: 0 };
    expect(snapResize(rect(0, 0, 20, 100), 'e', NO_LINES, 6, wide).rect.maxX).toBe(64);
    expect(snapResize(rect(60, 0, 41, 100), 'w', NO_LINES, 6, wide, 40).rect.minX).toBe(0);
    // A shape that may be smaller is
    expect(snapResize(rect(0, 0, 9, 9), 'e', NO_LINES, 6, grid, 8).rect.maxX).toBe(11);
  });
});
