// The design checks' side of a Database page's Problems tab (docs/specs/database-design-checks.md):
// the page's checks as its settings keep them, the checks' names, a problem's quick fix made as one
// edit through DatabaseEditing, and a rule ignored on the object a problem is owned by (kept in its
// definition, so it is undone, copied and read by agents with it). The panel draws; this edits.
import type { PageProblem, ProblemFix, ProblemOwner } from '../../api/notebook.js';
import {
  updateColumn,
  withRuleIgnored,
  type DatabaseEditing,
  type RelationAction,
} from '../../diagrams/database-model.js';

/**
 * canIgnore
 *
 * Args:    problem: a page's
 * Returns: whether it can be ignored on its object: a warning or a hint with a rule and an owner
 *          (an error breaks the diagram, item 22)
 */
export function canIgnore(problem: PageProblem): boolean {
  return (
    problem.severity !== 'error' &&
    problem.rule !== undefined &&
    problem.owner !== undefined &&
    problem.owner !== null
  );
}

// The key of an owner's table, enum or relation
function keyOfOwner(editing: DatabaseEditing, owner: ProblemOwner): string | undefined {
  return 'arrow' in owner
    ? editing.keyOfId?.(owner.arrow, true)
    : editing.keyOfId?.(owner.brick, false);
}

/**
 * ownerName
 *
 * Args:    editing: the page's; owner: a problem's
 * Returns: the object as the menu names it: a table, an enum, `table.column`, or a relation
 *          `table.column → table.column`; undefined when the page has it no more
 */
export function ownerName(editing: DatabaseEditing, owner: ProblemOwner): string | undefined {
  const key = keyOfOwner(editing, owner);

  if (key === undefined) {
    return undefined;
  }

  if ('arrow' in owner) {
    const relation = editing.relation(key);
    const ends = editing.relationEnds(key);

    if (relation === undefined || ends === undefined) {
      return undefined;
    }

    const end = (table: string, id: number): string => {
      const def = editing.table(table);
      const column = def?.columns.find((item) => item.id === id);
      return `${def?.name ?? '?'}.${column?.name ?? '?'}`;
    };

    return `${end(ends.from, relation.from)} → ${end(ends.to, relation.to)}`;
  }

  const table = editing.table(key);

  if (table === undefined) {
    return editing.enumeration(key)?.name;
  }

  if (owner.column === undefined) {
    return table.name;
  }

  const column = table.columns.find((item) => item.id === owner.column);
  return column === undefined ? undefined : `${table.name}.${column.name}`;
}

/**
 * setIgnored
 *
 * Args:    editing: the page's; owner: a problem's; rule: its rule; ignored: ignore it, or stop
 * Purpose: the rule added to, or taken from, the owner's definition: one change, one undo step
 */
export function setIgnored(
  editing: DatabaseEditing,
  owner: ProblemOwner,
  rule: string,
  ignored: boolean,
): void {
  const key = keyOfOwner(editing, owner);

  if (key === undefined) {
    return;
  }

  // An object's definition with its list set, the key left out when it holds none
  const withList = <T extends { ignore?: string[] }>(def: T, list: string[] | undefined): T => {
    const next: T = { ...def };
    delete next.ignore;
    return list === undefined ? next : { ...next, ignore: list };
  };

  if ('arrow' in owner) {
    const relation = editing.relation(key);

    if (relation) {
      editing.setRelation(key, withList(relation, withRuleIgnored(relation.ignore, rule, ignored)));
    }

    return;
  }

  const table = editing.table(key);

  if (table === undefined) {
    const enumeration = editing.enumeration(key);

    if (enumeration) {
      editing.setEnum(
        key,
        withList(enumeration, withRuleIgnored(enumeration.ignore, rule, ignored)),
      );
    }

    return;
  }

  if (owner.column === undefined) {
    editing.setTable(key, withList(table, withRuleIgnored(table.ignore, rule, ignored)));
    return;
  }

  editing.setTable(key, {
    ...table,
    columns: table.columns.map((column) =>
      column.id === owner.column
        ? withList(column, withRuleIgnored(column.ignore, rule, ignored))
        : column,
    ),
  });
}

/**
 * applyFix
 *
 * Args:    editing: the page's; fix: a problem's quick fix
 * Returns: whether it was made: one edit, one undo step, as the side panel would make it; false
 *          when what it names is no more
 */
export function applyFix(editing: DatabaseEditing, fix: ProblemFix): boolean {
  if (fix.kind === 'set_relation' || fix.kind === 'delete_relation') {
    const key = editing.keyOfId?.(fix.arrow, true);
    const relation = key === undefined ? undefined : editing.relation(key);

    if (key === undefined || relation === undefined) {
      return false;
    }

    if (fix.kind === 'delete_relation') {
      editing.deleteRelation?.(key);
      return editing.deleteRelation !== undefined;
    }

    const action = (value: string | undefined, was: RelationAction): RelationAction =>
      value === undefined ? was : (value as RelationAction);
    editing.setRelation(
      key,
      {
        ...relation,
        onDelete: action(fix.patch.onDelete, relation.onDelete),
        onUpdate: action(fix.patch.onUpdate, relation.onUpdate),
      },
      fix.patch.cardinality,
    );
    return true;
  }

  const key = editing.keyOfId?.(fix.brick, false);

  if (key === undefined) {
    return false;
  }

  if (fix.kind === 'rename' && fix.column === undefined) {
    const table = editing.table(key);
    const enumeration = table ? undefined : editing.enumeration(key);

    if (table) {
      editing.setTable(key, { ...table, name: fix.to });
    } else if (enumeration) {
      editing.setEnum(key, { ...enumeration, name: fix.to });
    }

    return table !== undefined || enumeration !== undefined;
  }

  const table = editing.table(key);
  const column = fix.column;

  if (table === undefined || column === undefined) {
    return false;
  }

  const patch =
    fix.kind === 'rename'
      ? { name: fix.to }
      : {
          ...(fix.patch.type === undefined ? {} : { type: fix.patch.type }),
          ...(fix.patch.unique === undefined ? {} : { unique: fix.patch.unique }),
          ...(fix.patch.notNull === undefined ? {} : { notNull: fix.patch.notNull }),
        };
  editing.setTable(key, updateColumn(table, column, patch));
  return true;
}
