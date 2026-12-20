// The layers' lists as the page holds them (docs/specs/layers-and-modes.md, items 20 to 31): the
// blocks read so far, what is unfolded, and from them the lines of the panel, one after another. A
// page may list a million rows: a line is found from its number, through a few runs (a list is one,
// cut where a frame or a group is open), and only the blocks looked at are read. And where rows
// dragged go: the orders to write, the place in a layout. Pure, so it is unit tested without a page;
// layers.tsx draws it and reads the blocks.
import { MAX_ORDER, ORDER_STEP } from '@applied/contracts/brick';
import { LAYOUT_COLUMN, LAYOUT_NONE, LAYOUT_ROW, isGraphMode } from '@applied/contracts/layout';
import type { LayerBlock, LayerRow, LayerStep } from '../../api/layers.js';

/** How many rows a block has, as the server cuts them (layers.rs, LAYERS_BLOCK). */
export const LAYERS_BLOCK = 200;

// The end of a list's name that says it is of arrows
const ARROWS = '!';

/**
 * Line
 *
 * Usage:  a line of the panel. `rows`: the row at `index` of the list `list`, undefined while its block
 *         is read; `arrows`: the row gathering the `count` arrows of a frame or of the page, its own
 *         list being `list`. `depth`: how far in it is drawn.
 */
export type Line =
  | { kind: 'row'; list: string; index: number; depth: number; row: LayerRow | undefined }
  | { kind: 'arrows'; list: string; count: number; depth: number; open: boolean };

// Lines that follow each other in one list, the first at `from`
interface Run {
  kind: 'row' | 'arrows';
  start: number;
  count: number;
  list: string;
  from: number;
  depth: number;
}

interface List {
  total: number;
  rows: Map<number, LayerRow>;
  // The blocks read since the last change of the board
  fresh: Set<number>;
}

/**
 * rowName
 *
 * Args:    row: a row
 * Returns: what names it on the page: "12" for a brick, "g7" for a group, "a5" for an arrow
 */
export const rowName = (row: LayerRow): string =>
  'id' in row ? String(row.id) : 'group' in row ? `g${String(row.group)}` : `a${String(row.arrow)}`;

/**
 * childList
 *
 * Args:    list: the list a row is in; row: the row
 * Returns: the name of the list it holds: a frame's id, a group after those it is in; undefined for
 *          a row that holds none
 */
export function childList(list: string, row: LayerRow): string | undefined {
  if ('group' in row) {
    return list.includes('g') ? `${list}.${String(row.group)}` : `${list}g${String(row.group)}`;
  }

  return 'id' in row && row.holds !== undefined ? String(row.id) : undefined;
}

/**
 * listFrame, listGroups
 *
 * Args:    list: a list's name
 * Returns: the id of the frame it is in, undefined for the page; the groups it is in, the outermost
 *          first
 */
export function listFrame(list: string): number | undefined {
  const id = Number.parseInt(list, 10);
  return Number.isNaN(id) ? undefined : id;
}

export const listGroups = (list: string): number[] =>
  (list.split('g')[1] ?? '').split('.').flatMap((id) => (id === '' ? [] : [Number(id)]));

/** Whether a list is of arrows. */
export const isArrowList = (list: string): boolean => list.endsWith(ARROWS);

/** The list of the arrows of a frame's or of the page's list. */
export const arrowList = (list: string): string => list + ARROWS;

/**
 * Layers
 *
 * Usage:  the lists of one page: `take` the blocks as they come, `unfold` and `fold`, then `count`
 *         and `lineAt` for the panel to draw; `missing` says which blocks the lines in view need.
 *         `stale()` when the board changed: what is shown stays until its block is read again.
 */
export class Layers {
  private readonly lists = new Map<string, List>();
  // What is open: a list's name, and the place in its parent list of the row that holds it
  private readonly open = new Map<string, { parent: string; index: number }>();
  private arrows: Readonly<Record<string, number>> = {};
  private runs: Run[] | undefined;
  private lines = 0;

