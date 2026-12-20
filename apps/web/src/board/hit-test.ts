// Which bricks the pointer meets (docs/specs/selection.md, What the page knows of its bricks):
// from the bricks the page holds on the CPU, each loaded chunk's instances and the live layer's
// bricks, ranked as they are drawn. A hidden baked copy (size zero) is left out. A brick lies in
// the chunk of its top-left corner and overhangs it by MAX_BRICK_SIDE at most, less than a
// chunk: the brick under a point lies in the point's chunk or in those left of, above or
// above-left of it, four chunks scanned at most, as they are, without an index. A point meets an
// ellipse (docs/specs/ellipse.md) inside its outline; a rectangle of the marquee holds one by its box.
// A frame (docs/specs/frames.md) is met only on its title, above it, or within a band along its
// border: its inside stays the board's, and hides what it is drawn over, unless it is see-through
// (docs/specs/layouts-without-limits.md, step 2: one order for the frames and the bricks). Its title may reach into the chunk above its own, so the chunks below
// the point are scanned too when it lies near their top. A turned brick (docs/specs/rotation.md)
// is met where the point, turned back about its centre, meets it unturned; it may overhang its
// chunk left and up by TURNED_OVERHANG, so the chunks right of and below the point are scanned
// too when it lies that near their edge.
import {
  SHAPE_FRAME,
  SHAPE_STROKE,
  textSizeCode,
  textUnits,
  TURNED_OVERHANG,
} from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import type { BrickFields } from '@applied/contracts/change';
import { opacityOf } from '@applied/contracts/look';
import { cornersHold, cornersIn, isPlainBox } from '@applied/contracts/corners';
import {
  FLIP_ACROSS,
  FLIP_DOWN,
  NO_STYLE,
  parseStyle,
  type StyleMore,
} from '@applied/contracts/style-more';
import { extraIndexAt, parentAtIndex, textAt, type TextBlock } from './chunk-load.js';
import { hiddenBy, seenRect, seenThrough, type ClipBox } from './clips.js';
import {
  angleAt,
  holds,
  INSTANCE_BYTES,
  letteringAt,
  lockedAt,
  lookAt,
  shapeAt,
} from './gpu-layout.js';
import { largeMeet } from './large-bricks.js';
import { keyOf, type BakedChunk } from './live-layer.js';
import type { Rect } from './rect.js';
import { unturned, type Box } from './rotation.js';
import { pointsOf, strokeDistance } from './stroke-shape.js';
import { faceOf } from './text-faces.js';
import { TITLE_REACH, titleBox, titleGrowth, type Measure } from './text-layout.js';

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
  /** The view's zoom: a title is met where it is drawn, grown (titleGrowth). */
  scale?: number | undefined;
}

// A brick smaller than this on the screen is met within SMALL_REACH_PX of its centre, so a dot can be
// grabbed (docs/specs/shape-settings.md, item 6)
const SMALL_PX = 12;
const SMALL_REACH_PX = 6;

// Whether a brick's body meets a point: its shape (holds) as its style has it, or, smaller than SMALL_PX on the
// screen, a disc of SMALL_REACH_PX about its centre
function bodyHolds(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  shape: number,
  look: number,
  scale: number | undefined,
  style: StyleMore,
): boolean {
  if (scale !== undefined && Math.min(width, height) * scale < SMALL_PX) {
    const reach = SMALL_REACH_PX / scale;

    if (Math.hypot(x - left - width / 2, y - top - height / 2) <= reach) {
      return true;
    }
  }

  const { corners, flip = 0 } = style;

  // Flipped (docs/specs/inspector-looks.md, item 6): met where the point's mirror meets it unflipped
  const px = (flip & FLIP_ACROSS) === 0 ? x : 2 * left + width - x;
  const py = (flip & FLIP_DOWN) === 0 ? y : 2 * top + height - y;

  return corners && isPlainBox(shape, look)
    ? cornersHold(width, height, cornersIn(width, height, corners), px - left, py - top)
    : holds(px, py, left, top, width, height, shape, look);
}

