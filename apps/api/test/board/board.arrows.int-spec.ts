// The arrows' routes (docs/specs/arrows.md, Data and API), on a Nest app over the test database,
// a small board: a batch creating a brick and an arrow anchored to it by its reference, saved in
// one transaction, numbered with the bricks' changes; the arrows changed described live; a bake
// writing the snapshot every page reads, the log emptied; a bad arrow refused, nothing written.
import { gunzipSync } from 'node:zlib';
import { type ArrowFields, decodeArrows, HEAD_END, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { BoardBaker } from '../../src/board/board.baker.js';
import { BoardModule } from '../../src/board/board.module.js';
import { bakeChanges } from '../../src/board/board.rebake.js';
import { generateBricks } from '../../src/board/board.seed.js';
import { replaceBricks, type BoardSummary } from '../../src/board/board.store.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const description = z.object({
  seq: z.number(),
  baked: z.number(),
  arrows: z.object({ rev: z.number(), count: z.number() }),
  liveArrows: z.array(
    z.object({
      id: z.number(),
      seq: z.number(),
      arrow: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
});
const saved = z.object({ seq: z.number(), ids: z.record(z.string(), z.number()) });

// A small board: its tests are about the arrows
const BRICKS = generateBricks(50, 5);

let dataSource: DataSource;
let app: INestApplication;
let base: string;
let board: BoardSummary;

beforeAll(async () => {
  dataSource = await connect(testSettings());
  const moduleRef = await Test.createTestingModule({ imports: [BoardModule] })
    .useMocker((token) => (token === DataSource ? dataSource : undefined))
    .overrideProvider(BoardBaker)
    .useValue({ changed: vi.fn() })
    .compile();
  app = moduleRef.createNestApplication();
  app.useLogger(false);
  await app.listen(0);
  base = `${await app.getUrl()}/v1/board`;
});

beforeEach(async () => {
  board = await replaceBricks(dataSource, BRICKS);
});

afterAll(async () => {
  await app.close();
  await dataSource.destroy();
});

const brick = {
  x: 0,
  y: 0,
  width: 120,
  height: 60,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
};

// An arrow from brick `from`'s right side to brick `to`'s left side
const arrow = (from: number | string, to: number | string | null) => ({
  start: { brick: from, side: SIDE_E, at: 0.5, x: 120, y: 30 },
  end: { brick: to, side: SIDE_W, at: 0.5, x: 400, y: 30 },
  width: 1,
  dashed: false,
  heads: HEAD_END,
  bends: [],
});

async function post(changes: unknown[]): Promise<Response> {
  return fetch(`${base}/${String(board.version)}/changes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changes }),
  });
}

async function describeBoard(): Promise<z.infer<typeof description>> {
  return description.parse(await (await fetch(base)).json());
}

describe('arrows in a batch', () => {
  it('saves a brick and an arrow anchored to it by reference, numbered with the bricks', async () => {
    const response = await post([
      { op: 'create', ref: 'b', brick },
      { op: 'create', kind: 'arrow', ref: 'a', arrow: arrow('b', 7) },
      { op: 'update', kind: 'arrow', id: 1, fields: { heads: 3 } },
    ]);
    const body = saved.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.ids).toEqual({ b: 51, a: 1 });
    expect(body.seq).toBe(3);

    const live = await describeBoard();
    expect([live.seq, live.baked, live.arrows]).toEqual([3, 0, { rev: 0, count: 0 }]);
    expect(live.liveArrows).toEqual([{ id: 1, seq: 3, arrow: { ...arrow(51, 7), heads: 3 } }]);
  });

  it('refuses an end naming a reference not created before, and an arrow not there', async () => {
    expect(
      (await post([{ op: 'create', kind: 'arrow', ref: 'a', arrow: arrow('x', null) }])).status,
    ).toBe(400);
    expect((await post([{ op: 'delete', kind: 'arrow', id: 42 }])).status).toBe(404);
    expect(
      (
        await post([
          { op: 'create', ref: 'b', brick },
          { op: 'delete', kind: 'arrow', id: 42 },
        ])
      ).status,
    ).toBe(404);

    const [counted] = z
      .array(z.object({ bricks: z.coerce.number(), arrows: z.coerce.number() }))
      .parse(
        await dataSource.query(
          'SELECT (SELECT count(*) FROM public.brick) AS bricks, (SELECT count(*) FROM public.arrow) AS arrows',
        ),
      );
    expect(counted).toEqual({ bricks: 50, arrows: 0 });
  });
});

describe('baking the arrows', () => {
  it('bakes every arrow into the snapshot, served gzipped, the log emptied', async () => {
    await post([
      { op: 'create', kind: 'arrow', ref: 'a1', arrow: arrow(1, 2) },
      { op: 'create', kind: 'arrow', ref: 'a2', arrow: arrow(3, null) },
      { op: 'delete', kind: 'arrow', id: 1 },
      // Its route shaped (docs/specs/arrow-shaping.md): two bends, kept through the bake
      { op: 'update', kind: 'arrow', id: 2, fields: { bends: [500, 20, 500, 300] } },
    ]);
    await bakeChanges(dataSource);

    const baked = await describeBoard();
    expect(baked.arrows).toEqual({ rev: 4, count: 1 });
    expect(baked.liveArrows).toEqual([]);

    const response = await fetch(`${base}/${String(board.version)}/arrows/4`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('gzip');
    // fetch ungzips the body on its own
    const snapshot = decodeArrows(new Uint8Array(await response.arrayBuffer()));
    expect(snapshot).toEqual({
      ids: [2],
      arrows: [{ ...arrow(3, null), bends: [500, 20, 500, 300] }],
    });

    const stored = z
      .array(z.object({ bytes: z.instanceof(Buffer) }))
      .parse(await dataSource.query('SELECT bytes FROM public.board_arrows'));
    expect(decodeArrows(gunzipSync(stored[0]?.bytes ?? Buffer.alloc(0)))).toEqual(snapshot);

    expect((await fetch(`${base}/${String(board.version)}/arrows/3`)).status).toBe(404);
  });

  it('describes no snapshot for a board without arrows, and the seed empties them', async () => {
    await post([{ op: 'create', kind: 'arrow', ref: 'a', arrow: arrow(1, 2) }]);
    await bakeChanges(dataSource);
    board = await replaceBricks(dataSource, BRICKS);

    const described = await describeBoard();
    expect(described.arrows).toEqual({ rev: 0, count: 0 });
    expect(described.liveArrows).toEqual([]);
  });

  it('stores and bakes the arrows the seed gives, under a revision no later bake takes again', async () => {
    const arrows = [arrow(1, 2), arrow(2, 1)] as ArrowFields[];
    board = await replaceBricks(dataSource, BRICKS, { arrows });

    const described = await describeBoard();
    expect(described.arrows.count).toBe(2);
    const response = await fetch(
      `${base}/${String(board.version)}/arrows/${String(described.arrows.rev)}`,
    );
    const snapshot = decodeArrows(new Uint8Array(await response.arrayBuffer()));
    expect(snapshot.arrows).toEqual(arrows);

    await post([{ op: 'create', kind: 'arrow', ref: 'a', arrow: arrow(1, 2) }]);
    await bakeChanges(dataSource);
    const rebaked = await describeBoard();
    expect(rebaked.arrows.rev).toBeGreaterThan(described.arrows.rev);
    expect(rebaked.arrows.count).toBe(3);
  });
});
