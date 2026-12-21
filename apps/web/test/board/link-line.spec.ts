// The line from an object to where its press leads (docs/specs/variables-and-prefabs.md, step 5):
// whole when its target is on the screen; cut to the board when the target is far, as a screen on
// another page is, so the browser never draws a curve hundreds of millions of pixels long.
import { LINK_MARGIN_PX, linkPath } from '../../src/board/link-line.js';

const viewport = { width: 1120, height: 808 };

// The points of a path's pieces: [start, control, control, end] for each
function pieces(d: string): { x: number; y: number }[][] {
  return d
    .split('M')
    .filter((piece) => piece.trim() !== '')
    .map((piece) => {
      const numbers = piece.replace('C', ' ').trim().split(/\s+/).map(Number);
      return [0, 2, 4, 6].map((at) => ({ x: numbers[at] ?? NaN, y: numbers[at + 1] ?? NaN }));
    });
}

describe('linkPath', () => {
  it('draws the whole curve when both ends are on the screen, as before', () => {
    expect(linkPath({ x: 100, y: 200 }, { x: 500, y: 300 }, viewport)).toBe(
      'M100 200 C300 200 300 300 500 300',
    );
  });

  it('keeps a pull of 40 px at least between ends close across', () => {
    expect(linkPath({ x: 100, y: 200 }, { x: 110, y: 400 }, viewport)).toBe(
      'M100 200 C140 200 70 400 110 400',
    );
  });

  it('cuts a line to a screen on another page to the board, from where it leaves the object', () => {
    // As the e2e test met it: a target 1.3e8 px away at 9 %
    const start = { x: 300, y: 130 };
    const d = linkPath(start, { x: 130_658_588, y: 99_743_234 }, viewport);
    const [piece, ...more] = pieces(d);

    expect(more).toEqual([]);
    expect(piece?.[0]).toEqual(start);

    // Every point of what is drawn within the board and its margin
    for (const point of piece ?? []) {
      expect(point.x).toBeGreaterThanOrEqual(-LINK_MARGIN_PX - 1);
      expect(point.x).toBeLessThanOrEqual(viewport.width + LINK_MARGIN_PX + 1);
      expect(point.y).toBeGreaterThanOrEqual(-LINK_MARGIN_PX - 1);
      expect(point.y).toBeLessThanOrEqual(viewport.height + LINK_MARGIN_PX + 1);
    }

    // And it reaches the margin, rather than stopping short
    const end = piece?.[3];
    expect(
      Math.max(
        -(end?.x ?? 0),
        (end?.x ?? 0) - viewport.width,
        -(end?.y ?? 0),
        (end?.y ?? 0) - viewport.height,
      ),
    ).toBeGreaterThan(LINK_MARGIN_PX - 2);
  });

  it('draws the end of a line whose object is far off, up to its target', () => {
    const end = { x: 600, y: 400 };
    const [piece, ...more] = pieces(linkPath({ x: -90_000_000, y: -5_000_000 }, end, viewport));

    expect(more).toEqual([]);
    expect(piece?.[3]).toEqual(end);
    expect(piece?.[0]?.x).toBeGreaterThanOrEqual(-LINK_MARGIN_PX - 1);
  });

  it('draws nothing when the line does not cross the board', () => {
    expect(linkPath({ x: -5_000, y: -5_000 }, { x: -9_000_000, y: -3_000 }, viewport)).toBe('');
  });
});
