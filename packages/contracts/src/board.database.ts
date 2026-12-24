// The definitions of a database page (docs/specs/database-diagram.md): a table with its columns and
// its indexes, an enum, a group, and a relation between the columns of two tables. A table, an enum and a group hold
// theirs beside their brick's other fields, a relation beside its arrow's, as a short JSON.
//
// There is one way to write each definition (its keys in a fixed order, what has its usual value left
// out), so two sides that hold the same thing hold the same text; the server accepts a text only when
// it reads back to itself. Written once here and once in Rust
// (crates/applied-contracts/src/database.rs), over the same fixtures (fixtures/database.json).
//
// A column is named by a number that is its table's own and never given twice (`next` is the one to
// come), so a relation, an index and an undo hold on to it through a rename or a move.
//
// A default, a check, a rule and an index's condition are short expressions a person reads and writes:
// kept as written, never parsed, and nothing is generated from them. So are the conditions of a view, a trigger
// and a row rule. What a function or a view is made of is not kept at all (docs/specs/database-behaviour.md):
// what it guarantees is said in a sentence.
//
// The page has a definition of its own beside its blocks', for what has none: its roles, its functions, the
// rights on its schemas and its extensions (PageDef). Triggers, rights and row rules are in their table's.
//
// Loaded with a database page alone: the first script checks a definition by its kind only
// (definitionKind, board.brick.ts).
import { MAX_DEFINITION_LENGTH } from './board.brick.js';

/** The longest name, type and length of a type, on one line; the longest default and check; the
 * longest sentence that says what something is for. */
export const MAX_LINE = 200;
export const MAX_EXPRESSION = 1_000;
export const MAX_PURPOSE = 5_000;

/** The most columns of a table, indexes of one, and values of an enum. */
export const MAX_COLUMNS = 1_000;
export const MAX_INDEXES = 100;
export const MAX_VALUES = 1_000;

/** The most rules of a table. */
export const MAX_RULES = 100;

/** The most triggers, row rules and rights of a table or a view, and names a view reads. */
export const MAX_TRIGGERS = 200;
export const MAX_POLICIES = 200;
export const MAX_RIGHTS = 200;
export const MAX_READS = 200;

/** The most roles, functions, schemas and extensions of a page. */
export const MAX_ROLES = 200;
export const MAX_FUNCTIONS = 1_000;
export const MAX_SCHEMAS = 200;
export const MAX_EXTENSIONS = 200;

/** The most pairs of columns a relation joins: as many as PostgreSQL takes. */
export const MAX_PAIRS = 32;

/** Where a table, a column, an enum, a group or a relation stands beside the real database: in place,
 * to come, or to go. */
export type State = 'inPlace' | 'planned' | 'remove';

/** How much of its table a block shows: everything, its keys and the columns that are linked, or its
 * name alone; the page's, unless a table has one of its own. */
export type Level = 'all' | 'keys' | 'names';

/** A table's column: its number, its name, its type and the type's length or precision ("80",
 * "12,2"), whether it is of the primary key, may be empty, is unique, counts by itself, its default
 * and its check as written, and what it is for. */
export interface ColumnDef {
  id: number;
  name: string;
  type: string;
  size: string;
  key: boolean;
  empty: boolean;
  unique: boolean;
  increment: boolean;
  default: string;
  check: string;
  purpose: string;
  state: State;
}

/** What a role may do to a table or a view, in the order they are always written; a trigger acts on the four
 * from "insert", a row rule is over the first four. "references" is to make a foreign key that points there,
 * "trigger" to put triggers on it. */
export const TABLE_ACTIONS = [
  'select',
  'insert',
  'update',
  'delete',
  'truncate',
  'references',
  'trigger',
] as const;
export type TableAction = (typeof TABLE_ACTIONS)[number];
export const TRIGGER_EVENTS = ['insert', 'update', 'delete', 'truncate'] as const;
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];
export const POLICY_ACTIONS = ['select', 'insert', 'update', 'delete'] as const;
export type PolicyAction = (typeof POLICY_ACTIONS)[number];

/** What a role may do to a schema, and to a function. */
export const SCHEMA_ACTIONS = ['usage', 'create'] as const;
export type SchemaAction = (typeof SCHEMA_ACTIONS)[number];
export const FUNCTION_ACTIONS = ['execute'] as const;
export type FunctionAction = (typeof FUNCTION_ACTIONS)[number];

/** Those of a table a right may give on some of its columns only. */
export const COLUMN_ACTIONS = ['select', 'insert', 'update', 'references'] as const;
export type ColumnAction = (typeof COLUMN_ACTIONS)[number];

/** A trigger of a table or a view: its number, never given again; whether it acts after the change rather than
 * before, or `instead` of it, which is neither; the changes that set it off, one at least; whether it acts once for the whole statement rather than for each
 * row; the columns whose change alone sets it off, none for any; its condition as written; the function it
 * calls, by its name; what it guarantees. */
export interface TriggerDef {
  id: number;
  name: string;
  after: boolean;
  instead: boolean;
  events: TriggerEvent[];
  statement: boolean;
  columns: number[];
  condition: string;
  function: string;
  purpose: string;
  state: State;
}

/** A rule on a table's rows: the roles it is for, by their names, none for everyone; the actions it is
 * for, none for all four; the condition of the rows seen (USING) and that of the rows written (WITH CHECK),
 * as written; `restrictive`, one that all must pass beside the others, where any of the others is enough. */
