// What a table, a column, a type or a relation is tied to (docs/specs/database-diagram.md, item 13): the
// blocks and the relations left lit when it is pointed at or selected, the rest being dimmed, and the rows
// that carry the tie. Pure: hover.ts says what is pointed at, view.ts lights it up.
import { namedAt, type RightDef, type TypeDef } from '@applied/contracts/database';
import { readersOf, readsOf, touchedBy, triggersUsing } from './access.js';
import type { DatabaseModel, TypeBlock } from './model.js';
import { sameName } from './table-edits.js';

/** What is pointed at or selected: a block, with one of its columns or none, or a relation. */
export type Target =
  { kind: 'block'; key: string; column: number | null } | { kind: 'relation'; key: string };

/** What is lit: the keys of the blocks and of the relations, and the rows that tie them. */
export interface Focus {
  blocks: ReadonlySet<string>;
  relations: ReadonlySet<string>;
  rows: readonly { key: string; column: number }[];
  /** What a role lit may do on each block, shown at the right of its name. */
  may?: ReadonlyMap<string, readonly May[]>;
}

/** Something a role may do: read, add, change or delete rows; point at them from another table, put triggers
 * there; `partly` on some columns alone. */
export interface May {
  does: 'read' | 'add' | 'change' | 'delete' | 'reference' | 'add triggers';
  partly: boolean;
}

/** What the page's panel asks to have lit, which no block is: a role, by its name ("public" for everyone), or a
 * function, by its number. */
export type Lighting = { kind: 'role'; role: string } | { kind: 'function'; id: number };

/** Which type of the page a column's word names: its key and its block; undefined for none. */
export type TypeOf = (word: string) => TypeBlock | undefined;

/**
 * typesOf
 *
 * Args:    types: the page's enums and named types
 * Returns: what finds one by the word a column is typed with, each word looked for once
 */
export function typesOf(types: DatabaseModel['types']): TypeOf {
  const blocks = [...types.values()];
  const defs: TypeDef[] = blocks.map(({ def }) => def);
  const known = new Map<string, TypeBlock | undefined>();

  return (word) => {
    if (defs.length === 0 || word === '') {
      return undefined;
    }

    if (!known.has(word)) {
      known.set(word, blocks[namedAt(word, defs)]);
    }

    return known.get(word);
  };
}

/**
 * focusOf
 *
 * Args:    targets: what is pointed at, or all that is selected; model: the page's; typeOf: typesOf's
 * Returns: what they are tied to, themselves included; undefined when none of them is of the page
 * Purpose: a table is tied by its relations, and to the types of its columns; a column by its own
 *          relations and its type, and by its table's when it has neither, so that a pointer going down
 *          the rows does not make the board blink; a type to the columns, and the types, made of it; a view
 *          to what it reads and to the views that read it
 */
export function focusOf(
  targets: readonly Target[],
  model: DatabaseModel,
  typeOf: TypeOf,
): Focus | undefined {
  const blocks = new Set<string>();
  const relations = new Set<string>();
  const rows = new Map<string, { key: string; column: number }>();
  const row = (key: string, column: number): void => {
    rows.set(`${key} ${String(column)}`, { key, column });
  };
  const tie = (key: string): boolean => {
    const link = model.relations.get(key);

    if (!link) {
      return false;
    }

    relations.add(key);
    blocks.add(link.from).add(link.to);

    for (const [pointing, pointed] of link.def.pairs) {
      row(link.from, pointing);
      row(link.to, pointed);
    }

    return true;
  };

  for (const target of targets) {
    if (target.kind === 'relation') {
      tie(target.key);
      continue;
    }

    const { key, column } = target;
    const table = model.tables.get(key);

    if (table) {
      blocks.add(key);
      let tied = false;

      for (const [link, { from, to, def }] of model.relations) {
        const joins = def.pairs.some(
          ([pointing, pointed]) =>
            (from === key && pointing === column) || (to === key && pointed === column),
        );

        if (column === null ? from === key || to === key : joins) {
          tied = tie(link) || tied;
        }
      }

      for (const one of table.def.columns) {
        const type = column === null || one.id === column ? typeOf(one.type) : undefined;

        if (type) {
          blocks.add(type.key);
          tied = true;
        }
      }

      if (!tied && column !== null) {
        const whole = focusOf([{ kind: 'block', key, column: null }], model, typeOf);
        whole?.blocks.forEach((one) => blocks.add(one));
        whole?.relations.forEach((one) => relations.add(one));
      }
    } else if (model.views.has(key)) {
      // What it reads, and what reads it
      blocks.add(key);
      readsOf(model, key).forEach(({ block }) => block && blocks.add(block.key));
      readersOf(model, key).forEach((one) => blocks.add(one));
    } else if (model.types.has(key)) {
      blocks.add(key);

      for (const { key: other, def } of model.tables.values()) {
        for (const { id, type } of def.columns) {
          if (typeOf(type)?.key === key) {
            blocks.add(other);
            row(other, id);
          }
        }
      }

      for (const { key: other, def } of model.types.values()) {
        const base = def.kind === 'type' ? typeOf(def.type)?.key : undefined;

        // Those made of it, and the one it is made of
        if (base === key) {
          blocks.add(other);
        } else if (base !== undefined && other === key) {
          blocks.add(base);
        }
      }
    }
  }

  return blocks.size === 0 ? undefined : { blocks, relations, rows: [...rows.values()] };
}