  /** The lines of the panel. */
  get count(): number {
    this.allRuns();
    return this.lines;
  }

  /** Whether the page's own list was read, so that "nothing here" may be said. */
  get read(): boolean {
    return this.lists.has('');
  }

  /** Whether a list is unfolded. */
  isOpen(list: string): boolean {
    return this.open.has(list);
  }

  /** How many arrows a frame lists, or the page (""). */
  arrowsOf(list: string): number {
    return list.includes('g') ? 0 : (this.arrows[list === '' ? '0' : list] ?? 0);
  }

  /** The arrows' counts read. */
  countArrows(counts: Readonly<Record<string, number>>): void {
    this.arrows = counts;
    this.runs = undefined;
  }

  /**
   * take
   *
   * Args:    list: a list's name; block: a block of it, read
   * Returns: the lists open whose row is no longer where it was: the caller finds them (`moved`), or
   *          folds them
   */
  take(list: string, block: LayerBlock): string[] {
    const held = this.listOf(list);
    held.fresh.add(Math.floor(block.from / LAYERS_BLOCK));
    this.runs = undefined;

    if (held.total !== block.total) {
      held.total = block.total;

      for (const index of [...held.rows.keys()]) {
        if (index >= block.total) {
          held.rows.delete(index);
        }
      }
    }

    const found = new Set<string>();
    block.rows.forEach((row, i) => {
      const index = block.from + i;
      const child = childList(list, row);
      held.rows.set(index, row);

      if (child !== undefined && this.open.has(child)) {
        this.open.set(child, { parent: list, index });
        found.add(child);
      }
    });

    return [...this.open]
      .filter(
        ([child, { parent, index }]) =>
          parent === list &&
          !found.has(child) &&
          !isArrowList(child) &&
          (index >= block.total ||
            (index >= block.from && index < block.from + Math.max(block.rows.length, 1))),
      )
      .map(([child]) => child);
  }

  /** Every block asked again when it is next looked at: the board changed. */
  stale(): void {
    for (const list of this.lists.values()) {
      list.fresh.clear();
    }
  }

  /** The list a row holds unfolded, or folded again with those open in it. */
  unfold(list: string, parent: string, index: number): void {
    this.open.set(list, { parent, index });
    this.runs = undefined;
  }

  fold(list: string): void {
    this.open.delete(list);
    this.runs = undefined;

    for (const [child, { parent }] of [...this.open]) {
      if (parent === list) {
        this.fold(child);
      }
    }
  }

  /** The gathered arrows of a list unfolded, or folded. */
  toggleArrows(list: string): void {
    const arrows = arrowList(list);

    if (this.open.has(arrows)) {
      this.fold(arrows);
    } else {
      this.unfold(arrows, list, -1);
    }
  }

  /**
   * reveal
   *
   * Args:    path: the steps down to a row (fetchLayerPath), cut where the row to show is
   * Returns: the line it is on, everything it is in unfolded; undefined for an empty path
   */
  reveal(path: readonly LayerStep[]): number | undefined {
    const last = path.at(-1);

    if (!last) {
      return undefined;
    }

    path.slice(0, -1).forEach((step, i) => {
      const next = path[i + 1];

      // The arrows of a frame are listed under its own name: their row is in it, not another list
      if (next && next.in !== step.in) {
        this.unfold(next.in, step.in, step.index);
      }
    });

    const list = last.arrows ? arrowList(last.in) : last.in;

    if (last.arrows && this.arrowsOf(last.in) > 1 && !this.open.has(list)) {
      this.unfold(list, last.in, -1);
    }

    return this.lineOf(list, last.index);
  }

  /**
   * lineOf
   *
   * Args:    list, index: a row's place
   * Returns: its line, undefined while what holds it is folded
   */
  lineOf(list: string, index: number): number | undefined {
    const run = this.allRuns().find(
      (one) =>
        one.kind === 'row' &&
        one.list === list &&
        index >= one.from &&
        index < one.from + one.count,
    );
    return run && run.start + index - run.from;
  }