export interface PolicyDef {
  id: number;
  name: string;
  roles: string[];
  actions: PolicyAction[];
  restrictive: boolean;
  using: string;
  check: string;
  purpose: string;
  state: State;
}

/** What one role may do, by its name: what it is given; what it is given on some columns only; what was taken
 * from it on purpose, which is more than not being given. An action given is in neither of the others; one may
 * be taken back on the whole and given on some columns, as a database holds the two apart. One of the three
 * holds one at least. */
export interface RightDef<A extends string = TableAction> {
  id: number;
  role: string;
  given: A[];
  partly: { action: ColumnAction; columns: number[] }[];
  taken: A[];
  purpose: string;
}

/** An index of a table: its columns by their numbers, in its order; those of them it holds from the last
 * value to the first, in the same order; whether it is a unique constraint of the table, which has neither
 * order nor condition; the rows it holds when it does not hold all of them ("revoked_at
 * is null"), as written; and what it is for. */
export interface IndexDef {
  name: string;
  unique: boolean;
  constraint: boolean;
  columns: number[];
  descending: number[];
  condition: string;
  purpose: string;
}

/** A rule over a whole table: its name, '' for one without, the condition its rows keep, as written, and
 * what it is for. */
export interface RuleDef {
  name: string;
  check: string;
  purpose: string;
}

/** What a table, an enum and a named type are called: a name, in a schema, '' for none said. Two that
 * differ by the schema alone are two. */
export interface Named {
  schema: string;
  name: string;
}

/** A table: `next` is the number its next column, trigger, row rule or right takes; `level` its own level of
 * detail, null for its page's. `keyOrder` is its primary key's columns in the key's order, [] until it is said:
 * it is then the columns' own. `filtered` says its rows are filtered by role (row security), `forced` that they are for its
 * owner too. */
export interface TableDef extends Named {
  kind: 'table';
  purpose: string;
  state: State;
  level: Level | null;
  next: number;
  columns: ColumnDef[];
  indexes: IndexDef[];
  rules: RuleDef[];
  keyOrder: number[];
  triggers: TriggerDef[];
  filtered: boolean;
  forced: boolean;
  policies: PolicyDef[];
  rights: RightDef[];
}

/** A view: the tables and the views it reads, by their names; its condition as written; whether it reads with
 * the rights of who asks rather than its owner's; its columns, only when they are not simply those of its table (their
 * name, type, purpose and state alone are kept, and `empty`, that one may be empty, which nothing says by
 * default); its triggers; its rights. `next` is the number of its next column, trigger or right. */
export interface ViewDef extends Named {
  kind: 'view';
  purpose: string;
  state: State;
  next: number;
  reads: string[];
  condition: string;
  caller: boolean;
  columns: ColumnDef[];
  triggers: TriggerDef[];
  rights: RightDef[];
}

/** An enum's value, with what it means. */
export interface EnumValueDef {
  name: string;
  purpose: string;
}

/** An enum: a column typed with its name takes one of its values. */
export interface EnumDef extends Named {
  kind: 'enum';
  purpose: string;
  state: State;
  values: EnumValueDef[];
}

/** A named type: another type, with its length or precision, and the check its values keep. A column
 * typed with its name is of it, as with an enum's. */
export interface NamedTypeDef extends Named {
  kind: 'type';
  type: string;
  size: string;
  check: string;
  purpose: string;
  state: State;
}

/** What a column may be typed with the name of: the two are drawn by the same kind of block. */
export type TypeDef = EnumDef | NamedTypeDef;

/** What is drawn as a block with rows; a view's brick is of the shape an enum's is. */
export type BlockDef = TableDef | TypeDef | ViewDef;

/** A group of tables, a frame's definition: its name is the frame's title, what it holds are the
 * frame's children. */
export interface GroupDef {
  kind: 'group';
  purpose: string;
  state: State;
}

/** How many rows may stand at an end of a relation. */
export type EndCount = 'one' | 'many';

/** The actions a deletion of the row pointed at may have, '' for none said. */
export const ON_DELETE = ['', 'restrict', 'cascade', 'setNull', 'setDefault'] as const;
export type OnDelete = (typeof ON_DELETE)[number];

/** Two columns a relation joins: the number of the one that points, then of the one pointed at. */
export type ColumnPair = readonly [from: number, to: number];

/** An arrow's definition: its foreign key's name, '' for none said; the columns it joins, one pair or more, from the table its start is on (the
 * one that points) to the one its end is on, no column twice on a side; how many rows may stand at each
 * end, and what a deletion of the row pointed at does. `unenforced` is one whose foreign key was
 * left out on purpose: a deletion then does nothing there. */
export interface RelationDef {
  kind: 'relation';
  name: string;
  pairs: readonly ColumnPair[];
  fromEnd: EndCount;
  toEnd: EndCount;
  onDelete: OnDelete;
  unenforced: boolean;
  purpose: string;
  state: State;
}

export type Definition = BlockDef | GroupDef | RelationDef;

/** A role of the page's database: its number, its name, what it is for. */
export interface RoleDef {
  id: number;
  name: string;
  purpose: string;
  state: State;
}

/** A function: what it takes ("tenant uuid, since date") and what it gives back ("bigint", "table(id uuid)"),
 * as written, '' for nothing, as for one that only serves triggers; whether it runs with its owner's rights
 * rather than those of who calls it; what it guarantees; who may call it. Its body is not kept. */
