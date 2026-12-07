// Applies the SQL migrations of apps/api/migrations at startup (and before a seed). A PostgreSQL
// advisory lock makes sure only one process migrates at a time, and public.schema_migrations
// records which ones are applied, with the checksum of each: an applied file edited, missing, or
// a new one older than the last applied, stops the startup. Ported from traitement.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import type { DataSource, QueryRunner } from 'typeorm';
import { z } from 'zod';

// The migrations folder of the API: the same path from src/database (tests) and dist/database
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../migrations/', import.meta.url));

// The required name: a 14-digit timestamp (YYYYMMDDHHMMSS), an underscore, a lowercase
// snake_case name and the .sql extension
const FILE_NAME = /^(\d{14})_([a-z0-9_]+)\.sql$/;

// Identifies the advisory lock taken while migrating; nothing else uses this number
const LOCK_KEY = '7310452891';

// How long to wait for another process to finish migrating, and between two attempts
const LOCK_WAIT_MS = 30_000;
const LOCK_RETRY_MS = 500;

// How long a migration may wait for a lock on a table before failing
const TABLE_LOCK_TIMEOUT = '5s';

// The answers of the queries of the run, checked rather than trusted
const lockRows = z.array(z.object({ locked: z.boolean() })).length(1);

const appliedRows = z.array(
  z.object({ version: z.coerce.number(), name: z.string(), checksum: z.string() }),
);

const logger = new Logger('Migrations');

/**
 * MigrationEntry
 *
 * Usage:  one entry of the migrations folder as it is read, before any check.
 * Fields:
 *   - name:        the entry's name, e.g. "20261207120000_create_square.sql"
 *   - isDirectory: whether it is a folder (refused)
 *   - content:     the file's text; "" for a folder
 */
export interface MigrationEntry {
  name: string;
  isDirectory: boolean;
  content: string;
}

/**
 * Migration
 *
 * Usage:  one SQL file of the migrations folder, checked and ready to apply.
 * Fields:
 *   - version:  the timestamp of the file name, e.g. 20261207120000
 *   - name:     the name after it, e.g. "create_square"
 *   - file:     the file name, for the messages
 *   - sql:      the file's text
 *   - checksum: SHA-256 of the text, to tell an applied file edited since
 */
export interface Migration {
  version: number;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

/**
 * AppliedMigration
 *
 * Usage:  one row of public.schema_migrations: a migration already applied.
 * Fields: version, name, checksum: as they were when it was applied
 */
export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
}

/**
 * migrate
 *
 * Args:
 *   - dataSource: the open connection pool
 *   - folder:     the migrations folder; apps/api/migrations by default
 *
 * Returns: once the database is up to date; throws an error listing every problem found, or
 * the failure of a migration naming its file
 * Purpose: brings the schema up to date. Every file is read and checked before the database is
 * touched, so a bad file never leaves it half migrated
 */
export async function migrate(dataSource: DataSource, folder = MIGRATIONS_FOLDER): Promise<void> {
  const migrations = loadMigrations(await readFolder(folder));
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await waitForLock(runner);

  try {
    await createTable(runner);
    const applied = await loadApplied(runner);
    throwIfAny('migrations out of sync with the database', checkIntegrity(migrations, applied));
    const pending = migrations.filter((migration) => !applied.has(migration.version));

    for (const migration of pending) {
      await applyMigration(runner, migration);
    }

    logger.log(`migrations: up to date, ${String(pending.length)} applied now`);
  } finally {
    await releaseLock(runner);
  }
}

/**
 * loadMigrations
 *
 * Args:    entries: the entries of the migrations folder
 * Returns: every migration, sorted by version; throws an error naming each invalid entry
 * (a name that does not match, a sub-folder, two files with one version)
 */
export function loadMigrations(entries: MigrationEntry[]): Migration[] {
  const migrations: Migration[] = [];
  const problems: string[] = [];

  for (const entry of entries) {
    const read = readEntry(entry);

    if (typeof read === 'string') {
      problems.push(read);
    } else {
      migrations.push(read);
    }
  }

  migrations.sort((a, b) => a.version - b.version);
  migrations.forEach((current, i) => {
    const previous = migrations[i - 1];

    if (previous?.version === current.version) {
      problems.push(
        `${previous.file} and ${current.file}: same version ${String(current.version)}`,
      );
    }
  });
  throwIfAny('invalid migrations', problems);

  return migrations;
}

/**
 * checkIntegrity
 *
 * Args:
 *   - migrations: the migration files, sorted by version
 *   - applied:    the applied migrations, by version
 *
 * Returns: one problem per mismatch between the files and the database, none if they agree
 * Purpose: refuses to migrate when history was rewritten: an applied file edited or deleted,
 * or a new file slipped in before an applied one
 */
