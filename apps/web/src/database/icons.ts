// The database page's icons (docs/specs/database-diagram.md, step DB6), each one path in a square of 24, its
// lines alone: the same on the board, painted with the tables (table-paint.ts), and in the page's tools,
// panels and lists (ui/). An arc's two flags stand apart: PixiJS reads no others. A column's icon says what it holds at a glance: a key, a link, else the kind of
// its type.
import { namedAt, type ColumnDef, type TypeDef } from '@applied/contracts/database';

// An eye: what is seen of a page, and a view, which sees a table through a condition
const EYE =
  'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0 -5z';

export const ICONS = {
  table: 'M4 5h16v14H4zM4 10h16M10 10v9',
  key: 'M8 8a4 4 0 1 0 0 8 4 4 0 0 0 0 -8zM12 12h9M17.5 12v3.5',
  link: 'M10 14l4-4M11 7l1.5-1.5a4 4 0 0 1 6 6L17 13M13 17l-1.5 1.5a4 4 0 0 1 -6 -6L7 11',
  text: 'M6 8V6h12v2M12 6v12M10 18h4',
  number: 'M9.5 5l-2 14M16.5 5l-2 14M5 9.5h15M4 14.5h15',
  date: 'M5 6h14v14H5zM5 10.5h14M9 4v4M15 4v4',
  bool: 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7zM8 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0 -3z',
  document: 'M9 5c-3 0-1 6-4 7 3 1 1 7 4 7M15 5c3 0 1 6 4 7-3 1-1 7-4 7',
  id: 'M5 6v12M9 6v12h2a5 5 0 0 0 5 -6 5 5 0 0 0 -5 -6z',
  untyped: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0 -12z',
  enum: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  type: 'M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01',
  once: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0 -16zM10.5 9.5L12.5 8.5v7',
  relation: 'M4 4h5v5H4zM15 15h5v5h-5zM9 6.5h3.5v11H15',
  group: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z',
  auto: 'M5 12a7 7 0 0 1 12 -5l2 2M19 5v4h-4M19 12a7 7 0 0 1 -12 5l-2-2M5 19v-4h4',
  plus: 'M12 5v14M5 12h14',
  all: 'M4 5h16v14H4zM4 9.5h16M7.5 13h9M7.5 16h9',
  keys: 'M4 5h16v5H4zM8 15a2 2 0 1 0 0 4 2 2 0 0 0 0 -4zM10 17h7M14.5 17v2',
  names: 'M4 9h16v6H4z',
  inPlace: 'M4 6h16v12H4z',
  planned: 'M4 9V6h3M10.5 6h3M17 6h3v3M20 15v3h-3M13.5 18h-3M7 18H4v-3',
  remove: 'M4 6h16v12H4zM4 18L20 6',
  everything: EYE,
  arrange: 'M4 4h6v6H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 14h6v6H4z',
  manyToOne: 'M4 7l6 5-6 5M4 12h16M17 8v8',
  oneToOne: 'M4 12h16M7 8v8M17 8v8',
  oneToMany: 'M20 7l-6 5 6 5M4 12h16M7 8v8',
  manyToMany: 'M4 7l6 5-6 5M4 12h16M20 7l-6 5 6 5',
  enforced: 'M4 12h16',
  unenforced: 'M4 12h.01M9.3 12h.01M14.7 12h.01M20 12h.01',
  // What a database does and who may touch it (docs/specs/database-behaviour.md)
  view: EYE,
  bolt: 'M13 3L6 13.5h5L10.5 21 18 10.5h-5.5z',
  shield: 'M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z',
  role: 'M12 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0 -7zM5.5 19.5c.8-3.5 3.5-5 6.5-5s5.7 1.5 6.5 5',
  function: 'M14 5c-3 0-3 2-3.5 5L9 17c-.5 2.5-1.5 3-3 3M7.5 11h7',
  filter: 'M5 6h14l-5.5 7v5l-3 1.5V13z',
  pen: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  before: 'M4 12h9M10 8.5l4 3.5-4 3.5M18 6v12',
  after: 'M6 6v12M10 12h9M16 8.5l4 3.5-4 3.5',
  instead: 'M4 7h7v10M7.5 13.5l3.5 4 3.5-4M18.5 6v12',
  extension: 'M5 9h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v3H5z',
  slip: 'M4 15c1.5-3 3-3 4 0s2.5 3 4 0 2.5-3 4 0 2.5 3 4 0',
} as const;

export type IconName = keyof typeof ICONS;

// The kinds of the words a type begins with, in lower case; any other word is taken for a text
const KINDS: readonly (readonly [IconName, RegExp])[] = [
  [
    'number',
    /^(?:(?:big|small|tiny|medium)?(?:int|serial)\d*|integer|numeric|decimal|real|double|float\d*|money|number)\b/u,
  ],
  ['date', /^(?:date|time|interval|year)/u],
  ['bool', /^bool/u],
  ['document', /^(?:json|xml|bytea|blob|binary|varbinary|hstore)/u],
  ['id', /^(?:uuid|guid|uniqueidentifier)/u],
];

/**
 * kindIcon
 *
 * Args:    type: a column's or a named type's, as it is written; own: what it is when it is one of the
 *          page's, an enum or a named type
 * Returns: the icon of what it holds
 */
export function kindIcon(type: string, own?: 'enum' | 'type'): IconName {
  if (own !== undefined) {
    return own;
  }

  const word = type.trim().toLowerCase();

  return word === '' ? 'untyped' : (KINDS.find(([, begins]) => begins.test(word))?.[0] ?? 'text');
}

/**
 * ownKind
 *
 * Args:    type: a column's or a named type's, as it is written; named: the page's enums and named types
 * Returns: which of the two it is, undefined for a type that is none of the page's
 */
export const ownKind = (type: string, named: readonly TypeDef[]): TypeDef['kind'] | undefined =>
  named[namedAt(type, named)]?.kind;

/**
 * columnIcon
 *
 * Args:    column: a table's; linked: whether a relation joins it; own: as kindIcon's
 * Returns: the icon before its name: a key first, then a link, then its type's
 */
export const columnIcon = (
  column: Pick<ColumnDef, 'key' | 'type'>,
  linked: boolean,
  own?: 'enum' | 'type',
): IconName => (column.key ? 'key' : linked ? 'link' : kindIcon(column.type, own));
