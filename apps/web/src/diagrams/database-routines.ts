// A Database page's less common objects as data (docs/specs/database-routines.md): a sequence and
// a function (or procedure) are each one brick whose text is its definition, as a table's is; a
// table's triggers, partitioning, row security and policies are parts of the table's own
// definition, written after its columns and only when they are not empty, so a simple table's
// text never changes. This file reads and writes those definitions in their canonical form (keys
// in a fixed order, no spaces) and makes the pure edits on them, including the cascades a rename
// or a delete makes. The server reads the same forms (crates/applied-server/src/diagram_rules/
// routines.rs); the shared fixtures (packages/contracts/fixtures/database-definitions.json) hold
// the cases both test suites check.
import type { ColumnDef, TableDef } from './database-model.js';

/** The roles of a sequence's and a routine's bricks (8 and 9 are the views'). */
export const ROLE_SEQUENCE = 10;
export const ROLE_ROUTINE = 11;

/** When a trigger fires, on what, and how often. */
export type TriggerTiming = 'before' | 'after' | 'instead of';
export type TriggerEvent = 'insert' | 'update' | 'delete' | 'truncate';
export type TriggerLevel = 'row' | 'statement';

export const TIMINGS: readonly TriggerTiming[] = ['before', 'after', 'instead of'];
export const EVENTS: readonly TriggerEvent[] = ['insert', 'update', 'delete', 'truncate'];

/**
 * TriggerDef
 *
 * Usage:  a trigger of a table: its id (from the table's `next`, never reused), its name, its
 * timing, its events in the order of EVENTS, the columns of `UPDATE OF` (ids), its level, the
 * function it runs (by name), its condition (`WHEN`) and note (null for none).
 */
export interface TriggerDef {
  id: number;
  name: string;
  timing: TriggerTiming;
  events: TriggerEvent[];
  of: number[];
  level: TriggerLevel;
  function: string;
  when: string | null;
  note: string | null;
}

/** How a table is partitioned. */
export type PartitionMethod = 'range' | 'list' | 'hash';
export const METHODS: readonly PartitionMethod[] = ['range', 'list', 'hash'];

/**
 * PartitionPart
 *
 * Usage:  a partition: its name, whether it is the Default one, and its bounds by the method:
 * `[from, to]` for range, the values for list, `[modulus, remainder]` for hash, none for Default.
 */
export interface PartitionPart {
  name: string;
  default: boolean;
  bounds: string[];
}

/**
 * PartitionDef
 *
 * Usage:  a table's partitioning: its method, its key (the columns' ids, in order) or an
 * expression instead, and its partitions in order.
 */
export interface PartitionDef {
  method: PartitionMethod;
  key: number[];
  expression: string | null;
  parts: PartitionPart[];
}

/** A table's row security: enabled, forced (the owner too), or off (null). */
export type RowSecurity = 'enabled' | 'forced' | null;

/** The command a policy is for. */
export type PolicyCommand = 'all' | 'select' | 'insert' | 'update' | 'delete';
export const COMMANDS: readonly PolicyCommand[] = ['all', 'select', 'insert', 'update', 'delete'];

/**
 * PolicyDef
 *
 * Usage:  a row-level security policy of a table: its id (from the table's `next`), its name, its
 * command, whether it is restrictive (else permissive), its roles (none: public), its USING and
 * WITH CHECK expressions and its note (null for none).
 */
export interface PolicyDef {
  id: number;
  name: string;
  command: PolicyCommand;
  restrictive: boolean;
  roles: string[];
  using: string | null;
  check: string | null;
  note: string | null;
}

/** A table's parts this file adds to its definition, each absent when empty. */
export interface TableParts {
  triggers?: TriggerDef[];
  partition?: PartitionDef;
  rls?: 'enabled' | 'forced';
  policies?: PolicyDef[];
}

/**
 * SequenceOwner
 *
 * Usage:  the column a sequence belongs to, by its table's and its own name (renames follow).
 */
