// The texts of a table, an enum or a named type that are written where they are read
// (docs/specs/database-diagram.md, item 5): which there are, where each is on its block, and which one
// comes next when Enter, Tab or an arrow leaves it. Pure: the box a field opens over is the very box the
// text is drawn in (@applied/contracts/database-layout), so the two never disagree.
import type { BlockDef, Level, TypeDef, ViewDef } from '@applied/contracts/database';
import {
  EDGE,
  HEADER,
  NAME_SIZE,
  NOTE_SIZE,
  partAt,
  ROW,
  textWidth,
  typeLabel,
  typeLayout,
  type Box,
  type TableLayout,
} from '@applied/contracts/database-layout';
import { layoutOf } from '../model.js';
import { nameLine, rowsGrown, valueGrown } from '../table-paint.js';

/** A text of a block: its name, its schema; a column's name or its type, `column` null
 * for the one being added; an enum's value, by its place, their count for a new one; what a named type
 * is made of, and the rule it keeps. */
export type Field =
  | { of: 'name' | 'schema' | 'base' | 'check'; key: string }
  | { of: 'column' | 'type'; key: string; column: number | null }
  | { of: 'value'; key: string; at: number };

/** How a field is left: to the next one of the same kind (Enter), to the next one read (Tab), the one
 * before (Shift+Tab), or the row over or under (the arrows). */
export type Way = 'enter' | 'tab' | 'back' | 'up' | 'down';

/** Where a field opens and how its text is drawn there: its box from the block's corner, its size in
 * board units, its letters' weight, whether it ends at its box's right side, or takes several lines. */
export interface Face {
  box: Box;
  size: number;
  weight: 400 | 500 | 600;
  right: boolean;
  lines: boolean;
  text: string;
}

// The room at a row's sides, before an enum's value and after a type
const PAD = 11;
// Where a row's text starts, after its icon, and the room between two
const NAME_AT = 33;
const APART = 12;

const face = (box: Box, size: number, text: string, more: Partial<Face> = {}): Face => ({
  box,
  size,
  text,
  weight: 400,
  right: false,
  lines: false,
  ...more,
});

/**
 * faceOf
 *
 * Args:    field: one of the block's; def: what the block is; level: its page's; linked: its columns a
 *          relation joins; row: the column being added, as typed so far
 * Returns: where it opens and what it says now; undefined for one that is not shown
 */
export function faceOf(
  field: Field,
  def: BlockDef,
  level: Level,
  linked: ReadonlySet<number> | undefined,
  row: { name: string; type: string } = { name: '', type: '' },
): Face | undefined {
  if (def.kind !== 'table') {
    const layout = typeLayout(def, level);
    // The one to come after the last, or under a card with no row yet
    const lineAt = (at: number): Box => ({
      x: NAME_AT,
      y: layout.rows.length === 0 ? layout.height : HEADER + EDGE + at * ROW,
      width: layout.width - NAME_AT - PAD,
      height: ROW,
    });

    switch (field.of) {
      case 'name':
        return face(layout.name, NAME_SIZE, def.name, { weight: 500 });
      case 'schema':
        return layout.schema ? face(layout.schema, NAME_SIZE, def.schema) : undefined;
      case 'value':
        return def.kind === 'enum'
          ? face(lineAt(field.at), NAME_SIZE, def.values[field.at]?.name ?? '')
          : undefined;
      case 'base':
        return def.kind === 'type' ? face(lineAt(0), NAME_SIZE, typeLabel(def)) : undefined;
      case 'check': {
        if (def.kind !== 'type') {
          return undefined;
        }

        // In what the type leaves of the line, from where it is read
        const line = lineAt(0);
        const x = Math.min(checkAt(def), line.x + line.width - CHECK_MIN);
        const box = { ...line, x, width: line.x + line.width - x };
        return face(box, NOTE_SIZE, def.check, { lines: true });
      }
      case 'column':
      case 'type':
        return undefined;
    }
  }

  const layout = layoutOf(def, level, linked);

  switch (field.of) {
    case 'name':
      return face(layout.name, NAME_SIZE, def.name, { weight: 500 });
    case 'schema':
      return layout.schema ? face(layout.schema, NAME_SIZE, def.schema) : undefined;
    case 'column':
    case 'type': {
      if (field.column === null) {
        const right = layout.width - PAD;
        const y = layout.rows.length === 0 ? layout.height : layout.height - EDGE;

        return field.of === 'column'
          ? face({ x: NAME_AT, y, width: (right - NAME_AT) / 2, height: ROW }, NAME_SIZE, row.name)
          : face({ x: right, y, width: 0, height: ROW }, NOTE_SIZE, row.type, { right: true });
      }

      const column = def.columns.find(({ id }) => id === field.column);
      const shown = layout.rows.find((one) => one.column === field.column);

      if (!column || !shown) {
        return undefined;
      }

      return field.of === 'column'
        ? face(shown.name, NAME_SIZE, column.name, { weight: column.key ? 600 : 400 })
        : face(shown.type, NOTE_SIZE, typeLabel(column), { right: true });
    }
    case 'value':
    case 'base':
    case 'check':
      return undefined;
  }
}

