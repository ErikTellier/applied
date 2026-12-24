// What the page answers of what a database does and of who may touch it (docs/specs/database-behaviour.md): what
// a role may touch and how, which triggers use a function, what a view reads and which views read a table, whether
// a table has triggers or filtered rows. Pure, over the model: the board lights and draws what it says, the panels
// list it, so that the two never disagree.
import {
  functionAt,
  namedAt,
  type FunctionDef,
  type Named,
  type PolicyDef,
  type RightDef,
  type SchemaDef,
  type TableDef,
  type TriggerDef,
  type ViewDef,
} from '@applied/contracts/database';
import type { DatabaseModel, TableBlock, ViewBlock } from './model.js';
import { sameName } from './table-edits.js';

/** What a role may do of an action: all of it, on some columns, which may have been taken back on the whole too,
 * taken back on purpose; undefined for not said. */
export type Access = 'given' | 'partly' | 'taken' | undefined;

/**
 * accessOf
 *
 * Args:    rights: a table's, a view's, a function's or a schema's; role: its name; action
 * Returns: what the role has of it by its own line, "public" being the line of everyone
 */
export function accessOf<A extends string>(
  rights: readonly RightDef<A>[],
  role: string,
  action: A,
): Access {
  const line = rights.find((one) => sameName(one.role, role));

  return line?.given.includes(action)
    ? 'given'
    : line?.partly.some((one) => (one.action as string) === action)
      ? 'partly'
      : line?.taken.includes(action)
        ? 'taken'
        : undefined;
}

/** What a role may touch on a block: its line there, whether it may do something there (else all it says is what
 * was taken back), and the rules on the rows that are for it, those for everyone too. */
export interface Touched {
  key: string;
  right: RightDef;
  may: boolean;
  policies: PolicyDef[];
}

/**
 * touchedBy
 *
 * Args:    model: a page's; role: a role's name
 * Returns: the tables and the views with a line of its own, by key, and the functions and the schemas with one.
 *          What everyone may do is not the role's: "public" is asked for by its own name
 */
export function touchedBy(
  model: DatabaseModel,
  role: string,
): { blocks: Map<string, Touched>; functions: FunctionDef[]; schemas: SchemaDef[] } {
  const blocks = new Map<string, Touched>();
  const own = ({ role: name }: { role: string }): boolean => sameName(name, role);

  for (const [key, { def }] of [...model.tables, ...model.views]) {
    const right = def.rights.find(own);

    if (right) {
      const policies = def.kind === 'table' ? def.policies : [];
      blocks.set(key, {
        key,
        right,
        may: right.given.length + right.partly.length > 0,
        policies: policies.filter(
          ({ roles }) => roles.length === 0 || roles.some((name) => sameName(name, role)),
        ),
      });
    }
  }

  return {
    blocks,
    functions: model.page.functions.filter(({ rights }) => rights.some(own)),
    schemas: model.page.schemas.filter(({ rights }) => rights.some(own)),
  };
}

/** A trigger with the table or the view it is on, by key. */
export interface TriggerOf {
  key: string;
  table: TableDef | ViewDef;
  trigger: TriggerDef;
}

/**
 * triggersUsing
 *
 * Args:    model: a page's; id: a function's number
 * Returns: the triggers that call it, table by table, then view by view
 */
export function triggersUsing(model: DatabaseModel, id: number): TriggerOf[] {
  const { functions } = model.page;
  const at = functions.findIndex((one) => one.id === id);

  return at < 0
    ? []
    : [...model.tables, ...model.views].flatMap(([key, { def }]) =>
        def.triggers
          .filter((trigger) => functionAt(trigger.function, functions) === at)
          .map((trigger) => ({ key, table: def, trigger })),
      );
}

/** The function a trigger calls, undefined for one that is not on the page. */
export const functionOf = (model: DatabaseModel, trigger: TriggerDef): FunctionDef | undefined =>
  model.page.functions[functionAt(trigger.function, model.page.functions)];

/**
 * readsOf
 *
 * Args:    model: a page's; view: a view's key
 * Returns: what it reads, in its order: each word with the table or the view it names, undefined for one that is
 *          not on the page
 */
export function readsOf(
  model: DatabaseModel,
  view: string,
): { word: string; block: TableBlock | ViewBlock | undefined }[] {
  const blocks = [...model.tables.values(), ...model.views.values()];
  const names: Named[] = blocks.map(({ def }) => def);

  return (
    model.views
      .get(view)
      ?.def.reads.map((word) => ({ word, block: blocks[namedAt(word, names)] })) ?? []
  );
}

/** The keys of the views that read a table or a view, by its key. */
export const readersOf = (model: DatabaseModel, key: string): string[] =>
  [...model.views.keys()].filter((view) =>
    readsOf(model, view).some(({ block }) => block?.key === key),
  );

/**
 * signsOf
 *
 * Args:    table
 * Returns: what its two icons say: its triggers; whether its rows are filtered, by how many rules, and for its
 *          owner too
 */
export const signsOf = ({
  triggers,
  filtered,
  forced,
  policies,
}: TableDef): { triggers: number; filtered: boolean; forced: boolean; rules: number } => ({
  triggers: triggers.length,
  filtered,
  forced,
  rules: policies.length,
});