export interface SequenceOwner {
  table: string;
  column: string;
}

/**
 * SequenceDef
 *
 * Usage:  a sequence's definition, its brick's text: its name, its data type (null: bigint), its
 * start, increment, minimum, maximum and cache as strings of digits (a bigint is more than a
 * JavaScript number keeps; null: the database's default), whether it cycles, its owner and note.
 */
export interface SequenceDef {
  name: string;
  type: string | null;
  start: string | null;
  increment: string | null;
  min: string | null;
  max: string | null;
  cache: string | null;
  cycle: boolean;
  owner: SequenceOwner | null;
  note: string | null;
}

/** An argument's mode. */
export type ArgMode = 'in' | 'out' | 'inout' | 'variadic';
export const MODES: readonly ArgMode[] = ['in', 'out', 'inout', 'variadic'];

/** A function's argument: its name, type, mode and default (null for none). */
export interface RoutineArg {
  name: string;
  type: string;
  mode: ArgMode;
  default: string | null;
}

/** A function's volatility; null for the database's default (volatile). */
export type Volatility = 'volatile' | 'stable' | 'immutable' | null;

/**
 * RoutineDef
 *
 * Usage:  a function's or a procedure's definition, its brick's text: its kind, name, arguments,
 * return type (null for a procedure), language, volatility, whether it runs as its owner
 * (security definer), its body (text, never parsed; '' for none) and note.
 */
export interface RoutineDef {
  kind: 'function' | 'procedure';
  name: string;
  args: RoutineArg[];
  returns: string | null;
  language: string;
  volatility: Volatility;
  definer: boolean;
  body: string;
  note: string | null;
}

/** The languages the panel offers; any other text is accepted. */
export const LANGUAGES: readonly string[] = ['plpgsql', 'sql', 'plpython3u', 'c'];

function record(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith('{')) {
    return undefined;
  }

  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function int(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

function oneOf<T extends string>(value: unknown, list: readonly T[], fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

function strings(value: unknown): string[] {
  return list(value).filter((item): item is string => typeof item === 'string');
}

function ids(value: unknown): number[] {
  const seen: number[] = [];

  for (const item of list(value)) {
    const id = int(item);

    if (id > 0 && !seen.includes(id)) {
      seen.push(id);
    }
  }

  return seen;
}

// A digits' string: an integer written as a string or a number (a sign allowed), else null
function digits(value: unknown): string | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return String(value);
  }

  return typeof value === 'string' && /^[+-]?\d+$/.test(value.trim()) ? value.trim() : null;
}

/**
 * readTableParts
 *
 * Args:    value: a table's definition as a JSON object
 * Returns: its parts, each only when not empty (a trigger or a policy with no id, or an id seen
 *          before, left out), and the highest id they use, for the table's `next`
 */
