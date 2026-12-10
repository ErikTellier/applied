// Which bricks the pointer meets (docs/specs/selection.md, What the page knows of its bricks):
// from the bricks the page holds on the CPU, each loaded chunk's instances and the live layer's
// bricks, ranked as they are drawn. A hidden baked copy (size zero) is left out. A brick lies in
// the chunk of its top-left corner and overhangs it by MAX_BRICK_SIDE at most, less than a
// chunk: the brick under a point lies in the point's chunk or in those left of, above or
// above-left of it, four chunks scanned at most, as they are, without an index. A point meets an
// ellipse (docs/specs/ellipse.md) inside its outline; a rectangle of the marquee holds one by its box.
// A frame (docs/specs/frames.md) lies behind every brick that is not one, whatever their ranks
// (depthRank), and is met only on its title, above it, or within a band along its border: its
// inside stays the board's. Its title may reach into the chunk above its own, so the chunks below
// the point are scanned too when it lies near their top.
import { SHAPE_FRAME, SHAPE_STROKE, TEXT_SIZES } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import type { BrickFields } from '@applied/contracts/change';
import { textAt, type TextBlock } from './chunk-load.js';
import { depthRank } from './depth.js';
import { holds, INSTANCE_BYTES, letteringAt, shapeAt } from './gpu-layout.js';
import { keyOf, type BakedChunk } from './live-layer.js';
import type { Rect } from './rect.js';
import { pointsOf, strokeDistance } from './stroke-shape.js';
import { TITLE_REACH, titleBox, type Measure } from './text-layout.js';

/** The most bricks a selection holds (docs/specs/selection.md, Open questions 1). */
export const MAX_SELECTED = 1_000;

const FLOATS = INSTANCE_BYTES / 4;

/** How near a frame's border the pointer meets it, in screen pixels (docs/specs/frames.md). */
export const FRAME_REACH_PX = 8;

/**
 * FrameReach
 *
 * Usage:  how a frame is met: within `band` board units of its border (FRAME_REACH_PX at the
 * zoom), or on its title, as wide as `measure` finds it (the frame's width while the font is not
 * loaded).
 */
export interface FrameReach {
  band: number;
  measure?: Measure | undefined;
}

// No band: a frame met on its title or its very border alone
const NO_REACH: FrameReach = { band: 0 };

// How near a stroke's line a point meets it, in board units at least (docs/specs/pencil.md): a thin
// line is hard to hit on its very ink
const STROKE_REACH = 4;

// Whether a point meets a stroke: within its reach of its line, ink included
function strokeHolds(
  x: number,
  y: number,
  box: { x: number; y: number; width: number; height: number },
  points: Uint8Array,
  band: number,
): boolean {
  return strokeDistance(x, y, box, points) <= Math.max(band, STROKE_REACH);
}

// A stroke's points in its chunk, as bytes
function chunkPoints(points: TextBlock | undefined, i: number): Uint8Array {
  return points
    ? points.bytes.subarray(points.offsets[i], points.offsets[i + 1])
    : new Uint8Array(0);
}

/**
 * frameHolds
 *
 * Args:
 *   - x, y:                       a board point
 *   - left, top, width, height:   a frame's box
 *   - textSize, title:            its title's size and text
 *   - reach:                      the border's band and the font's widths
 *
 * Returns: whether the point is within the band along the frame's border (either side of it), or
 * on its title's line, as wide as the title
 */
export function frameHolds(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  textSize: number,
  title: string,
  reach: FrameReach,
): boolean {
  const band = reach.band;
  const near =
    x >= left - band && x <= left + width + band && y >= top - band && y <= top + height + band;
  const inside =
    x > left + band && x < left + width - band && y > top + band && y < top + height - band;

  if (near && !inside) {
    return true;
  }

  const line = title.trim();

  if (line === '') {
    return false;
  }

  const box = titleBox(left, top, width, textSize);
  const wide = reach.measure
    ? Math.min(width, reach.measure(line) * (TEXT_SIZES[textSize] ?? TEXT_SIZES[1]))
    : width;

  return x >= box.x && x <= box.x + wide && y >= box.y && y <= box.y + box.height;
}

