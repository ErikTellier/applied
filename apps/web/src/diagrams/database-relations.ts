// A Database page's relations as objects (docs/specs/database-editor.md, items 3, 9 and 17, and
// "A relation"): a relation is an arrow of the role `relation` whose two ends are anchored to two
// table bricks, its text a RelationDef naming the column at each end. This file holds the pure
// logic every part shares: where an end sits on its table (the facing side, and `at` at the
// middle of its column's row), the row handles a relation is dragged from, the relation made
// between two columns (the foreign key typed as the key when it has no type yet), the relations
// of a table or of some of its columns (for deleting them), and the follow-up changes that keep
// every relation's ends on their columns whenever a table moves or its definition changes, made
// in the same change so undo takes both (followRelations, called by the editor's expand()).
import { HEAD_ZERO_OR_MANY, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import type { EditChange } from '../board/board-editor.js';
import type { PageArrow } from '../board/arrows.js';
import { ROLE_RELATION, ROLE_TABLE } from './database.js';
import {
  BLOCK_BORDER,
  ROW_HEIGHT,
  headerAt,
  rowAt,
  rowTop,
  shownColumns,
  tableHeight,
} from './database-layout.js';
import {
  endMinimum,
  pairsOf,
  readRelation,
  readTable,
  updateColumn,
  withPairs,
  writeRelation,
  writeTable,
  type RelationDef,
  type TableDef,
} from './database-model.js';
import { endOfHead, headOf, movedEnd, normalHead, pairColumns, rowsSpan } from './relation-ends.js';

/** The strip along each side of a row where a drag starts a relation (workbench's HANDLE_ZONE),
 * in board units. */
export const HANDLE_ZONE = 10;

/** How far apart two tables must be for their relation to join their facing sides; closer,
 * both ends leave on the side where the tables' edges line up best (workbench's
 * `ELBOW_MIN_GAP`), in board units. */
export const FACING_GAP = 40;

// The definitions read, by text: a definition is parsed once per text, never per frame. Kept
// small; cleared whole when full (a page rarely holds more tables than this)
const CACHE_SIZE = 2_048;
const tables = new Map<string, TableDef | null>();
const relations = new Map<string, RelationDef>();

/**
 * tableOfText
 *
 * Args:    text: a table brick's text
 * Returns: its definition, read once per text and kept; undefined when it is not one. The
 *          definition returned is shared: never changed in place
 */
export function tableOfText(text: string): TableDef | undefined {
  let table = tables.get(text);

  if (table === undefined) {
    if (tables.size >= CACHE_SIZE) {
      tables.clear();
    }

    table = readTable(text) ?? null;
    tables.set(text, table);
  }

  return table ?? undefined;
}

/**
 * relationOfText
 *
 * Args:    text: a relation arrow's text
 * Returns: its definition, read once per text and kept (shared: never changed in place)
 */
export function relationOfText(text: string): RelationDef {
  let relation = relations.get(text);

  if (relation === undefined) {
    if (relations.size >= CACHE_SIZE) {
      relations.clear();
    }

    relation = readRelation(text);
    relations.set(text, relation);
  }

  return relation;
}

/**
 * relationNullable
 *
 * Args:    brick: a table brick's fields (undefined for none); column: a column's id
 * Returns: whether that column may be null (neither not null nor a key): a relation from it is
 *          optional, its pill at the key dashed (docs/specs/database-tables.md, item 9)
 */
export function relationNullable(brick: BrickFields | undefined, column: number): boolean {
  const table = brick?.role === ROLE_TABLE ? tableOfText(brick.text) : undefined;
  const found = table?.columns.find((item) => item.id === column);
  return found !== undefined && !found.notNull && !found.pk;
}

/**
 * relationEndMinimum
 *
 * Args:    brick: the foreign key's table brick's fields (undefined for none); relation: a
 *          relation's definition
 * Returns: the minimum at the relation's end, from its foreign key's columns (endMinimum,
 *          docs/specs/database-relations-plus.md, item 6)
 */
export function relationEndMinimum(brick: BrickFields | undefined, relation: RelationDef): 0 | 1 {
  return endMinimum(brick?.role === ROLE_TABLE ? tableOfText(brick.text) : undefined, relation);
}

/** A table's rectangle on the board. */
export interface TableBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * columnAt
 *
 * Args:    table: a definition; column: a column's id; height: its brick's height
 * Returns: the `at` of an end on that column: its row's middle over the brick's height, from 0
 *          at the top to 1 at the bottom; the header's middle for a column whose row is not
 *          shown (its table's level hides it, or the table has no such column:
 *          docs/specs/database-detail-levels.md, item 4)
 */
export function columnAt(table: TableDef, column: number, height: number): number {
  const index = shownColumns(table).findIndex((item) => item.id === column);

  if (index < 0 || height <= 0) {
    return headerAt(height);
  }

  return (rowTop(index) + ROW_HEIGHT / 2) / height;
}

/**
 * columnOfAt
 *
 * Args:    table: a definition; at: an end's place along its side, 0 to 1; height: the brick's
 * Returns: the id of the column whose row holds that place, undefined in the header, the padding
 *          or a gap
 */
export function columnOfAt(table: TableDef, at: number, height: number): number | undefined {
  const rows = shownColumns(table);
  const index = rowAt(at * height, rows.length);
  return index < 0 ? undefined : rows[index]?.id;
}

/**
 * keyColumnOf
 *
 * Args:    table: a definition
 * Returns: the column a relation dropped on the table anywhere but on a row goes to: its first
 *          primary key's id, else its first column's; undefined with no column
 */
export function keyColumnOf(table: TableDef): number | undefined {
  return (table.columns.find((column) => column.pk) ?? table.columns[0])?.id;
}

/**
 * facingSides
 *
 * Args:    start, end: the left and width of a relation's two tables
 * Returns: the sides its ends leave from (docs/specs/database-tables.md, items 9 and 10): east
 *          then west when the start's table is left of the other's by FACING_GAP at least, west
 *          then east when right of it; otherwise both on the side where their edges line up best,
 *          the route going round. One number: the start's side times 4 plus the end's, so no
 *          object is made where the arrows route every frame
 */
export function facingSides(
  startLeft: number,
  startWidth: number,
  endLeft: number,
  endWidth: number,
): number {
  if (startLeft + startWidth + FACING_GAP <= endLeft) {
    return SIDE_E * 4 + SIDE_W;
  }

  if (endLeft + endWidth + FACING_GAP <= startLeft) {
    return SIDE_W * 4 + SIDE_E;
  }

  const side =
    Math.abs(startLeft - endLeft) < Math.abs(startLeft + startWidth - endLeft - endWidth)
      ? SIDE_W
      : SIDE_E;
  return side * 4 + side;
}

/** An end of a relation set on its table: its side, `at`, and its place on the board. */
export interface PlacedEnd {
  side: number;
  at: number;
  x: number;
  y: number;
}

/**
 * placedEnds
 *
 * Args:    start, end: the two tables' rectangles and definitions; relation: the columns joined
 * Returns: each end on the side of its table facing the other, at its column's row's middle
 */
export function placedEnds(
  start: TableBox,
  startTable: TableDef,
  end: TableBox,
  endTable: TableDef,
  relation: Pick<RelationDef, 'from' | 'to' | 'more'>,
): { start: PlacedEnd; end: PlacedEnd } {
  const sides = facingSides(start.x, start.width, end.x, end.width);
  const pairs = pairsOf(relation);
  // An end's `at`: its column's row's middle, a composite end's the middle of its rows' span
  // (docs/specs/database-relations-plus.md, item 2)
  const atOf = (box: TableBox, table: TableDef, columns: number[]): number => {
    if (columns.length === 1) {
      return columnAt(table, columns[0] ?? 0, box.height);
    }

    const span = rowsSpan(table, columns, box.height);
    return (span.top + span.bottom) / 2;
  };
  const place = (box: TableBox, table: TableDef, columns: number[], side: number): PlacedEnd => {
    const at = atOf(box, table, columns);
    return { side, at, x: side === SIDE_E ? box.x + box.width : box.x, y: box.y + at * box.height };
  };

  return {
    start: place(
      start,
      startTable,
      pairs.map(([from]) => from),
      Math.floor(sides / 4),
    ),
    end: place(
      end,
      endTable,
      pairs.map(([, to]) => to),
      sides % 4,
    ),
  };
}

/** A row's handle under a point: the row's index and column, and the side it is on. */
export interface RowHandle {
  index: number;
  column: number;
  side: number;
}

/**
 * rowUnder
 *
 * Args:    box: a table's rectangle; table: its definition; x, y: a board point
 * Returns: the row under the point (its index among the rows shown, and its column's id),
 *          undefined outside the table or off its rows
 */
export function rowUnder(
  box: TableBox,
  table: TableDef,
  x: number,
  y: number,
): { index: number; column: number } | undefined {
  if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) {
    return undefined;
  }

  const rows = shownColumns(table);
  const index = rowAt(y - box.y, rows.length);
  const column = index < 0 ? undefined : rows[index]?.id;
  return column === undefined ? undefined : { index, column };
}