export function readTableParts(value: Record<string, unknown>): {
  parts: TableParts;
  highest: number;
} {
  const parts: TableParts = {};
  const seen = new Set<number>();
  const triggers: TriggerDef[] = [];

  for (const item of list(value['triggers'])) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }

    const entry = item as Record<string, unknown>;
    const id = int(entry['id']);

    if (id === 0 || seen.has(id)) {
      continue;
    }

    seen.add(id);
    const events = strings(entry['events']);
    triggers.push({
      id,
      name: str(entry['name']),
      timing: oneOf(entry['timing'], TIMINGS, 'before'),
      events: EVENTS.filter((event) => events.includes(event)),
      of: ids(entry['of']),
      level: oneOf(entry['level'], ['row', 'statement'] as const, 'row'),
      function: str(entry['function']),
      when: strOrNull(entry['when']),
      note: strOrNull(entry['note']),
    });
  }

  if (triggers.length > 0) {
    parts.triggers = triggers;
  }

  const partition = value['partition'];

  if (typeof partition === 'object' && partition !== null && !Array.isArray(partition)) {
    const entry = partition as Record<string, unknown>;
    parts.partition = {
      method: oneOf(entry['method'], METHODS, 'range'),
      key: ids(entry['key']),
      expression: strOrNull(entry['expression']),
      parts: list(entry['parts']).flatMap((item) => {
        if (typeof item !== 'object' || item === null) {
          return [];
        }

        const part = item as Record<string, unknown>;
        const isDefault = part['default'] === true;
        return [{ name: str(part['name']), default: isDefault, bounds: strings(part['bounds']) }];
      }),
    };
  }

  if (value['rls'] === 'enabled' || value['rls'] === 'forced') {
    parts.rls = value['rls'];
  }

  const policies: PolicyDef[] = [];

  for (const item of list(value['policies'])) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }

    const entry = item as Record<string, unknown>;
    const id = int(entry['id']);

    if (id === 0 || seen.has(id)) {
      continue;
    }

    seen.add(id);
    policies.push({
      id,
      name: str(entry['name']),
      command: oneOf(entry['command'], COMMANDS, 'all'),
      restrictive: entry['restrictive'] === true,
      roles: strings(entry['roles']).filter((role) => role !== ''),
      using: strOrNull(entry['using']),
      check: strOrNull(entry['check']),
      note: strOrNull(entry['note']),
    });
  }

  if (policies.length > 0) {
    parts.policies = policies;
  }

  return { parts, highest: Math.max(0, ...seen) };
}

/**
 * writeTableParts
 *
 * Args:    table: a definition
 * Returns: its parts as the canonical text writes them after its columns: each key only when
 *          the part is not empty, in the order triggers, partition, rls, policies
 */
export function writeTableParts(table: TableParts): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  if (table.triggers !== undefined && table.triggers.length > 0) {
    out['triggers'] = table.triggers.map((trigger) => ({
      id: trigger.id,
      name: trigger.name,
      timing: trigger.timing,
      events: EVENTS.filter((event) => trigger.events.includes(event)),
      of: trigger.of,
      level: trigger.level,
      function: trigger.function,
      when: trigger.when,
      note: trigger.note,
    }));
  }

  if (table.partition !== undefined) {
    out['partition'] = {
      method: table.partition.method,
      key: table.partition.key,
      expression: table.partition.expression,
      parts: table.partition.parts.map((part) => ({
        name: part.name,
        default: part.default,
        bounds: part.default ? [] : part.bounds,
      })),
    };
  }

  if (table.rls !== undefined) {
    out['rls'] = table.rls;
  }

  if (table.policies !== undefined && table.policies.length > 0) {
    out['policies'] = table.policies.map((policy) => ({
      id: policy.id,
      name: policy.name,
      command: policy.command,
      restrictive: policy.restrictive,
      roles: policy.roles,
      using: policy.using,
      check: policy.check,
      note: policy.note,
    }));
  }

  return out;
}

/**
 * readSequence
 *
 * Args:    text: a sequence brick's text
 * Returns: its definition, or undefined when the text is not an object
 */
export function readSequence(text: string): SequenceDef | undefined {
  const value = record(text);

  if (value === undefined) {
    return undefined;
  }

  const owner = value['owner'];
  const ownerEntry =
    typeof owner === 'object' && owner !== null ? (owner as Record<string, unknown>) : undefined;

  return {
    name: str(value['name']),
    type: strOrNull(value['type']),
    start: digits(value['start']),
    increment: digits(value['increment']),
    min: digits(value['min']),
    max: digits(value['max']),
    cache: digits(value['cache']),
    cycle: value['cycle'] === true,
    owner:
      ownerEntry && str(ownerEntry['table']) !== '' && str(ownerEntry['column']) !== ''
        ? { table: str(ownerEntry['table']), column: str(ownerEntry['column']) }
        : null,
    note: strOrNull(value['note']),
  };
}

/**
 * writeSequence
 *
 * Args:    sequence: a definition
 * Returns: its canonical text
 */
