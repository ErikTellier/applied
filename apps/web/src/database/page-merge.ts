// What a page holds that is no block, its roles and its functions first (docs/specs/database-behaviour.md),
// is one text of the page: two who change it at once, the person and an agent, would each write over the other.
// Here one's changes are put on top of what the other made of it, thing by thing and field by field, as the bricks
// of a board are. It is also how an undo gives back what a step changed and nothing else. Pure.
import {
  functionName,
  type FunctionDef,
  type PageDef,
  type RightDef,
  type RoleDef,
  type SchemaDef,
} from '@applied/contracts/database';
import { sameName } from './table-edits.js';

const same = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * mergedPage
 *
 * Args:    from, to: the page before a change and after it; onto: the page as it is by now, which others may have
 *          changed since `from`
 * Returns: `onto` with that change: what it added, took away and changed, field by field. What was taken away
 *          since stays so; what it made of a number given since to something else takes another; a role or a
 *          function made on both sides under one name is one
 */
export function mergedPage(from: PageDef, to: PageDef, onto: PageDef): PageDef {
  if (from === onto) {
    return to;
  }

  const known = numbersOf(from);
  const taken = numbersOf(onto);
  let next = Math.max(to.next, onto.next);
  // The number of something of `to`: its own, unless it is new and another took it meanwhile
  const number = (id: number): number => {
    if (known.has(id) || !taken.has(id)) {
      return id;
    }

    next += 1;
    return next - 1;
  };
  const numbered = <A extends string>(rights: RightDef<A>[]): RightDef<A>[] =>
    rights.map((right) => ({ ...right, id: number(right.id) }));
  const roles = mergedList<RoleDef>(from.roles, to.roles, onto.roles, {
    isOne: (a, b) => a.id === b.id,
    alike: (a, b) => sameName(a.name, b.name),
    fresh: (role) => ({ ...role, id: number(role.id) }),
  });
  const functions = mergedList<FunctionDef>(from.functions, to.functions, onto.functions, {
    isOne: (a, b) => a.id === b.id,
    alike: (a, b) => sameName(functionName(a), functionName(b)),
    fresh: (one) => ({ ...one, id: number(one.id), rights: numbered(one.rights) }),
  });
  const schemas = mergedList<SchemaDef>(from.schemas, to.schemas, onto.schemas, {
    isOne: (a, b) => a.name === b.name,
    alike: (a, b) => a.name === b.name,
    fresh: (one) => ({ ...one, rights: numbered(one.rights) }),
  });
  const extensions = [
    ...onto.extensions.filter(
      (name) => !from.extensions.includes(name) || to.extensions.includes(name),
    ),
    ...to.extensions.filter(
      (name) =>
        !from.extensions.includes(name) && !onto.extensions.some((one) => sameName(one, name)),
    ),
  ];

  return {
    next,
    roles,
    functions,
    schemas: schemas.filter(({ rights }) => rights.length > 0),
    extensions,
  };
}

// Every number a page gave, to its roles, its functions and the rights on them
function numbersOf({ roles, functions, schemas }: PageDef): Set<number> {
  const rights = [...functions, ...schemas].flatMap((one) => one.rights as RightDef<string>[]);
  return new Set([...roles, ...functions, ...rights].map(({ id }) => id));
}

function mergedList<T extends object>(
  from: readonly T[],
  to: readonly T[],
  onto: readonly T[],
  by: {
    isOne: (a: T, b: T) => boolean;
    alike: (a: T, b: T) => boolean;
    fresh: (one: T) => T;
  },
): T[] {
  const find = (list: readonly T[], one: T): T | undefined =>
    list.find((other) => by.isOne(one, other));
  const merged: T[] = [];

  for (const one of onto) {
    const was = find(from, one);
    const now = find(to, one);

    if (was && !now) {
      continue;
    }

    merged.push(was && now ? withChanges(one, was, now, by.fresh) : one);
  }

  to.forEach((one, at) => {
    if (find(from, one) || merged.some((other) => by.alike(other, one))) {
      return;
    }

    // After the one it follows, so that an undo gives it back in its place
    const before = to.slice(0, at).findLast((other) => find(merged, other));
    const place =
      before === undefined ? 0 : merged.findIndex((other) => by.isOne(before, other)) + 1;
    merged.splice(at === 0 || before !== undefined ? place : merged.length, 0, by.fresh(one));
  });

  return merged;
}

// The fields changed from `was` to `now`, set on what it is by now
function withChanges<T extends object>(one: T, was: T, now: T, fresh: (one: T) => T): T {
  const fields = (Object.keys(now) as (keyof T)[]).filter((field) => !same(was[field], now[field]));

  if (fields.length === 0) {
    return one;
  }

  const numbered = fresh(now);
  return {
    ...one,
    ...Object.fromEntries(fields.map((field) => [field, numbered[field]])),
  };
}
