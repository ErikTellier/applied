// Which bricks the pointer meets (docs/specs/selection.md, What the page knows of its bricks):
// from the bricks the page holds on the CPU, each loaded chunk's instances and the live layer's
// bricks, ranked as they are drawn. A hidden baked copy (size zero) is left out. A brick lies in
// the chunk of its top-left corner and overhangs it by MAX_BRICK_SIDE at most, less than a
// chunk: the brick under a point lies in the point's chunk or in those left of, above or
// above-left of it, four chunks scanned at most, as they are, without an index. A point meets an
// ellipse (docs/specs/ellipse.md) inside its outline; a rectangle of the marquee holds one by its box.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import type { BrickFields } from '@applied/contracts/change';
import { holds, INSTANCE_BYTES, shapeAt } from './gpu-layout.js';
import { keyOf, type BakedChunk } from './live-layer.js';
import type { Rect } from './rect.js';

/** The most bricks a selection holds (docs/specs/selection.md, Open questions 1). */
export const MAX_SELECTED = 1_000;

const FLOATS = INSTANCE_BYTES / 4;

/**
 * HitSource
 *
 * Usage:  the bricks the page holds, as the live layer has them (LiveLayer implements it).
 * Fields:
 *   - chunkAt(cx, cy): the loaded chunk there, if any
 *   - loadedChunks:    every loaded chunk
 *   - live:            the live bricks: their key, their state (null once deleted), their rank
 */
export interface HitSource {
  chunkAt: (cx: number, cy: number) => BakedChunk | undefined;
  readonly loadedChunks: Iterable<BakedChunk>;
  readonly all: Iterable<{ key: string; fields: BrickFields | null; rank: number }>;
}

/**
 * Hit
 *
 * Usage:  a brick met: its key in the live layer (keyOf(id) for a baked one), its rank, its
 * rectangle in board units, its shape.
 */
export interface Hit {
  key: string;
  rank: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
}

/**
 * brickAt
 *
 * Args:    source: the bricks; x, y: a board point
 * Returns: the brick drawn on top there (its rectangle holds the point, edges included, or its
 * ellipse), or undefined
 */