export function writeSequence(sequence: SequenceDef): string {
  return JSON.stringify({
    v: 1,
    name: sequence.name,
    type: sequence.type,
    start: sequence.start,
    increment: sequence.increment,
    min: sequence.min,
    max: sequence.max,
    cache: sequence.cache,
    cycle: sequence.cycle,
    owner: sequence.owner === null ? null : { ...sequence.owner },
    note: sequence.note,
  });
}

/**
 * readRoutine
 *
 * Args:    text: a routine brick's text
 * Returns: its definition, or undefined when the text is not an object. A procedure has no
 *          return type; a missing language is `plpgsql`
 */
export function readRoutine(text: string): RoutineDef | undefined {
  const value = record(text);

  if (value === undefined) {
    return undefined;
  }

  const kind = value['kind'] === 'procedure' ? 'procedure' : 'function';
  const volatility = value['volatility'];

  return {
    kind,
    name: str(value['name']),
    args: list(value['args']).flatMap((item) => {
      if (typeof item !== 'object' || item === null) {
        return [];
      }

      const arg = item as Record<string, unknown>;
      return [
        {
          name: str(arg['name']),
          type: str(arg['type']),
          mode: oneOf(arg['mode'], MODES, 'in'),
          default: strOrNull(arg['default']),
        },
      ];
    }),
    returns: kind === 'procedure' ? null : strOrNull(value['returns']),
    language: str(value['language'], 'plpgsql'),
    volatility:
      volatility === 'volatile' || volatility === 'stable' || volatility === 'immutable'
        ? volatility
        : null,
    definer: value['definer'] === true,
    body: str(value['body']),
    note: strOrNull(value['note']),
  };
}

/**
 * writeRoutine
 *
 * Args:    routine: a definition
 * Returns: its canonical text
 */
export function writeRoutine(routine: RoutineDef): string {
  return JSON.stringify({
    v: 1,
    kind: routine.kind,
    name: routine.name,
    args: routine.args.map((arg) => ({
      name: arg.name,
      type: arg.type,
      mode: arg.mode,
      default: arg.default,
    })),
    returns: routine.kind === 'procedure' ? null : routine.returns,
    language: routine.language,
    volatility: routine.volatility,
    definer: routine.definer,
    body: routine.body,
    note: routine.note,
  });
}

/**
 * newSequenceDef
 *
 * Args:    name: its name
 * Returns: a sequence starting at 1 by 1, owned by no column
 */
export function newSequenceDef(name: string): SequenceDef {
  return {
    name,
    type: null,
    start: '1',
    increment: '1',
    min: null,
    max: null,
    cache: null,
    cycle: false,
    owner: null,
    note: null,
  };
}

/**
 * newRoutineDef
 *
 * Args:    name: its name; returns: its return type (`void` by default)
 * Returns: a function in plpgsql with no argument and an empty body
 */
export function newRoutineDef(name: string, returns = 'void'): RoutineDef {
  return {
    kind: 'function',
    name,
    args: [],
    returns,
    language: 'plpgsql',
    volatility: null,
    definer: false,
    body: '',
    note: null,
  };
}

/**
 * routineSignature
 *
 * Args:    routine: a definition
 * Returns: how PostgreSQL tells it from its overloads: its name, lower case, and its input
 *          arguments' types (`in`, `inout`, `variadic`), lower case, `touch(integer,text)`
 */
export function routineSignature(routine: RoutineDef): string {
  const types = routine.args
    .filter((arg) => arg.mode !== 'out')
    .map((arg) => arg.type.trim().toLowerCase());
  return `${routine.name.toLowerCase()}(${types.join(',')})`;
}

/**
 * nextvalOf
 *
 * Args:    text: a column's default
 * Returns: the sequence it calls when it is `nextval('<name>')` (with or without `::regclass`),
 *          else undefined
 */
export function nextvalOf(text: string | null): string | undefined {
  const match = /^nextval\(\s*'([^']+)'(?:::regclass)?\s*\)$/i.exec(text?.trim() ?? '');
  return match?.[1];
}

/**
 * nextvalCall
 *
 * Args:    sequence: a sequence's name
 * Returns: the default that calls it
 */