// A chunk's brick's settings past its columns, NO_STYLE for most
function styleIn(chunk: BakedChunk, i: number): StyleMore {
  const at = parentAtIndex(chunk.parents, i);

  return at < 0 ? NO_STYLE : parseStyle(chunk.parents?.style[at]);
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
 *   - font:                       its title's font (docs/specs/typography.md), Inter 400 when left out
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
  font = 0,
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

  const growth = reach.scale === undefined ? 1 : titleGrowth(textSize, reach.scale);
  const box = titleBox(left, top, width, textSize, growth);
  const wide = reach.measure
    ? Math.min(
        width,
        reach.measure(line, faceOf(false, false, false, font)) * textUnits(textSize) * growth,
      )
    : width;

  return x >= box.x && x <= box.x + wide && y >= box.y && y <= box.y + box.height;
}

// A brick found under a point: `hollow` for a frame whose inside alone is there, which hides what
// lies under it and is not met itself
export interface Found extends Hit {
  hollow?: boolean;
}

// Whether a frame's inside hides what is under it there: it is drawn, however faint
function hides(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  look: number,
): boolean {
  return x >= left && x <= left + width && y >= top && y <= top + height && opacityOf(look) > 0;
}

/**
 * HitSource
 *
 * Usage:  the bricks the page holds, as the live layer has them (LiveLayer implements it).
 * Fields:
 *   - chunkAt(cx, cy): the loaded chunk there, if any
 *   - loadedChunks:    every loaded chunk
 *   - all:             the live bricks: their key, their state (null once deleted), their rank
 *   - clips:           whether some frame clips what it holds
 *                      (docs/specs/layouts-without-limits.md, step 3), then the outlines a live
 *                      brick, or a chunk's by its index, is seen through: what they cut is not met
 *   - fadeAt:          the opacity a brick met is drawn at (docs/specs/inspector-looks.md), for its
 *                      text drawn by the browser; 1 when left out
 */
export interface HitSource {
  chunkAt: (cx: number, cy: number) => BakedChunk | undefined;
  readonly loadedChunks: Iterable<BakedChunk>;
  /** The loaded chunks with large bricks, looked at wherever they are. */
  largeChunks?: () => Iterable<BakedChunk>;
  readonly all: Iterable<{ key: string; fields: BrickFields | null; rank: number }>;
  readonly clips?: {
    readonly clipping: number;
    /** Grows when a frame is moved, rounded or scrolled (clips.ts): what it holds is met elsewhere. */
    readonly version?: number;
    fadeOf?: (slot: number) => number;
    /** How many frames scroll in Play, and the largest shift they give (clips.ts). */
    readonly scrolling?: number;
    readonly reach?: number;
  };
  /** How far a brick met is drawn from where it lies, by the frames that scroll in Play. */
  shiftAt?: (brick: Met) => { x: number; y: number };
  fadeAt?: (brick: Met) => number;
  clipsAt?: (key: string, brick: Pick<BrickFields, 'parent' | 'hidden'>) => readonly ClipBox[];
  clipsIn?: (chunk: BakedChunk, index: number) => readonly ClipBox[];
}

const NO_CLIPS: readonly ClipBox[] = [];

// What reads the clips of a chunk's bricks; undefined when no frame clips, which then costs nothing
const chunkClips = (source: HitSource, chunk: BakedChunk): HitSource['clipsIn'] =>
  (source.clips?.clipping ?? 0) > 0 && chunk.frames ? source.clipsIn?.bind(source) : undefined;

const liveClips = (
  source: HitSource,
  brick: { key: string; fields: BrickFields | null },
): readonly ClipBox[] => (brick.fields && source.clipsAt?.(brick.key, brick.fields)) ?? NO_CLIPS;