export interface FunctionDef extends Named {
  id: number;
  takes: string;
  gives: string;
  definer: boolean;
  purpose: string;
  state: State;
  rights: RightDef<FunctionAction>[];
}

/** A schema, by its name, there only for the rights on it. */
export interface SchemaDef {
  name: string;
  rights: RightDef<SchemaAction>[];
}

/** What a page holds of its database that is no block: `next` is the number its next role, function or right takes. */
export interface PageDef {
  next: number;
  roles: RoleDef[];
  functions: FunctionDef[];
  schemas: SchemaDef[];
  extensions: string[];
}

/** That of a page that has none of it, written ''. */
export const NO_PAGE: PageDef = {
  next: 1,
  roles: [],
  functions: [],
  schemas: [],
  extensions: [],
};

// A record as received, whose fields are anything
interface Received {
  [name: string]: unknown;
  kind?: unknown;
  id?: unknown;
  next?: unknown;
  fromEnd?: unknown;
  toEnd?: unknown;
  state?: unknown;
  level?: unknown;
}

// Thrown by the readers below, told by readDefinition as null
class NotADefinition extends Error {}

/**
 * readDefinition
 *
 * Args:    text: a definition
 * Returns: what it says; null when it is not one (a name missing, a column's number given twice or not
 *          under `next`, an index of a column that is not there...)
 */
export function readDefinition(text: string): Definition | null {
  return reading(text, definitionOf);
}

function reading<T>(text: string, as: (value: Received) => T): T | null {
  if (text === '' || Array.from(text).length > MAX_DEFINITION_LENGTH) {
    return null;
  }

  try {
    return as(recordOf(JSON.parse(text)));
  } catch (error) {
    if (error instanceof NotADefinition || error instanceof SyntaxError) {
      return null;
    }

    throw error;
  }
}

function definitionOf(value: Received): Definition {
  const state = stateOf(value);

  switch (value.kind) {
    case 'table':
      return tableOf(value, state);
    case 'enum':
      return {
        kind: 'enum',
        ...calledOf(value),
        purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
        state,
        values: listOf(value, 'values', MAX_VALUES).map((one) => {
          const record = recordOf(one);

          return { name: nameOf(record), purpose: textOf(record, 'purpose', MAX_PURPOSE, true) };
        }),
      };
    case 'type':
      return {
        kind: 'type',
        ...calledOf(value),
        type: textOf(value, 'type', MAX_LINE, false),
        size: textOf(value, 'size', MAX_LINE, false),
        check: textOf(value, 'check', MAX_EXPRESSION, true),
        purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
        state,
      };
    case 'view':
      return viewOf(value, state);
    case 'group':
      return { kind: 'group', purpose: textOf(value, 'purpose', MAX_PURPOSE, true), state };
    case 'relation': {
      const said = textOf(value, 'onDelete', MAX_LINE, false);
      const onDelete = ON_DELETE.find((action) => action === said);
      const unenforced = flagOf(value, 'unenforced');

      return onDelete === undefined || (unenforced && onDelete !== '')
        ? refuse()
        : {
            kind: 'relation',
            name: textOf(value, 'name', MAX_LINE, false),
            pairs: pairsOf(value),
            fromEnd: endOf(value.fromEnd),
            toEnd: endOf(value.toEnd),
            onDelete,
            unenforced,
            purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
            state,
          };
    }
    default:
      return refuse();
  }
}