export function nextvalCall(sequence: string): string {
  return `nextval('${sequence}')`;
}

// The next id a table gives (a column's, a trigger's or a policy's)
function taken(table: TableDef): { table: TableDef; id: number } {
  return { table: { ...table, next: table.next + 1 }, id: table.next };
}

// A name `<stem><n>` none of the given names uses, n from 1
function freeIn(names: readonly string[], stem: string): string {
  for (let n = 1; ; n += 1) {
    const name = `${stem}${String(n)}`;

    if (!names.includes(name)) {
      return name;
    }
  }
}

/**
 * addTrigger
 *
 * Args:    table: a definition; fn: the function it runs ('' for none yet)
 * Returns: the table with a trigger `<table>_trigger_<n>` before update, for each row, and its id
 */
export function addTrigger(table: TableDef, fn = ''): { table: TableDef; id: number } {
  const made = taken(table);
  const triggers = table.triggers ?? [];
  const trigger: TriggerDef = {
    id: made.id,
    name: freeIn(
      triggers.map((item) => item.name),
      `${table.name}_trigger_`,
    ),
    timing: 'before',
    events: ['update'],
    of: [],
    level: 'row',
    function: fn,
    when: null,
    note: null,
  };
  return { table: { ...made.table, triggers: [...triggers, trigger] }, id: made.id };
}

/**
 * updateTrigger
 *
 * Args:    table: a definition; id: a trigger's; patch: the fields changed
 * Returns: the table with the trigger changed: `UPDATE OF` kept only with Update, truncate only
 *          at the statement level kept as asked (a rule marks it)
 */
export function updateTrigger(
  table: TableDef,
  id: number,
  patch: Partial<Omit<TriggerDef, 'id'>>,
): TableDef {
  return {
    ...table,
    triggers: (table.triggers ?? []).map((trigger) => {
      if (trigger.id !== id) {
        return trigger;
      }

      const next = { ...trigger, ...patch };

      if (!next.events.includes('update')) {
        next.of = [];
      }

      return next;
    }),
  };
}

/**
 * removeTrigger
 *
 * Args:    table: a definition; id: a trigger's
 * Returns: the table without it (the key absent once none is left)
 */
export function removeTrigger(table: TableDef, id: number): TableDef {
  return withList(
    table,
    'triggers',
    (table.triggers ?? []).filter((item) => item.id !== id),
  );
}

/**
 * addPolicy
 *
 * Args:    table: a definition
 * Returns: the table with a policy `<table>_policy_<n>` for all commands, and its id
 */
export function addPolicy(table: TableDef): { table: TableDef; id: number } {
  const made = taken(table);
  const policies = table.policies ?? [];
  const policy: PolicyDef = {
    id: made.id,
    name: freeIn(
      policies.map((item) => item.name),
      `${table.name}_policy_`,
    ),
    command: 'all',
    restrictive: false,
    roles: [],
    using: null,
    check: null,
    note: null,
  };
  return { table: { ...made.table, policies: [...policies, policy] }, id: made.id };
}

/**
 * updatePolicy
 *
 * Args:    table: a definition; id: a policy's; patch: the fields changed
 * Returns: the table with the policy changed
 */
export function updatePolicy(
  table: TableDef,
  id: number,
  patch: Partial<Omit<PolicyDef, 'id'>>,
): TableDef {
  return {
    ...table,
    policies: (table.policies ?? []).map((policy) =>
      policy.id === id ? { ...policy, ...patch } : policy,
    ),
  };
}

/**
 * removePolicy
 *
 * Args:    table: a definition; id: a policy's
 * Returns: the table without it
 */
export function removePolicy(table: TableDef, id: number): TableDef {
  return withList(
    table,
    'policies',
    (table.policies ?? []).filter((item) => item.id !== id),
  );
}

/**
 * setRowSecurity
 *
 * Args:    table: a definition; rls: its row security (null: off)
 * Returns: the table with it set
 */
