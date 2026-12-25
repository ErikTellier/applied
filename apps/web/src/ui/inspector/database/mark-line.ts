// Which line of a database page's panels a mark is about, when it has no place of its own on the board
// (docs/specs/database-behaviour.md, item 18): a role or a function of the page, a trigger of its table or of its
// view, a rule on its rows. The panels and the search both go there.
import { functionAt, type PageDef, type TableDef, type ViewDef } from '@applied/contracts/database';
import type { PageMark } from '../../../api/database.js';
import { sameName } from '../../../database/table-edits.js';
import type { Line } from './open-line.js';

/**
 * lineOfMark
 *
 * Args:    mark; page: what the page holds that is no block; defOf: a table or a view by its brick's key
 * Returns: the line, undefined for a mark that is on the board
 */
export function lineOfMark(
  { name = '', brick }: PageMark,
  page: PageDef,
  defOf: (key: string) => TableDef | ViewDef | undefined,
): Line | undefined {
  if (name === '') {
    return undefined;
  }

  if (brick !== undefined) {
    const def = defOf(`#${String(brick)}`);
    const trigger = def?.triggers.find((one) => sameName(one.name, name));
    const policy =
      def?.kind === 'table' ? def.policies.find((one) => sameName(one.name, name)) : undefined;
    return trigger
      ? { kind: 'trigger', id: trigger.id }
      : policy && { kind: 'policy', id: policy.id };
  }

  const role = page.roles.find((one) => sameName(one.name, name));
  const called = page.functions[functionAt(name, page.functions)];
  return role ? { kind: 'role', id: role.id } : called && { kind: 'function', id: called.id };
}
