// What the drags of a database page come to (docs/specs/database-diagram.md, items 7 and 11): where a
// column dragged lands among the others, which columns a relation dragged from a table to another joins,
// the linking column shown before the button is let go, and where a table made by the keyboard goes.
// Pure: the desk (desk.ts) follows the pointer and asks.
import { holdsOnce, sameType, type ColumnDef, type TableDef } from '@applied/contracts/database';
import type { TableLayout } from '@applied/contracts/database-layout';
import type { Point } from '../../board/camera.js';
import { DatabaseDraft, type Joined } from '../draft.js';
import type { DatabaseModel } from '../model.js';

/** Where a column dragged lands: its place among the table's others (moveColumn's), and how far down
 * the block the line that says so is. */
export interface Landing {
  to: number;
  line: number;
}

/**
 * landingOf
 *
 * Args:    table; layout: its block's; column: the one dragged; y: the pointer's, from the block's top
 * Returns: where it lands, between two of the rows shown
 */
export function landingOf(
  table: TableDef,
  layout: TableLayout,
  column: number,
  y: number,
): Landing {
  const { rows } = layout;
  const slot = rows.filter(({ box }) => box.y + box.height / 2 < y).length;
  const last = rows.at(-1);
  const line = rows[slot]?.box.y ?? (last ? last.box.y + last.box.height : layout.header.height);
  const others = table.columns.filter(({ id }) => id !== column);
  const placeOf = (id: number): number => others.findIndex((one) => one.id === id);
  const next = rows.slice(slot).find((row) => row.column !== column);

  // Columns not shown at this level of detail stay after the one before them
  return {
    to: next
      ? placeOf(next.column)
      : placeOf(rows.findLast((row) => row.column !== column)?.column ?? 0) + 1,
    line,
  };
}

/** A relation about to be made: its two ends as draft.relate() takes them, and the columns it would
 * add to the table it leaves, in their order. */
export interface Joining {
  from: Joined;
  to: Joined;
  adds: ColumnDef[];
}

/**
 * joiningOf
 *
 * Args:    model: the page's; from: what the drag left, a table's edge or a column; on: what it is on
 * Returns: the relation a release there makes, undefined for none
 * Purpose: the foreign key is where it has to be, whichever end the drag began at: from the key of a
 *          table, the relation comes back to it, and a table it is dropped on takes the linking column. A
 *          row whose type could not be joined is met by whoever aims at the table: it stands for it
 */
export function joiningOf(model: DatabaseModel, from: Joined, on: Joined): Joining | undefined {
  const [source, target] = [model.tables.get(from.table)?.def, model.tables.get(on.table)?.def];
  const over = source && target && !fits(source, from, target, on) ? { table: on.table } : on;

  if (
    !source ||
    !target ||
    // From its edge back to itself: the drag given up
    (from.table === over.table && (from.column === undefined || from.column === over.column))
  ) {
    return undefined;
  }

  const isKey = from.column !== undefined && keyAlone(source, from.column);
  const back =
    from.column !== undefined &&
    (over.column === undefined
      ? isKey && from.table !== over.table
      : holdsOnce(source, [from.column]) && !holdsOnce(target, [over.column]));
  const [leaves, reaches]: [Joined, Joined] = back
    ? [over, { table: from.table, ...(over.column === undefined ? {} : { column: from.column }) }]
    : // Dropped on the row of a plain column from a table's edge: the table is what is meant
      [from, from.column === undefined ? { table: over.table } : over];
  const draft = new DatabaseDraft(model, () => 'to-come');

  if (draft.relate(leaves, reaches) === undefined) {
    return undefined;
  }

  const had = model.tables.get(leaves.table)?.def.next ?? 0;

  return {
    from: leaves,
    to: reaches,
    adds: draft.table(leaves.table)?.columns.filter(({ id }) => id >= had) ?? [],
  };
}

// Whether a drag onto a column means that column: its type is the other's, or one of them has none yet
function fits(source: TableDef, from: Joined, target: TableDef, on: Joined): boolean {
  const typeOf = (table: TableDef, column: number | undefined): string =>
    table.columns.find(({ id }) => id === column)?.type ?? '';
  const [a, b] = [typeOf(source, from.column), typeOf(target, on.column)];

  return on.column === undefined || a === '' || b === '' || sameType(a, b);
}

// Whether a column is by itself the primary key of its table
function keyAlone(table: TableDef, column: number): boolean {
  const keys = table.columns.filter(({ key }) => key);
  return keys.length === 1 && keys[0]?.id === column;
}

// The room kept between a block made and the others, in board units, from the approved drawing
const APART = 60;
// The height kept for a block made, which is about to be filled
const ROOM = 240;

/**
 * freePlace
 *
 * Args:    model: the page's; middle: the middle of the view; size: a block's to come
 * Returns: the nearest place to the middle where it lies on no other, its top left corner
 */
export function freePlace(
  model: DatabaseModel,
  middle: Point,
  size: { width: number; height: number },
): Point {
  const blocks = [...model.tables.values(), ...model.types.values(), ...model.views.values()];
  const start = { x: middle.x - size.width / 2, y: middle.y - size.height / 2 };
  const height = Math.max(size.height, ROOM);
  const free = ({ x, y }: Point): boolean =>
    blocks.every(
      (block) =>
        x >= block.x + block.width + APART / 2 ||
        x + size.width + APART / 2 <= block.x ||
        y >= block.y + block.height + APART / 2 ||
        y + height + APART / 2 <= block.y,
    );

  // Rings of places around the middle, to its right first: one of them is free before there are more
  // rings than blocks
  for (let ring = 0; ring <= blocks.length; ring += 1) {
    const places: Point[] = [];

    for (let down = -ring; down <= ring; down += 1) {
      for (let across = -ring; across <= ring; across += 1) {
        if (Math.max(Math.abs(down), Math.abs(across)) === ring) {
          places.push({
            x: start.x + across * (size.width + APART),
            y: start.y + down * (height + APART),
          });
        }
      }
    }

    // A diagram is read across before it is read down
    const far = (at: Point): number => Math.hypot(at.x - start.x, 2 * (at.y - start.y));
    const found = places
      .filter(free)
      .sort((a, b) => far(a) - far(b) || b.x - a.x || b.y - a.y)
      .at(0);

    if (found) {
      return found;
    }
  }

  return start;
}