export function setRowSecurity(table: TableDef, rls: RowSecurity): TableDef {
  const rest = { ...table };
  delete rest.rls;
  return rls === null ? rest : { ...rest, rls };
}

/**
 * setPartition
 *
 * Args:    table: a definition; partition: its partitioning, or null to remove it (its
 *          partitions with it)
 * Returns: the table with it set
 */
export function setPartition(table: TableDef, partition: PartitionDef | null): TableDef {
  const rest = { ...table };
  delete rest.partition;
  return partition === null ? rest : { ...rest, partition };
}

/**
 * newPartition
 *
 * Args:    table: a definition; method: how it is partitioned
 * Returns: a partitioning by that method on the table's first column that is not its `id` (or
 *          its first), with no partition yet
 */
export function newPartition(table: TableDef, method: PartitionMethod): PartitionDef {
  const column = table.columns.find((item) => !item.pk) ?? table.columns[0];
  return { method, key: column ? [column.id] : [], expression: null, parts: [] };
}

/**
 * nextPart
 *
 * Args:    table: a definition with a partitioning
 * Returns: the partition "+ Add partition" makes: named `<table>_p<n>`, its bounds following the
 *          last one's where they can (range: from the last's `to`; hash: the next remainder of
 *          the same modulus)
 */
export function nextPart(table: TableDef): PartitionPart {
  const partition = table.partition;
  const parts = partition?.parts ?? [];
  const name = freeIn(
    parts.map((part) => part.name),
    `${table.name}_p`,
  );
  const last = [...parts].reverse().find((part) => !part.default);

  switch (partition?.method) {
    case 'range':
      return { name, default: false, bounds: [last?.bounds[1] ?? '', ''] };
    case 'hash': {
      const modulus = last?.bounds[0] ?? String(Math.max(parts.length + 1, 2));
      const remainder = last ? String(Number(last.bounds[1] ?? '0') + 1) : '0';
      return { name, default: false, bounds: [modulus, remainder] };
    }
    case 'list':
    case undefined:
      return { name, default: false, bounds: [''] };
  }
}

/**
 * hashParts
 *
 * Args:    table: a definition; count: how many partitions
 * Returns: `count` partitions of modulus `count`, remainders 0 to count - 1, named `<table>_p<n>`
 */
export function hashParts(table: TableDef, count: number): PartitionPart[] {
  return Array.from({ length: count }, (_, n) => ({
    name: `${table.name}_p${String(n + 1)}`,
    default: false,
    bounds: [String(count), String(n)],
  }));
}

/**
 * prunedParts
 *
 * Args:    table: a definition; removed: the ids of columns taken out of it
 * Returns: the table with those columns taken out of the triggers' `UPDATE OF` and the
 *          partition's key too (an empty key is then a problem the rules show)
 */
export function prunedParts(table: TableDef, removed: ReadonlySet<number>): TableDef {
  let next = table;

  if (table.triggers?.some((trigger) => trigger.of.some((id) => removed.has(id))) === true) {
    next = {
      ...next,
      triggers: table.triggers.map((trigger) => ({
        ...trigger,
        of: trigger.of.filter((id) => !removed.has(id)),
      })),
    };
  }

  if (table.partition?.key.some((id) => removed.has(id)) === true) {
    next = {
      ...next,
      partition: {
        ...table.partition,
        key: table.partition.key.filter((id) => !removed.has(id)),
      },
    };
  }

  return next;
}

/**
 * renamedFunction
 *
 * Args:    table: a definition; from, to: a function's old and new name
 * Returns: the table with its triggers calling `from` calling `to`; the same object when none did
 */
export function renamedFunction(table: TableDef, from: string, to: string): TableDef {
  if (table.triggers?.some((trigger) => trigger.function === from) !== true) {
    return table;
  }

  return {
    ...table,
    triggers: table.triggers.map((trigger) =>
      trigger.function === from ? { ...trigger, function: to } : trigger,
    ),
  };
}