// The least room of a named type's check written in, and where it starts, after the type
const CHECK_MIN = 100;
const checkAt = (def: TypeDef | ViewDef): number =>
  NAME_AT +
  (def.kind === 'type' ? Math.max(textWidth(typeLabel(def), NAME_SIZE, false), 40) : 0) +
  APART;

/**
 * faceAt
 *
 * Args:    face, field: faceOf's, and what it is of; def: the block; level, linked: as faceOf's; scale: the
 *          view's
 * Returns: the same text as the painting writes it at that zoom (table-paint.ts): larger on a reduced
 *          board, as far as it has room
 */
export function faceAt(
  face: Face,
  field: Field,
  def: BlockDef,
  level: Level,
  linked: ReadonlySet<number> | undefined,
  scale: number,
): Face {
  const { box, size } = face;
  const layout = def.kind === 'table' ? layoutOf(def, level, linked) : typeLayout(def, level);

  if (field.of === 'name' || field.of === 'schema') {
    const { grow, schemaAt, nameAt } = nameLine(def, layout, scale);
    const [x, end] =
      field.of === 'schema' ? [schemaAt, nameAt] : [nameAt, layout.name.x + layout.name.width];

    return { ...face, size: size * grow, box: { ...box, x, width: end - x } };
  }

  const grow =
    def.kind === 'table' && 'handles' in layout ? rowsGrown(def, layout, scale) : valueGrown(scale);
  const width = face.right ? box.width * grow : box.width;

  return {
    ...face,
    size: size * grow,
    box: { ...box, x: box.x + box.width - width, width },
  };
}

/**
 * fieldAfter
 *
 * Args:    field: the one left; way: how; def: the block as it is by then; layout: a table's; made:
 *          whether its block was just made, and is being filled
 * Returns: the one that opens; undefined when the writing ends there
 */
export function fieldAfter(
  field: Field,
  way: Way,
  def: BlockDef,
  layout: TableLayout | undefined,
  made: boolean,
): Field | undefined {
  const { key } = field;
  const order = def.kind === 'table' ? tableOrder(key, layout) : typeOrder(key, def);
  const here = order.findIndex((one) => sameField(one, field));
  const step = way === 'up' || way === 'back' ? -1 : 1;

  if (way === 'tab' || way === 'back') {
    return order[here + step];
  }

  if (way === 'up' || way === 'down') {
    // From a type to a type, from any other to the row's first text
    const kind = field.of === 'type' ? 'type' : undefined;
    const lines = order.filter((one) => (kind ? one.of === kind : one.of !== 'type' && isRow(one)));
    const at = lines.findIndex((one) => sameField(one, field));
    // The row to come is made by Enter, never met by an arrow
    const next = lines[at + step];
    return next && !isNew(next, def) ? next : undefined;
  }

  switch (field.of) {
    case 'column':
    case 'type':
    case 'value': {
      const rows = order.filter((one) => one.of === (field.of === 'value' ? 'value' : 'column'));
      const at = rows.findIndex((one) =>
        field.of === 'value'
          ? sameField(one, field)
          : 'column' in one && one.column === field.column,
      );
      return rows[at + 1];
    }
    case 'name':
      if (def.kind === 'table') {
        return made ? { of: 'column', key, column: null } : undefined;
      }

      if (def.kind === 'enum') {
        return made || def.values.length === 0
          ? { of: 'value', key, at: def.values.length }
          : undefined;
      }

      return def.kind === 'type' && (made || def.type === '') ? { of: 'base', key } : undefined;
    case 'schema':
    case 'base':
    case 'check':
      return undefined;
  }
}

