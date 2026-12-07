// Loading a chunk, off the main thread (docs/specs/engine-optimisation.md, Front): the worker
// (chunk.worker.ts) fetches it, the browser ungzips it, it is decoded and turned into the GPU
// layout there, and handed back without a copy. ChunkLoader is the main thread's side.
import { decodeChunk } from '@applied/contracts/chunk';
import { toGpuLayout } from './gpu-layout.js';

/**
 * loadChunk
 *
 * Args:    url: the chunk's; load: fetch, or a fake in the tests
 * Returns: the chunk's instances in the GPU layout; throws when the API answers an error or a
 * body that is not a chunk
 */
export async function loadChunk(url: string, load: typeof fetch = fetch): Promise<ArrayBuffer> {
  const response = await load(url);

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  return toGpuLayout(decodeChunk(await response.arrayBuffer()));
}

/**
 * ChunkRequest, ChunkAnswer
 *
 * Usage:  the messages between ChunkLoader and the worker: a request names its id and URL; the
 * answer carries the same id and either the instances (transferred) or the error's message.
 */
export interface ChunkRequest {
  id: number;
  url: string;
}

export type ChunkAnswer = { id: number; instances: ArrayBuffer } | { id: number; error: string };

/**
 * WorkerPort
 *
 * Usage:  what ChunkLoader needs of a worker, so the tests give it a fake.
 */
export interface WorkerPort {
  postMessage(request: ChunkRequest): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ChunkAnswer>) => void): void;
  terminate(): void;
}

/**
 * ChunkLoader
 *
 * Usage:  `load(url)` asks the worker for a chunk and resolves with its instances; `destroy()`
 * stops the worker, and the loads still pending reject.
 */
export class ChunkLoader {
  private readonly pending = new Map<
    number,
    { resolve: (instances: ArrayBuffer) => void; reject: (error: Error) => void }
  >();
  private nextId = 0;

  constructor(private readonly worker: WorkerPort) {
    worker.addEventListener('message', ({ data }) => {
      const request = this.pending.get(data.id);
      this.pending.delete(data.id);

      if ('instances' in data) {
        request?.resolve(data.instances);
      } else {
        request?.reject(new Error(data.error));
      }
    });
  }

  load(url: string): Promise<ArrayBuffer> {
    const id = this.nextId;
    this.nextId += 1;

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, url });
    });
  }

  destroy(): void {
    this.worker.terminate();

    for (const { reject } of this.pending.values()) {
      reject(new Error('The chunk loader was destroyed.'));
    }

    this.pending.clear();
  }
}

/**
 * createChunkLoader
 *
 * Returns: a loader over a new worker, built by Vite from chunk.worker.ts
 */
export function createChunkLoader(): ChunkLoader {
  return new ChunkLoader(
    new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  );
}
