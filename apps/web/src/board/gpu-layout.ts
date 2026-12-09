// The bricks as the GPU reads them (docs/specs/brick.md, Front): one instance a brick, 20 bytes
// interleaved: x, y (float32, board units from the chunk's origin), width, height (float32, board
// units), then the fill's red, green, blue and the style (uint8, normalised by the shader; the
// style's bits as the chunk's: border, dashed, text size, shape). Positions are kept relative to their
// chunk, as a game keeps them near a floating origin: small numbers keep float32's precision at
// the largest zoom, where absolute ones would jitter. One buffer a chunk, uploaded once when it
// arrives.
import { BRICK_FILLS, SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { CELL_SIZE, CHUNK_CELLS, CHUNK_STEP, type Chunk } from '@applied/contracts/chunk';

/** The bytes of one instance. */
export const INSTANCE_BYTES = 20;

/** Where an instance's fill and style start, after its four float32. */
export const FILL_OFFSET = 16;

// The float32 an instance takes
const FLOATS_PER_INSTANCE = INSTANCE_BYTES / 4;

/**
 * shapeAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick of it
 * Returns: its shape (SHAPE_RECTANGLE or SHAPE_ELLIPSE), read from its style's bits 5–6
 */
export function shapeAt(bytes: Uint8Array, i: number): number {
  return ((bytes[i * INSTANCE_BYTES + FILL_OFFSET + 3] ?? 0) >>> 5) & 3;
}

/**
 * holds
 *
 * Args:    x, y: a board point; left, top, width, height: a brick's box; shape: its shape
 * Returns: whether the brick holds the point: its box, edges included, or for an ellipse the
 * ellipse inscribed in it, its outline (and so its border, drawn inside) included
 */
export function holds(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  shape: number,
): boolean {
  if (x < left || x > left + width || y < top || y > top + height) {
    return false;
  }

  if (shape !== SHAPE_ELLIPSE) {
    return true;
  }

  const dx = (x - left - width / 2) / (width / 2);
  const dy = (y - top - height / 2) / (height / 2);

  return dx * dx + dy * dy <= 1;
}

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
    const fill = i * INSTANCE_BYTES + FILL_OFFSET;
    const color = fillOf(value(chunk.fill, i));
    floats[at] = (cell % CHUNK_CELLS) * CELL_SIZE + value(chunk.x, i) * CHUNK_STEP;
    floats[at + 1] = Math.floor(cell / CHUNK_CELLS) * CELL_SIZE + value(chunk.y, i) * CHUNK_STEP;
    floats[at + 2] = value(chunk.width, i) * CHUNK_STEP;
    floats[at + 3] = value(chunk.height, i) * CHUNK_STEP;
    bytes[fill] = (color >>> 16) & 0xff;
    bytes[fill + 1] = (color >>> 8) & 0xff;
    bytes[fill + 2] = color & 0xff;
    bytes[fill + 3] = value(chunk.style, i);
  });

  return buffer;
}

// The value at i of a column, i within its length (the chunk's count): the fallback is never
// taken, hence left out of the coverage
function value(column: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return column[i] ?? 0;
}

// A fill's colour, 0xRRGGBB: the codec refuses an index outside BRICK_FILLS, so the fallback is
// never taken, hence left out of the coverage
function fillOf(index: number): number {
  /* v8 ignore next */
  return BRICK_FILLS[index] ?? 0;
}
