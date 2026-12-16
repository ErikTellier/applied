// The stacking order's four commands (docs/specs/stacking-order.md): bring to front, bring forward,
// send backward, send to back, on the bricks selected. Each gives the orders to write, or none
// when the command would change nothing seen. Forward and backward move the selection past the next
// brick it overlaps above (or below), not past the next order of the board, so every press shows a
// change; several selected keep their order among themselves and move as one. Frames and bricks
// share one order (docs/specs/layouts-without-limits.md, step 2): a frame moves with what it
// holds, a frame passed is passed with what it holds there, and a child never goes under its own
// frame. When no free order lies where the selection goes, the bricks above it (or below) are
// shifted by one up to the first free order, in the same batch. An arrow is over every brick until
// it is sent backward, which gives it a place among them. Pure functions: the engine applies what
// they give, as one step of the history.
import { MAX_ORDER, ORDER_STEP } from '@applied/contracts/brick';

/** The four commands. */
export type StackCommand = 'front' | 'forward' | 'backward' | 'back';

/**
 * Stacked
 *
 * Usage:  a brick as the commands read it: its key, its order, the key of the frame it is in, and its
 * box.
 */
export interface Stacked {
  key: string;
  order: number;
  parent?: string | undefined;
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
 *   - selected: the bricks selected, with what the frames among them hold
 *   - around:   the other bricks the page holds that meet the selection's boxes (those it may go
 *               past, or shift), with the frames they and the selected are in and what the frames
 *               among them hold, the selected left out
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
  const bricks = new Map([...around, ...selected].map((brick) => [brick.key, brick]));
  const orders = new Map<string, number>();
  const now = (brick: Stacked): Stacked => {
    const order = orders.get(brick.key);
    return order === undefined ? brick : { ...brick, order };
  };
  const upward = command === 'front' || command === 'forward';
  let { top } = ends;

  // The selected of one frame move as one, those of another apart: each stays over its own
  for (const [frame, group] of byFrame(selected, bricks)) {
    const keys = new Set(group.map((brick) => brick.key));
    const mine = group.map(now).sort(byOrder);
    const others = [...bricks.values()]
      .filter((brick) => !keys.has(brick.key))
      .map(now)
      .sort(byOrder);
    const holders = new Set(framesOf(frame, bricks));
    // Over everything, or under it, whichever brick is next
    const whole = command === 'front' || (command === 'back' && frame === undefined);
    const passed = whole
      ? overlapped(mine, others, upward, true)[0]?.order
      : nextPassed(mine, others, holders, bricks, command);

    if (passed === undefined) {
      continue;
    }

    let changes: Reorder[];

    if (command === 'front') {
      changes = mine.map((brick, i) => ({
        key: brick.key,
        order: Math.min(top + ORDER_STEP * (i + 1), MAX_ORDER),
      }));
      top = Math.min(top + ORDER_STEP * mine.length, MAX_ORDER);
    } else if (command === 'back' && frame === undefined) {
      changes = mine.map((brick, i) => ({
        key: brick.key,
        order: Math.max(ends.bottom - ORDER_STEP * (mine.length - i), 0),
      }));
    } else {
      changes = upward ? pastAbove(mine, others, passed) : pastBelow(mine, others, passed);
    }

    for (const { key, order } of changes) {
      orders.set(key, order);
    }
  }

  return [...orders].map(([key, order]) => ({ key, order }));
}

// The selected by the frame the outermost of them is in, undefined for none
function byFrame(
  selected: readonly Stacked[],
  bricks: ReadonlyMap<string, Stacked>,
): Map<string | undefined, Stacked[]> {
  const keys = new Set(selected.map((brick) => brick.key));
  const groups = new Map<string | undefined, Stacked[]>();

  for (const brick of selected) {
    // Past the last of its frames selected
    const frames = framesOf(brick.parent, bricks);
    const last = frames.findLastIndex((frame) => keys.has(frame));
    const frame = last < 0 ? brick.parent : bricks.get(frames[last] ?? '')?.parent;
    const held = groups.get(frame);

    if (held) {
      held.push(brick);
    } else {
      groups.set(frame, [brick]);
    }
  }

  return groups;
}

// A frame and the frames holding it, from the innermost out
function framesOf(frame: string | undefined, bricks: ReadonlyMap<string, Stacked>): string[] {
  const found: string[] = [];

  for (let at = frame; at !== undefined && !found.includes(at); at = bricks.get(at)?.parent) {
    found.push(at);
  }

  return found;
}

// The order a command goes past: the next brick the selection overlaps above it, or below; sent to
// the back of its frame, the lowest it overlaps there. With a brick go those overlapped of the
// outermost frame holding it and not the selection. Undefined when there is none
function nextPassed(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  holders: ReadonlySet<string>,
  bricks: ReadonlyMap<string, Stacked>,
  command: StackCommand,
): number | undefined {
  const upward = command === 'front' || command === 'forward';
  // Under its frame a child never goes
  const floor = Math.max(
    -1,
    ...[...holders].map((key) => others.find((brick) => brick.key === key)?.order ?? -1),
  );
  const met = overlapped(
    mine,
    others.filter((brick) => !holders.has(brick.key) && (upward || brick.order > floor)),
    upward,
  ).sort(byOrder);
  const next = upward || command === 'back' ? met[0] : met[met.length - 1];

  if (!next) {
    return undefined;
  }

  const blockOf = (brick: Stacked): string =>
    framesOf(brick.parent, bricks).findLast((frame) => !holders.has(frame)) ?? brick.key;
  const block = blockOf(next);
  const orders = met.filter((brick) => blockOf(brick) === block).map((brick) => brick.order);
  return upward ? Math.max(...orders) : Math.min(...orders);
}