/**
 * renamedSequenceDefaults
 *
 * Args:    table: a definition; from, to: a sequence's old and new name
 * Returns: the table with its columns' defaults `nextval('<from>')` calling `to`; the same object
 *          when none did
 */
export function renamedSequenceDefaults(table: TableDef, from: string, to: string): TableDef {
  if (!table.columns.some((column) => nextvalOf(column.default) === from)) {
    return table;
  }

  return {
    ...table,
    columns: table.columns.map((column): ColumnDef =>
      nextvalOf(column.default) === from ? { ...column, default: nextvalCall(to) } : column,
    ),
  };
}

/**
 * renamedOwner
 *
 * Args:    sequence: a definition; before, after: a table's definition before and after an edit
 * Returns: the sequence with its owner following the table's rename and its column's (known by
 *          id), the same object when it does not change; an owner whose column was removed keeps
 *          its name (a rule then marks it)
 */
export function renamedOwner(
  sequence: SequenceDef,
  before: TableDef,
  after: TableDef,
): SequenceDef {
  const owner = sequence.owner;

  if (owner?.table !== before.name) {
    return sequence;
  }

  const was = before.columns.find((column) => column.name === owner.column);
  const now = was === undefined ? undefined : after.columns.find((column) => column.id === was.id);
  const next = { table: after.name, column: now?.name ?? owner.column };

  return next.table === owner.table && next.column === owner.column
    ? sequence
    : { ...sequence, owner: next };
}

/**
 * ownsColumn
 *
 * Args:    sequence: a definition; table: a table's name; columns: the names of columns removed
 *          (undefined: the whole table)
 * Returns: whether the sequence is owned by one of them, so it goes with them
 */
export function ownsColumn(
  sequence: SequenceDef,
  table: string,
  columns?: readonly string[],
): boolean {
  return (
    sequence.owner?.table === table &&
    (columns === undefined || columns.includes(sequence.owner.column))
  );
}

/**
 * FooterBadge
 *
 * Usage:  a badge of a table's footer: what it is about, its icon (the icon library's name) and
 * its label, as the block draws it and the panel opens it.
 */
export interface FooterBadge {
  kind: 'triggers' | 'partition' | 'security';
  icon: string;
  label: string;
}

/**
 * footerBadges
 *
 * Args:    table: a definition
 * Returns: the badges of its footer, in order: its triggers' count, its partitioning (method,
 *          key, count), its row security (the policies' count); none for a table without parts,
 *          which then has no footer
 */
export function footerBadges(table: TableDef): FooterBadge[] {
  const badges: FooterBadge[] = [];
  const triggers = table.triggers?.length ?? 0;

  if (triggers > 0) {
    badges.push({ kind: 'triggers', icon: 'zap', label: String(triggers) });
  }

  if (table.partition !== undefined) {
    const partition = table.partition;
    const key =
      partition.expression !== null
        ? 'expr'
        : partition.key
            .map((id) => table.columns.find((column) => column.id === id)?.name ?? '?')
            .join(', ');
    badges.push({
      kind: 'partition',
      icon: 'layers',
      label: `${partition.method.toUpperCase()}${key === '' ? '' : ` ${key}`} · ${String(partition.parts.length)}`,
    });
  }

  if (table.rls !== undefined || (table.policies?.length ?? 0) > 0) {
    badges.push({
      kind: 'security',
      icon:
        table.rls === 'forced' ? 'shield-check' : table.rls === undefined ? 'shield-off' : 'shield',
      label: String(table.policies?.length ?? 0),
    });
  }

  return badges;
}

// A table with a list part set, the key dropped when the list is empty
function withList<K extends 'triggers' | 'policies'>(
  table: TableDef,
  key: K,
  items: NonNullable<TableDef[K]>,
): TableDef {
  const next = { ...table };

  if (items.length > 0) {
    return { ...next, [key]: items };
  }

  if (key === 'triggers') {
    delete next.triggers;
  } else {
    delete next.policies;
  }

  return next;
}