export function brickAt(source: HitSource, x: number, y: number): Hit | undefined {
  const cx = Math.floor(x / CHUNK_SIZE);
  const cy = Math.floor(y / CHUNK_SIZE);
  let top: Hit | undefined;

  for (const [ax, ay] of [
    [cx, cy],
    [cx - 1, cy],
    [cx, cy - 1],
    [cx - 1, cy - 1],
  ] as const) {
    const chunk = source.chunkAt(ax, ay);

    if (!chunk || (top && top.rank >= chunk.orderBase + chunk.ids.length)) {
      continue;
    }

    const hit = topInChunk(chunk, x - ax * CHUNK_SIZE, y - ay * CHUNK_SIZE);

    if (hit && (!top || hit.rank > top.rank)) {
      top = hit;
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (
      fields &&
      (!top || brick.rank > top.rank) &&
      holds(x, y, fields.x, fields.y, fields.width, fields.height, fields.shape)
    ) {
      top = { key: brick.key, rank: brick.rank, ...rectOf(fields) };
    }
  }

  return top;
}

/**
 * bricksWithin
 *
 * Args:    source: the bricks; rect: a board rectangle
 * Returns: the bricks whose rectangles lie wholly within it, in the order they are drawn, the
 * MAX_SELECTED drawn last when there are more
 */
export function bricksWithin(source: HitSource, rect: Rect): Hit[] {
  const found: Hit[] = [];
  // A brick wholly within has its corner within, so its chunk is one the rectangle meets
  const minCx = Math.floor(rect.minX / CHUNK_SIZE);
  const maxCx = Math.floor(rect.maxX / CHUNK_SIZE);
  const minCy = Math.floor(rect.minY / CHUNK_SIZE);
  const maxCy = Math.floor(rect.maxY / CHUNK_SIZE);

  for (const chunk of source.loadedChunks) {
    if (chunk.cx < minCx || chunk.cx > maxCx || chunk.cy < minCy || chunk.cy > maxCy) {
      continue;
    }

    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const ox = chunk.cx * CHUNK_SIZE;
    const oy = chunk.cy * CHUNK_SIZE;
    const count = chunk.instances.byteLength / INSTANCE_BYTES;

    for (let i = 0; i < count; i += 1) {
      const at = i * FLOATS;
      const width = floats[at + 2] ?? 0;
      const height = floats[at + 3] ?? 0;

      if (width === 0) {
        continue;
      }

      const x = ox + (floats[at] ?? 0);
      const y = oy + (floats[at + 1] ?? 0);

      if (x >= rect.minX && y >= rect.minY && x + width <= rect.maxX && y + height <= rect.maxY) {
        found.push({
          key: keyOf(chunk.ids[i] ?? 0),
          rank: chunk.orderBase + i,
          x,
          y,
          width,
          height,
          shape: shapeAt(bytes, i),
        });
      }
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (
      fields &&
      fields.x >= rect.minX &&
      fields.y >= rect.minY &&
      fields.x + fields.width <= rect.maxX &&
      fields.y + fields.height <= rect.maxY
    ) {
      found.push({ key: brick.key, rank: brick.rank, ...rectOf(fields) });
    }
  }

  found.sort((a, b) => a.rank - b.rank);

  return found.length > MAX_SELECTED ? found.slice(found.length - MAX_SELECTED) : found;
}

/**
 * Met
 *
 * Usage:  a brick meeting a rectangle (bricksMeeting): its key, rank and rectangle, and where its
 * text is: its chunk and index for a baked brick, its fields for a live one.
 */
export interface Met extends Hit {
  chunk: BakedChunk | undefined;
  index: number;
  fields: BrickFields | undefined;
}

/**
 * bricksMeeting
 *
 * Args:    source: the bricks; rect: a board rectangle; limit: past this many, the reading stops
 *          (a chunk at a time) and what was found so far is returned, more than `limit`
 * Returns: the bricks whose rectangles meet it (an edge shared included), in no given order: the
 * chunks it meets and those left of and above them (a brick overhangs its chunk), every one of
 * their bricks read, then the live ones; a hidden baked copy left out (docs/specs/html-texts.md)
 */
export function bricksMeeting(source: HitSource, rect: Rect, limit = Infinity): Met[] {
  const found: Met[] = [];
  const minCx = Math.floor(rect.minX / CHUNK_SIZE) - 1;
  const maxCx = Math.floor(rect.maxX / CHUNK_SIZE);
  const minCy = Math.floor(rect.minY / CHUNK_SIZE) - 1;
  const maxCy = Math.floor(rect.maxY / CHUNK_SIZE);

  for (let cy = minCy; cy <= maxCy; cy += 1) {
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      const chunk = source.chunkAt(cx, cy);

      if (chunk) {
        meetingInChunk(chunk, rect, found);

        if (found.length > limit) {
          return found;
        }
      }
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (
      fields &&
      fields.x <= rect.maxX &&
      fields.y <= rect.maxY &&
      fields.x + fields.width >= rect.minX &&
      fields.y + fields.height >= rect.minY
    ) {
      found.push({
        key: brick.key,
        rank: brick.rank,
        ...rectOf(fields),
        chunk: undefined,
        index: -1,
        fields,
      });
    }
  }

  return found;
}

// The bricks of a chunk meeting a rectangle, appended to `found`
function meetingInChunk(chunk: BakedChunk, rect: Rect, found: Met[]): void {
  const floats = new Float32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);
  const ox = chunk.cx * CHUNK_SIZE;
  const oy = chunk.cy * CHUNK_SIZE;
  const count = chunk.instances.byteLength / INSTANCE_BYTES;

  for (let i = 0; i < count; i += 1) {
    const at = i * FLOATS;
    const width = floats[at + 2] ?? 0;

    if (width === 0) {
      continue;
    }

    const x = ox + (floats[at] ?? 0);
    const y = oy + (floats[at + 1] ?? 0);
    const height = floats[at + 3] ?? 0;

    if (x <= rect.maxX && y <= rect.maxY && x + width >= rect.minX && y + height >= rect.minY) {
      found.push({
        key: keyOf(chunk.ids[i] ?? 0),
        rank: chunk.orderBase + i,
        x,
        y,
        width,
        height,
        shape: shapeAt(bytes, i),
        chunk,
        index: i,
        fields: undefined,
      });
    }
  }
}

// The topmost brick of a chunk holding the point (x, y) from the chunk's origin: the last drawn,
// so the chunk is scanned from its end
function topInChunk(chunk: BakedChunk, x: number, y: number): Hit | undefined {
  const floats = new Float32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);

  for (let i = chunk.instances.byteLength / INSTANCE_BYTES - 1; i >= 0; i -= 1) {
    const at = i * FLOATS;
    const bx = floats[at] ?? 0;
    const by = floats[at + 1] ?? 0;
    const width = floats[at + 2] ?? 0;
    const height = floats[at + 3] ?? 0;

    if (width > 0 && x >= bx && x <= bx + width && y >= by && y <= by + height) {
      const shape = shapeAt(bytes, i);

      if (!holds(x, y, bx, by, width, height, shape)) {
        continue;
      }

      return {
        key: keyOf(chunk.ids[i] ?? 0),
        rank: chunk.orderBase + i,
        x: chunk.cx * CHUNK_SIZE + bx,
        y: chunk.cy * CHUNK_SIZE + by,
        width,
        height,
        shape,
      };
    }
  }

  return undefined;
}

const rectOf = (fields: BrickFields): Omit<Hit, 'key' | 'rank'> => ({
  x: fields.x,
  y: fields.y,
  width: fields.width,
  height: fields.height,
  shape: fields.shape,
});