/**
 * handleAt
 *
 * Args:    box: a table's rectangle; table: its definition; x, y: a board point
 * Returns: the handle under the point: on a row, within HANDLE_ZONE of the table's left or right
 *          edge (inside the card, as workbench's); undefined elsewhere
 */
export function handleAt(
  box: TableBox,
  table: TableDef,
  x: number,
  y: number,
): RowHandle | undefined {
  const row = rowUnder(box, table, x, y);

  if (!row) {
    return undefined;
  }

  if (x <= box.x + HANDLE_ZONE) {
    return { ...row, side: SIDE_W };
  }

  if (x >= box.x + box.width - HANDLE_ZONE) {
    return { ...row, side: SIDE_E };
  }

  return undefined;
}

/**
 * handleCentre
 *
 * Args:    box: a table's rectangle; index: a row's; side: SIDE_W or SIDE_E
 * Returns: where its handle's dot is drawn: on the card's edge, at the row's middle
 */
export function handleCentre(box: TableBox, index: number, side: number): { x: number; y: number } {
  return {
    x: side === SIDE_E ? box.x + box.width - BLOCK_BORDER / 2 : box.x + BLOCK_BORDER / 2,
    y: box.y + rowTop(index) + ROW_HEIGHT / 2,
  };
}

/**
 * MadeRelation
 *
 * Usage:  what making a relation from columns to others gives: the relation's definition, its
 * heads (many to one: 0..N at the foreign key's end, the other end's minimum from its not null),
 * and the start table's definition when its foreign key took the key's types (undefined when
 * unchanged).
 */
