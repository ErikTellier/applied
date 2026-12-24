// The edits of what a database does and of who may touch it (docs/specs/database-behaviour.md), as functions
// over the definitions, beside those of a table's columns (table-edits.ts): its triggers, the rules on its rows,
// the rights, a view; and what the page holds that is no block, its roles, its functions,
// the rights on its schemas, its extensions. Each gives a new definition and changes none, and gives the same one
// back for what cannot be: a name taken, one too many. What names a thing called otherwise follows it in the draft
// (draft.ts). A trigger, a rule, a right, a role and a function have a number, given once and never again.
import {
  COLUMN_ACTIONS,
  FUNCTION_ACTIONS,
  fullName,
  functionAt,
  functionName,
  MAX_EXTENSIONS,
  MAX_FUNCTIONS,
  MAX_POLICIES,
  MAX_READS,
  MAX_RIGHTS,
  MAX_ROLES,
  MAX_SCHEMAS,
  MAX_TRIGGERS,
  plainColumn,
  POLICY_ACTIONS,
  SCHEMA_ACTIONS,
  TABLE_ACTIONS,
  TRIGGER_EVENTS,
  type ColumnAction,
  type ColumnDef,
  type FunctionDef,
  type PageDef,
  type PolicyAction,
  type PolicyDef,
  type RightDef,
  type RoleDef,
  type SchemaAction,
  type SchemaDef,
  type TableDef,
  type TriggerDef,
  type ViewDef,
} from '@applied/contracts/database';
import {
  freeName,
  rightsWithout,
  sameName,
  saysSomething,
  triggersWithout,
} from './table-edits.js';

/** What is made, and its number; undefined for one too many. */
export type Added<D, Of extends string> = (Record<Of, D> & { id: number }) | undefined;

// The names of a list, without spaces around, each once, the empty ones left out, `most` of them at most
function namesOnce(names: readonly string[], most: number): string[] {
  const kept: string[] = [];

  for (const name of names.map((one) => one.trim())) {
    if (name !== '' && !kept.some((one) => sameName(one, name))) {
      kept.push(name);
    }
  }

  return kept.slice(0, most);
}

// Those of a list that are said, in the one order there is
const inOrder = <A extends string>(all: readonly A[], said: readonly A[]): A[] =>
  all.filter((one) => said.includes(one));

// ---- Its triggers

/** What has triggers. */
export type Triggered = TableDef | ViewDef;

/**
 * addTrigger, changeTrigger, deleteTrigger
 *
 * Args:    table: a table, or a view, whose triggers act instead of the change unless it is said; given, fields: what is known of the trigger, or changes of it; id: its number
 * Returns: the table with it, and its number; the same table for a name another trigger has, for no event, or
 *          for a trigger that is not there. Set off by no update, it has no columns
 */
export function addTrigger<D extends Triggered>(
  table: D,
  given: Partial<Omit<TriggerDef, 'id'>> = {},
): Added<D, 'table'> {
  if (table.triggers.length >= MAX_TRIGGERS) {
    return undefined;
  }

  const id = table.next;
  const made: TriggerDef = {
    after: false,
    instead: table.kind === 'view' && given.after !== true,
    events: ['insert'],
    statement: false,
    columns: [],
    condition: '',
    function: '',
    purpose: '',
    state: 'inPlace',
    ...given,
    name: freeName(
      given.name ?? 'trigger',
      table.triggers.map(({ name }) => name),
    ),
    id,
  };

  return {
    table: { ...table, next: id + 1, triggers: [...table.triggers, settledTrigger(table, made)] },
    id,
  };
}

export function changeTrigger<D extends Triggered>(
  table: D,
  id: number,
  fields: Partial<Omit<TriggerDef, 'id'>>,
): D {
  const changed = changedIn(table.triggers, id, fields, (one) => settledTrigger(table, one));
  return changed && !changed.some(({ events }) => events.length === 0)
    ? { ...table, triggers: changed }
    : table;
}

export const deleteTrigger = <D extends Triggered>(table: D, id: number): D => ({
  ...table,
  triggers: table.triggers.filter((one) => one.id !== id),
});