function tableOf(value: Received, state: State): TableDef {
  const next = numberOf(value.next);
  const seen = new Set<number>();
  const columns = listOf(value, 'columns', MAX_COLUMNS).map((one) => {
    const column = recordOf(one);
    const id = numberOf(column.id);

    if (id >= next || seen.has(id)) {
      return refuse();
    }

    seen.add(id);

    return {
      id,
      name: nameOf(column),
      type: textOf(column, 'type', MAX_LINE, false),
      size: textOf(column, 'size', MAX_LINE, false),
      key: flagOf(column, 'key'),
      empty: flagOf(column, 'empty'),
      unique: flagOf(column, 'unique'),
      increment: flagOf(column, 'increment'),
      default: textOf(column, 'default', MAX_EXPRESSION, true),
      check: textOf(column, 'check', MAX_EXPRESSION, true),
      purpose: textOf(column, 'purpose', MAX_PURPOSE, true),
      state: stateOf(column),
    };
  });
  const indexes = listOf(value, 'indexes', MAX_INDEXES).map((one) => {
    const index = recordOf(one);
    const held = listOf(index, 'columns', MAX_COLUMNS).map(numberOf);
    const descending = listOf(index, 'descending', MAX_COLUMNS).map(numberOf);
    // Those descending are among its columns, in their order: there is one way to say them
    let from = 0;
    const ordered = descending.every((id) => (from = held.indexOf(id, from) + 1) > 0);
    const unique = flagOf(index, 'unique');
    const constraint = flagOf(index, 'constraint');
    const condition = textOf(index, 'condition', MAX_EXPRESSION, true);
    const plain = unique && descending.length === 0 && condition === '';

    return held.length === 0 ||
      held.some((id) => !seen.has(id)) ||
      !ordered ||
      (constraint && !plain)
      ? refuse()
      : {
          name: textOf(index, 'name', MAX_LINE, false),
          unique,
          constraint,
          columns: held,
          descending,
          condition,
          purpose: textOf(index, 'purpose', MAX_PURPOSE, true),
        };
  });
  const rules = listOf(value, 'rules', MAX_RULES).map((one) => {
    const rule = recordOf(one);
    const check = textOf(rule, 'check', MAX_EXPRESSION, true);

    return check === ''
      ? refuse()
      : {
          name: textOf(rule, 'name', MAX_LINE, false),
          check,
          purpose: textOf(rule, 'purpose', MAX_PURPOSE, true),
        };
  });
  const keys = new Set(columns.filter(({ key }) => key).map(({ id }) => id));
  const keyOrder = idsOf(value, 'keyOrder', keys);
  // The numbers given so far: one of a trigger, of a row rule or of a right is of nothing else
  const given = new Set(seen);
  const triggers = triggersOf(value, next, given, seen);
  const filtered = flagOf(value, 'filtered');
  const forced = flagOf(value, 'forced');
  const policies = listOf(value, 'policies', MAX_POLICIES).map((one): PolicyDef => {
    const policy = recordOf(one);
    const id = freshOf(policy, next, given);
    const actions = someOf(policy, 'actions', POLICY_ACTIONS);

    // All four are said by none
    return actions.length === POLICY_ACTIONS.length
      ? refuse()
      : {
          id,
          name: nameOf(policy),
          roles: namesOf(policy, 'roles', MAX_ROLES),
          actions,
          restrictive: flagOf(policy, 'restrictive'),
          using: textOf(policy, 'using', MAX_EXPRESSION, true),
          check: textOf(policy, 'check', MAX_EXPRESSION, true),
          purpose: textOf(policy, 'purpose', MAX_PURPOSE, true),
          state: stateOf(policy),
        };
  });
  const rights = rightsOf(value, TABLE_ACTIONS, next, given, seen);
  const { level = null } = value;

  if (
    (keyOrder.length > 0 && (keyOrder.length < 2 || keyOrder.length !== keys.size)) ||
    (forced && !filtered)
  ) {
    return refuse();
  }

  if (level !== null && level !== 'all' && level !== 'keys' && level !== 'names') {
    return refuse();
  }

  return {
    kind: 'table',
    ...calledOf(value),
    purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
    state,
    level,
    next,
    columns,
    indexes,
    rules,
    keyOrder,
    triggers,
    filtered,
    forced,
    policies,
    rights,
  };
}

function viewOf(value: Received, state: State): ViewDef {
  const next = numberOf(value.next);
  const given = new Set<number>();
  const columns = listOf(value, 'columns', MAX_COLUMNS).map((one) => {
    const column = recordOf(one);

    return {
      ...plainColumn(nameOf(column)),
      id: freshOf(column, next, given),
      type: textOf(column, 'type', MAX_LINE, false),
      size: textOf(column, 'size', MAX_LINE, false),
      empty: flagOf(column, 'empty'),
      purpose: textOf(column, 'purpose', MAX_PURPOSE, true),
      state: stateOf(column),
    };
  });
  const own = new Set(given);

  return {
    kind: 'view',
    ...calledOf(value),
    purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
    state,
    next,
    reads: namesOf(value, 'reads', MAX_READS),
    condition: textOf(value, 'condition', MAX_EXPRESSION, true),
    caller: flagOf(value, 'caller'),
    columns,
    triggers: triggersOf(value, next, given, own),
    rights: rightsOf(value, TABLE_ACTIONS, next, given, own),
  };
}

// The triggers of a table or a view, `columns` being its own
function triggersOf(
  value: Received,
  next: number,
  given: Set<number>,
  columns: ReadonlySet<number>,
): TriggerDef[] {
  return listOf(value, 'triggers', MAX_TRIGGERS).map((one) => {
    const trigger = recordOf(one);
    const id = freshOf(trigger, next, given);
    const events = someOf(trigger, 'events', TRIGGER_EVENTS);
    const held = idsOf(trigger, 'columns', columns);
    const after = flagOf(trigger, 'after');
    const instead = flagOf(trigger, 'instead');

    return events.length === 0 ||
      (held.length > 0 && !events.includes('update')) ||
      (after && instead)
      ? refuse()
      : {
          id,
          name: nameOf(trigger),
          after,
          instead,
          events,
          statement: flagOf(trigger, 'statement'),
          columns: held,
          condition: textOf(trigger, 'condition', MAX_EXPRESSION, true),
          function: textOf(trigger, 'function', MAX_EXPRESSION, false),
          purpose: textOf(trigger, 'purpose', MAX_PURPOSE, true),
          state: stateOf(trigger),
        };
  });
}

