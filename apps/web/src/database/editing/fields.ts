// The texts of a table, an enum or a named type that are written where they are read
// (docs/specs/database-diagram.md, item 5): which there are, where each is on its block, and which one
// comes next when Enter, Tab or an arrow leaves it. Pure: the box a field opens over is the very box the
// text is drawn in (@applied/contracts/database-layout), so the two never disagree.
import type { Level, TableDef, TypeDef } from '@applied/contracts/database';
import {
  ENUM_ROW,
  partAt,
  ROW,
  SCHEMA_SIZE,
  typeLabel,
  typeLayout,
  type Box,
  type TableLayout,
} from '@applied/contracts/database-layout';
import { layoutOf } from '../model.js';
import { headGrown, lineGrown, rowsGrown, valueGrown } from '../table-paint.js';

/** A text of a block: its name, its schema, what it is for; a column's name or its type, `column` null
 * for the one being added; an enum's value, by its place, their count for a new one; what a named type
 * is made of, and the rule it keeps. */
export type Field =
  | { of: 'name' | 'schema' | 'purpose' | 'base' | 'check'; key: string }
  | { of: 'column' | 'type'; key: string; column: number | null }
  | { of: 'value'; key: string; at: number };

/** How a field is left: to the next one of the same kind (Enter), to the next one read (Tab), the one
 * before (Shift+Tab), or the row over or under (the arrows). */
export type Way = 'enter' | 'tab' | 'back' | 'up' | 'down';

/** Where a field opens and how its text is drawn there: its box from the block's corner, its size in
 * board units, whether it is semi-bold, ends at its box's right side, or takes several lines. */
export interface Face {
  box: Box;
  size: number;
  bold: boolean;
  right: boolean;
  lines: boolean;
  text: string;
}

// The room at a row's sides, before an enum's value and after a type
const PAD = 10;
// Where a column's name starts in a table without any row to read it from
const NAME_AT = 32;

