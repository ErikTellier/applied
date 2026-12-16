// Loading a chunk: fetched, decoded and turned into the GPU layout; the loader matching each
// answer of its worker to its request, errors and a destroyed loader rejecting; a body it cannot
// decode rejecting as UnreadableChunk, a failed request as a plain error. Its icons listed apart
// with their names, which its texts leave out (docs/specs/icon-library.md).
import type { Bricks } from '@applied/contracts/brick';
import { allocateBricks, SHAPE_ICON } from '@applied/contracts/brick';
import { decodeChunk, encodeChunk } from '@applied/contracts/chunk';
import {
  ChunkLoader,
  extraIndexAt,
  hasText,
  iconNameAt,
  loadChunk,
  textAt,
  textColorAt,
  transfers,
  UnreadableChunk,
  type ChunkAnswer,
  type ChunkRequest,
  type WorkerPort,
} from '../../src/board/chunk-load.js';
import { INSTANCE_BYTES, lineColorAt } from '../../src/board/gpu-layout.js';

// A chunk encoded with ids 1, 2, 3… in its order
const encode = (cx: number, cy: number, bricks: Bricks): ArrayBuffer =>
  encodeChunk(
    cx,
    cy,
    bricks,
    Array.from(bricks.x, (_, i) => i + 1),
  );

// A chunk of `count` bricks at its origin, brick i saying "Brique i"
function chunkBytes(count: number): ArrayBuffer {
  const bricks = allocateBricks(count);
  bricks.width.fill(40);
  bricks.height.fill(40);
  bricks.text.forEach((_, i) => {
    bricks.text[i] = `Brique ${String(i)}`;
  });

  return encode(0, 0, bricks);
}

// A fetch answering `body` with `status`
function answering(body: BodyInit | null, status = 200): typeof fetch {
  return () => Promise.resolve(new Response(body, { status }));
}

// A worker that answers each request through loadChunk over `load`, as chunk.worker.ts does,
// keeping the requests it got
class FakeWorker implements WorkerPort {
  readonly requests: ChunkRequest[] = [];
  terminated = false;
  private listener: ((event: MessageEvent<ChunkAnswer>) => void) | undefined;

  constructor(private readonly load: (url: string) => typeof fetch) {}

  postMessage(request: ChunkRequest): void {
    this.requests.push(request);
    void loadChunk(request.url, this.load(request.url)).then(
      (chunk) => {
        this.answer({ id: request.id, chunk });
      },
      (error: unknown) => {
        this.answer({
          id: request.id,
          error: String(error),
          unreadable: error instanceof RangeError,
        });
      },
    );
  }

  addEventListener(_type: 'message', listener: (event: MessageEvent<ChunkAnswer>) => void): void {
    this.listener = listener;
  }

  terminate(): void {
    this.terminated = true;
  }

  answerFor(data: ChunkAnswer): void {
    this.answer(data);
  }

  private answer(data: ChunkAnswer): void {
    this.listener?.(new MessageEvent('message', { data }));
  }
}

describe('loadChunk', () => {
  it('gives the chunk in the GPU layout, 20 bytes a brick, and its texts in its order', async () => {
    const { instances, texts } = await loadChunk('/c', answering(chunkBytes(3)));

    expect(instances.byteLength).toBe(3 * INSTANCE_BYTES);
    expect([0, 1, 2].map((i) => textAt(texts, i))).toEqual(['Brique 0', 'Brique 1', 'Brique 2']);
  });

  it('gives ten buffers of its own to transfer, without the response: its ids among them', async () => {
    const chunk = await loadChunk('/c', answering(chunkBytes(3)));
    const buffers = transfers(chunk);

    // Instances, ids, texts' offsets and bytes, points' offsets and bytes, orders, indices by id, groups' offsets and ids
    expect(new Set(buffers).size).toBe(10);
    expect(Array.from(chunk.ids)).toEqual([1, 2, 3]);
    expect(chunk.texts.bytes.byteLength).toBe(chunk.texts.bytes.buffer.byteLength);
  });

  it('throws on an error status, or on a body that is not a chunk', async () => {
    await expect(loadChunk('/c', answering(null, 404))).rejects.toThrow('/c answered 404');
    await expect(loadChunk('/c', answering('not a chunk'))).rejects.toThrow(RangeError);
  });
});