/**
 * keptLit
 *
 * Args:    focus: what the pointer lights, undefined for nothing; selected: what is selected
 * Returns: the same, what is selected left lit too, without its own ties: selected, a table never looks
 *          switched off because the pointer rests on another
 */
export function keptLit(focus: Focus | undefined, selected: readonly Target[]): Focus | undefined {
  if (!focus || selected.length === 0) {
    return focus;
  }

  const of = (kind: Target['kind']): string[] =>
    selected.filter((one) => one.kind === kind).map(({ key }) => key);

  return {
    ...focus,
    blocks: new Set([...focus.blocks, ...of('block')]),
    relations: new Set([...focus.relations, ...of('relation')]),
  };
}

const NOTHING: ReadonlySet<string> = new Set();

// The four things shown, in the order of the panel's switches, then the two seldom said, and the actions that make
// each: emptying a table at once deletes its rows
const DOES = [
  ['read', ['select']],
  ['add', ['insert']],
  ['change', ['update']],
  ['delete', ['delete', 'truncate']],
  ['reference', ['references']],
  ['add triggers', ['trigger']],
] as const;

/**
 * mayOf
 *
 * Args:    right: a role's line on a table or a view
 * Returns: what it may do there, in one order whatever the line's; nothing for a line that only takes back
 */
export const mayOf = ({ given, partly }: Pick<RightDef, 'given' | 'partly'>): May[] =>
  DOES.flatMap(([does, actions]) => {
    const whole = actions.some((action) => given.includes(action));

    return whole || partly.some(({ action }) => actions.some((one) => one === action))
      ? [{ does, partly: !whole }]
      : [];
  });

/**
 * lightingOf
 *
 * Args:    lighting: a role or a function; model: the page's
 * Returns: what it lights: the tables and the views a role may do something on, by a line of its own (one that
 *          only takes back lights nothing); those whose triggers call the function. No relation: they are
 *          not what is asked. Undefined for a function that no trigger calls: it is called otherwise, and a page
 *          dimmed whole would say nothing of it
 */
export function lightingOf(lighting: Lighting, model: DatabaseModel): Focus | undefined {
  if (lighting.kind === 'function') {
    const keys = triggersUsing(model, lighting.id).map(({ key }) => key);
    return keys.length === 0 ? undefined : { blocks: new Set(keys), relations: NOTHING, rows: [] };
  }

  const may = new Map<string, readonly May[]>();

  for (const [key, one] of touchedBy(model, lighting.role).blocks) {
    if (one.may) {
      may.set(key, mayOf(one.right));
    }
  }

  return { blocks: new Set(may.keys()), relations: NOTHING, rows: [], may };
}

/**
 * lightingKept
 *
 * Args:    lighting: what is lit; was: the page before a change; now: the page after it
 * Returns: the same, under its new name for a role called otherwise meanwhile; undefined once it is gone
 */
export function lightingKept(
  lighting: Lighting,
  was: Pick<DatabaseModel['page'], 'roles'>,
  now: Pick<DatabaseModel['page'], 'roles' | 'functions'>,
): Lighting | undefined {
  if (lighting.kind === 'function') {
    return now.functions.some(({ id }) => id === lighting.id) ? lighting : undefined;
  }

  const { role } = lighting;
  const known = was.roles.find(({ name }) => sameName(name, role));

  // Everyone, and a role some right names without the page having it
  if (!known || now.roles.some(({ name }) => sameName(name, role))) {
    return lighting;
  }

  const renamed = now.roles.find(({ id }) => id === known.id);
  return renamed && { kind: 'role', role: renamed.name };
}
