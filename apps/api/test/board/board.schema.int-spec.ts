// The tables of loading by tiles (docs/specs/board-tiles.md, Database), on PostgreSQL: a square's
// cell follows its origin, a cell's squares are read through the index in id order, the board
// holds one row at most, its versions never repeat, and the preview atlas is one row at most.
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { connect, testSettings } from '../database/test-database.harness.js';

const cellRows = z.array(z.object({ x: z.number(), cell_x: z.number(), cell_y: z.number() }));
const versionRows = z.array(z.object({ version: z.coerce.number() }));
const planRows = z.array(z.object({ 'QUERY PLAN': z.string() }));

// A board row, its version left to the sequence
const BOARD_ROW = `INSERT INTO public.board (count, min_x, min_y, max_x, max_y)
  VALUES (1, 0, 0, 40, 40) RETURNING version`;

let dataSource: DataSource;

beforeAll(async () => {
  dataSource = await connect(testSettings());
});

beforeEach(async () => {
  await dataSource.query(
    'TRUNCATE public.square, public.board, public.board_preview, public.board_chunk',
  );
});

afterAll(async () => {
  await dataSource.destroy();
});

describe('square cells', () => {
  it('puts a square in the cell of its origin, 2 048 units a side', async () => {
    await dataSource.query(
      `INSERT INTO public.square (x, y, size, color)
       SELECT x, 5000, 10, 0 FROM unnest($1::real[]) AS x`,
      [[0, 2047.5, 2048, 4096.25, -0.5, -2048, -2048.5]],
    );

    const rows = cellRows.parse(
      await dataSource.query('SELECT x, cell_x, cell_y FROM public.square ORDER BY id'),
    );

    expect(rows.map((row) => [row.x, row.cell_x])).toEqual([
      [0, 0],
      [2047.5, 0],
      [2048, 1],
      [4096.25, 2],
      [-0.5, -1],
      [-2048, -1],
      [-2048.5, -2],
    ]);
    expect(rows.every((row) => row.cell_y === 2)).toBe(true);
  });

  it("reads a cell's squares through the cell index, in id order", async () => {
    await dataSource.query(
      `INSERT INTO public.square (x, y, size, color)
       SELECT (i % 100) * 500, (i / 100) * 500, 10, 0 FROM generate_series(0, 9999) AS i`,
    );
    await dataSource.query('ANALYZE public.square');

    const plan = planRows.parse(
      await dataSource.query(
        'EXPLAIN SELECT id FROM public.square WHERE cell_y = 3 AND cell_x = 4 ORDER BY id',
      ),
    );

    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).toContain('square_cell_idx');
    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).not.toContain('Sort');
  });
});

describe('board', () => {
  it('holds one row at most', async () => {
    await dataSource.query(BOARD_ROW);

    await expect(dataSource.query(BOARD_ROW)).rejects.toThrow(/board_pkey/);
  });

  it('never gives a version twice, even once emptied', async () => {
    const [first] = versionRows.parse(await dataSource.query(BOARD_ROW));
    await dataSource.query('TRUNCATE public.board');
    const [second] = versionRows.parse(await dataSource.query(BOARD_ROW));

    expect(second?.version).toBeGreaterThan(first?.version ?? Infinity);
  });

  it('refuses an empty board, written as no row instead', async () => {
    await expect(
      dataSource.query(
        `INSERT INTO public.board (count, min_x, min_y, max_x, max_y)
         VALUES (0, 0, 0, 0, 0)`,
      ),
    ).rejects.toThrow(/board_count_check/);
  });
});

describe('board_preview', () => {
  it('holds one atlas at most, of one tile at least', async () => {
    const preview = `INSERT INTO public.board_preview (cx, cy, columns, rows, png)
      VALUES (0, 0, 2, 2, '\\x89504e47')`;

    await dataSource.query(preview);

    await expect(dataSource.query(preview)).rejects.toThrow(/board_preview_pkey/);
    await expect(
      dataSource.query(
        `INSERT INTO public.board_preview (id, cx, cy, columns, rows, png)
         VALUES (false, 0, 0, 2, 2, '\\x00')`,
      ),
    ).rejects.toThrow(/board_preview_id_check/);
    await dataSource.query('TRUNCATE public.board_preview');
    await expect(
      dataSource.query(
        `INSERT INTO public.board_preview (cx, cy, columns, rows, png) VALUES (0, 0, 0, 1, '\\x00')`,
      ),
    ).rejects.toThrow(/board_preview_columns_check/);
  });
});
