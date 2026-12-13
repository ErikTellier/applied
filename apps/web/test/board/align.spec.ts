// Align and distribute (docs/specs/whiteboard-shell.md, Key functionality 5): the selection's
// objects found from its members and groups, lined up on an edge or a middle, spaced evenly; a
// locked object kept in place.
import { describe, expect, it } from 'vitest';
import {
  alignShifts,
  alignUnitsOf,
  distributeShifts,
  type AlignMember,
  type AlignUnit,
} from '../../src/board/align.js';

// A unit of one box
const unit = (
  minX: number,
  minY: number,
  width: number,
  height: number,
  fixed = false,
): AlignUnit => ({
  keys: [`${String(minX)},${String(minY)}`],
  box: { minX, minY, maxX: minX + width, maxY: minY + height },
  fixed,
});

// A member of the selection
const member = (
  key: string,
  groups: number[],
  box: [number, number, number, number] | undefined,
  locked = false,
): AlignMember => ({
  key,
  groups,
  box: box && { minX: box[0], minY: box[1], maxX: box[2], maxY: box[3] },
  locked,
});

describe('alignUnitsOf', () => {
  it('makes one object of each group below the scope, and one of each member alone', () => {
    const units = alignUnitsOf(
      [
        member('a', [], [0, 0, 10, 10]),
        member('b', [7], [20, 0, 30, 10]),
        member('c', [7], [40, 5, 50, 30]),
        member('d', [], [60, 0, 70, 10]),
      ],
      [],
    );

    expect(units.map((one) => one.keys)).toEqual([['a'], ['b', 'c'], ['d']]);
    expect(units[1]?.box).toEqual({ minX: 20, minY: 0, maxX: 50, maxY: 30 });
  });

  it('takes the members inside a group entered one by one', () => {
    const units = alignUnitsOf(
      [member('b', [7], [20, 0, 30, 10]), member('c', [7, 3], [40, 5, 50, 30])],
      [7],
    );

    expect(units.map((one) => one.keys)).toEqual([['b'], ['c']]);
  });

  it('puts an arrow with its group, and leaves an arrow alone out', () => {
    const units = alignUnitsOf(
      [
        member('~1', [7], undefined),
        member('b', [7], [20, 0, 30, 10]),
        member('~2', [], undefined),
        member('c', [], [0, 0, 5, 5]),
      ],
      [],
    );

    expect(units.map((one) => one.keys)).toEqual([['b', '~1'], ['c']]);
  });

  it('makes an object with a locked member fixed', () => {
    const units = alignUnitsOf(
      [
        member('a', [1], [0, 0, 1, 1]),
        member('b', [1], [2, 2, 3, 3], true),
        member('c', [], [5, 5, 6, 6]),
      ],
      [],
    );

    expect(units.map((one) => one.fixed)).toEqual([true, false]);
  });
});

describe('alignShifts', () => {
  const units = [unit(0, 0, 10, 10), unit(30, 20, 20, 40), unit(100, 5, 10, 10)];

  it('lines the objects up on the left, the centre and the right of their box', () => {
    expect(alignShifts(units, 'left').map((shift) => shift.dx)).toEqual([0, -30, -100]);
    expect(alignShifts(units, 'centre').map((shift) => shift.dx)).toEqual([50, 15, -50]);
    expect(alignShifts(units, 'right').map((shift) => shift.dx)).toEqual([100, 60, 0]);
    expect(alignShifts(units, 'right').every((shift) => shift.dy === 0)).toBe(true);
  });

  it('lines them up on the top, the middle and the bottom', () => {
    expect(alignShifts(units, 'top').map((shift) => shift.dy)).toEqual([0, -20, -5]);
    expect(alignShifts(units, 'middle').map((shift) => shift.dy)).toEqual([25, -10, 20]);
    expect(alignShifts(units, 'bottom').map((shift) => shift.dy)).toEqual([50, 0, 45]);
    expect(alignShifts(units, 'bottom').every((shift) => shift.dx === 0)).toBe(true);
  });

  it('keeps a locked object in place, the others coming to it', () => {
    const shifts = alignShifts([unit(0, 0, 10, 10), unit(-50, 0, 10, 10, true)], 'left');

    expect(shifts).toEqual([
      { dx: -50, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });

  it('moves nothing with fewer than two objects', () => {
    expect(alignShifts([unit(5, 5, 1, 1)], 'left')).toEqual([{ dx: 0, dy: 0 }]);
    expect(alignShifts([], 'left')).toEqual([]);
  });
});

describe('distributeShifts', () => {
  it('spaces the objects across with equal gaps, the first and the last kept', () => {
    // Widths 10, 20, 10 between 0 and 100: gaps of 30
    const shifts = distributeShifts(
      [unit(0, 0, 10, 10), unit(90, 0, 10, 10), unit(15, 50, 20, 10)],
      'across',
    );

    expect(shifts).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 25, dy: 0 },
    ]);
  });

  it('spaces them down by the order of their centres', () => {
    const shifts = distributeShifts(
      [unit(0, 100, 10, 20), unit(0, 0, 10, 10), unit(0, 20, 10, 10)],
      'down',
    );

    // Heights 10, 10, 20 from 0 to 120: gaps of 40
    expect(shifts.map((shift) => shift.dy)).toEqual([0, 0, 30]);
    expect(shifts.every((shift) => shift.dx === 0)).toBe(true);
  });

  it('leaves a locked object out, and moves nothing for fewer than three', () => {
    const shifts = distributeShifts(
      [unit(0, 0, 10, 10), unit(40, 0, 10, 10, true), unit(90, 0, 10, 10), unit(60, 0, 10, 10)],
      'across',
    );

    // The three free ones: 0, 60, 90 wide 10 each, from 0 to 100: gaps of 35
    expect(shifts.map((shift) => shift.dx)).toEqual([0, 0, 0, -15]);
    expect(distributeShifts([unit(0, 0, 1, 1), unit(9, 0, 1, 1)], 'across')).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });
});
