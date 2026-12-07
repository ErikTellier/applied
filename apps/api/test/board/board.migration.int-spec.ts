// The bricks replacing the squares (criterion 6 of docs/specs/brick.md), on PostgreSQL: a database
// holding a board of squares, migrated, reads as empty (no square, no brick, no board, nothing
// baked) until the next seed, and its next version is a new one.
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { migrate } from '../../src/database/database.migrate.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const MIGRATIONS = fileURLToPath(new URL('../../migrations/', import.meta.url));

// The migration under test: the ones before it make the board of squares
const BRICK_MIGRATION = '20261207200000_create_brick.sql';

const countRows = z.array(z.object({ count: z.number() }));
const versionRows = z.array(z.object({ version: z.coerce.number() })).length(1);
const tableRows = z.array(z.object({ table: z.string().nullable() })).length(1);

const settings = { ...testSettings(), database: `${testSettings().database}_brick_migration` };
const quoted = `"${settings.database.replaceAll('"', '""')}"`;

let admin: DataSource;
let dataSource: DataSource;
let before: string;

async function countOf(table: string): Promise<number> {
  return (
    countRows.parse(await dataSource.query(`SELECT count(*)::integer AS count FROM ${table}`))[0]
      ?.count ?? -1
  );
}

// A board row, its version given by the sequence
async function writeBoard(): Promise<number> {
  const [row] = versionRows.parse(
    await dataSource.query(
      `INSERT INTO public.board (count, min_x, min_y, max_x, max_y)
       VALUES (2, 0, 0, 40, 40) RETURNING version`,
    ),
  );

  return row?.version ?? 0;
}

beforeAll(async () => {
  admin = await connect(testSettings());
  await admin.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${quoted}`);
  dataSource = await connect(settings);

  // The migrations before the bricks', alone in a folder
  before = await mkdtemp(join(tmpdir(), 'applied-migrations-'));

  for (const name of await readdir(MIGRATIONS)) {
    if (name < BRICK_MIGRATION) {
      await copyFile(join(MIGRATIONS, name), join(before, name));
    }
  }
});

afterAll(async () => {
  await dataSource.destroy();
  await admin.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
  await admin.destroy();
  await rm(before, { recursive: true, force: true });
});

describe('the migration to bricks', () => {
  it('leaves a board of squares empty until the next seed, its next version a new one', async () => {
    await migrate(dataSource, before);
    await dataSource.query(
      'INSERT INTO public.square (x, y, size, color) VALUES (0, 0, 10, 0), (20, 20, 20, 255)',
    );
    await dataSource.query(
      `INSERT INTO public.board_chunk (cx, cy, count, bytes) VALUES (0, 0, 2, '\\x00')`,
    );
    await dataSource.query(
      `INSERT INTO public.board_preview (cx, cy, columns, rows, png) VALUES (0, 0, 2, 2, '\\x00')`,
    );
    const squares = await writeBoard();

    await migrate(dataSource);

    const [square] = tableRows.parse(
      await dataSource.query(`SELECT to_regclass('public.square')::text AS table`),
    );
    expect(square?.table).toBeNull();
    expect(await countOf('public.brick')).toBe(0);
    expect(await countOf('public.board')).toBe(0);
    expect(await countOf('public.board_chunk')).toBe(0);
    expect(await countOf('public.board_preview')).toBe(0);
    expect(await writeBoard()).toBeGreaterThan(squares);
  });
});
