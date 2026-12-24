// What a paste or a duplicate brings to a page, made to hold there (docs/specs/database-diagram.md): a
// table, an enum or a named type whose name the page has in its schema is given another (`orders_2`), the columns copied with an
// enum or a named type follow it, and a view copied with what it reads reads the copies,
// each block takes its size at the page's level of detail, the relations copied
// ending on its rows. The changes are those the page was about to make, so it stays one step.
import type { BrickFields } from '@applied/contracts/change';
import {
  drawnPair,
  namedAt,
  readDefinition,
  renamedWord,
  writeDefinition,
  type Named,
  type RelationDef,
  type TableDef,
  type TypeDef,
  type ViewDef,
} from '@applied/contracts/database';
import { relationEnds, type TableLayout } from '@applied/contracts/database-layout';
import type { EditChange } from '../board/board-editor.js';
import { layoutOf, linkedColumns, sizeOf, type DatabaseModel, type Relation } from './model.js';
import { endOn } from './relations.js';
import { freeName, sameName } from './table-edits.js';

/** A change that makes a brick or an arrow. */
export type Made = EditChange & { op: 'create' };

/**
 * landedCopies
 *
 * Args:    made: the changes that make the copies; model: the page they land on
 * Returns: the same changes, in their order, those of the tables, the enums and the relations as they
 *          are to be made; the very list given when it holds none
 */
export function landedCopies(made: Made[], model: DatabaseModel): Made[] {
  const tables = new Map<string, { brick: BrickFields; def: TableDef }>();
  const types = new Map<string, { brick: BrickFields; def: TypeDef }>();
  const views = new Map<string, { brick: BrickFields; def: ViewDef }>();
  const relations = new Map<string, Relation>();

  for (const change of made) {
    const arrow = 'arrow' in change ? change.arrow : undefined;
    const def = readDefinition(
      ('brick' in change ? change.brick.definition : arrow?.definition) ?? '',
    );

    if ('brick' in change && def?.kind === 'table') {
      tables.set(change.ref, { brick: change.brick, def });
    } else if ('brick' in change && (def?.kind === 'enum' || def?.kind === 'type')) {
      types.set(change.ref, { brick: change.brick, def });
    } else if ('brick' in change && def?.kind === 'view') {
      views.set(change.ref, { brick: change.brick, def });
    } else if (def?.kind === 'relation' && arrow?.start.brick && arrow.end.brick) {
      relations.set(change.ref, relationOf(change.ref, arrow.start.brick, arrow.end.brick, def));
    }
  }

  if (tables.size + types.size + views.size === 0) {
    return made;
  }

  // The types first, for the columns copied with them to follow; a column copied without its type keeps
  // the word, which may name one of the page's
  const copied = [...types.values()];
  const before: Named[] = copied.map(({ def }) => def);
  const held = [...model.types.values()].map(({ def }) => def);

  for (const copy of copied) {
    const taken = [...held, ...copied.filter((one) => one !== copy).map(({ def }) => def)];
    copy.def = { ...copy.def, name: freeIn(copy.def, taken) };
  }

  const after: Named[] = [...copied.map(({ def }) => def), ...held];
  const followed = <T extends { type: string }>(typed: T): T => {
    const type = renamedWord(typed.type, namedAt(typed.type, before), before, after);
    return type === null || type === typed.type ? typed : { ...typed, type };
  };

  for (const copy of copied) {
    copy.def = copy.def.kind === 'type' ? followed(copy.def) : copy.def;
  }

  // A table and a view are named in one place
  const there: Named[] = [...model.tables.values(), ...model.views.values()].map(({ def }) => def);
  const taken = [...there];
  const read = [...tables.values(), ...views.values()];
  const readBefore: Named[] = read.map(({ def }) => def);

  for (const copy of tables.values()) {
    copy.def = {
      ...copy.def,
      name: freeIn(copy.def, taken),
      columns: copy.def.columns.map(followed),
    };
    taken.push(copy.def);
  }

  for (const copy of views.values()) {
    copy.def = { ...copy.def, name: freeIn(copy.def, taken) };
    taken.push(copy.def);
  }

  const readAfter: Named[] = [...read.map(({ def }) => def), ...there];

  for (const copy of views.values()) {
    const reads = copy.def.reads.map(
      (word) => renamedWord(word, namedAt(word, readBefore), readBefore, readAfter) ?? word,
    );
    copy.def = { ...copy.def, reads };
  }

  const linked = linkedColumns(relations.values());
  const layouts = new Map<string, TableLayout>(
    [...tables].map(([key, { def }]) => [key, layoutOf(def, model.level, linked.get(key))]),
  );

  return made.map((change): Made => {
    if ('brick' in change) {
      const copy = tables.get(change.ref) ?? types.get(change.ref) ?? views.get(change.ref);

      return copy
        ? {
            ...change,
            brick: {
              ...copy.brick,
              ...sizeOf(copy.def, model.level, linked.get(change.ref)),
              definition: writeDefinition(copy.def),
            },
          }
        : change;
    }

    const relation = relations.get(change.ref);
    const placed = (table: string, column: number) => {
      const brick = tables.get(table)?.brick;
      const layout = layouts.get(table);
      return brick && layout ? { x: brick.x, y: brick.y, layout, column } : undefined;
    };
    const [pointing, pointed] = relation ? drawnPair(relation.def) : [0, 0];
    const from = relation && placed(relation.from, pointing);
    const to = relation && placed(relation.to, pointed);

    if (!relation || !from || !to) {
      return change;
    }

    const { start, end } = relationEnds(from, to);
    return {
      ...change,
      arrow: {
        ...change.arrow,
        start: endOn(relation.from, start),
        end: endOn(relation.to, end),
      },
    };
  });
}

// A name free among those of its schema
const freeIn = ({ schema, name }: Named, taken: readonly Named[]): string =>
  freeName(
    name,
    taken.filter((one) => sameName(one.schema, schema)).map((one) => one.name),
  );

const relationOf = (key: string, from: string, to: string, def: RelationDef): Relation => ({
  key,
  from,
  to,
  locked: false,
  def,
});