  /**
   * lineAt
   *
   * Args:    at: a line's number
   * Returns: the line, undefined past the last
   */
  lineAt(at: number): Line | undefined {
    const runs = this.allRuns();
    let low = 0;
    let high = runs.length - 1;

    while (low < high) {
      const middle = Math.ceil((low + high) / 2);

      if ((runs[middle]?.start ?? 0) <= at) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    const run = runs[low];

    if (!run || at < 0 || at >= run.start + run.count) {
      return undefined;
    }

    if (run.kind === 'arrows') {
      const list = arrowList(run.list);
      return {
        kind: 'arrows',
        list: run.list,
        count: this.arrowsOf(run.list),
        depth: run.depth,
        open: this.open.has(list),
      };
    }

    const index = run.from + at - run.start;
    return {
      kind: 'row',
      list: run.list,
      index,
      depth: run.depth,
      row: this.lists.get(run.list)?.rows.get(index),
    };
  }

  /**
   * missing
   *
   * Args:    from, to: the lines in view, `to` left out
   * Returns: the blocks to read for them, each with its list's name and its first row: not read, or
   *          read before the last change; with the first block of each list open and not read yet, and
   *          the blocks where what is open is, so that it is followed when it moves
   */
  missing(from: number, to: number): { list: string; from: number }[] {
    const asked = new Map<string, { list: string; from: number }>();
    const ask = (list: string, index: number): void => {
      const block = Math.floor(Math.max(index, 0) / LAYERS_BLOCK);

      if (!this.lists.get(list)?.fresh.has(block)) {
        asked.set(`${list}/${String(block)}`, { list, from: block * LAYERS_BLOCK });
      }
    };

    // Not read yet, or read empty: no line of it would ask for its rows once there are some
    if ((this.lists.get('')?.total ?? 0) === 0) {
      ask('', 0);
    }

    for (const [list, { parent, index }] of this.open) {
      if (!isArrowList(list)) {
        ask(parent, index);
      }

      if (!this.lists.has(list)) {
        ask(list, 0);
      }
    }

    for (let at = from; at < to; at += 1) {
      const line = this.lineAt(at);

      if (line?.kind === 'row') {
        ask(line.list, line.index);
      }
    }

    return [...asked.values()];
  }

  /** The rows read of the lists shown, with their places: what is selected is looked for there. */
  *held(): Generator<{ list: string; index: number; row: LayerRow }> {
    for (const [list, { rows }] of this.lists) {
      if (list === '' || this.open.has(list)) {
        for (const [index, row] of rows) {
          yield { list, index, row };
        }
      }
    }
  }

  /** The row at a place, undefined while it is not read. */
  rowAt(list: string, index: number): LayerRow | undefined {
    return this.lists.get(list)?.rows.get(index);
  }

  /** How many rows a list has, 0 before it is read. */
  totalOf(list: string): number {
    return this.lists.get(list)?.total ?? 0;
  }

  private listOf(list: string): List {
    const held = this.lists.get(list) ?? { total: 0, rows: new Map(), fresh: new Set() };
    this.lists.set(list, held);
    return held;
  }

  // The runs, worked out again once something was read or unfolded
  private allRuns(): Run[] {
    if (!this.runs) {
      this.runs = [];
      this.lines = 0;
      this.addList('', 0);
    }

    return this.runs;
  }

  private addRun(
    kind: Run['kind'],
    list: string,
    from: number,
    count: number,
    depth: number,
  ): void {
    if (count > 0) {
      this.runs?.push({ kind, start: this.lines, count, list, from, depth });
      this.lines += count;
    }
  }

  // A list's lines: its arrows first, then its rows, what is open in it after its row
  private addList(list: string, depth: number): void {
    const arrows = this.arrowsOf(list);
    const gathered = arrowList(list);

    if (arrows === 1) {
      // One alone is a row by itself
      this.listOf(gathered).total ||= 1;
      this.addRun('row', gathered, 0, 1, depth);
    } else if (arrows > 1) {
      this.addRun('arrows', list, 0, 1, depth);

      if (this.open.has(gathered)) {
        this.addRun('row', gathered, 0, arrows, depth + 1);
      }
    }

    const total = this.totalOf(list);
    const inside = [...this.open]
      .filter(([child, { parent }]) => parent === list && !isArrowList(child))
      .sort(([, a], [, b]) => a.index - b.index);
    let from = 0;

    for (const [child, { index }] of inside) {
      if (index < total) {
        this.addRun('row', list, from, index + 1 - from, depth);
        this.addList(child, depth + 1);
        from = index + 1;
      }
    }

    this.addRun('row', list, from, total - from, depth);
  }
}

/**
 * Placed
 *
 * Usage:  a brick as a move of rows reads it: its key and its order.
 */
export interface Placed {
  key: string;
  order: number;
}

/**
 * ordersBetween
 *
 * Args:
 *   - moving: the bricks that move, what they hold with them
 *   - around: the others of the page, at least those whose order is near
 *   - place:  where they go: just over the order `over`, or just under the order `under` (the last of
 *             a list), or over everything (`top`, the page's highest order)
 *
 * Returns: the orders to write, those that move keeping their order among themselves and the others
 *          in the way shifted by one up to the first free order; none for those already right
 */
export function ordersBetween(
  moving: readonly Placed[],
  around: readonly Placed[],
  place: { over: number } | { under: number } | { top: number },
): Placed[] {
  const block = [...moving].sort((a, b) => a.order - b.order);
  const placed = new Map<string, number>();

  if ('top' in place) {
    block.forEach(({ key }, i) => placed.set(key, place.top + ORDER_STEP * (i + 1)));
  } else if ('over' in place) {
    let next = place.over + 1;
    block.forEach(({ key }) => placed.set(key, next++));

    for (const { key, order } of around
      .filter((brick) => brick.order > place.over)
      .sort((a, b) => a.order - b.order)) {
      if (order >= next) {
        break;
      }

      placed.set(key, next++);
    }
  } else {
    let next = place.under - 1;
    block.toReversed().forEach(({ key }) => placed.set(key, next--));

    for (const { key, order } of around
      .filter((brick) => brick.order < place.under)
      .sort((a, b) => b.order - a.order)) {
      if (order <= next) {
        break;
      }

      placed.set(key, next--);
    }
  }

  const was = new Map([...moving, ...around].map(({ key, order }) => [key, order]));
  return [...placed]
    .map(([key, order]) => ({ key, order: Math.min(Math.max(order, 0), MAX_ORDER) }))
    .filter(({ key, order }) => was.get(key) !== order);
}

// How far before a child one is put to be read just before it, in board units: less than the gap
// any layout leaves, more than a box's rounding
const BESIDE = 0.25;

/**
 * slotPlaces
 *
 * Args:
 *   - mode:   a frame's layout (LAYOUT_COLUMN…)
 *   - before: the box of the child they go before, undefined to go last
 *   - last:   the box of the last child, undefined for an empty frame
 *   - count:  how many bricks go there
 *
 * Returns: where to put each, in their order, so that the layout reads them there and gives them their
 *          places; none for a graph, which has no slot, or for an empty frame
 */
export function slotPlaces(
  mode: number,
  before: { x: number; y: number } | undefined,
  last: { x: number; y: number; width: number; height: number } | undefined,
  count: number,
): { x: number; y: number }[] {
  const at = before ?? last;

  if (mode === LAYOUT_NONE || isGraphMode(mode) || !at) {
    return [];
  }

  // Down a column, else across a row: a grid reads its rows from left to right
  const down = mode === LAYOUT_COLUMN;
  const start =
    before === undefined && last
      ? (down ? last.y + last.height : last.x + last.width) + (mode === LAYOUT_ROW || down ? 1 : 0)
      : (down ? at.y : at.x) - BESIDE * count;

  return Array.from({ length: count }, (_, i) => {
    const along = start + BESIDE * i;
    return down ? { x: at.x, y: along } : { x: along, y: at.y };
  });
}
