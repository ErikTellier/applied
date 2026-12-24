// What a page's database is made of, as the page holds it (docs/specs/database-diagram.md, database-behaviour.md):
// its tables, its enums, its views, its groups and its relations, each known by the key of its brick or its
// arrow; and what is no block, its roles, its functions, the page's own. Read from
// the server once (a page's chunks are those in view alone), then from what changes on the board
// (database-store.ts); what draws, points at and edits the tables reads this and nothing else.
import type {
  BlockDef,
  GroupDef,
  Level,
  PageDef,
  RelationDef,
  TableDef,
  TypeDef,
  ViewDef,
} from '@applied/contracts/database';
import { typeLayout, tableLayout, type TableLayout } from '@applied/contracts/database-layout';

/**
 * Block
 *
 * Usage:  a table, an enum or a group: its brick's key (`#id` once saved, the reference it was made by
 *         before), its box on the board, its colour (a brick's `color`: a table's header), the key of
 *         the group it lies in, whether it is locked, and what it is.
 */
export interface Block<D> {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: number;
  readonly parent: string | undefined;
  readonly locked: boolean;
  readonly def: D;
}

export type TableBlock = Block<TableDef>;
export type TypeBlock = Block<TypeDef>;
export type ViewBlock = Block<ViewDef>;

/** A group: a frame, whose title is the group's name. */
export interface GroupBlock extends Block<GroupDef> {
  readonly name: string;
}

/**
 * Relation
 *
 * Usage:  a relation: its arrow's key, the keys of the tables it leaves and reaches, whether it is
 *         locked, and what it is (`def.pairs` are the columns' numbers in them).
 */
export interface Relation {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly locked: boolean;
  readonly def: RelationDef;
}

/** A page's database, each list by key, and the page's level of detail. */
export interface DatabaseModel {
  readonly level: Level;
  readonly tables: ReadonlyMap<string, TableBlock>;
  /** The enums and the named types (`def.kind` tells them apart). */
  readonly types: ReadonlyMap<string, TypeBlock>;
  /** The views, named in one place with the tables: no column is typed with one. */
  readonly views: ReadonlyMap<string, ViewBlock>;
  readonly groups: ReadonlyMap<string, GroupBlock>;
  readonly relations: ReadonlyMap<string, Relation>;
  /** What the page holds that is no block: its roles, its functions, the rights on its schemas, its extensions. */
  readonly page: PageDef;
}

const NO_COLUMNS: ReadonlySet<number> = new Set();

/**
 * linkedColumns
 *
 * Args:    relations: a page's
 * Returns: the numbers of the columns they join, by their table's key: those the level "keys" shows
 *          beside the primary keys, and whose icon is a link
 */
export function linkedColumns(relations: Iterable<Relation>): Map<string, Set<number>> {
  const linked = new Map<string, Set<number>>();
  const join = (table: string, column: number): void => {
    const columns = linked.get(table);

    if (columns) {
      columns.add(column);
    } else {
      linked.set(table, new Set([column]));
    }
  };

  for (const { from, to, def } of relations) {
    for (const [pointing, pointed] of def.pairs) {
      join(from, pointing);
      join(to, pointed);
    }
  }

  return linked;
}

/**
 * layoutOf, sizeOf
 *
 * Args:    def: a table's (or any block's) definition; level: the page's; linked: its columns joined
 * Returns: its parts' boxes; its size alone, undefined for a group, whose frame is sized by hand
 */
export function layoutOf(
  def: TableDef,
  level: Level,
  linked: ReadonlySet<number> = NO_COLUMNS,
): TableLayout {
  return tableLayout(def, level, linked);
}

export function sizeOf(
  def: BlockDef,
  level: Level,
  linked?: ReadonlySet<number>,
): { width: number; height: number } {
  const { width, height } =
    def.kind === 'table' ? layoutOf(def, level, linked) : typeLayout(def, level);

  return { width, height };
}