// The rights on something, one a role, each action said once; those on some columns only for a table or a view,
// `columns` being its own
function rightsOf<A extends string>(
  value: Received,
  actions: readonly A[],
  next: number,
  given: Set<number>,
  columns: ReadonlySet<number>,
): RightDef<A>[] {
  const roles = new Set<string>();

  return listOf(value, 'rights', MAX_RIGHTS).map((one) => {
    const right = recordOf(one);
    const id = freshOf(right, next, given);
    const role = textOf(right, 'role', MAX_LINE, false);
    const whole = someOf(right, 'given', actions);
    const taken = someOf(right, 'taken', actions);
    const partly = listOf(right, 'partly', COLUMN_ACTIONS.length).map((each) => {
      const part = recordOf(each);
      const action = COLUMN_ACTIONS.find((known) => known === part['action']);
      const held = idsOf(part, 'columns', columns);

      return action === undefined || held.length === 0 ? refuse() : { action, columns: held };
    });
    const others: string[] = [...taken, ...partly.map(({ action }) => action)];

    if (
      role === '' ||
      roles.has(role) ||
      whole.length + others.length === 0 ||
      // Taken back on the whole and given on some columns is no contradiction: the two are held apart
      whole.some((action) => others.includes(action)) ||
      !inOrder(
        partly.map(({ action }) => action),
        COLUMN_ACTIONS,
      )
    ) {
      return refuse();
    }

    roles.add(role);

    return {
      id,
      role,
      given: whole,
      partly,
      taken,
      purpose: textOf(right, 'purpose', MAX_PURPOSE, true),
    };
  });
}

/**
 * readPageDef
 *
 * Args:    text: a page's own definition, '' for none
 * Returns: what it says; null when it is not one
 */
export function readPageDef(text: string): PageDef | null {
  if (text === '') {
    return NO_PAGE;
  }

  return reading(text, (value) => {
    const next = numberOf(value.next);
    const given = new Set<number>();
    const none = new Set<number>();
    const schemas = new Set<string>();

    return value.kind !== 'page'
      ? refuse()
      : {
          next,
          roles: listOf(value, 'roles', MAX_ROLES).map((one) => {
            const role = recordOf(one);

            return {
              id: freshOf(role, next, given),
              name: nameOf(role),
              purpose: textOf(role, 'purpose', MAX_PURPOSE, true),
              state: stateOf(role),
            };
          }),
          functions: listOf(value, 'functions', MAX_FUNCTIONS).map((one) => {
            const made = recordOf(one);

            return {
              id: freshOf(made, next, given),
              ...calledOf(made),
              takes: textOf(made, 'takes', MAX_EXPRESSION, false),
              gives: textOf(made, 'gives', MAX_EXPRESSION, false),
              definer: flagOf(made, 'definer'),
              purpose: textOf(made, 'purpose', MAX_PURPOSE, true),
              state: stateOf(made),
              rights: rightsOf(made, FUNCTION_ACTIONS, next, given, none),
            };
          }),
          schemas: listOf(value, 'schemas', MAX_SCHEMAS).map((one) => {
            const schema = recordOf(one);
            const name = nameOf(schema);
            const rights = rightsOf(schema, SCHEMA_ACTIONS, next, given, none);

            // One is there for the rights on it alone
            if (schemas.has(name) || rights.length === 0) {
              return refuse();
            }

            schemas.add(name);

            return { name, rights };
          }),
          extensions: namesOf(value, 'extensions', MAX_EXTENSIONS),
        };
  });
}

function refuse(): never {
  throw new NotADefinition();
}

function recordOf(value: unknown): Received {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Received)
    : refuse();
}

// A text of a record, '' when it is left out: `longest` characters at most, on one line unless `lines`
function textOf(value: Received, name: string, longest: number, lines: boolean): string {
  const text = value[name] === undefined ? '' : value[name];

  return typeof text === 'string' &&
    Array.from(text).length <= longest &&
    (lines || !text.includes('\n'))
    ? text
    : refuse();
}

function nameOf(value: Received): string {
  const name = textOf(value, 'name', MAX_LINE, false);

  return name === '' ? refuse() : name;
}

function calledOf(value: Received): Named {
  return { schema: textOf(value, 'schema', MAX_LINE, false), name: nameOf(value) };
}

function flagOf(value: Received, name: string): boolean {
  const flag = value[name] === undefined ? false : value[name];

  return typeof flag === 'boolean' ? flag : refuse();
}

function endOf(value: unknown): EndCount {
  return value === 'one' || value === 'many' ? value : refuse();
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xffff_ffff
    ? value
    : refuse();
}

// The number of a trigger, a row rule, a right, a role... : under `next`, given to nothing else
function freshOf(value: Received, next: number, given: Set<number>): number {
  const id = numberOf(value.id);

  if (id >= next || given.has(id)) {
    return refuse();
  }

  given.add(id);

  return id;
}

// Some of the columns known, each once
function idsOf(value: Received, name: string, known: ReadonlySet<number>): number[] {
  const ids = listOf(value, name, MAX_COLUMNS).map(numberOf);

  return new Set(ids).size === ids.length && ids.every((id) => known.has(id)) ? ids : refuse();
}

// Some of a few words, each once, in the order they are known in: there is one way to say them
function someOf<A extends string>(value: Received, name: string, known: readonly A[]): A[] {
  const said = listOf(value, name, known.length);
  const found = known.filter((word) => said.includes(word));

  return found.length === said.length && found.every((word, at) => word === said[at])
    ? found
    : refuse();
}

const inOrder = <A>(said: readonly A[], known: readonly A[]): boolean =>
  said.every((one, at) => at === 0 || known.indexOf(said[at - 1] ?? one) < known.indexOf(one));

// Names on one line, each once
function namesOf(value: Received, name: string, most: number): string[] {
  const names = listOf(value, name, most).map((one) => {
    const text = typeof one === 'string' ? one : refuse();

    return text === '' || text.includes('\n') || Array.from(text).length > MAX_LINE
      ? refuse()
      : text;
  });

  return new Set(names).size === names.length ? names : refuse();
}

