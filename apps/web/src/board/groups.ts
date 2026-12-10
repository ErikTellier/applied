// Groups (docs/specs/groups.md): the rules a click, a double click, Ctrl+G and Ctrl+Shift+G
// follow, apart from the page so they can be tested alone. A member (a brick, a stroke or an
// arrow) carries its groups' ids from the outermost to the innermost; the selection may be
// inside some of them (its scope, the path of the group entered by double clicks). At a scope, a
// member stands for its unit: the group just below the scope holding it, or itself when it is in
// none there.
import { MAX_GROUP_DEPTH } from '@applied/contracts/brick';

/**
 * within
 *
 * Args:    groups: a member's, from the outermost; scope: the groups the selection is inside
 * Returns: whether the member lies inside the scope (the scope is the start of its groups)
 */
export function within(groups: readonly number[], scope: readonly number[]): boolean {
  if (groups.length < scope.length) {
    return false;
  }

  for (let i = 0; i < scope.length; i++) {
    if (groups[i] !== scope[i]) {
      return false;
    }
  }

  return true;
}

/**
 * unitOf
 *
 * Args:    groups: a member's, from the outermost; scope: the groups the selection is inside,
 *          the start of the member's (see within)
 * Returns: the group a click on the member selects at that scope, undefined for the member alone
 */
export function unitOf(groups: readonly number[], scope: readonly number[]): number | undefined {
  return groups[scope.length];
}

/**
 * unitsOf
 *
 * Args:    paths: the selected members' groups; scope: the groups the selection is inside
 * Returns: how many objects the selection holds at that scope: each group below the scope
 *          counted once, each member in none there counted alone
 */
export function unitsOf(paths: readonly (readonly number[])[], scope: readonly number[]): number {
  const groups = new Set<number>();
  let alone = 0;

  for (const path of paths) {
    const unit = unitOf(path, scope);

    if (unit === undefined) {
      alone += 1;
    } else {
      groups.add(unit);
    }
  }

  return groups.size + alone;
}

/**
 * soleGroup
 *
 * Args:    paths: the selected members' groups; scope: the groups the selection is inside
 * Returns: the group below the scope that holds every member selected, if one does (the
 *          selection is that group, for Ctrl+Shift+G and the inspector)
 */
export function soleGroup(
  paths: readonly (readonly number[])[],
  scope: readonly number[],
): number | undefined {
  let group: number | undefined;

  for (const path of paths) {
    const unit = unitOf(path, scope);

    if (unit === undefined || (group !== undefined && unit !== group)) {
      return undefined;
    }

    group = unit;
  }

  return group;
}

/**
 * grouped
 *
 * Args:
 *   - paths: the selected members' groups
 *   - scope: the groups the selection is inside (the start of every path)
 *   - id:    the new group's id
 *
 * Returns: each member's groups once the new group holds them all, put just below the scope (the
 * groups they were in there now inside it); undefined when that is refused: fewer than two
 * objects at that scope, or a member past MAX_GROUP_DEPTH groups
 */
export function grouped(
  paths: readonly (readonly number[])[],
  scope: readonly number[],
  id: number,
): number[][] | undefined {
  if (unitsOf(paths, scope) < 2 || paths.some((path) => path.length >= MAX_GROUP_DEPTH)) {
    return undefined;
  }

  const at = scope.length;

  return paths.map((path) => [...path.slice(0, at), id, ...path.slice(at)]);
}

/**
 * ungrouped
 *
 * Args:    paths: the selected members' groups; scope: the groups the selection is inside
 * Returns: each member's groups with the groups just below the scope undone (a member in none
 *          there kept as it is); undefined when none of them is in a group there
 */
export function ungrouped(
  paths: readonly (readonly number[])[],
  scope: readonly number[],
): number[][] | undefined {
  const at = scope.length;

  if (!paths.some((path) => path.length > at)) {
    return undefined;
  }

  return paths.map((path) =>
    path.length > at ? [...path.slice(0, at), ...path.slice(at + 1)] : [...path],
  );
}

/**
 * remapped
 *
 * Args:    paths: members' groups, as copied; fresh: a new id for an old one, asked for each id
 *          in turn the first time it is met
 * Returns: the same groups with new ids, the same old id given the same new one throughout: a
 *          paste makes new groups, the copied ones left as they are (docs/specs/groups.md,
 *          History and clipboard)
 */
export function remapped(paths: readonly (readonly number[])[], fresh: () => number): number[][] {
  const ids = new Map<number, number>();

  return paths.map((path) =>
    path.map((old) => {
      let id = ids.get(old);

      if (id === undefined) {
        id = fresh();
        ids.set(old, id);
      }

      return id;
    }),
  );
}
