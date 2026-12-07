// The squares as the GPU reads them (docs/specs/engine-optimisation.md, Front): one instance a
// square, 16 bytes interleaved, x, y (float32, board units from the chunk's origin), size
// (float32, board units) then red, green, blue, alpha (uint8, normalised by the shader). Positions
// are kept relative to their chunk, as a game keeps them near a floating origin: small numbers
// keep float32's precision at the largest zoom, where absolute ones would jitter. One buffer a
// chunk, uploaded once when it arrives.
import { CELL_SIZE, CHUNK_CELLS, CHUNK_STEP, type Chunk } from '@applied/contracts/chunk';

/** The bytes of one instance. */
export const INSTANCE_BYTES = 16;

// The float32 an instance holds before its colour, and where its colour starts
const FLOATS_PER_INSTANCE = INSTANCE_BYTES / 4;
const COLOR_OFFSET = 12;
const OPAQUE = 255;

/**
 * chunkKey
 *
 * Args:    cx, cy: a chunk
 * Returns: its key in the maps of the front
 */
export function chunkKey(cx: number, cy: number): string {
  return `${String(cx)},${String(cy)}`;
}

/**
 * toGpuLayout
 *
 * Args:    chunk: a decoded chunk
 * Returns: its instances, INSTANCE_BYTES each, in its order, positions from the chunk's origin
 * Purpose: done in the worker, so the main thread only copies bytes to the GPU
 */
export function toGpuLayout(chunk: Chunk): ArrayBuffer {
  const buffer = new ArrayBuffer(chunk.count * INSTANCE_BYTES);
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);

  chunk.cell.forEach((cell, i) => {
    const at = i * FLOATS_PER_INSTANCE;
    const color = i * INSTANCE_BYTES + COLOR_OFFSET;
    floats[at] = (cell % CHUNK_CELLS) * CELL_SIZE + value(chunk.x, i) * CHUNK_STEP;
    floats[at + 1] = Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + value(chunk.y, i) * CHUNK_STEP;
    floats[at + 2] = value(chunk.size, i) * CHUNK_STEP;
    bytes[color] = value(chunk.red, i);
    bytes[color + 1] = value(chunk.green, i);
    bytes[color + 2] = value(chunk.blue, i);
    bytes[color + 3] = OPAQUE;
  });

  return buffer;
}

// The value at i of a column, i within its length (the chunk's count): the fallback is never
// taken, hence left out of the coverage
function value(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}
