// Align and distribute (docs/specs/whiteboard-shell.md, Key functionality 5, the selection's bar
// for several objects): the selection's objects lined up on an edge or a middle of the box that
// holds them all, or spaced evenly across or down. An object is a unit as a click picks it: a
// group below the selection's scope moves as one, its members keeping their places between them
// (docs/specs/groups.md). A locked object (docs/specs/lock.md) never moves: aligning, it is still
// one of the objects lined up, so the others come to it; distributing, it is left out. Pure
// functions of the members' boxes, so the engine and the tests share them: the engine turns the
// moves into one step of the history.
import { unitOf } from './groups.js';
import type { Rect } from './rect.js';

/** An edge or a middle the objects are lined up on: three across, three down. */
export type AlignEdge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/** The direction objects are spaced evenly in. */
export type DistributeAxis = 'across' | 'down';

/**
 * AlignMember
 *
 * Usage:  a member of the selection: its key, its groups from the outermost, the box that holds
 *         it on the board (turned, as the selection's frame draws it), and whether it is locked.
 *         An arrow has no box: it moves with the unit of its group, and is left otherwise (its
 *         anchored ends follow their bricks).
 */
export interface AlignMember {
  key: string;
  groups: readonly number[];
  box: Rect | undefined;
  locked: boolean;
}

/**
 * AlignUnit
 *
 * Usage:  an object of the selection: its members' keys, the box that holds them, and whether it
 *         stays where it is (one of its members is locked).
 */
export interface AlignUnit {
  keys: string[];
  box: Rect;
  fixed: boolean;
}

/**
 * Shift
 *
 * Usage:  how far a unit moves, in board units.
 */
export interface Shift {
  dx: number;
  dy: number;
}

/**
 * alignUnitsOf
 *
 * Args:    members: the selection's bricks and arrows; scope: the groups the selection is inside
 * Returns: its objects, in the members' order: each group below the scope once, each member in
 *          none alone; an arrow joins its group's object, and makes none of its own
 */
export function alignUnitsOf(
  members: readonly AlignMember[],
  scope: readonly number[],
): AlignUnit[] {
  const byGroup = new Map<number, AlignUnit>();
  const units: AlignUnit[] = [];
  // The arrows of a group whose bricks come later in the list
  const waiting = new Map<number, string[]>();

  for (const member of members) {
    const group = unitOf(member.groups, scope);
    const known = group === undefined ? undefined : byGroup.get(group);

    if (!member.box) {
      if (known) {
        known.keys.push(member.key);
        known.fixed ||= member.locked;
      } else if (group !== undefined) {
        waiting.set(group, [...(waiting.get(group) ?? []), member.key]);
      }

      continue;
    }

    if (known) {
      known.keys.push(member.key);
      known.box = union(known.box, member.box);
      known.fixed ||= member.locked;
      continue;
    }

    const unit: AlignUnit = { keys: [member.key], box: { ...member.box }, fixed: member.locked };
    units.push(unit);

    if (group !== undefined) {
      byGroup.set(group, unit);
      unit.keys.push(...(waiting.get(group) ?? []));
      waiting.delete(group);
    }
  }

  // A group's arrows locked make it fixed too
  for (const member of members) {
    const group = unitOf(member.groups, scope);
    const unit = group === undefined ? undefined : byGroup.get(group);

    if (unit && member.locked) {
      unit.fixed = true;
    }
  }

  return units;
}

/**
 * alignShifts
 *
 * Args:    units: the selection's objects; edge: the edge or middle to line them up on
 * Returns: each object's move, in the units' order: onto that edge or middle of the box holding
 *          them all; none for a fixed one, and none at all for fewer than two objects
 */
export function alignShifts(units: readonly AlignUnit[], edge: AlignEdge): Shift[] {
  const [first, ...others] = units;

  if (!first || others.length === 0) {
    return units.map(() => ({ dx: 0, dy: 0 }));
  }

  const all = others.reduce((box, unit) => union(box, unit.box), first.box);

  return units.map(({ box, fixed }) => {
    if (fixed) {
      return { dx: 0, dy: 0 };
    }

    switch (edge) {
      case 'left':
        return { dx: all.minX - box.minX, dy: 0 };
      case 'centre':
        return { dx: (all.minX + all.maxX - box.minX - box.maxX) / 2, dy: 0 };
      case 'right':
        return { dx: all.maxX - box.maxX, dy: 0 };
      case 'top':
        return { dx: 0, dy: all.minY - box.minY };
      case 'middle':
        return { dx: 0, dy: (all.minY + all.maxY - box.minY - box.maxY) / 2 };
      case 'bottom':
        return { dx: 0, dy: all.maxY - box.maxY };
    }
  });
}

/**
 * distributeShifts
 *
 * Args:    units: the selection's objects; axis: across (left to right) or down (top to bottom)
 * Returns: each object's move, in the units' order: the objects that move, taken in their order
 *          along the axis (by their centres), the first and the last kept, the others placed
 *          between them with equal gaps; a fixed object stays and is left out of the spacing;
 *          no move with fewer than three objects that move
 */
export function distributeShifts(units: readonly AlignUnit[], axis: DistributeAxis): Shift[] {
  const shifts = units.map(() => ({ dx: 0, dy: 0 }));
  const across = axis === 'across';
  const min = (box: Rect): number => (across ? box.minX : box.minY);
  const size = (box: Rect): number => (across ? box.maxX - box.minX : box.maxY - box.minY);
  const movable = units
    .map((unit, index) => ({ index, box: unit.box, fixed: unit.fixed }))
    .filter((unit) => !unit.fixed)
    .sort(
      (a, b) => min(a.box) + size(a.box) / 2 - (min(b.box) + size(b.box) / 2) || a.index - b.index,
    );

  const first = movable[0];
  const last = movable[movable.length - 1];

  if (movable.length < 3 || !first || !last) {
    return shifts;
  }

  const start = min(first.box);
  const span = min(last.box) + size(last.box) - start;
  const sizes = movable.reduce((sum, unit) => sum + size(unit.box), 0);
  const gap = (span - sizes) / (movable.length - 1);
  let at = start;

  for (const unit of movable) {
    const delta = at - min(unit.box);
    const shift = shifts[unit.index];

    if (shift) {
      if (across) {
        shift.dx = delta;
      } else {
        shift.dy = delta;
      }
    }

    at += size(unit.box) + gap;
  }

  return shifts;
}

// The rectangle holding both
function union(a: Rect, b: Rect): Rect {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}