const face = (box: Box, size: number, text: string, more: Partial<Face> = {}): Face => ({
  box,
  size,
  text,
  bold: false,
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
  def: TableDef | TypeDef,
  level: Level,
  linked: ReadonlySet<number> | undefined,
  row: { name: string; type: string } = { name: '', type: '' },
): Face | undefined {
  if (def.kind !== 'table') {
    const layout = typeLayout(def, level);
    const lineAt = (at: number): Box => ({
      x: PAD,
      y: layout.header.height + at * ENUM_ROW,
      width: layout.width - 2 * PAD,
      height: ENUM_ROW,
    });

    switch (field.of) {
      case 'name':
        return face(layout.name, 13, def.name, { bold: true });
      case 'schema':
        return layout.schema ? face(layout.schema, SCHEMA_SIZE, def.schema) : undefined;
      case 'value':
        return def.kind === 'enum'
          ? face(lineAt(field.at), 13, def.values[field.at]?.name ?? '')
          : undefined;
      case 'base':
        return def.kind === 'type' ? face(lineAt(0), 13, typeLabel(def)) : undefined;
      case 'check':
        return def.kind === 'type' ? face(lineAt(1), 13, def.check, { lines: true }) : undefined;
      case 'purpose':
      case 'column':
      case 'type':
        return undefined;
    }
  }

  const layout = layoutOf(def, level, linked);

  switch (field.of) {
    case 'name':
      return face(layout.name, 14, def.name, { bold: true });
    case 'schema':
      return layout.schema ? face(layout.schema, SCHEMA_SIZE, def.schema) : undefined;
    case 'purpose':
      return layout.purpose ? face(layout.purpose, 12, def.purpose, { lines: true }) : undefined;
    case 'column':
    case 'type': {
      if (field.column === null) {
        const right = layout.width - PAD;
        const y = layout.height;

        return field.of === 'column'
          ? face({ x: NAME_AT, y, width: (right - NAME_AT) / 2, height: ROW }, 13, row.name)
          : face({ x: right, y, width: 0, height: ROW }, 12, row.type, { right: true });
      }

      const column = def.columns.find(({ id }) => id === field.column);
      const shown = layout.rows.find((one) => one.column === field.column);

      if (!column || !shown) {
        return undefined;
      }

      return field.of === 'column'
        ? face(shown.name, 13, column.name, { bold: column.key })
        : face(shown.type, 12, typeLabel(column), { right: true });
    }
    case 'value':
    case 'base':
    case 'check':
      return undefined;
  }
}

/**
 * faceAt
 *
 * Args:    face, field: faceOf's, and what it is of; def: the block; level, linked: as faceOf's; scale: the
 *          view's; own: whether a type is one of the page's
 * Returns: the same text as the painting writes it at that zoom (table-paint.ts): larger on a reduced
 *          board, as far as it has room, and a type of the page's semi-bold
 */
export function faceAt(
  face: Face,
  field: Field,
  def: TableDef | TypeDef,
  level: Level,
  linked: ReadonlySet<number> | undefined,
  scale: number,
  own: (type: string) => boolean,
): Face {
  const { box, size } = face;
  const layout = def.kind === 'table' ? layoutOf(def, level, linked) : typeLayout(def, level);

  if (field.of === 'name' || field.of === 'schema') {
    const grow = headGrown(def, layout, scale);
    const { schema, name } = layout;
    const width = (schema?.width ?? 0) * grow;

    if (field.of === 'schema') {
      return { ...face, size: size * grow, box: { ...box, width } };
    }

    // The schema before it takes more room too
    const x = schema ? schema.x + width + 2 * grow : name.x;
    return { ...face, size: size * grow, box: { ...box, x, width: name.x + name.width - x } };
  }

  const grow =
    field.of === 'purpose'
      ? lineGrown(scale)
      : def.kind === 'table' && 'handles' in layout
        ? rowsGrown(def, layout, scale, own)
        : valueGrown(scale);
  const width = face.right ? box.width * grow : box.width;
  const typed =
    field.of === 'type' && def.kind === 'table'
      ? def.columns.find(({ id }) => id === field.column)
      : undefined;

  return {
    ...face,
    size: size * grow,
    bold: face.bold || (typed !== undefined && own(typed.type)),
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
  def: TableDef | TypeDef,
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

      return made || def.type === '' ? { of: 'base', key } : undefined;
    case 'schema':
    case 'purpose':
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
    ...(layout?.purpose ? [{ of: 'purpose', key } as const] : []),
    ...[...(layout?.rows.map(({ column }) => column) ?? []), null].flatMap((column) => [
      { of: 'column', key, column } as const,
      { of: 'type', key, column } as const,
    ]),
  ];
}

function typeOrder(key: string, def: TypeDef): Field[] {
  return [
    ...(def.schema === '' ? [] : [{ of: 'schema', key } as const]),
    { of: 'name', key },
    ...(def.kind === 'enum'
      ? [...def.values, null].map((_, at) => ({ of: 'value', key, at }) as const)
      : [{ of: 'base', key } as const, { of: 'check', key } as const]),
  ];
}

const isRow = (field: Field): boolean => field.of !== 'schema';

const isNew = (field: Field, def: TableDef | TypeDef): boolean =>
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
  def: TableDef | TypeDef,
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
    return at === -1
      ? undefined
      : def.kind === 'enum'
        ? { of: 'value', key, at }
        : { of: at === 0 ? 'base' : 'check', key };
  }

  const layout = layoutOf(def, level, linked);
  const on = partAt(layout, x, y, false);

  switch (on?.part) {
    case 'title':
    case 'header':
      return { of: inSchema(layout.schema) ? 'schema' : 'name', key };
    case 'purpose':
      return { of: 'purpose', key };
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
    case 'more':
    case 'add':
    case 'handle':
    case undefined:
      return undefined;
  }
}