describe('ChunkLoader', () => {
  it("resolves each load with its own chunk's instances", async () => {
    const worker = new FakeWorker((url) => answering(chunkBytes(url === '/a' ? 2 : 5)));
    const loader = new ChunkLoader([worker]);

    const [a, b] = await Promise.all([loader.load('/a'), loader.load('/b')]);

    expect(a.instances.byteLength).toBe(2 * INSTANCE_BYTES);
    expect(b.texts.offsets).toHaveLength(6);
    expect(worker.requests).toEqual([
      { id: 0, url: '/a' },
      { id: 1, url: '/b' },
    ]);
  });

  it("rejects a load with the worker's error", async () => {
    const loader = new ChunkLoader([new FakeWorker(() => answering(null, 500))]);

    await expect(loader.load('/a')).rejects.toThrow('answered 500');
    await expect(loader.load('/a')).rejects.not.toBeInstanceOf(UnreadableChunk);
  });

  it('rejects a body it cannot decode as UnreadableChunk, a chunk of a version it does not know', async () => {
    const bytes = chunkBytes(2);
    // The version, after the magic "BRK1"
    new DataView(bytes).setUint32(4, 99, true);
    const loader = new ChunkLoader([new FakeWorker(() => answering(bytes))]);

    await expect(loader.load('/a')).rejects.toBeInstanceOf(UnreadableChunk);
    await expect(loader.load('/a')).rejects.toThrow('Unknown chunk version: 99');
  });

  it('stops the worker when destroyed, rejecting the loads still pending', async () => {
    const workers = [0, 1].map(
      () => new FakeWorker(() => () => new Promise<Response>(() => undefined)),
    );
    const loader = new ChunkLoader(workers);
    const pending = loader.load('/a');

    loader.destroy();

    await expect(pending).rejects.toThrow('destroyed');
    expect(workers.map((worker) => worker.terminated)).toEqual([true, true]);
  });

  it('gives each load to the least busy worker', async () => {
    // /slow never answers; the others answer at once
    const workers = [0, 1].map(
      () =>
        new FakeWorker((url) =>
          url === '/slow' ? () => new Promise<Response>(() => undefined) : answering(chunkBytes(1)),
        ),
    );
    const loader = new ChunkLoader(workers);

    void loader.load('/slow');
    await loader.load('/b');
    await loader.load('/c');

    // /slow keeps the first busy: /b, then /c once /b is done, go to the second
    expect(workers.map((worker) => worker.requests.map(({ url }) => url))).toEqual([
      ['/slow'],
      ['/b', '/c'],
    ]);
  });

  it('ignores an answer to no load', () => {
    const worker = new FakeWorker(() => answering(null));
    new ChunkLoader([worker]);

    expect(() => {
      worker.answerFor({ id: 99, error: 'stray', unreadable: false });
    }).not.toThrow();
  });
});

describe('the icons of a chunk', () => {
  it('lists them apart with their names, which its texts leave out', async () => {
    const bricks = allocateBricks(4);
    bricks.width.fill(64);
    bricks.height.fill(64);
    bricks.text[0] = 'Before';
    bricks.shape[1] = SHAPE_ICON;
    bricks.text[1] = 'database';
    bricks.text[2] = 'Between';
    bricks.shape[3] = SHAPE_ICON;
    bricks.text[3] = 'user';
    const chunk = await loadChunk('/c', answering(encode(0, 0, bricks)));

    expect(chunk.icons?.names).toEqual(['database', 'user']);
    expect(Array.from(chunk.icons?.bricks ?? [])).toEqual([1, 3]);
    expect(textAt(chunk.texts, 0)).toBe('Before');
    expect(hasText(chunk.texts, 1)).toBe(false);
    expect(textAt(chunk.texts, 2)).toBe('Between');
    expect(hasText(chunk.texts, 3)).toBe(false);
    expect([0, 1, 2, 3].map((i) => iconNameAt(chunk.icons, i))).toEqual([
      '',
      'database',
      '',
      'user',
    ]);
    expect(transfers(chunk)).toContain(chunk.icons?.bricks.buffer);
  });

  it('has none for a chunk without icons, its texts as they are', async () => {
    const chunk = await loadChunk('/c', answering(chunkBytes(2)));
    expect(chunk.icons).toBeUndefined();
    expect(textAt(chunk.texts, 1)).toBe('Brique 1');
  });
});

describe('textColorAt (docs/specs/stroke-colour.md)', () => {
  it('gives a text’s colour where the instance holds its border’s, a theme’s or the board’s', async () => {
    const bricks = allocateBricks(6);
    bricks.width.fill(40);
    bricks.height.fill(40);
    bricks.color.set([1, 2, 200, 3, 201, 4]);
    // The borders of bricks 1, 2 and 5 have their own colour; 0 is Ink, not none
    bricks.strokeColor[1] = 0;
    bricks.strokeColor[2] = 7;
    bricks.strokeColor[5] = 254;
    const chunk = await loadChunk('/c', answering(encode(0, 0, bricks)));
    const bytes = new Uint8Array(chunk.instances);
    const all = [0, 1, 2, 3, 4, 5];

    expect(all.map((i) => textColorAt(bytes, i, chunk.textColors))).toEqual([1, 2, 200, 3, 201, 4]);
    expect(all.map((i) => lineColorAt(bytes, i))).toEqual([1, 0, 7, 3, 201, 254]);
    // Its two buffers transferred with the others
    expect(new Set(transfers(chunk)).size).toBe(12);
  });

  it('keeps no list for a chunk whose borders all follow their bricks', async () => {
    expect((await loadChunk('/c', answering(chunkBytes(3)))).textColors).toBeUndefined();
  });
});

describe('extraIndexAt', () => {
  it('finds the bricks the extras list, each at its place, and no other', () => {
    const bricks = allocateBricks(9);
    bricks.width.fill(40);
    bricks.height.fill(40);

    for (const i of [1, 2, 5, 8]) {
      bricks.font[i] = 4;
      bricks.lineHeight[i] = 100 + i;
    }

    const { extras } = decodeChunk(encode(0, 0, bricks));
    const found = Array.from({ length: 9 }, (_, i) => extraIndexAt(extras, i));

    expect(found).toEqual([-1, 0, 1, -1, -1, 2, -1, -1, 3]);
    expect(extras.lineHeight[found[5] ?? 0]).toBe(105);
    expect(extraIndexAt(undefined, 0)).toBe(-1);
  });
});