// A table's texts in the order they are read, the column to come last
function tableOrder(key: string, layout: TableLayout | undefined): Field[] {
  return [
    ...(layout?.schema ? [{ of: 'schema', key } as const] : []),
    { of: 'name', key },
    ...[...(layout?.rows.map(({ column }) => column) ?? []), null].flatMap((column) => [
      { of: 'column', key, column } as const,
      { of: 'type', key, column } as const,
    ]),
  ];
}

function typeOrder(key: string, def: TypeDef | ViewDef): Field[] {
  return [
    ...(def.schema === '' ? [] : [{ of: 'schema', key } as const]),
    { of: 'name', key },
    ...(def.kind === 'enum'
      ? [...def.values, null].map((_, at) => ({ of: 'value', key, at }) as const)
      : def.kind === 'type'
        ? [{ of: 'base', key } as const, { of: 'check', key } as const]
        : []),
  ];
}

const isRow = (field: Field): boolean => field.of !== 'schema';

const isNew = (field: Field, def: BlockDef): boolean =>
  ('column' in field && field.column === null) ||
  (field.of === 'value' && def.kind === 'enum' && field.at >= def.values.length);

// Whether two fields are the same text of the same block
const sameField = (a: Field, b: Field): boolean =>
  a.of === b.of &&
  a.key === b.key &&
  ('column' in a ? a.column : undefined) === ('column' in b ? b.column : undefined) &&
  ('at' in a ? a.at : undefined) === ('at' in b ? b.at : undefined);

/**
 * fieldAt
 *
 * Args:    def: what a block is; level, linked: as faceOf's; x, y: a point from its corner
 * Returns: the text a double click there opens; undefined for none
 */
export function fieldAt(
  key: string,
  def: BlockDef,
  level: Level,
  linked: ReadonlySet<number> | undefined,
  x: number,
  y: number,
): Field | undefined {
  const inSchema = (schema: Box | null): boolean =>
    schema !== null && x >= schema.x && x < schema.x + schema.width;

  if (def.kind !== 'table') {
    const layout = typeLayout(def, level);

    if (y < layout.header.height) {
      return { of: inSchema(layout.schema) ? 'schema' : 'name', key };
    }

    const at = layout.rows.findIndex((row) => y >= row.y && y < row.y + row.height);
    // What a view reads and keeps is chosen in its panel
    return at === -1 || def.kind === 'view'
      ? undefined
      : def.kind === 'enum'
        ? { of: 'value', key, at }
        : { of: x < checkAt(def) - APART / 2 ? 'base' : 'check', key };
  }

  const layout = layoutOf(def, level, linked);
  const on = partAt(layout, x, y);

  switch (on?.part) {
    case 'title':
    case 'header':
      return { of: inSchema(layout.schema) ? 'schema' : 'name', key };
    case 'name':
    case 'type':
    case 'icon':
    case 'row':
    case 'empty':
    case 'unique': {
      // A column without a type has no box for one: the end of its row is its place
      const row = layout.rows.find((one) => one.column === on.column);
      const type = row !== undefined && x >= row.type.x - (row.type.width === 0 ? 60 : PAD);
      return { of: type ? 'type' : 'column', key, column: on.column };
    }
    case 'card':
    case 'add':
    case 'handle':
    case undefined:
      return undefined;
  }
}