const settledTrigger = (table: Triggered, one: TriggerDef): TriggerDef => ({
  ...one,
  events: inOrder(TRIGGER_EVENTS, one.events),
  columns: one.events.includes('update')
    ? one.columns.filter((id) => table.columns.some((column) => column.id === id))
    : [],
});

// One of a list changed; undefined when it is not there, or for a name that is empty or another's
function changedIn<T extends { id: number; name: string }>(
  list: readonly T[],
  id: number,
  fields: Partial<Omit<T, 'id'>>,
  settled: (one: T) => T = (one) => one,
  taken = (one: T, now: T): boolean => sameName(one.name, now.name),
): T[] | undefined {
  const was = list.find((one) => one.id === id);

  if (!was) {
    return undefined;
  }

  const now = settled({ ...was, ...fields });

  return now.name.trim() === '' || list.some((one) => one !== was && taken(one, now))
    ? undefined
    : list.map((one) => (one === was ? now : one));
}

// ---- The rules on its rows

/**
 * setFilter
 *
 * Args:    table; filtered: whether its rows are filtered by role; forced: whether they are for its owner too
 * Returns: the table so; its rules stay, whatever the filter
 */
export const setFilter = (table: TableDef, filtered: boolean, forced = false): TableDef => ({
  ...table,
  filtered,
  forced: filtered && forced,
});

/**
 * addPolicy, changePolicy, deletePolicy
 *
 * Args:    table; given, fields: what is known of the rule, or changes of it; id: its number
 * Returns: the table with it, and its number; the same table for a name another rule has, or for one that is
 *          not there. All four actions are said by none
 */
export function addPolicy(
  table: TableDef,
  given: Partial<Omit<PolicyDef, 'id'>> = {},
): Added<TableDef, 'table'> {
  if (table.policies.length >= MAX_POLICIES) {
    return undefined;
  }

  const id = table.next;
  const made: PolicyDef = {
    roles: [],
    actions: [],
    restrictive: false,
    using: '',
    check: '',
    purpose: '',
    state: 'inPlace',
    ...given,
    name: freeName(
      given.name ?? 'rule',
      table.policies.map(({ name }) => name),
    ),
    id,
  };

  return {
    table: { ...table, next: id + 1, policies: [...table.policies, settledPolicy(made)] },
    id,
  };
}

export function changePolicy(
  table: TableDef,
  id: number,
  fields: Partial<Omit<PolicyDef, 'id'>>,
): TableDef {
  const policies = changedIn(table.policies, id, fields, settledPolicy);
  return policies ? { ...table, policies } : table;
}

export const deletePolicy = (table: TableDef, id: number): TableDef => ({
  ...table,
  policies: table.policies.filter((one) => one.id !== id),
});

function settledPolicy(one: PolicyDef): PolicyDef {
  const actions = inOrder(POLICY_ACTIONS, one.actions);

  return {
    ...one,
    roles: namesOnce(one.roles, MAX_ROLES),
    actions: actions.length === POLICY_ACTIONS.length ? [] : actions,
  };
}

// ---- The rights

/** What a role has of an action from now on: all of it; on some columns only, none of them for no more of it; taken
 * back on the whole, or no longer; or nothing said. The two in the middle are held apart, as a database does:
 * what is taken back on the whole may be given on some columns. */
export type Grant = 'given' | 'taken' | 'untaken' | 'none' | { columns: readonly number[] };

/** The rights of something and the number its next one takes. */
interface Righted {
  rights: RightDef<string>[];
  next: number;
}

/** The actions there are of it: a table's, a function's or a schema's. */
type ActionOf<H extends Righted> = H['rights'][number]['given'][number];

/**
 * grant
 *
 * Args:    held: a table, a view, or the rights of a function or a schema with the page's `next`; role: its
 *          name; action; to: what it has of it from now on
 * Returns: the same with it; a role that says nothing more has no line left, whatever was its purpose
 */
