// The checks of the migrations, before the database is touched: the files of the folder, and
// their agreement with what the database says is applied.
import {
  checkIntegrity,
  loadMigrations,
  type AppliedMigration,
  type MigrationEntry,
} from '../../src/database/database.migrate.js';

function file(name: string, content = 'SELECT 1;'): MigrationEntry {
  return { name, isDirectory: false, content };
}

function applied(...migrations: AppliedMigration[]): Map<number, AppliedMigration> {
  return new Map(migrations.map((migration) => [migration.version, migration]));
}

describe('loadMigrations', () => {
  it('reads the files sorted by version, with their name and checksum', () => {
    const migrations = loadMigrations([
      file('20261208000000_second.sql'),
      file('20261207000000_first.sql'),
    ]);

    expect(migrations.map((migration) => migration.name)).toEqual(['first', 'second']);
    expect(migrations[0]?.version).toBe(20261207000000);
    expect(migrations[0]?.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses every bad entry at once: a name, a folder, a version twice', () => {
    const load = (): unknown =>
      loadMigrations([
        file('create.sql'),
        { name: 'nested', isDirectory: true, content: '' },
        file('20261207000000_a.sql'),
        file('20261207000000_b.sql'),
      ]);

    expect(load).toThrow(/create\.sql: name must look like/);
    expect(load).toThrow(/nested: sub-folders are not allowed/);
    expect(load).toThrow(/same version 20261207000000/);
  });
});

describe('checkIntegrity', () => {
  const [first, second] = loadMigrations([
    file('20261207000000_first.sql'),
    file('20261208000000_second.sql'),
  ]);

  if (!first || !second) {
    throw new Error('two migrations expected');
  }

  it('agrees when what is applied matches the files', () => {
    expect(checkIntegrity([first, second], applied(first))).toEqual([]);
  });

  it('refuses an applied file edited since', () => {
    const problems = checkIntegrity([first], applied({ ...first, checksum: 'other' }));

    expect(problems).toEqual([expect.stringContaining('edited after being applied')]);
  });

  it('refuses a new file older than the last applied', () => {
    const problems = checkIntegrity([first, second], applied(second));

    expect(problems).toEqual([expect.stringContaining('older than the last applied')]);
  });

  it('refuses an applied migration whose file is gone', () => {
    const problems = checkIntegrity([second], applied(first, second));

    expect(problems).toEqual([expect.stringContaining('applied but the file is missing')]);
  });
});