// A relation's pairs, one at least, no column twice on a side
function pairsOf(value: Received): ColumnPair[] {
  const pairs = listOf(value, 'pairs', MAX_PAIRS).map((one): ColumnPair => {
    const sides: unknown[] = Array.isArray(one) ? one : refuse();

    return sides.length === 2 ? [numberOf(sides[0]), numberOf(sides[1])] : refuse();
  });

  return pairs.length > 0 &&
    [0, 1].every((side) => new Set(pairs.map((pair) => pair[side])).size === pairs.length)
    ? pairs
    : refuse();
}

function stateOf({ state = 'inPlace' }: Received): State {
  return state === 'inPlace' || state === 'planned' || state === 'remove' ? state : refuse();
}

function listOf(value: Received, name: string, most: number): unknown[] {
  const list = value[name] === undefined ? [] : value[name];

  return Array.isArray(list) && list.length <= most ? list : refuse();
}

/**
 * writeDefinition
 *
 * Args:    definition: a table, an enum, a group or a relation
 * Returns: its text, the one way to write it
 */
export function writeDefinition(definition: Definition): string {
  const { kind, state } = definition;
  const purpose = told(definition.purpose);
  const standing = stood(state);

  switch (definition.kind) {
    case 'table':
      return JSON.stringify({
        kind,
        schema: told(definition.schema),
        name: definition.name,
        purpose,
        state: standing,
        level: definition.level ?? undefined,
        next: definition.next,
        columns: definition.columns.map((column) => ({
          id: column.id,
          name: column.name,
          type: told(column.type),
          size: told(column.size),
          key: flag(column.key),
          empty: flag(column.empty),
          unique: flag(column.unique),
          increment: flag(column.increment),
          default: told(column.default),
          check: told(column.check),
          purpose: told(column.purpose),
          state: stood(column.state),
        })),
        indexes:
          definition.indexes.length === 0
            ? undefined
            : definition.indexes.map((index) => ({
                name: told(index.name),
                unique: flag(index.unique),
                constraint: flag(index.constraint),
                columns: index.columns,
                descending: index.descending.length === 0 ? undefined : index.descending,
                condition: told(index.condition),
                purpose: told(index.purpose),
              })),
        rules:
          definition.rules.length === 0
            ? undefined
            : definition.rules.map((rule) => ({
                name: told(rule.name),
                check: rule.check,
                purpose: told(rule.purpose),
              })),
        keyOrder: some(definition.keyOrder),
        triggers: some(definition.triggers.map(triggerJson)),
        filtered: flag(definition.filtered),
        forced: flag(definition.forced),
        policies: some(
          definition.policies.map((policy) => ({
            id: policy.id,
            name: policy.name,
            roles: some(policy.roles),
            actions: some(policy.actions),
            restrictive: flag(policy.restrictive),
            using: told(policy.using),
            check: told(policy.check),
            purpose: told(policy.purpose),
            state: stood(policy.state),
          })),
        ),
        rights: some(definition.rights.map(rightJson)),
      });
    case 'view':
      return JSON.stringify({
        kind,
        schema: told(definition.schema),
        name: definition.name,
        purpose,
        state: standing,
        next: definition.next,
        reads: some(definition.reads),
        condition: told(definition.condition),
        caller: flag(definition.caller),
        columns: some(
          definition.columns.map((column) => ({
            id: column.id,
            name: column.name,
            type: told(column.type),
            size: told(column.size),
            empty: flag(column.empty),
            purpose: told(column.purpose),
            state: stood(column.state),
          })),
        ),
        triggers: some(definition.triggers.map(triggerJson)),
        rights: some(definition.rights.map(rightJson)),
      });
    case 'enum':
      return JSON.stringify({
        kind,
        schema: told(definition.schema),
        name: definition.name,
        purpose,
        state: standing,
        values: definition.values.map((value) => ({
          name: value.name,
          purpose: told(value.purpose),
        })),
      });
    case 'type':
      return JSON.stringify({
        kind,
        schema: told(definition.schema),
        name: definition.name,
        purpose,
        state: standing,
        type: told(definition.type),
        size: told(definition.size),
        check: told(definition.check),
      });
    case 'group':
      return JSON.stringify({ kind, purpose, state: standing });
    case 'relation':
      return JSON.stringify({
        kind,
        name: told(definition.name),
        pairs: definition.pairs,
        fromEnd: definition.fromEnd,
        toEnd: definition.toEnd,
        onDelete: told(definition.onDelete),
        unenforced: flag(definition.unenforced),
        purpose,
        state: standing,
      });
  }
}

/**
 * writePageDef
 *
 * Args:    page: a page's own definition
 * Returns: its text, the one way to write it; '' for one that says nothing, and never did
 */
export function writePageDef(page: PageDef): string {
  const { next, roles, functions, schemas, extensions } = page;

  return next === 1 && extensions.length === 0
    ? ''
    : JSON.stringify({
        kind: 'page',
        next,
        roles: some(
          roles.map((role) => ({
            id: role.id,
            name: role.name,
            purpose: told(role.purpose),
            state: stood(role.state),
          })),
        ),
        functions: some(
          functions.map((one) => ({
            id: one.id,
            schema: told(one.schema),
            name: one.name,
            takes: told(one.takes),
            gives: told(one.gives),
            definer: flag(one.definer),
            purpose: told(one.purpose),
            state: stood(one.state),
            rights: some(one.rights.map(rightJson)),
          })),
        ),
        schemas: some(schemas.map(({ name, rights }) => ({ name, rights: rights.map(rightJson) }))),
        extensions: some(extensions),
      });
}