export function grant<H extends Righted>(held: H, role: string, action: ActionOf<H>, to: Grant): H {
  const name = role.trim();
  const was = held.rights.find((one) => sameName(one.role, name));

  if (name === '' || (!was && (to === 'none' || held.rights.length >= MAX_RIGHTS))) {
    return held;
  }

  const from: RightDef<string> = was ?? {
    id: held.next,
    role: name,
    given: [],
    partly: [],
    taken: [],
    purpose: '',
  };
  const without = (list: readonly string[]): string[] => list.filter((one) => one !== action);
  const partly =
    to === 'taken' || to === 'untaken'
      ? from.partly
      : from.partly.filter((one) => one.action !== action);

  if (typeof to === 'object' && to.columns.length > 0 && isColumnAction(action)) {
    partly.push({ action, columns: [...new Set(to.columns)] });
  }

  const now: RightDef<string> = {
    ...from,
    given:
      to === 'given'
        ? [...without(from.given), action].sort(byAction)
        : to === 'untaken'
          ? from.given
          : without(from.given),
    partly: [...partly].sort((a, b) => byAction(a.action, b.action)),
    taken:
      to === 'taken'
        ? [...without(from.taken), action].sort(byAction)
        : typeof to === 'object'
          ? from.taken
          : without(from.taken),
  };

  return {
    ...held,
    next: was ? held.next : held.next + 1,
    rights: (was
      ? held.rights.map((one) => (one === was ? now : one))
      : [...held.rights, now]
    ).filter(saysSomething),
  };
}

// The one order of the actions, a table's, a schema's and a function's never being together
const ORDER: readonly string[] = [...TABLE_ACTIONS, ...SCHEMA_ACTIONS, ...FUNCTION_ACTIONS];
const byAction = (a: string, b: string): number => ORDER.indexOf(a) - ORDER.indexOf(b);

const isColumnAction = (action: string): action is ColumnAction =>
  (COLUMN_ACTIONS as readonly string[]).includes(action);

/** What a role's rights are for, said; the same when it has none. */
export const explainRight = <H extends { rights: RightDef<string>[] }>(
  held: H,
  role: string,
  purpose: string,
): H => ({
  ...held,
  rights: held.rights.map((one) => (sameName(one.role, role) ? { ...one, purpose } : one)),
});

/** A role's line taken away. */
export const deleteRight = <H extends { rights: RightDef<string>[] }>(
  held: H,
  role: string,
): H => ({ ...held, rights: held.rights.filter((one) => !sameName(one.role, role)) });

/**
 * recalledRights
 *
 * Args:    rights: of anything; was, now: a role's name before and after
 * Returns: the same with it called otherwise, one line with that the new name had already; the very list given
 *          when none is the role's
 */
export function recalledRights<A extends string>(
  rights: RightDef<A>[],
  was: string,
  now: string,
): RightDef<A>[] {
  const own = rights.find(({ role }) => sameName(role, was));

  if (!own) {
    return rights;
  }

  const other = rights.find((one) => one !== own && sameName(one.role, now));
  const told = (action: string): boolean =>
    own.given.some((one) => one === action) ||
    own.taken.some((one) => one === action) ||
    own.partly.some((one) => one.action === action);
  const merged: RightDef<A> = {
    ...own,
    role: now,
    given: [...own.given, ...(other?.given.filter((one) => !told(one)) ?? [])].sort(byAction),
    partly: [...own.partly, ...(other?.partly.filter(({ action }) => !told(action)) ?? [])].sort(
      (a, b) => byAction(a.action, b.action),
    ),
    taken: [...own.taken, ...(other?.taken.filter((one) => !told(one)) ?? [])].sort(byAction),
  };

  return rights.filter((one) => one !== other).map((one) => (one === own ? merged : one));
}

// ---- A view

/**
 * newView
 *
 * Args:    name; taken: the names it may not have: the tables' and the views', named in one place (a draft's
 *          tableNames); reads: the tables it reads, by their names
 * Returns: a view of them, without a condition nor columns of its own
 */
export const newView = (
  name: string,
  taken: Iterable<string> = [],
  reads: readonly string[] = [],
): ViewDef => ({
  kind: 'view',
  schema: '',
  name: freeName(name, taken),
  purpose: '',
  state: 'inPlace',
  next: 1,
  reads: namesOnce(reads, MAX_READS),
  condition: '',
  caller: false,
  columns: [],
  triggers: [],
  rights: [],
});

/** What a view reads, by the names, each once. */
export const setReads = (view: ViewDef, reads: readonly string[]): ViewDef => ({
  ...view,
  reads: namesOnce(reads, MAX_READS),
});

