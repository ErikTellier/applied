// Loading a chunk: fetched, decoded and turned into the GPU layout; the loader matching each
// answer of its worker to its request, errors and a destroyed loader rejecting.
import { allocate } from '@applied/contracts/board';
import { encodeChunk } from '@applied/contracts/chunk';
import {
  ChunkLoader,
  loadChunk,
  type ChunkAnswer,
  type ChunkRequest,
  type WorkerPort,
} from '../../src/board/chunk-load.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';

// A chunk of `count` squares at its origin
function chunkBytes(count: number): ArrayBuffer {
  const { squares } = allocate(count);
  squares.size.fill(10);

  return encodeChunk(0, 0, squares);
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
      (instances) => {
        this.answer({ id: request.id, instances });
      },
      (error: unknown) => {
        this.answer({ id: request.id, error: String(error) });
      },
    );
  }

  addEventListener(_type: 'message', listener: (event: MessageEvent<ChunkAnswer>) => void): void {
    this.listener = listener;
  }

  terminate(): void {
    this.terminated = true;
  }

  private answer(data: ChunkAnswer): void {
    this.listener?.(new MessageEvent('message', { data }));
  }
}

describe('loadChunk', () => {
  it('gives the chunk in the GPU layout, 16 bytes a square', async () => {
    const instances = await loadChunk('/c', answering(chunkBytes(3)));

    expect(instances.byteLength).toBe(3 * INSTANCE_BYTES);
  });

  it('throws on an error status, or on a body that is not a chunk', async () => {
    await expect(loadChunk('/c', answering(null, 404))).rejects.toThrow('/c answered 404');
    await expect(loadChunk('/c', answering('not a chunk'))).rejects.toThrow(RangeError);
  });
});

describe('ChunkLoader', () => {
  it("resolves each load with its own chunk's instances", async () => {
    const worker = new FakeWorker((url) => answering(chunkBytes(url === '/a' ? 2 : 5)));
    const loader = new ChunkLoader(worker);

    const [a, b] = await Promise.all([loader.load('/a'), loader.load('/b')]);

    expect(a.byteLength).toBe(2 * INSTANCE_BYTES);
    expect(b.byteLength).toBe(5 * INSTANCE_BYTES);
    expect(worker.requests).toEqual([
      { id: 0, url: '/a' },
      { id: 1, url: '/b' },
    ]);
  });

  it("rejects a load with the worker's error", async () => {
    const loader = new ChunkLoader(new FakeWorker(() => answering(null, 500)));

    await expect(loader.load('/a')).rejects.toThrow('answered 500');
  });

  it('stops the worker when destroyed, rejecting the loads still pending', async () => {
    const worker = new FakeWorker(() => () => new Promise<Response>(() => undefined));
    const loader = new ChunkLoader(worker);
    const pending = loader.load('/a');

    loader.destroy();

    await expect(pending).rejects.toThrow('destroyed');
    expect(worker.terminated).toBe(true);
  });
});