// The bricks one of the selected overlaps that lie above it, or below it (with `any`, the
// first found are enough, to know there is one). The others are put in a grid of GRID_CELL units,
// each in the cells its box covers, so each selected brick reads only those of its own cells: a
// thousand selected among tens of thousands stay quick
function overlapped(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  upward: boolean,
  any = false,
): Stacked[] {
  const found = new Set<Stacked>();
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
    if (any && found.size > 0) {
      break;
    }

    forEachCell(brick, (cell) => {
      for (const other of grid.get(cell) ?? []) {
        const beyond = upward ? other.order > brick.order : other.order < brick.order;

        if (beyond && overlap(brick, other)) {
          found.add(other);
        }
      }
    });
  }

  return [...found];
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

// The selection put just above the order `passed`, those of it above already left there, and the
// bricks above it shifted up by one while they are in its way
function pastAbove(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  passed: number,
): Reorder[] {
  const moving = mine.filter((brick) => brick.order <= passed);
  const staying = [...others, ...mine].filter((brick) => brick.order > passed).sort(byOrder);
  const changes = moving.map((brick, i) => ({ key: brick.key, order: passed + 1 + i }));
  let next = passed + 1 + moving.length;

  for (const other of staying) {
    if (other.order >= next) {
      break;
    }

    changes.push({ key: other.key, order: next });
    next += 1;
  }

  return changes.map((change) => ({ ...change, order: Math.min(change.order, MAX_ORDER) }));
}

// The selection put just below the order `passed`, those of it below already left there, and the
// bricks below it shifted down by one while they are in its way
function pastBelow(
  mine: readonly Stacked[],
  others: readonly Stacked[],
  passed: number,
): Reorder[] {
  const moving = mine.filter((brick) => brick.order >= passed);
  const staying = [...others, ...mine]
    .filter((brick) => brick.order < passed)
    .sort((a, b) => b.order - a.order);
  const changes = moving.map((brick, i) => ({
    key: brick.key,
    order: passed - moving.length + i,
  }));
  let next = passed - moving.length - 1;

  for (const other of staying) {
    if (other.order <= next) {
      break;
    }

    changes.push({ key: other.key, order: next });
    next -= 1;
  }

  return changes.map((change) => ({ ...change, order: Math.max(change.order, 0) }));
}

/**
 * arrowPlace
 *
 * Args:
 *   - command: the command
 *   - order:   the arrow's place among the bricks, null over them all
 *   - crossed: the orders of the bricks it crosses, the frames it lies in left out
 *   - floor:   the order of the highest frame it lies in, -1 for none
 *
 * Returns: its new place (docs/specs/layouts-without-limits.md, item 10): under the next brick it
 * crosses, or over the next one, null once none is left over it; undefined when nothing would be
 * seen to change
 */
export function arrowPlace(
  command: StackCommand,
  order: number | null,
  crossed: readonly number[],
  floor: number,
): number | null | undefined {
  // An arrow is drawn over the brick of its own order
  const above = order === null ? [] : crossed.filter((one) => one > order);
  const below = crossed.filter((one) => one > floor && (order === null || one <= order));

  if (command === 'front' || command === 'forward') {
    if (order === null || above.length === 0) {
      return undefined;
    }

    return command === 'front' || above.length === 1 ? null : Math.min(...above);
  }

  return below.length === 0
    ? undefined
    : (command === 'back' ? Math.min(...below) : Math.max(...below)) - 1;
}

/**
 * crosses
 *
 * Args:    route: a drawn arrow's points, x and y in turn; count: how many; box: a brick's
 * Returns: whether the route goes into the box, more than up to its edge, where an arrow ends
 */
export function crosses(
  route: ArrayLike<number>,
  count: number,
  box: Pick<Stacked, 'x' | 'y' | 'width' | 'height'>,
): boolean {
  const left = box.x + EDGE;
  const top = box.y + EDGE;
  const right = box.x + box.width - EDGE;
  const bottom = box.y + box.height - EDGE;

  for (let i = 0; i + 1 < count; i += 1) {
    const x = route[i * 2] ?? 0;
    const y = route[i * 2 + 1] ?? 0;
    const dx = (route[i * 2 + 2] ?? 0) - x;
    const dy = (route[i * 2 + 3] ?? 0) - y;
    let from = 0;
    let to = 1;

    // The part of the segment between each pair of sides (Liang and Barsky)
    for (const [step, room] of [
      [-dx, x - left],
      [dx, right - x],
      [-dy, y - top],
      [dy, bottom - y],
    ] as const) {
      if (step === 0) {
        to = room <= 0 ? -1 : to;
      } else if (step < 0) {
        from = Math.max(from, room / step);
      } else {
        to = Math.min(to, room / step);
      }
    }

    if (from < to) {
      return true;
    }
  }

  return false;
}

// How far into a brick an arrow goes to cross it, in board units
const EDGE = 1;

// Whether two boxes overlap, more than along an edge
function overlap(a: Stacked, b: Stacked): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// By order, the lower first
function byOrder(a: Stacked, b: Stacked): number {
  return a.order - b.order;
}
