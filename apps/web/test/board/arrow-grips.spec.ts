// The grips of an arrow selected (docs/specs/arrows.md, Key functionality 7 and 9): a middle
// segment's pill and its offset, which moves that segment across its axis and keeps the route
// orthogonal; the free ends and the offsets moved with the selection.
import { HEAD_END, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import { applyOffsets, middleSegment, type SegmentGrip } from '../../src/board/arrow-route.js';
import type { PageArrow } from '../../src/board/arrows.js';
import { movedArrow } from '../../src/board/selection.js';

// A Z: right from (0, 0), down at x 100, right to (200, 80)
const z = (): Float64Array => new Float64Array([0, 0, 16, 0, 100, 0, 100, 80, 184, 80, 200, 80]);

describe('middleSegment', () => {
  it('finds the middle segments, never the first or the last', () => {
    const grip: SegmentGrip = { x: 0, y: 0, vertical: false };

    expect(middleSegment(grip, z(), 6, 0)).toBe(true);
    expect(grip).toEqual({ x: 58, y: 0, vertical: false });
    expect(middleSegment(grip, z(), 6, 1)).toBe(true);
    expect(grip).toEqual({ x: 100, y: 40, vertical: true });
    expect(middleSegment(grip, z(), 6, 2)).toBe(true);
    expect(middleSegment(grip, z(), 6, 3)).toBe(false);
    expect(middleSegment(grip, new Float64Array([0, 0, 200, 0]), 2, 0)).toBe(false);
  });
});

describe('applyOffsets', () => {
  it('moves a vertical segment to its x, its neighbours stretched', () => {
    const route = z();
    applyOffsets(route, 6, (k) => (k === 1 ? 140 : NaN));

    expect([...route]).toEqual([0, 0, 16, 0, 140, 0, 140, 80, 184, 80, 200, 80]);
  });

  it('leaves the ends in place and ignores the segments the route lacks', () => {
    const route = new Float64Array([0, 0, 200, 0]);
    applyOffsets(route, 2, () => 50);

    expect([...route]).toEqual([0, 0, 200, 0]);
  });
});

describe('movedArrow', () => {
  const free = (x: number, y: number): PageArrow['start'] => ({
    brick: null,
    side: 0,
    at: 0.5,
    x,
    y,
  });
  const on = (brick: string, side: number): PageArrow['start'] => ({
    brick,
    side,
    at: 0.5,
    x: 0,
    y: 0,
  });
  const arrow = (start: PageArrow['start'], end: PageArrow['start']): PageArrow => ({
    start,
    end,
    width: 0,
    dashed: false,
    heads: HEAD_END,
    offsets: [null, 140, 30],
  });
  const vertical = [false, true, false];

  it('moves the free ends, and the offsets when both ends move', () => {
    const moved = movedArrow(
      { fields: arrow(free(0, 0), on('#1', SIDE_W)), vertical },
      10,
      5,
      (b) => b === '#1',
    );

    expect(moved?.start).toEqual(free(10, 5));
    expect(moved?.end).toEqual(on('#1', SIDE_W));
    expect(moved?.offsets).toEqual([null, 150, 35]);
  });

  it('keeps the offsets when an end stays on a brick not moved', () => {
    const moved = movedArrow(
      { fields: arrow(free(0, 0), on('#2', SIDE_E)), vertical },
      10,
      5,
      () => false,
    );

    expect(moved?.start).toEqual(free(10, 5));
    expect(moved?.offsets).toEqual([null, 140, 30]);
  });

  it('changes nothing of an arrow between two bricks not moved', () => {
    expect(
      movedArrow(
        { fields: arrow(on('#1', SIDE_E), on('#2', SIDE_W)), vertical },
        10,
        5,
        () => false,
      ),
    ).toBeUndefined();
  });
});
