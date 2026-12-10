// The stacking order's four commands (docs/specs/stacking-order.md): bring to front, bring forward,
// send backward, send to back, on the bricks selected. Each gives the orders to write, or none
// when the command would change nothing seen. Forward and backward move the selection past the next
// brick it overlaps above (or below), not past the next order of the board, so every press shows a
// change; several selected keep their order among themselves and move as one. Frames keep their
// band behind every other brick: they are ordered among the frames alone, the other bricks among
// themselves. When no free order lies where the selection goes, the bricks above it (or below) are
// shifted by one up to the first free order, in the same batch. Pure functions: the engine applies
// what they give, as one step of the history.
import { MAX_ORDER, ORDER_STEP } from '@applied/contracts/brick';

/** The four commands. */
export type StackCommand = 'front' | 'forward' | 'backward' | 'back';

/**
 * Stacked
 *
 * Usage:  a brick as the commands read it: its key, its order, whether it is a frame, and its box.
 */
export interface Stacked {
  key: string;
  order: number;
  frame: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Reorder
 *
 * Usage:  an order to write: the brick's key and its new order.
 */
export interface Reorder {
  key: string;
  order: number;
}

/**
 * stackOrders
 *
 * Args:
 *   - command:  the command
 *   - selected: the bricks selected
 *   - around:   the other bricks the page holds that meet the selection's boxes (those it may go
 *               past, or shift), the selected left out
 *   - ends:     the highest and lowest orders the page knows (BoardEditor.orders)
 *
 * Returns: the orders to write, the selected bricks' and those shifted, in no given order; an
 * empty list when the command would change nothing seen (its entry greyed)
 */
export function stackOrders(
  command: StackCommand,
  selected: readonly Stacked[],
  around: readonly Stacked[],
  ends: { top: number; bottom: number },
): Reorder[] {
  // The frames among the frames, the other bricks among themselves
  return [true, false].flatMap((frame) => {
    const mine = selected.filter((brick) => brick.frame === frame).sort(byOrder);
    const others = around.filter((brick) => brick.frame === frame).sort(byOrder);

    if (mine.length === 0) {
      return [];
    }

    const upward = command === 'front' || command === 'forward';
    const passed = overlapped(mine, others, upward);

    if (passed === undefined) {
      return [];
    }

    if (command === 'front') {
      return mine.map((brick, i) => ({
        key: brick.key,
        order: Math.min(ends.top + ORDER_STEP * (i + 1), MAX_ORDER),
      }));
    }

    if (command === 'back') {
      return mine.map((brick, i) => ({
        key: brick.key,
        order: Math.max(ends.bottom - ORDER_STEP * (mine.length - i), 0),
      }));
    }

    return upward ? pastAbove(mine, others, passed) : pastBelow(mine, others, passed);
  });
}

// The order of the next brick the selection overlaps above it (the lowest of those above one of
// the selected bricks it overlaps), or below it (the highest); undefined for none. The others are
// put in a grid of GRID_CELL units, each in the cells its box covers, so each selected brick reads
// only those of its own cells: a thousand selected among tens of thousands stay quick
function overlapped(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  upward: boolean,
): number | undefined {
  let found: number | undefined;
  const grid = new Map<number, Stacked[]>();

  for (const other of others) {
    forEachCell(other, (cell) => {
      const held = grid.get(cell);

      if (held) {
        held.push(other);
      } else {
        grid.set(cell, [other]);
      }
    });
  }

  for (const brick of mine) {
    forEachCell(brick, (cell) => {
      for (const other of grid.get(cell) ?? []) {
        const beyond = upward ? other.order > brick.order : other.order < brick.order;

        if (
          beyond &&
          (found === undefined || (upward ? other.order < found : other.order > found)) &&
          overlap(brick, other)
        ) {
          found = other.order;
        }
      }
    });
  }

  return found;
}

// The side of the grid's cells, in board units
const GRID_CELL = 512;

// The cells a box covers, each given by one number
function forEachCell(box: Stacked, visit: (cell: number) => void): void {
  const [left, right] = [
    Math.floor(box.x / GRID_CELL),
    Math.floor((box.x + box.width) / GRID_CELL),
  ];
  const [top, bottom] = [
    Math.floor(box.y / GRID_CELL),
    Math.floor((box.y + box.height) / GRID_CELL),
  ];

  for (let cy = top; cy <= bottom; cy += 1) {
    for (let cx = left; cx <= right; cx += 1) {
      // Both within ±2^20 cells: one exact integer
      visit(cx * 2 ** 21 + cy);
    }
  }
}

// The selection put just above the order `passed`, the bricks above it shifted up by one while
// they are in its way
function pastAbove(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  passed: number,
): Reorder[] {
  const changes = mine.map((brick, i) => ({ key: brick.key, order: passed + 1 + i }));
  let next = passed + 1 + mine.length;

  for (const other of others) {
    if (other.order <= passed) {
      continue;
    }

    if (other.order >= next) {
      break;
    }

    changes.push({ key: other.key, order: next });
    next += 1;
  }

  return changes.map((change) => ({ ...change, order: Math.min(change.order, MAX_ORDER) }));
}

// The selection put just below the order `passed`, the bricks below it shifted down by one while
// they are in its way
function pastBelow(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  passed: number,
): Reorder[] {
  const changes = mine.map((brick, i) => ({ key: brick.key, order: passed - mine.length + i }));
  let next = passed - mine.length - 1;

  for (let i = others.length - 1; i >= 0; i -= 1) {
    const other = others[i];

    if (!other || other.order >= passed) {
      continue;
    }

    if (other.order <= next) {
      break;
    }

    changes.push({ key: other.key, order: next });
    next -= 1;
  }

  return changes.map((change) => ({ ...change, order: Math.max(change.order, 0) }));
}

// Whether two boxes overlap, more than along an edge
function overlap(a: Stacked, b: Stacked): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// By order, the lower first
function byOrder(a: Stacked, b: Stacked): number {
  return a.order - b.order;
}