/**
 * addViewColumn, changeViewColumn, deleteViewColumn
 *
 * Args:    view; given, fields: what is known of the column, or changes of it: a view's says its name, its type,
 *          its size, whether it may be empty, its purpose and its state; column: its number
 * Returns: the view with it; the same one for a name another has
 */
type ViewColumn = Pick<ColumnDef, 'name' | 'type' | 'size' | 'empty' | 'purpose' | 'state'>;

export function addViewColumn(view: ViewDef, given: Partial<ViewColumn> = {}): ViewDef {
  const name = freeName(
    given.name ?? 'column',
    view.columns.map((column) => column.name),
  );

  return {
    ...view,
    next: view.next + 1,
    columns: [...view.columns, { ...plainColumn(name), ...given, name, id: view.next }],
  };
}

export function changeViewColumn(
  view: ViewDef,
  column: number,
  fields: Partial<ViewColumn>,
): ViewDef {
  const columns = changedIn(view.columns, column, fields);
  return columns ? { ...view, columns } : view;
}

export const deleteViewColumn = (view: ViewDef, column: number): ViewDef => ({
  ...view,
  columns: view.columns.filter(({ id }) => id !== column),
  triggers: triggersWithout(view.triggers, column),
  rights: rightsWithout(view.rights, column),
});

// ---- What the page holds that is no block

/**
 * addRole, changeRole, deleteRole
 *
 * Args:    page; given, fields: what is known of the role, or changes of it; id: its number
 * Returns: the page with it, and its number; the same page for a name another role has. Deleted, the rights and
 *          the rules keep its name, which leads nowhere then: a mark says it
 */
export function addRole(
  page: PageDef,
  given: Partial<Omit<RoleDef, 'id'>> = {},
): Added<PageDef, 'page'> {
  if (page.roles.length >= MAX_ROLES) {
    return undefined;
  }

  const id = page.next;
  const name = freeName(
    given.name ?? 'role',
    page.roles.map((role) => role.name),
  );
  const made: RoleDef = { purpose: '', state: 'inPlace', ...given, name, id };

  return { page: { ...page, next: id + 1, roles: [...page.roles, made] }, id };
}

export function changeRole(
  page: PageDef,
  id: number,
  fields: Partial<Omit<RoleDef, 'id'>>,
): PageDef {
  const roles = changedIn(page.roles, id, fields);
  return roles ? { ...page, roles } : page;
}

export const deleteRole = (page: PageDef, id: number): PageDef => ({
  ...page,
  roles: page.roles.filter((one) => one.id !== id),
});

/**
 * addFunction, changeFunction, deleteFunction
 *
 * Args:    page; given, fields: what is known of the function, or changes of it; id: its number
 * Returns: the page with it, and its number; the same page for a function called as another that takes the same:
 *          two of one name are told apart by what they take
 */
export function addFunction(
  page: PageDef,
  given: Partial<Omit<FunctionDef, 'id'>> = {},
): Added<PageDef, 'page'> {
  if (page.functions.length >= MAX_FUNCTIONS) {
    return undefined;
  }

  const id = page.next;
  const made: FunctionDef = {
    schema: '',
    takes: '',
    gives: '',
    definer: false,
    purpose: '',
    state: 'inPlace',
    rights: [],
    ...given,
    name: given.name ?? 'function',
    id,
  };
  const alike = page.functions.filter(
    ({ schema, takes }) => sameName(schema, made.schema) && sameName(takes, made.takes),
  );
  made.name = freeName(
    made.name,
    alike.map(({ name }) => name),
  );

  return { page: { ...page, next: id + 1, functions: [...page.functions, made] }, id };
}

export function changeFunction(
  page: PageDef,
  id: number,
  fields: Partial<Omit<FunctionDef, 'id'>>,
): PageDef {
  const functions = changedIn(
    page.functions,
    id,
    fields,
    (one) => one,
    (one, now) => sameName(functionName(one), functionName(now)),
  );

  return functions ? { ...page, functions } : page;
}

export const deleteFunction = (page: PageDef, id: number): PageDef => ({
  ...page,
  functions: page.functions.filter((one) => one.id !== id),
});

