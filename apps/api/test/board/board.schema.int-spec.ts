// The board's tables (docs/specs/board-tiles.md and docs/specs/brick.md, Database), on PostgreSQL:
// a brick's cell follows its top-left corner, a cell's bricks are read through the index in id
// order, a brick keeps within its limits, the board holds one row at most, its versions never
// repeat, and the preview atlas is one row at most.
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
    'TRUNCATE public.brick, public.board, public.board_preview, public.board_chunk',
  );
});

afterAll(async () => {
  await dataSource.destroy();
});

describe('brick cells', () => {
  it('puts a brick in the cell of its top-left corner, 2 048 units a side', async () => {
    await dataSource.query(
      `INSERT INTO public.brick (x, y, width, height, fill, border, dashed, text, text_size)
       SELECT x, 5000, 40, 40, 0, 1, false, '', 1 FROM unnest($1::real[]) AS x`,
      [[0, 2047.5, 2048, 4096.25, -0.5, -2048, -2048.5]],
    );

    const rows = cellRows.parse(
      await dataSource.query('SELECT x, cell_x, cell_y FROM public.brick ORDER BY id'),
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

  it("reads a cell's bricks through the cell index, in id order", async () => {
    await dataSource.query(
      `INSERT INTO public.brick (x, y, width, height, fill, border, dashed, text, text_size)
       SELECT (i % 100) * 500, (i / 100) * 500, 40, 40, 0, 1, false, '', 1
       FROM generate_series(0, 9999) AS i`,
    );
    await dataSource.query('ANALYZE public.brick');

    const plan = planRows.parse(
      await dataSource.query(
        'EXPLAIN SELECT id FROM public.brick WHERE cell_y = 3 AND cell_x = 4 ORDER BY id',
      ),
    );

    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).toContain('brick_cell_idx');
    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).not.toContain('Sort');
  });
});

describe('brick', () => {
  // A valid brick, its columns overridden by `values`
  async function insert(values: Record<string, string>): Promise<unknown> {
    const brick = {
      x: '0',
      y: '0',
      width: '40',
      height: '2047',
      fill: '7',
      border: '2',
      dashed: 'true',
      text: `repeat('é', 500)`,
      text_size: '3',
      ...values,
    };

    return dataSource.query(
      `INSERT INTO public.brick (${Object.keys(brick).join(', ')})
       VALUES (${Object.values(brick).join(', ')})`,
    );
  }

  it("keeps within a brick's limits", async () => {
    await insert({});

    for (const [values, constraint] of [
      [{ width: '39.9' }, 'brick_width_check'],
      [{ height: '2048' }, 'brick_height_check'],
      [{ fill: '8' }, 'brick_fill_check'],
      [{ border: '3' }, 'brick_border_check'],
      [{ text: `repeat('a', 501)` }, 'brick_text_check'],
      [{ text_size: '-1' }, 'brick_text_size_check'],
    ] as const) {
      await expect(insert(values)).rejects.toThrow(new RegExp(constraint));
    }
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

  // An empty seed writes no row; a board whose bricks were all deleted counts 0
  it('refuses a negative count', async () => {
    await expect(
      dataSource.query(
        `INSERT INTO public.board (count, min_x, min_y, max_x, max_y)
         VALUES (-1, 0, 0, 0, 0)`,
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