/**
 * Hit
 *
 * Usage:  a brick met: its key in the live layer (keyOf(id) for a baked one), its rank, its
 * rectangle in board units (unturned), its shape, its angle in turns (docs/specs/rotation.md) and
 * whether it is locked (docs/specs/lock.md).
 */
export interface Hit {
  key: string;
  rank: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  angle: number;
  locked: boolean;
}

/**
 * brickAt
 *
 * Args:    source: the bricks; x, y: a board point; reach: how a frame is met (on its title or
 *          its very border when left out)
 * Returns: the brick seen on top there (its rectangle holds the point, edges included, or its
 * ellipse; a frame by its border's band or its title), or undefined: on the empty board, and on the
 * inside of a frame, whatever lies hidden under it
 */
export function brickAt(
  source: HitSource,
  x: number,
  y: number,
  reach: FrameReach = NO_REACH,
): Hit | undefined {
  const top = seenAt(source, x, y, reach);

  return top?.hollow ? undefined : top;
}

/**
 * frameInsideAt
 *
 * Args:    source: the bricks; x, y: a board point
 * Returns: the key of the frame whose inside is seen on top there, no brick over it; undefined for none
 */
export function frameInsideAt(source: HitSource, x: number, y: number): string | undefined {
  const top = seenAt(source, x, y, NO_REACH);

  return top?.hollow ? top.key : undefined;
}

/**
 * topRankAt
 *
 * Args:    source: the bricks; x, y: a board point
 * Returns: the order of what is seen on top there, a frame's inside included, -1 for nothing:
 *          whether an arrow with a place among the bricks is hidden there
 */
export function topRankAt(source: HitSource, x: number, y: number): number {
  return seenAt(source, x, y, NO_REACH)?.rank ?? -1;
}

/**
 * seenAt
 *
 * Args:    source: the bricks; x, y: a board point; reach: how a frame is met
 * Returns: what is seen on top there: a brick met (brickAt), or, `hollow`, the frame whose inside is
 *          (frameInsideAt); one search for both
 */