/** The rights of something, whatever it is, with the number its next one takes; and an edit of them. */
type Held = Righted;
export type RightsEdit = (held: Held) => Held;

/**
 * editRights, editFunctionRights, editSchemaRights
 *
 * Args:    of: a table or a view; or page, with a function's number or a schema's name; edit: grant(),
 *          explainRight() or deleteRight() of its rights
 * Returns: the same with them so, the very one given when the edit changes nothing. A schema is there as long as
 *          something is said of it
 */
export function editRights<D extends TableDef | ViewDef>(of: D, edit: RightsEdit): D {
  const held: Held = { rights: of.rights, next: of.next };
  const now = edit(held);
  // Its own actions alone are asked of it: the edits are written once for every kind of right
  return now === held ? of : { ...of, rights: now.rights as RightDef[], next: now.next };
}

export function editFunctionRights(page: PageDef, id: number, edit: RightsEdit): PageDef {
  const one = page.functions.find((made) => made.id === id);

  if (!one) {
    return page;
  }

  const held: Held = { rights: one.rights, next: page.next };
  const now = edit(held);
  const rights = now.rights as FunctionDef['rights'];

  return now === held
    ? page
    : {
        ...page,
        next: now.next,
        functions: page.functions.map((made) => (made === one ? { ...one, rights } : made)),
      };
}

export function editSchemaRights(page: PageDef, schema: string, edit: RightsEdit): PageDef {
  const name = schema.trim();
  const one = page.schemas.find((held) => sameName(held.name, name));

  if (name === '' || (!one && page.schemas.length >= MAX_SCHEMAS)) {
    return page;
  }

  const held: Held = { rights: one?.rights ?? [], next: page.next };
  const edited = edit(held);

  if (edited === held) {
    return page;
  }

  const now = { name: one?.name ?? name, rights: edited.rights as SchemaDef['rights'] };
  const schemas = one
    ? page.schemas.map((was) => (was === one ? now : was))
    : [...page.schemas, now];

  return {
    ...page,
    next: edited.next,
    schemas: schemas.filter((left) => left.rights.length > 0),
  };
}

/** What a role may do with a function, which is to call it: grant() of it. */
export const grantFunction = (page: PageDef, id: number, role: string, to: Grant): PageDef =>
  editFunctionRights(page, id, (held) => grant(held, role, 'execute', to));

/** What a role may do in a schema: grant() of it. */
export const grantSchema = (
  page: PageDef,
  schema: string,
  role: string,
  action: SchemaAction,
  to: Grant,
): PageDef => editSchemaRights(page, schema, (held) => grant(held, role, action, to));

/**
 * toggled
 *
 * Args:    all: the actions there are, in their order; on: those that are on; action: the one pressed
 * Returns: those that are on from now on
 */
export const toggled = <A extends string>(all: readonly A[], on: readonly A[], action: A): A[] =>
  all.filter((one) => (one === action ? !on.includes(one) : on.includes(one)));

/**
 * policyActions
 *
 * Args:    policy: a rule on the rows; action: the one pressed
 * Returns: the actions it is for from now on, as they are kept. None is said for all four, so the last one is
 *          not taken away: the rule would be for all of them
 */
export function policyActions({ actions }: PolicyDef, action: PolicyAction): PolicyAction[] {
  const on = actions.length === 0 ? POLICY_ACTIONS : actions;
  const next = toggled(POLICY_ACTIONS, on, action);
  return next.length === 0 ? actions : next;
}

/**
 * wordFor
 *
 * Args:    functions: the page's; one: one of them
 * Returns: the shortest word a trigger names it by: its name, with its schema where another has the name, with what it takes
 *          where that is not enough
 */
export function wordFor(functions: readonly FunctionDef[], one: FunctionDef): string {
  const at = functions.indexOf(one);
  const words = [one.name, fullName(one), functionName(one)];
  return words.find((word) => functionAt(word, functions) === at) ?? functionName(one);
}

/** The page's extensions, by their names, each once. */
export const setExtensions = (page: PageDef, extensions: readonly string[]): PageDef => ({
  ...page,
  extensions: namesOnce(extensions, MAX_EXTENSIONS),
});