const triggerJson = (trigger: TriggerDef) => ({
  id: trigger.id,
  name: trigger.name,
  after: flag(trigger.after),
  instead: flag(trigger.instead),
  events: trigger.events,
  statement: flag(trigger.statement),
  columns: some(trigger.columns),
  condition: told(trigger.condition),
  function: told(trigger.function),
  purpose: told(trigger.purpose),
  state: stood(trigger.state),
});

const rightJson = (right: RightDef<string>) => ({
  id: right.id,
  role: right.role,
  given: some(right.given),
  partly: some(right.partly.map(({ action, columns }) => ({ action, columns }))),
  taken: some(right.taken),
  purpose: told(right.purpose),
});

function some<T>(list: readonly T[]): readonly T[] | undefined {
  return list.length === 0 ? undefined : list;
}

function stood(state: State): State | undefined {
  return state === 'inPlace' ? undefined : state;
}

// What has its usual value is left out: JSON.stringify writes no undefined
function told(text: string): string | undefined {
  return text === '' ? undefined : text;
}

function flag(value: boolean): true | undefined {
  return value ? true : undefined;
}

/** The types offered (docs/specs/database-diagram.md, item 6): one list for every database, the most
 * used first; another word is accepted. */
export const SQL_TYPES: readonly string[] = [
  'bigint',
  'integer',
  'text',
  'varchar',
  'boolean',
  'timestamptz',
  'timestamp',
  'date',
  'numeric',
  'uuid',
  'jsonb',
  'smallint',
  'char',
  'double precision',
  'real',
  'decimal',
  'float',
  'money',
  'datetime',
  'time',
  'timetz',
  'interval',
  'json',
  'xml',
  'bytea',
  'blob',
  'binary',
  'varbinary',
  'bit',
  'inet',
  'tinyint',
  'nvarchar',
];

// The types' synonyms, each under the one name they are compared by
const SYNONYMS: Readonly<Record<string, string>> = {
  int: 'integer',
  int4: 'integer',
  serial: 'integer',
  int8: 'bigint',
  bigserial: 'bigint',
  int2: 'smallint',
  smallserial: 'smallint',
  bool: 'boolean',
  decimal: 'numeric',
  'character varying': 'varchar',
  'timestamp with time zone': 'timestamptz',
};

const plainType = (type: string): string => {
  const plain = type.trim().toLowerCase();
  return Object.hasOwn(SYNONYMS, plain) ? (SYNONYMS[plain] ?? plain) : plain;
};

/**
 * sameType
 *
 * Args:    a, b: two columns' types as written
 * Returns: whether a relation may join them: the same name, case and spaces around aside, a few
 *          synonyms taken as one (int and integer, bool and boolean, decimal and numeric...)
 */
export function sameType(a: string, b: string): boolean {
  return plainType(a) === plainType(b);
}

/**
 * fullName
 *
 * Args:    called: a table, an enum or a named type
 * Returns: its name, its schema before it ("auth.session"), as the columns, the marks and the agents'
 *          tools may write it
 */
export function fullName({ schema, name }: Named): string {
  return schema === '' ? name : `${schema}.${name}`;
}

const plainName = (name: string): string => name.trim().toLowerCase();

/**
 * namedAt
 *
 * Args:    word: a column's type, or any name a person or an agent wrote; all: those it may be of
 * Returns: the place of the one it names, -1 for none: the first whose name with its schema it is, else
 *          the only one of that name in whatever schema, case and spaces around aside. A name two
 *          schemas have needs its schema
 */
export function namedAt(word: string, all: readonly Named[]): number {
  const plain = plainName(word);
  const whole = all.findIndex((one) => plainName(fullName(one)) === plain);

  if (whole !== -1) {
    return whole;
  }

  const bare = all.flatMap(({ name }, at) => (plainName(name) === plain ? [at] : []));

  return bare.length === 1 ? (bare[0] ?? -1) : -1;
}

/**
 * renamedWord
 *
 * Args:    word: a column's type; at: the place of the enum or the named type that changes; before,
 *          after: the page's, each at the same place, as they were and as they become
 * Returns: the word that names it from now on, its schema said when it was, or when it has to be; null
 *          when the word was not its name
 */
export function renamedWord(
  word: string,
  at: number,
  before: readonly Named[],
  after: readonly Named[],
): string | null {
  const [was, now] = [before[at], after[at]];

  if (!was || !now || namedAt(word, before) !== at) {
    return null;
  }

  const whole = was.schema !== '' && plainName(word) === plainName(fullName(was));

  return !whole && namedAt(now.name, after) === at ? now.name : fullName(now);
}

/**
 * functionAt
 *
 * Args:    word: the function a trigger calls, or any a person or an agent named; functions: the page's
 * Returns: the place of the one it names, -1 for none: by its whole name with what it takes
 *          ("ops.held(depot uuid)"), else as namedAt, one that takes nothing first, since those alone
 *          serve triggers
 */