export interface MadeRelation {
  relation: RelationDef;
  startHead: number;
  endHead: number;
  startTable: TableDef | undefined;
}

/**
 * makeRelation
 *
 * Args:
 *   - sameTable: whether both ends are on the same table brick
 *   - startTable, from: the foreign key's table and its column, or its columns in order (a
 *                       composite key, docs/specs/database-relations-plus.md, item 3)
 *   - endTable, to: the key's table and the row dropped on (undefined: the table itself, its
 *                   primary key)
 *
 * Returns: the relation made, many to one (docs/specs/database-editor.md, item 17), its pairs as
 *          pairColumns gives them; undefined when refused: its first pair not found, or a pair
 *          onto the very same column. Differing types are never refused (a problem, item 20); a
 *          foreign key's column with no type yet takes its pair's
 */
export function makeRelation(
  sameTable: boolean,
  startTable: TableDef,
  from: number | readonly number[],
  endTable: TableDef,
  to: number | undefined,
): MadeRelation | undefined {
  const froms = typeof from === 'number' ? [from] : from;
  const pairs = pairColumns(startTable, froms, endTable, to);
  const [first] = pairs;
  const foreign = startTable.columns.find((column) => column.id === first?.[0]);
  const key = endTable.columns.find((column) => column.id === first?.[1]);

  if (!foreign || !key || (sameTable && pairs.some(([a, b]) => a === b && a !== 0))) {
    return undefined;
  }

  let typed: TableDef | undefined;

  for (const [a, b] of pairs) {
    const column = (typed ?? startTable).columns.find((item) => item.id === a);
    const target = endTable.columns.find((item) => item.id === b);

    if (column && target && column.type.trim() === '' && target.type.trim() !== '') {
      typed = updateColumn(typed ?? startTable, a, { type: target.type });
    }
  }

  const relation = withPairs({ from: 0, to: 0, onDelete: null, onUpdate: null, name: null }, pairs);

  return {
    relation,
    startHead: HEAD_ZERO_OR_MANY,
    endHead: headOf(false, endMinimum(typed ?? startTable, relation)),
    startTable: typed,
  };
}