export function checkIntegrity(
  migrations: Migration[],
  applied: Map<number, AppliedMigration>,
): string[] {
  const problems: string[] = [];
  const lastApplied = Math.max(0, ...applied.keys());

  for (const migration of migrations) {
    const done = applied.get(migration.version);

    if (done && done.checksum !== migration.checksum) {
      problems.push(`${migration.file}: edited after being applied, add a new migration instead`);
    } else if (!done && migration.version < lastApplied) {
      problems.push(
        `${migration.file}: older than the last applied version ${String(lastApplied)}, rename it`,
      );
    }
  }

  const files = new Set(migrations.map((migration) => migration.version));

  for (const done of applied.values()) {
    if (!files.has(done.version)) {
      problems.push(`${String(done.version)}_${done.name}.sql: applied but the file is missing`);
    }
  }

  return problems;
}

/**
 * readFolder
 *
 * Args:    folder: the migrations folder
 * Returns: its entries with their text, dotfiles left out
 */
async function readFolder(folder: string): Promise<MigrationEntry[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const visible = entries.filter((entry) => !entry.name.startsWith('.'));

  return Promise.all(
    visible.map(async (entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      content: entry.isDirectory() ? '' : await readFile(join(folder, entry.name), 'utf8'),
    })),
  );
}

/**
 * readEntry
 *
 * Args:    entry: one entry of the migrations folder
 * Returns: the migration, or the problem with the entry, naming it
 */
function readEntry(entry: MigrationEntry): Migration | string {
  if (entry.isDirectory) {
    return `${entry.name}: sub-folders are not allowed`;
  }

  const match = FILE_NAME.exec(entry.name);

  if (!match?.[1] || !match[2]) {
    return `${entry.name}: name must look like 20261207120000_snake_case_name.sql`;
  }

  return {
    version: Number(match[1]),
    name: match[2],
    file: entry.name,
    sql: entry.content,
    checksum: createHash('sha256').update(entry.content).digest('hex'),
  };
}

/**
 * waitForLock
 *
 * Args:    runner: the connection that will hold the lock for the whole run
 * Returns: once the lock is taken; throws when another process keeps it longer than
 * LOCK_WAIT_MS
 * Purpose: retries pg_try_advisory_lock instead of blocking forever. Advisory locks belong to a
 * session: the whole run uses this one connection
 */
async function waitForLock(runner: QueryRunner): Promise<void> {
  const deadline = Date.now() + LOCK_WAIT_MS;

  for (let attempt = 0; ; attempt++) {
    const rows = lockRows.parse(
      await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]),
    );

    if (rows[0]?.locked) {
      return;
    }

    if (attempt === 0) {
      logger.log('migrations: another process is migrating, waiting');
    }

    if (Date.now() >= deadline) {
      await runner.release();
      throw new Error(
        `migrations: another process is still migrating after ${String(LOCK_WAIT_MS)} ms`,
      );
    }

    await sleep(LOCK_RETRY_MS);
  }
}

/**
 * releaseLock
 *
 * Args:    runner: the connection holding the lock
 * Returns: once the connection is given back to the pool
 * Purpose: frees the lock whatever happened; should the unlock fail, the error is logged and
 * the lock lives until that session ends
 */
async function releaseLock(runner: QueryRunner): Promise<void> {
  try {
    await runner.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  } catch (error) {
    logger.error(
      'migrations: releasing the lock failed',
      error instanceof Error ? error.stack : error,
    );
  } finally {
    await runner.release();
  }
}

/**
 * createTable
 *
 * Args:    runner: the connection holding the lock
 * Returns: once public.schema_migrations exists
 */
async function createTable(runner: QueryRunner): Promise<void> {
  await runner.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version    bigint      PRIMARY KEY,
      name       text        NOT NULL,
      checksum   text        NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
}

/**
 * loadApplied
 *
 * Args:    runner: the connection holding the lock
 * Returns: the applied migrations, by version
 */
async function loadApplied(runner: QueryRunner): Promise<Map<number, AppliedMigration>> {
  const rows = appliedRows.parse(
    await runner.query('SELECT version, name, checksum FROM public.schema_migrations'),
  );

  return new Map(rows.map((row) => [row.version, row]));
}

/**
 * applyMigration
 *
 * Args:
 *   - runner:    the connection holding the lock
 *   - migration: the migration to apply
 *
 * Returns: once applied and recorded; throws an error naming the file
 * Purpose: runs the SQL and records it in one transaction, so a migration is either fully
 * applied or not at all
 */
async function applyMigration(runner: QueryRunner, migration: Migration): Promise<void> {
  await runner.startTransaction();

  try {
    await runner.query(`SET LOCAL lock_timeout = '${TABLE_LOCK_TIMEOUT}'`);
    await runner.query(migration.sql);
    await runner.query(
      'INSERT INTO public.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
      [migration.version, migration.name, migration.checksum],
    );
    await runner.commitTransaction();
  } catch (error) {
    await runner.rollbackTransaction();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`migration ${migration.file}: ${reason}`, { cause: error });
  }

  logger.log(`migrations: applied ${migration.file}`);
}

/**
 * throwIfAny
 *
 * Args:
 *   - title:    what went wrong, as a whole
 *   - problems: one line per problem
 *
 * Returns: nothing when there is no problem; throws one error listing them all otherwise
 */
function throwIfAny(title: string, problems: string[]): void {
  if (problems.length > 0) {
    throw new Error([title, ...problems.map((problem) => `  - ${problem}`)].join('\n'));
  }
}