export function functionAt(word: string, functions: readonly FunctionDef[]): number {
  const whole = functions.findIndex((one) => plainName(functionName(one)) === plainName(word));

  if (whole >= 0) {
    return whole;
  }

  const plain = functions.filter(({ takes }) => takes === '');
  const found = plain[namedAt(word, plain)] ?? functions[namedAt(word, functions)];

  return found === undefined ? -1 : functions.indexOf(found);
}

/** A function's whole name with what it takes: "ops.held(depot uuid)". */
export const functionName = (one: Pick<FunctionDef, 'schema' | 'name' | 'takes'>): string =>
  `${fullName(one)}(${one.takes})`;

/**
 * renamedFunction
 *
 * Args:    word: the function a trigger calls; at: the place of the one that changes; before, after: the
 *          page's, each at the same place, as they were and as they become
 * Returns: the word that names it from now on, no longer than it has to be; null when it was not its name
 */
export function renamedFunction(
  word: string,
  at: number,
  before: readonly FunctionDef[],
  after: readonly FunctionDef[],
): string | null {
  const was = before[at];
  const now = after[at];

  if (!was || !now || functionAt(word, before) !== at) {
    return null;
  }

  if (was.schema === now.schema && was.name === now.name && was.takes === now.takes) {
    return word;
  }

  const whole = was.schema !== '' && plainName(word).startsWith(`${plainName(was.schema)}.`);

  return (
    [...(whole ? [] : [now.name]), fullName(now), functionName(now)].find(
      (name) => functionAt(name, after) === at,
    ) ?? functionName(now)
  );
}

/** The role every other is of: a right may be given to it or taken from it on any page. */
export const EVERYONE = 'public';

// The tints a group takes when it is given none, by their colours' numbers, in the order they are taken:
// violet first, as blue is what a table of no group has; neither ink nor grey, which would not tell it apart
const TINTS = [7, 2, 3, 4, 5, 6];

/**
 * nextTint
 *
 * Args:    used: the colours of the page's groups
 * Returns: the tint the fewest of them have, for one made without a colour
 */
export function nextTint(used: readonly number[]): number {
  const count = (tint: number): number => used.filter((color) => color === tint).length;

  return TINTS.reduce((best, tint) => (count(tint) < count(best) ? tint : best));
}

/**
 * drawnPair
 *
 * Args:    def: a relation
 * Returns: the pair whose rows its one line ends on: the last. Where a key is of several columns, the
 *          first ones are most often those every relation of the table shares (a tenant), the last its own
 */
export function drawnPair({ pairs }: Pick<RelationDef, 'pairs'>): ColumnPair {
  return pairs.at(-1) ?? [0, 0];
}

/**
 * holdsOnce
 *
 * Args:    table; columns: some of its columns, by their numbers
 * Returns: whether no two of its rows may hold the same values there: one of them is unique, or they
 *          have among them the whole primary key or all the columns of a unique index. One with a
 *          condition says nothing of the rows it does not hold, and does not count. A relation that
 *          leaves them comes from one row at most
 */
export function holdsOnce(
  table: Pick<TableDef, 'columns' | 'indexes'>,
  columns: readonly number[],
): boolean {
  const within = (ids: number[]): boolean =>
    ids.length > 0 && ids.every((id) => columns.includes(id));

  return (
    within(table.columns.filter(({ key }) => key).map(({ id }) => id)) ||
    table.columns.some(({ id, unique }) => unique && columns.includes(id)) ||
    table.indexes.some((index) => index.unique && index.condition === '' && within(index.columns))
  );
}

/**
 * linkingColumn
 *
 * Args:    to: the table a relation goes to; key: its column there; taken: the names the table it
 *          leaves has already
 * Returns: the column that points at it, its number still to give (0): named after one row of the
 *          table ("customers" gives "customer_id"), of the key's type, that of a counter being the
 *          number it counts
 */
export function linkingColumn(
  to: Pick<TableDef, 'name'>,
  key: Pick<ColumnDef, 'type' | 'size'>,
  taken: readonly string[],
): ColumnDef {
  const base = `${oneOf(to.name)}_id`;
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let name = base;

  for (let n = 2; used.has(name.toLowerCase()); n++) {
    name = `${base}_${String(n)}`;
  }

  return {
    ...plainColumn(name),
    type: /^\s*(big|small)?serial\s*$/i.test(key.type) ? plainType(key.type) : key.type,
    size: key.size,
  };
}

/** A column that says nothing but its name, its number still to give (0). */
export function plainColumn(name: string): ColumnDef {
  return {
    id: 0,
    name,
    type: '',
    size: '',
    key: false,
    empty: false,
    unique: false,
    increment: false,
    default: '',
    check: '',
    purpose: '',
    state: 'inPlace',
  };
}

// One row of a table named in the plural, by the usual English endings; a name that has none of them
// is kept. Cut so that "_id" and a number still fit on a name's line
function oneOf(table: string): string {
  const letters = Array.from(table).slice(0, MAX_LINE - 10);
  const name = letters.join('');
  const cut = (count: number, instead = ''): string => letters.slice(0, -count).join('') + instead;

  if (/(movies|cookies)$/i.test(name)) {
    return cut(1);
  }

  if (/(ss|us|is|series|news)$/i.test(name)) {
    return name;
  }

  if (letters.length > 4 && /ies$/i.test(name)) {
    return cut(3, 'y');
  }

  if (/(sses|shes|ches|xes|tuses)$/i.test(name)) {
    return cut(2);
  }

  return letters.length > 1 && /s$/i.test(name) ? cut(1) : name;
}
