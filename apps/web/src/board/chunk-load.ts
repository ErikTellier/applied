// Loading a chunk, off the main thread (docs/specs/engine-optimisation.md, Front): the worker
// (chunk.worker.ts) fetches it, the browser ungzips it, it is decoded and turned into the GPU
// layout there, its ids and texts' bytes copied apart, and all handed back without a copy: the texts are
// decoded on the main thread one at a time, when their cell is built, never a chunk's worth at
// once. ChunkLoader is the main thread's side. A chunk the API sends but this front cannot read (a
// format it does not know) rejects as UnreadableChunk, which asking again would not cure. A chunk's
// strokes (docs/specs/pencil.md) are built into their strips there too, and their points kept,
// for the hit test and the live layer.
import { decodeChunk } from '@applied/contracts/chunk';
import { toGpuLayout } from './gpu-layout.js';
import { chunkStrokes, type ChunkStrokes } from './stroke-shape.js';

/**
 * loadChunk
 *
 * Args:    url: the chunk's; load: fetch, or a fake in the tests
 * Returns: the chunk's instances in the GPU layout, its ids and its texts; throws when the API answers an
 * error or a body that is not a chunk
 */
export async function loadChunk(url: string, load: typeof fetch = fetch): Promise<LoadedChunk> {
  const response = await load(url);

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  const chunk = decodeChunk(await response.arrayBuffer());
  const instances = toGpuLayout(chunk);
  const points = { offsets: chunk.pointOffsets.slice(), bytes: chunk.pointBytes.slice() };

  return {
    instances,
    ids: chunk.id,
    texts: { offsets: chunk.textOffsets.slice(), bytes: chunk.textBytes.slice() },
    points,
    strokes: chunkStrokes(instances, points.offsets, points.bytes),
  };
}

/**
 * TextBlock
 *
 * Usage:  a chunk's texts as encoded: brick i's text is `bytes` from `offsets[i]` to
 * `offsets[i + 1]`, UTF-8; each in its own buffer, to transfer.
 */
export interface TextBlock {
  offsets: Uint32Array<ArrayBuffer>;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * LoadedChunk
 *
 * Usage:  a chunk ready to draw: its instances in the GPU layout, and its bricks' ids (in
 * increasing order), texts and strokes' points in the same order (as TextBlock holds texts),
 * and its strokes' strips, if it holds any.
 */
export interface LoadedChunk {
  instances: ArrayBuffer;
  ids: Uint32Array<ArrayBuffer>;
  texts: TextBlock;
  points: TextBlock;
  strokes: ChunkStrokes | undefined;
}

/**
 * UnreadableChunk
 *
 * Usage:  the error a load rejects with when the API answered a body this front cannot decode,
 *         such as a chunk of a format it does not know: asked again, it would fail again.
 */
export class UnreadableChunk extends Error {
  override readonly name = 'UnreadableChunk';
}

const decoder = new TextDecoder();

/**
 * hasText, textAt
 *
 * Args:    texts: a chunk's; i: a brick's index in it
 * Returns: whether the brick has a text; its text, decoded ('' for none)
 */
export function hasText(texts: TextBlock, i: number): boolean {
  return (texts.offsets[i + 1] ?? 0) > (texts.offsets[i] ?? 0);
}

export function textAt(texts: TextBlock, i: number): string {
  return decoder.decode(texts.bytes.subarray(texts.offsets[i], texts.offsets[i + 1]));
}

/**
 * transfers
 *
 * Args:    chunk: loaded
 * Returns: its buffers, to hand to the main thread without a copy
 */
export function transfers(chunk: LoadedChunk): ArrayBuffer[] {
  const strokes = chunk.strokes
    ? [chunk.strokes.pen, chunk.strokes.highlighter, chunk.strokes.ranges.buffer]
    : [];

  return [
    chunk.instances,
    chunk.ids.buffer,
    chunk.texts.offsets.buffer,
    chunk.texts.bytes.buffer,
    chunk.points.offsets.buffer,
    chunk.points.bytes.buffer,
    ...strokes,
  ];
}

/**
 * ChunkRequest, ChunkAnswer
 *
 * Usage:  the messages between ChunkLoader and the worker: a request names its id and URL; the
 * answer carries the same id and either the chunk (its instances transferred) or the error's
 * message, and whether the body could not be decoded (the decoders throw a RangeError).
 */
export interface ChunkRequest {
  id: number;
  url: string;
}

export type ChunkAnswer =
  { id: number; chunk: LoadedChunk } | { id: number; error: string; unreadable: boolean };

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

/** The workers decoding chunks side by side: four, as a game streams its world on a few cores. */
export const CHUNK_WORKERS = 4;

/**
 * ChunkLoader
 *
 * Usage:  `load(url)` asks the least busy worker for a chunk and resolves with it, or rejects with
 * UnreadableChunk for a body it cannot decode, an Error otherwise; `destroy()` stops the workers,
 * and the loads still pending reject.
 */
export class ChunkLoader {
  private readonly pending = new Map<
    number,
    { worker: number; resolve: (chunk: LoadedChunk) => void; reject: (error: Error) => void }
  >();
  // The loads each worker has under way
  private readonly busy: number[];
  private nextId = 0;

  constructor(private readonly workers: readonly WorkerPort[]) {
    this.busy = workers.map(() => 0);

    for (const worker of workers) {
      worker.addEventListener('message', ({ data }) => {
        const request = this.pending.get(data.id);
        this.pending.delete(data.id);

        if (!request) {
          return;
        }

        this.busy[request.worker] = (this.busy[request.worker] ?? 1) - 1;

        if ('chunk' in data) {
          request.resolve(data.chunk);
        } else {
          request.reject(data.unreadable ? new UnreadableChunk(data.error) : new Error(data.error));
        }
      });
    }
  }

  load(url: string): Promise<LoadedChunk> {
    const id = this.nextId;
    this.nextId += 1;
    const index = this.busy.indexOf(Math.min(...this.busy));
    this.busy[index] = (this.busy[index] ?? 0) + 1;

    return new Promise((resolve, reject) => {
      this.pending.set(id, { worker: index, resolve, reject });
      this.workers[index]?.postMessage({ id, url });
    });
  }

  destroy(): void {
    for (const worker of this.workers) {
      worker.terminate();
    }

    for (const { reject } of this.pending.values()) {
      reject(new Error('The chunk loader was destroyed.'));
    }

    this.pending.clear();
  }
}

/**
 * createChunkLoader
 *
 * Returns: a loader over CHUNK_WORKERS new workers, built by Vite from chunk.worker.ts
 */
export function createChunkLoader(): ChunkLoader {
  return new ChunkLoader(
    Array.from(
      { length: CHUNK_WORKERS },
      () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
    ),
  );
}