export function seenAt(
  source: HitSource,
  x: number,
  y: number,
  reach: FrameReach,
): Found | undefined {
  const cx = Math.floor(x / CHUNK_SIZE);
  const cy = Math.floor(y / CHUNK_SIZE);
  // A frame's title reaches up into this chunk from the one below when the point is near its end
  // A frame's title reaches up into this chunk, and a turned brick up or left into it
  // (docs/specs/rotation.md), from the chunk below or right of it when the point is near its end
  const below = y - cy * CHUNK_SIZE > CHUNK_SIZE - Math.max(TITLE_REACH, TURNED_OVERHANG);
  const right = x - cx * CHUNK_SIZE > CHUNK_SIZE - TURNED_OVERHANG;
  let top: Found | undefined;

  for (let ay = cy - 1; ay <= cy + 1; ay += 1) {
    for (let ax = cx - 1; ax <= cx + 1; ax += 1) {
      if ((ay > cy && !below) || (ax > cx && !right)) {
        continue;
      }

      const chunk = source.chunkAt(ax, ay);

      if (!chunk || (top && top.rank >= (chunk.order[chunk.order.length - 1] ?? 0))) {
        continue;
      }

      const hit = topInChunk(
        chunk,
        x - ax * CHUNK_SIZE,
        y - ay * CHUNK_SIZE,
        reach,
        chunkClips(source, chunk),
      );

      if (hit && (!top || hit.rank > top.rank)) {
        top = hit;
      }
    }
  }

  // The chunks further away whose large bricks may reach the point
  for (const chunk of source.largeChunks?.() ?? []) {
    const scanned =
      Math.abs(chunk.cx - cx) <= 1 &&
      Math.abs(chunk.cy - cy) <= 1 &&
      (chunk.cy <= cy || below) &&
      (chunk.cx <= cx || right);
    const ox = chunk.cx * CHUNK_SIZE;
    const oy = chunk.cy * CHUNK_SIZE;

    if (scanned || !largeMeet(chunk.large, ox, oy, { minX: x, minY: y, maxX: x, maxY: y })) {
      continue;
    }

    const hit = topInChunk(chunk, x - ox, y - oy, reach, chunkClips(source, chunk));

    if (hit && (!top || hit.rank > top.rank)) {
      top = hit;
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (!fields || (top && brick.rank <= top.rank)) {
      continue;
    }

    // Cut there: what is under it is seen
    if (!seenThrough(liveClips(source, brick), x, y)) {
      continue;
    }

    // The point in the brick's own frame (docs/specs/rotation.md)
    const local = unturned(x, y, fields);
    const met =
      fields.shape === SHAPE_STROKE
        ? strokeHolds(local.x, local.y, fields, pointsOf(fields.points), reach.band)
        : fields.shape === SHAPE_FRAME
          ? frameHolds(
              local.x,
              local.y,
              fields.x,
              fields.y,
              fields.width,
              fields.height,
              textSizeCode(fields.textSize, fields.textPx),
              fields.text,
              reach,
              fields.font ?? 0,
            )
          : bodyHolds(
              local.x,
              local.y,
              fields.x,
              fields.y,
              fields.width,
              fields.height,
              fields.shape,
              fields.look ?? 0,
              reach.scale,
              parseStyle(fields.styleMore),
            );

    if (met) {
      top = { key: brick.key, rank: brick.rank, ...rectOf(fields) };
    } else if (
      fields.shape === SHAPE_FRAME &&
      hides(local.x, local.y, fields.x, fields.y, fields.width, fields.height, fields.look ?? 0)
    ) {
      top = { key: brick.key, rank: brick.rank, ...rectOf(fields), hollow: true };
    }
  }

  return top;
}

/**
 * bricksWithin
 *
 * Args:    source: the bricks; rect: a board rectangle
 * Returns: the bricks whose rectangles lie wholly within it, in the order they are drawn, the
 * MAX_SELECTED drawn last when there are more; a locked brick is passed over (docs/specs/lock.md);
 * one a frame cuts is held by what is seen of it, and passed over when nothing is
 */
export function bricksWithin(source: HitSource, rect: Rect): Hit[] {
  const found: Hit[] = [];
  // A brick wholly within has its corner within, or TURNED_OVERHANG right of or below it when it
  // is turned (docs/specs/rotation.md), so its chunk is one the rectangle so widened meets; a brick
  // a frame cuts may have its corner in the chunk before
  const before = (source.clips?.clipping ?? 0) > 0 ? 1 : 0;
  const minCx = Math.floor(rect.minX / CHUNK_SIZE) - before;
  const maxCx = Math.floor((rect.maxX + TURNED_OVERHANG) / CHUNK_SIZE);
  const minCy = Math.floor(rect.minY / CHUNK_SIZE) - before;
  const maxCy = Math.floor((rect.maxY + TURNED_OVERHANG) / CHUNK_SIZE);

  for (const chunk of source.loadedChunks) {
    if (
      (chunk.cx < minCx || chunk.cx > maxCx || chunk.cy < minCy || chunk.cy > maxCy) &&
      !largeMeet(chunk.large, chunk.cx * CHUNK_SIZE, chunk.cy * CHUNK_SIZE, rect)
    ) {
      continue;
    }

    const floats = new Float32Array(chunk.instances);

    const shorts = new Uint16Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const ox = chunk.cx * CHUNK_SIZE;
    const oy = chunk.cy * CHUNK_SIZE;
    const count = chunk.instances.byteLength / INSTANCE_BYTES;
    const clipsIn = chunkClips(source, chunk);

    for (let i = 0; i < count; i += 1) {
      const at = i * FLOATS;
      const width = floats[at + 2] ?? 0;
      const height = floats[at + 3] ?? 0;

      if (width === 0 || lockedAt(bytes, i)) {
        continue;
      }

      const x = ox + (floats[at] ?? 0);
      const y = oy + (floats[at + 1] ?? 0);
      const angle = angleAt(shorts, at / (INSTANCE_BYTES / 4));

      if (within({ x, y, width, height, angle }, rect, clipsIn?.(chunk, i))) {
        found.push({
          key: keyOf(chunk.ids[i] ?? 0),
          rank: chunk.order[i] ?? 0,
          x,
          y,
          width,
          height,
          shape: shapeAt(bytes, i),
          angle,
          locked: false,
        });
      }
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (fields && !fields.locked && within(fields, rect, liveClips(source, brick))) {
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
 * text is: its chunk and index for a baked brick, its fields for a live one; the outlines it is
 * seen through, none for most (clips.ts).
 */
export interface Met extends Hit {
  chunk: BakedChunk | undefined;
  index: number;
  fields: BrickFields | undefined;
  clips: readonly ClipBox[];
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
  const reach = (source.clips?.scrolling ?? 0) > 0 ? (source.clips?.reach ?? 0) : 0;

  if (reach === 0 || !source.shiftAt) {
    return meetingWhereThey(source, rect, limit, ranks);
  }

  // Frames scroll in Play (docs/specs/variables-and-prefabs.md, item 37): what lies as far as they
  // shift is read, then met where it is drawn, as the browser's texts place it
  const wide = {
    minX: rect.minX - reach,
    minY: rect.minY - reach,
    maxX: rect.maxX + reach,
    maxY: rect.maxY + reach,
  };

  return meetingWhereThey(source, wide, limit, ranks).flatMap((met) => {
    const shift = source.shiftAt?.(met) ?? { x: 0, y: 0 };
    const drawn = { ...met, x: met.x + shift.x, y: met.y + shift.y };

    return meets(drawn, rect) ? [drawn] : [];
  });
}

// The bricks meeting a rectangle where they lie
function meetingWhereThey(source: HitSource, rect: Rect, limit: number, ranks: RankRange): Met[] {
  const found: Met[] = [];
  // A turned brick may overhang its chunk left and up (docs/specs/rotation.md)
  const minCx = Math.floor(rect.minX / CHUNK_SIZE) - 1;
  const maxCx = Math.floor((rect.maxX + TURNED_OVERHANG) / CHUNK_SIZE);
  const minCy = Math.floor(rect.minY / CHUNK_SIZE) - 1;
  const maxCy = Math.floor((rect.maxY + TURNED_OVERHANG) / CHUNK_SIZE);

  for (let cy = minCy; cy <= maxCy; cy += 1) {
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      const chunk = source.chunkAt(cx, cy);

      if (chunk) {
        meetingInChunk(chunk, rect, found, ranks, chunkClips(source, chunk));

        if (found.length > limit) {
          return found;
        }
      }
    }
  }

  // The large bricks of the chunks further away
  for (const chunk of source.largeChunks?.() ?? []) {
    const read = chunk.cx >= minCx && chunk.cx <= maxCx && chunk.cy >= minCy && chunk.cy <= maxCy;

    if (!read && largeMeet(chunk.large, chunk.cx * CHUNK_SIZE, chunk.cy * CHUNK_SIZE, rect)) {
      meetingInChunk(chunk, rect, found, ranks, chunkClips(source, chunk));

      if (found.length > limit) {
        return found;
      }
    }
  }

  for (const brick of source.all) {
    const fields = brick.fields;

    if (fields && brick.rank >= ranks.min && brick.rank <= ranks.max && meets(fields, rect)) {
      const clips = liveClips(source, brick);

      if (hiddenBy(clips)) {
        continue;
      }

      found.push({
        key: brick.key,
        rank: brick.rank,
        ...rectOf(fields),
        chunk: undefined,
        index: -1,
        fields,
        clips,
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
function meetingInChunk(
  chunk: BakedChunk,
  rect: Rect,
  found: Met[],
  ranks: RankRange,
  clipsIn: HitSource['clipsIn'],
): void {
  const floats = new Float32Array(chunk.instances);
  const shorts = new Uint16Array(chunk.instances);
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
    const angle = angleAt(shorts, at / (INSTANCE_BYTES / 4));

    if (
      angle === 0
        ? x <= rect.maxX && y <= rect.maxY && x + width >= rect.minX && y + height >= rect.minY
        : meets({ x, y, width, height, angle }, rect)
    ) {
      const clips = clipsIn?.(chunk, i) ?? NO_CLIPS;

      if (hiddenBy(clips)) {
        continue;
      }

      found.push({
        key: keyOf(chunk.ids[i] ?? 0),
        rank: chunk.order[i] ?? 0,
        x,
        y,
        width,
        height,
        shape: shapeAt(bytes, i),
        angle,
        locked: lockedAt(bytes, i),
        chunk,
        index: i,
        fields: undefined,
        clips,
      });
    }
  }
}

// The topmost brick of a chunk holding the point (x, y) from the chunk's origin: the last drawn, so
// the chunk is scanned from its end
function topInChunk(
  chunk: BakedChunk,
  x: number,
  y: number,
  reach: FrameReach,
  clipsIn: HitSource['clipsIn'],
): Found | undefined {
  const floats = new Float32Array(chunk.instances);
  const bytes = new Uint8Array(chunk.instances);
  const shorts = new Uint16Array(chunk.instances);
  const band = reach.band;
  // A stroke's ink, and its reach, lie out of its box (the points' box); a dot's reach too, at a
  // small zoom
  const around = Math.max(
    band,
    STROKE_REACH + 12,
    reach.scale === undefined ? 0 : SMALL_REACH_PX / reach.scale,
  );
  for (let i = chunk.instances.byteLength / INSTANCE_BYTES - 1; i >= 0; i -= 1) {
    const at = i * FLOATS;
    const bx = floats[at] ?? 0;
    const by = floats[at + 1] ?? 0;
    const width = floats[at + 2] ?? 0;
    const height = floats[at + 3] ?? 0;
    const angle = angleAt(shorts, at / (INSTANCE_BYTES / 4));
    // The point in the brick's own frame (docs/specs/rotation.md): the tests below as for a brick
    // not turned
    const local = angle === 0 ? undefined : unturned(x, y, { x: bx, y: by, width, height, angle });
    const px = local ? local.x : x;
    const py = local ? local.y : y;

    // A frame's title and band lie around its box: it is looked at from further
    if (
      width === 0 ||
      px < bx - around ||
      px > bx + width + around ||
      py < by - TITLE_REACH ||
      py > by + height + around
    ) {
      continue;
    }

    // Cut there: what is under it is seen
    if (
      clipsIn &&
      !seenThrough(clipsIn(chunk, i), chunk.cx * CHUNK_SIZE + x, chunk.cy * CHUNK_SIZE + y)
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
      angle,
      locked: lockedAt(bytes, i),
    });

    if (shape === SHAPE_FRAME) {
      if (
        frameHolds(
          px,
          py,
          bx,
          by,
          width,
          height,
          letteringAt(bytes, i).textSize,
          textAt(chunk.texts, i),
          reach,
          chunk.extras?.font[extraIndexAt(chunk.extras, i)] ?? 0,
        )
      ) {
        return hit();
      }

      if (hides(px, py, bx, by, width, height, lookAt(shorts, i))) {
        return { ...hit(), hollow: true };
      }

      continue;
    }

    if (shape === SHAPE_STROKE) {
      const box = { x: bx, y: by, width, height };

      if (strokeHolds(px, py, box, chunkPoints(chunk.points, i), band)) {
        return hit();
      }

      continue;
    }

    if (
      bodyHolds(
        px,
        py,
        bx,
        by,
        width,
        height,
        shape,
        lookAt(shorts, i),
        reach.scale,
        styleIn(chunk, i),
      )
    ) {
      return hit();
    }
  }

  return undefined;
}

/**
 * framesMeeting
 *
 * Args:    source: the bricks; rect: a board rectangle
 * Returns: the frames the page holds that meet it, by what is seen of them, in no given order: what
 *          a brick dropped there may go in (docs/specs/layouts-without-limits.md, steps 2 and 3)
 * Purpose: few bricks are frames: each chunk's are listed the first time they are asked for, so a
 *          drag over a crowded board reads those alone
 */
export function framesMeeting(source: HitSource, rect: Rect): Hit[] {
  const found: Hit[] = [];

  for (const chunk of source.loadedChunks) {
    const frames = framesOf(chunk);

    if (frames.length === 0) {
      continue;
    }

    const floats = new Float32Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const clipsIn = chunkClips(source, chunk);

    for (const i of frames) {
      const at = i * FLOATS;
      const width = floats[at + 2] ?? 0;
      const box = {
        x: chunk.cx * CHUNK_SIZE + (floats[at] ?? 0),
        y: chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
        width,
        height: floats[at + 3] ?? 0,
        angle: angleAt(shorts, i),
      };

      // A size of zero: its live copy is read below
      if (width > 0 && meets(box, rect, clipsIn?.(chunk, i))) {
        found.push({
          key: keyOf(chunk.ids[i] ?? 0),
          rank: chunk.order[i] ?? 0,
          ...box,
          shape: SHAPE_FRAME,
          locked: lockedAt(bytes, i),
        });
      }
    }
  }

  for (const brick of source.all) {
    if (
      brick.fields?.shape === SHAPE_FRAME &&
      meets(brick.fields, rect, liveClips(source, brick))
    ) {
      found.push({ key: brick.key, rank: brick.rank, ...rectOf(brick.fields) });
    }
  }

  return found;
}

const chunkFrames = new WeakMap<BakedChunk, readonly number[]>();

// The indices of a chunk's frames, read once
function framesOf(chunk: BakedChunk): readonly number[] {
  let frames = chunkFrames.get(chunk);

  if (!frames) {
    const bytes = new Uint8Array(chunk.instances);
    const found: number[] = [];

    for (let i = 0; i < chunk.ids.length; i += 1) {
      if (shapeAt(bytes, i) === SHAPE_FRAME) {
        found.push(i);
      }
    }

    frames = found;
    chunkFrames.set(chunk, frames);
  }

  return frames;
}

const rectOf = (fields: BrickFields): Omit<Hit, 'key' | 'rank'> => ({
  x: fields.x,
  y: fields.y,
  width: fields.width,
  height: fields.height,
  shape: fields.shape,
  angle: fields.angle,
  locked: fields.locked,
});

// Whether a brick lies wholly within a rectangle, turned (docs/specs/rotation.md), by what its clips
// leave of it; not when they leave nothing
function within(box: Box, rect: Rect, clips = NO_CLIPS): boolean {
  const turned = seenRect(clips, box);

  return (
    turned !== undefined &&
    turned.minX >= rect.minX &&
    turned.minY >= rect.minY &&
    turned.maxX <= rect.maxX &&
    turned.maxY <= rect.maxY
  );
}

// Whether a brick's turned box, or what its clips leave of it, meets a rectangle, an edge shared
// included
function meets(box: Box, rect: Rect, clips = NO_CLIPS): boolean {
  const turned = seenRect(clips, box);

  return (
    turned !== undefined &&
    turned.minX <= rect.maxX &&
    turned.minY <= rect.maxY &&
    turned.maxX >= rect.minX &&
    turned.maxY >= rect.minY
  );
}