/**
 * relationsOf
 *
 * Args:
 *   - tableKeys: a table's keys (its reference and `#id`, as the editor's keysOf gives them)
 *   - columnIds: the columns whose relations are wanted; undefined for all the table's
 *   - arrows:    the page's arrows, or those anchored to the table, with their fields
 *
 * Returns: the keys of the relations with an end on those columns of that table: those to
 *          delete with the columns or the table (docs/specs/database-editor.md, item 9)
 */
export function relationsOf(
  tableKeys: string | readonly string[],
  columnIds: readonly number[] | undefined,
  arrows: Iterable<{ key: string; arrow: PageArrow }>,
): string[] {
  const keys = new Set(typeof tableKeys === 'string' ? [tableKeys] : tableKeys);
  const columns = columnIds === undefined ? undefined : new Set(columnIds);
  const found: string[] = [];

  for (const { key, arrow } of arrows) {
    if (arrow.role !== ROLE_RELATION) {
      continue;
    }

    const pairs = pairsOf(relationOfText(arrow.text));
    const onStart =
      arrow.start.brick !== null &&
      keys.has(arrow.start.brick) &&
      (columns === undefined || pairs.some(([from]) => columns.has(from)));
    const onEnd =
      arrow.end.brick !== null &&
      keys.has(arrow.end.brick) &&
      (columns === undefined || pairs.some(([, to]) => columns.has(to)));

    if (onStart || onEnd) {
      found.push(key);
    }
  }

  return found;
}

/**
 * RelationWorld
 *
 * Usage:  the page as followRelations() reads it, before the batch is applied: a brick's and an
 * arrow's fields by key, a brick's keys (its reference and `#id`), the arrows anchored to a
 * brick, and how a change's id names a brick or an arrow.
 */
export interface RelationWorld {
  fieldsOf: (key: string) => BrickFields | undefined;
  keysOf: (key: string) => string[];
  arrowOf: (key: string) => PageArrow | undefined;
  arrowsOf: (brick: string) => string[];
  brickKey: (id: number | string) => string;
  arrowKey: (id: number | string) => string;
}

