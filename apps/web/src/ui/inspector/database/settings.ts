// What the panels of a database page's objects show only once it says something, or once it is asked for
// (docs/specs/one-simple-app.md, item 6): the schema, the indexes, the rules, who may touch it... Each is found
// by "Add a setting" (settings.tsx), by its name or by a word one would use for it.
import type { ColumnDef, Definition } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { Setting } from '../settings.js';

/** What is selected: an object's definition, or one of a table's columns. */
export type DatabaseAbout = Definition | (ColumnDef & { kind: 'column' });

/**
 * aboutOf
 *
 * Args:    desk
 * Returns: what is selected on it, as the table reads it: a column, else its object; undefined for several or none
 */
export function aboutOf(
  desk: Pick<DatabaseDesk, 'get' | 'block' | 'keyOf'>,
): DatabaseAbout | undefined {
  const { model, target, column: at } = desk.get();

  if (!target) {
    return undefined;
  }

  if (target.kind === 'relation') {
    return model.relations.get(target.key)?.def;
  }

  if (target.kind === 'group') {
    return model.groups.get(desk.keyOf(target.key))?.def;
  }

  const def = desk.block(target.key)?.def;
  const column = def?.kind === 'table' ? def.columns.find(({ id }) => id === at) : undefined;
  return column ? { ...column, kind: 'column' } : def;
}

type Kind = DatabaseAbout['kind'];
type Of<K extends Kind> = Extract<DatabaseAbout, { kind: K }>;

const isOf = <K extends Kind>(of: DatabaseAbout, kinds: readonly K[]): of is Of<K> =>
  (kinds as readonly Kind[]).includes(of.kind);

// A setting of some kinds of object: its part, its name, the words that find it, its control, when it says something
const setting = <K extends Kind>(
  kinds: readonly K[],
  part: string,
  name: string,
  words: string,
  control: string,
  used: (of: Of<K>) => boolean,
): Setting<DatabaseAbout> => ({
  name,
  words,
  part,
  control,
  applies: (of) => isOf(of, kinds),
  used: (of) => isOf(of, kinds) && used(of),
});

/** The settings of a database page's objects. */
export const DATABASE_SETTINGS: readonly Setting<DatabaseAbout>[] = [
  setting(
    ['table', 'view', 'enum', 'type'],
    'schema',
    'Schema',
    'namespace public owner',
    'Schema',
    (of) => of.schema !== '',
  ),
  setting(
    ['table', 'view', 'enum', 'type', 'relation', 'group', 'column'],
    'state',
    'State',
    'planned remove delete later migration status',
    'In place',
    (of) => of.state !== 'inPlace',
  ),
  setting(
    ['table'],
    'level',
    'How much is shown',
    'columns keys names detail level collapse hide',
    'Every column',
    (of) => of.level !== null,
  ),
  setting(
    ['table'],
    'indexes',
    'Index',
    'indexes fast search unique constraint',
    'Add an index',
    (of) => of.indexes.length > 0,
  ),
  setting(
    ['table'],
    'rules',
    'Rule',
    'rules check constraint condition validation',
    'Add a rule',
    (of) => of.rules.length > 0,
  ),
  setting(
    ['table', 'view'],
    'triggers',
    'Trigger',
    'triggers event function insert update delete automatic',
    'Add a trigger',
    (of) => of.triggers.length > 0,
  ),
  setting(
    ['table', 'view'],
    'access',
    'Who may touch it',
    'access rights grant role permission security select',
    'Add a role',
    (of) => of.rights.length > 0,
  ),
  setting(
    ['table'],
    'rows',
    'Rows each role sees',
    'row level security rls policy policies filter tenant',
    'Filtered by role',
    (of) => of.filtered || of.forced || of.policies.length > 0,
  ),
  setting(
    ['view'],
    'condition',
    'Only when',
    'condition where filter rows',
    'Only when',
    (of) => of.condition !== '',
  ),
  setting(
    ['view'],
    'caller',
    'Rights of who asks',
    'security invoker owner caller role',
    'Rights of who asks',
    (of) => of.caller,
  ),
  setting(
    ['type'],
    'check',
    'Rule',
    'check constraint condition validation',
    'Rule',
    (of) => of.check !== '',
  ),
  setting(
    ['column'],
    'default',
    'Default',
    'value initial start now',
    'Default',
    (of) => of.default !== '',
  ),
  setting(
    ['column'],
    'check',
    'Check',
    'rule constraint condition validation',
    'Check',
    (of) => of.check !== '',
  ),
  setting(
    ['relation'],
    'name',
    'Name of the foreign key',
    'constraint fk',
    'Name',
    (of) => of.name !== '',
  ),
  setting(
    ['relation'],
    'enforced',
    'Enforced',
    'foreign key guarantee constraint logical',
    'Enforced',
    (of) => of.unenforced,
  ),
];