// The order a brick is seen in: a frame behind every other brick
const seen = (hit: Hit): number => depthRank(hit.rank, hit.shape === SHAPE_FRAME);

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
 * Args:    source: the bricks; x, y: a board point; reach: how a frame is met (on its title or
 *          its very border when left out)
 * Returns: the brick seen on top there (its rectangle holds the point, edges included, or its
 * ellipse; a frame by its border's band or its title, behind every other brick), or undefined
 */
export function brickAt(
  source: HitSource,
  x: number,
  y: number,
  reach: FrameReach = NO_REACH,
): Hit | undefined {
  const cx = Math.floor(x / CHUNK_SIZE);
  const cy = Math.floor(y / CHUNK_SIZE);
  // A frame's title reaches up into this chunk from the one below when the point is near its end
  const below = y - cy * CHUNK_SIZE > CHUNK_SIZE - TITLE_REACH;
  let top: Hit | undefined;

  for (const [ax, ay] of [
    [cx, cy],
    [cx - 1, cy],
    [cx, cy - 1],
    [cx - 1, cy - 1],
    [cx, cy + 1],
    [cx - 1, cy + 1],
  ] as const) {
    if (ay > cy && !below) {
      continue;
    }

    const chunk = source.chunkAt(ax, ay);

    if (
      !chunk ||
      (top && seen(top) >= depthRank(chunk.order[chunk.order.length - 1] ?? 0, false))
    ) {
      continue;
    }

    const hit = topInChunk(chunk, x - ax * CHUNK_SIZE, y - ay * CHUNK_SIZE, reach);

    if (hit && (!top || seen(hit) > seen(top))) {
      top = hit;
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (!fields || (top && depthRank(brick.rank, fields.shape === SHAPE_FRAME) <= seen(top))) {
      continue;
    }

    const met =
      fields.shape === SHAPE_STROKE
        ? strokeHolds(x, y, fields, pointsOf(fields.points), reach.band)
        : fields.shape === SHAPE_FRAME
          ? frameHolds(
              x,
              y,
              fields.x,
              fields.y,
              fields.width,
              fields.height,
              fields.textSize,
              fields.text,
              reach,
            )
          : holds(x, y, fields.x, fields.y, fields.width, fields.height, fields.shape);

    if (met) {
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
          rank: chunk.order[i] ?? 0,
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
 *          (a chunk at a time) and what was found so far is returned, more than `limit`; ranks:
 *          the ranks kept, from min to max (all by default), a chunk's others skipped by a binary
 *          search, as its bricks are sorted by order (docs/specs/stacking-order.md)
 * Returns: the bricks whose rectangles meet it (an edge shared included), in no given order: the
 * chunks it meets and those left of and above them (a brick overhangs its chunk), every one of
 * their bricks read, then the live ones; a hidden baked copy left out (docs/specs/html-texts.md)
 */
export function bricksMeeting(
  source: HitSource,
  rect: Rect,
  limit = Infinity,
  ranks: RankRange = ALL_RANKS,
): Met[] {
  const found: Met[] = [];
  const minCx = Math.floor(rect.minX / CHUNK_SIZE) - 1;
  const maxCx = Math.floor(rect.maxX / CHUNK_SIZE);
  const minCy = Math.floor(rect.minY / CHUNK_SIZE) - 1;
  const maxCy = Math.floor(rect.maxY / CHUNK_SIZE);

  for (let cy = minCy; cy <= maxCy; cy += 1) {
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      const chunk = source.chunkAt(cx, cy);

      if (chunk) {
        meetingInChunk(chunk, rect, found, ranks);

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
      brick.rank >= ranks.min &&
      brick.rank <= ranks.max &&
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

/**
 * RankRange
 *
 * Usage:  the ranks bricksMeeting keeps, from min to max, both included.
 */
export interface RankRange {
  min: number;
  max: number;
}

const ALL_RANKS: RankRange = { min: -Infinity, max: Infinity };

// The first index of a chunk's bricks (sorted by order) whose order is min or more
function firstRank(order: Uint32Array, count: number, min: number): number {
  let low = 0;
  let high = count;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if ((order[middle] ?? 0) < min) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

// The bricks of a chunk meeting a rectangle, appended to `found`
function meetingInChunk(chunk: BakedChunk, rect: Rect, found: Met[], ranks: RankRange): void {
  const floats = new Float32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);
  const ox = chunk.cx * CHUNK_SIZE;
  const oy = chunk.cy * CHUNK_SIZE;
  const count = chunk.instances.byteLength / INSTANCE_BYTES;
  const order = chunk.order;

  for (let i = firstRank(order, count, ranks.min); i < count; i += 1) {
    if ((order[i] ?? 0) > ranks.max) {
      break;
    }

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
        rank: chunk.order[i] ?? 0,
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

// The topmost brick of a chunk holding the point (x, y) from the chunk's origin: the last drawn
// that is not a frame, so the chunk is scanned from its end; else the last frame met
function topInChunk(chunk: BakedChunk, x: number, y: number, reach: FrameReach): Hit | undefined {
  const floats = new Float32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);
  const band = reach.band;
  // A stroke's ink, and its reach, lie out of its box (the points' box)
  const around = Math.max(band, STROKE_REACH + 12);
  let frame: Hit | undefined;

  for (let i = chunk.instances.byteLength / INSTANCE_BYTES - 1; i >= 0; i -= 1) {
    const at = i * FLOATS;
    const bx = floats[at] ?? 0;
    const by = floats[at + 1] ?? 0;
    const width = floats[at + 2] ?? 0;
    const height = floats[at + 3] ?? 0;

    // A frame's title and band lie around its box: it is looked at from further
    if (
      width === 0 ||
      x < bx - around ||
      x > bx + width + around ||
      y < by - TITLE_REACH ||
      y > by + height + around
    ) {
      continue;
    }

    const shape = shapeAt(bytes, i);
    const hit = (): Hit => ({
      key: keyOf(chunk.ids[i] ?? 0),
      rank: chunk.order[i] ?? 0,
      x: chunk.cx * CHUNK_SIZE + bx,
      y: chunk.cy * CHUNK_SIZE + by,
      width,
      height,
      shape,
    });

    if (shape === SHAPE_FRAME) {
      if (
        !frame &&
        frameHolds(
          x,
          y,
          bx,
          by,
          width,
          height,
          letteringAt(bytes, i).textSize,
          textAt(chunk.texts, i),
          reach,
        )
      ) {
        frame = hit();
      }

      continue;
    }

    if (shape === SHAPE_STROKE) {
      const box = { x: bx, y: by, width, height };

      if (strokeHolds(x, y, box, chunkPoints(chunk.points, i), band)) {
        return hit();
      }

      continue;
    }

    if (holds(x, y, bx, by, width, height, shape)) {
      return hit();
    }
  }

  return frame;
}

const rectOf = (fields: BrickFields): Omit<Hit, 'key' | 'rank'> => ({
  x: fields.x,
  y: fields.y,
  width: fields.width,
  height: fields.height,
  shape: fields.shape,
});