// An arrow as the batch leaves it, and whether the batch set its text, or its ends
interface StagedArrow {
  fields: PageArrow | null;
  text: boolean;
  ends: boolean;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/**
 * followRelations
 *
 * Args:    changes: a batch of the page's changes (already expanded); world: the page before it
 * Returns: the arrow updates that keep each relation the batch touches on its columns: a table
 *          moved, resized or its definition changed (columns reordered, added, removed), a
 *          relation made or its end dragged. For each, its ends on the facing sides at their
 *          columns' rows (placedEnds); for an end the batch moved (dragged to another row or
 *          table) without setting the text, its column read from where it was dropped, the
 *          table's key when off a row. Nothing for a relation already right, so a batch expanded
 *          twice (the history, then the editor) gains nothing the second time; nothing for a
 *          locked relation (it keeps its ends, docs/specs/lock.md)
 */
export function followRelations(
  changes: readonly EditChange[],
  world: RelationWorld,
): EditChange[] {
  const bricks = new Map<string, BrickFields | null>();
  const arrows = new Map<string, StagedArrow>();
  // A brick's state once the batch is applied, by any of its keys
  const brickNow = (key: string): BrickFields | undefined => {
    for (const one of world.keysOf(key)) {
      const staged = bricks.get(one);

      if (staged !== undefined) {
        return staged ?? undefined;
      }
    }

    return bricks.has(key) ? (bricks.get(key) ?? undefined) : world.fieldsOf(key);
  };
  const tablesTouched = new Set<string>();

  for (const change of changes) {
    if ('kind' in change) {
      const key = change.op === 'create' ? change.ref : world.arrowKey(change.id);
      const before = arrows.get(key) ?? {
        fields: world.arrowOf(key) ?? null,
        text: false,
        ends: false,
      };

      if (change.op === 'create') {
        arrows.set(key, { fields: change.arrow, text: true, ends: true });
      } else if (change.op === 'delete') {
        arrows.set(key, { fields: null, text: before.text, ends: before.ends });
      } else if (before.fields) {
        const fields = change.fields;
        arrows.set(key, {
          fields: { ...before.fields, ...fields },
          text: before.text || fields.text !== undefined,
          ends: before.ends || fields.start !== undefined || fields.end !== undefined,
        });
      }

      continue;
    }

    const key = change.op === 'create' ? change.ref : world.brickKey(change.id);

    if (change.op === 'delete') {
      bricks.set(key, null);
      continue;
    }

    const base = change.op === 'create' ? undefined : brickNow(key);
    const fields = change.op === 'create' ? change.brick : base && { ...base, ...change.fields };

    if (fields) {
      bricks.set(key, fields);

      if (fields.role === ROLE_TABLE) {
        tablesTouched.add(key);
      }
    }
  }

  const follow: EditChange[] = [];
  keepLinked(tablesTouched, arrows, bricks, brickNow, world, follow);

  // The relations to follow: those the batch makes or changes, and those of its tables
  const candidates = new Set<string>();

  for (const [key, staged] of arrows) {
    if (staged.fields?.role === ROLE_RELATION) {
      candidates.add(key);
    }
  }

  for (const table of tablesTouched) {
    for (const one of world.keysOf(table)) {
      for (const arrow of world.arrowsOf(one)) {
        candidates.add(arrow);
      }
    }
  }

  for (const key of candidates) {
    const staged = arrows.get(key);
    const arrow = staged ? staged.fields : (world.arrowOf(key) ?? null);

    if (arrow?.role !== ROLE_RELATION || arrow.locked) {
      continue;
    }

    const startBrick = arrow.start.brick === null ? undefined : brickNow(arrow.start.brick);
    const endBrick = arrow.end.brick === null ? undefined : brickNow(arrow.end.brick);
    const startTable = startBrick?.role === ROLE_TABLE ? tableOfText(startBrick.text) : undefined;
    const endTable = endBrick?.role === ROLE_TABLE ? tableOfText(endBrick.text) : undefined;

    if (!startBrick || !endBrick || !startTable || !endTable) {
      continue;
    }

    const relation = relationOfText(arrow.text);
    let pairs = pairsOf(relation);

    // An end moved by hand (dragged to another row or table): its column where it was dropped;
    // a composite end moved to another table takes its columns there (movedEnd), and within its
    // table stays as it is (the panel edits its pairs)
    if (staged?.ends === true && !staged.text) {
      const before = world.arrowOf(key);
      const moved = (which: 'start' | 'end'): boolean =>
        before?.[which].brick !== arrow[which].brick || !near(before[which].at, arrow[which].at);
      const left = (which: 'start' | 'end'): TableDef | undefined => {
        const brick = before?.[which].brick;
        const fields = brick === null || brick === undefined ? undefined : brickNow(brick);
        return before?.[which].brick !== arrow[which].brick && fields?.role === ROLE_TABLE
          ? tableOfText(fields.text)
          : undefined;
      };

      if (pairs.length > 1) {
        const oldStart = left('start');
        const oldEnd = left('end');

        if (oldStart) {
          pairs = movedEnd(pairs, 0, oldStart, startTable);
        }

        if (oldEnd) {
          pairs = movedEnd(pairs, 1, oldEnd, endTable);
        }
      } else {
        let [[from, to] = [0, 0]] = pairs;

        if (moved('start')) {
          from =
            columnOfAt(startTable, arrow.start.at, startBrick.height) ??
            keyColumnOf(startTable) ??
            from;
        }

        if (moved('end')) {
          to = columnOfAt(endTable, arrow.end.at, endBrick.height) ?? keyColumnOf(endTable) ?? to;
        }

        pairs = [[from, to]];
      }
    }

    const changed = pairs.some(([a, b], i) => {
      const [c, d] = pairsOf(relation)[i] ?? [-1, -1];
      return a !== c || b !== d;
    });
    const next = changed ? withPairs(relation, pairs) : relation;
    const ends = placedEnds(startBrick, startTable, endBrick, endTable, next);
    const text = changed ? writeRelation(next) : arrow.text;
    // The heads: the start's as stored (folded into the four), the end's minimum from the foreign
    // key's not null (docs/specs/database-relations-plus.md, item 8)
    const startHead = normalHead(arrow.startHead);
    const endHead = headOf(endOfHead(arrow.endHead).many, endMinimum(startTable, next));
    const same = (end: PageArrow['start'], placed: PlacedEnd): boolean =>
      end.side === placed.side &&
      near(end.at, placed.at) &&
      near(end.x, placed.x) &&
      near(end.y, placed.y);

    if (
      same(arrow.start, ends.start) &&
      same(arrow.end, ends.end) &&
      text === arrow.text &&
      startHead === arrow.startHead &&
      endHead === arrow.endHead
    ) {
      continue;
    }

    follow.push({
      op: 'update',
      kind: 'arrow',
      id: key,
      fields: {
        start: { ...arrow.start, ...ends.start },
        end: { ...arrow.end, ...ends.end },
        text,
        startHead,
        endHead,
      },
    });
  }

  return follow;
}

// The tables at Keys whose rows shown depend on the batch (docs/specs/database-detail-levels.md,
// item 1): those it touches, and those at an end of a relation it makes, changes or deletes. For
// each, its `linked` (the columns its relations join) and its height made right, as updates
// added to `follow` and staged, so the relations are then placed on the rows as they will be
function keepLinked(
  tablesTouched: Set<string>,
  arrows: ReadonlyMap<string, StagedArrow>,
  bricks: Map<string, BrickFields | null>,
  brickNow: (key: string) => BrickFields | undefined,
  world: RelationWorld,
  follow: EditChange[],
): void {
  const tables = new Set<string>();

  for (const table of tablesTouched) {
    tables.add(table);
  }

  for (const [key, staged] of arrows) {
    for (const arrow of [staged.fields, world.arrowOf(key)]) {
      if (arrow?.role === ROLE_RELATION) {
        for (const brick of [arrow.start.brick, arrow.end.brick]) {
          if (brick !== null) {
            tables.add(brick);
          }
        }
      }
    }
  }

  const done = new Set<string>();

  for (const table of tables) {
    const keys = world.keysOf(table);

    if (keys.some((one) => done.has(one))) {
      continue;
    }

    keys.forEach((one) => done.add(one));
    const brick = brickNow(table);
    const def = brick?.role === ROLE_TABLE ? tableOfText(brick.text) : undefined;

    if (!brick || def?.detail !== 'keys') {
      continue;
    }

    // The relations on the table once the batch is applied: those anchored to it, and those
    // the batch makes or moves onto it
    const own = new Set(keys);
    const linked = new Set<number>();
    const relationKeys = new Set<string>(arrows.keys());

    for (const one of keys) {
      for (const arrow of world.arrowsOf(one)) {
        relationKeys.add(arrow);
      }
    }

    for (const key of relationKeys) {
      const staged = arrows.get(key);
      const arrow = staged ? staged.fields : world.arrowOf(key);

      if (arrow?.role !== ROLE_RELATION) {
        continue;
      }

      // Every pair of a composite relation (docs/specs/database-relations-plus.md)
      for (const [from, to] of pairsOf(relationOfText(arrow.text))) {
        if (arrow.start.brick !== null && own.has(arrow.start.brick) && from > 0) {
          linked.add(from);
        }

        if (arrow.end.brick !== null && own.has(arrow.end.brick) && to > 0) {
          linked.add(to);
        }
      }
    }

    const next: TableDef = {
      ...def,
      linked: [...linked].filter((id) => def.columns.some((column) => column.id === id)),
    };
    const text = writeTable(next);
    const height = tableHeight(next);

    if (text === brick.text && near(height, brick.height)) {
      continue;
    }

    const id = /^#\d+$/.test(table) ? Number(table.slice(1)) : table;
    follow.push({ op: 'update', id, fields: { text, height } });
    bricks.set(table, { ...brick, text, height });
    tablesTouched.add(table);
  }
}
