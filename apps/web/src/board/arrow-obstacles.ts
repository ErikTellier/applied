// The bricks an elbow arrow goes around (docs/specs/routing-around-bricks.md): found near a
// rectangle (the arrow's search window) among the loaded chunks and the live layer, without
// reading a chunk's 18 000 bricks for each arrow. Each baked chunk gets, the first time an arrow
// is routed among its bricks, an index of 256-unit cells (a counting sort of its bricks by their
// top-left corner, two typed arrays), kept by chunk in a WeakMap so it goes with the chunk. A
// brick's box is read from the chunk's instances when asked, so a baked copy hidden by the live
// layer (its size zero) is skipped without building anything again. The live bricks are indexed
// by a hash of 1 024-unit cells in typed arrays, built again when the live layer changed (its
// `edits`). Frames are never obstacles. The boxes found are written grown by the clearance into a
// kept array: nothing is allocated per query.
import { MAX_USUAL_SIDE, SHAPE_FRAME, SHAPE_STROKE } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import type { ClipTable } from './clips.js';
import { INSTANCE_BYTES, shapeAt } from './gpu-layout.js';
import type { BakedChunk, LiveBrick } from './live-layer.js';

/** How far a route keeps from a brick it goes around, in board units (the stub's length). */
export const CLEARANCE = 16;

/** The most obstacles a route is computed among: those nearest the line between its ends. */
export const MAX_OBSTACLES = 32;

// The most boxes gathered before the nearest are kept; past it, the first found
const MAX_FOUND = 256;

// The side of a chunk's cells, and their number along a side
const CELL = 256;
const CELLS = CHUNK_SIZE / CELL;

// The side of the live bricks' cells
const LIVE_CELL = 1024;

const FLOATS = INSTANCE_BYTES / 4;

/**
 * ObstacleSource
 *
 * Usage:  where the bricks are: the loaded chunks, and the live bricks with a count of the
 * layer's changes (the live layer).
 */
export interface ObstacleSource {
  chunkAt: (cx: number, cy: number) => BakedChunk | undefined;
  readonly all: Iterable<LiveBrick>;
  readonly edits: number;
  /** What is hidden is in no arrow's way (docs/specs/layers-and-modes.md). */
  readonly clips?: Pick<ClipTable, 'clipping' | 'hidesAll'>;
}

// A chunk's index: for each cell, where its bricks start in `items` (cells + 1 values), the
// bricks' indices in the chunk, and the largest side of its bricks (a cell's bricks reach that far
// right and down from it); its large bricks are listed apart, so one of them does not have every
// query read the whole chunk (docs/specs/layouts-without-limits.md)
interface ChunkIndex {
  large: number[];
  floats: Float32Array;
  starts: Uint32Array;
  items: Uint32Array;
  reach: number;
}

/**
 * Obstacles
 *
 * Usage:  query() for each arrow routed around the bricks; the indexes are built as needed.
 */
export class Obstacles {
  /** The boxes found by the last query(), grown by CLEARANCE: minX, minY, maxX, maxY each. */
  readonly boxes = new Float64Array(MAX_OBSTACLES * 4);
  /** The chunks indexed so far (for tests and the stats). */
  indexed = 0;

  private readonly indexes = new WeakMap<BakedChunk, ChunkIndex>();
  // The boxes gathered by a query, and their distances to the line between the ends
  private readonly found = new Float64Array(MAX_FOUND * 4);
  private count = 0;
  private readonly distances = new Float64Array(MAX_FOUND);
  // The live bricks' boxes and ids (NaN for none), their keys, and their hash of cells: the
  // table's cell keys and heads, and each brick's next in its cell
  private liveEdits = -1;
  private liveCount = 0;
  private liveBoxes = new Float64Array(64 * 4);
  private liveIds = new Float64Array(64);
  private liveKeys: (string | undefined)[] = [];
  private liveNext = new Int32Array(64);
  private tableKeys = new Float64Array(128);
  private tableHeads = new Int32Array(128);
  private liveReach = 0;
  // The large ones among them, out of the hash for the reason a chunk's are
  private readonly liveLarge: number[] = [];

  constructor(private readonly source: ObstacleSource) {}

  /**
   * query
   *
   * Args:
   *   - minX, minY, maxX, maxY: the search window, in board units
   *   - skipA, skipB:           the arrow's own bricks: an id (NaN for none) or a key in the live
   *                             layer (`#id`, or a reference)
   *   - fromX, fromY, toX, toY: the line between the ends: past MAX_OBSTACLES, the nearest kept
   *
   * Returns: the number of boxes written into `boxes`, each the box of a brick meeting the window
   * (but a frame or the arrow's own), grown by CLEARANCE
   */
  query(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    skipA: number | string,
    skipB: number | string,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): number {
    this.count = 0;

    // The baked bricks: in the window's chunks and those left of and above them (a brick lies in
    // the chunk of its top-left corner and overhangs it by less than a chunk)
    const left = minX - CLEARANCE;
    const top = minY - CLEARANCE;
    const right = maxX + CLEARANCE;
    const bottom = maxY + CLEARANCE;
    const idA = typeof skipA === 'number' ? skipA : NaN;
    const idB = typeof skipB === 'number' ? skipB : NaN;
    let full = false;
    const clips = (this.source.clips?.clipping ?? 0) > 0 ? this.source.clips : undefined;

    for (
      let cy = Math.floor(top / CHUNK_SIZE) - 1;
      cy <= Math.floor(bottom / CHUNK_SIZE);
      cy += 1
    ) {
      for (
        let cx = Math.floor(left / CHUNK_SIZE) - 1;
        cx <= Math.floor(right / CHUNK_SIZE) && !full;
        cx += 1
      ) {
        const chunk = this.source.chunkAt(cx, cy);

        if (!chunk) {
          continue;
        }

        const index = this.indexOf(chunk);
        const ox = cx * CHUNK_SIZE;
        const oy = cy * CHUNK_SIZE;

        if (right - ox < 0 || bottom - oy < 0) {
          continue;
        }

        const floats = index.floats;

        for (const i of index.large) {
          const id = chunk.ids[i] ?? 0;
          const width = floats[i * FLOATS + 2] ?? 0;

          if (
            width !== 0 &&
            id !== idA &&
            id !== idB &&
            clips?.hidesAll(chunk.frames?.[i] ?? 0) !== true &&
            !this.gather(
              minX,
              minY,
              maxX,
              maxY,
              ox + (floats[i * FLOATS] ?? 0),
              oy + (floats[i * FLOATS + 1] ?? 0),
              width,
              floats[i * FLOATS + 3] ?? 0,
            )
          ) {
            full = true;
            break;
          }
        }

        if (full || left - index.reach - ox >= CHUNK_SIZE) {
          continue;
        }

        const c0 = clampCell(Math.floor((left - index.reach - ox) / CELL));
        const c1 = clampCell(Math.floor((right - ox) / CELL));
        const r0 = clampCell(Math.floor((top - index.reach - oy) / CELL));
        const r1 = clampCell(Math.floor((bottom - oy) / CELL));

        for (let row = r0; row <= r1 && !full; row += 1) {
          for (let column = c0; column <= c1 && !full; column += 1) {
            const cell = row * CELLS + column;

            for (let k = index.starts[cell] ?? 0; k < (index.starts[cell + 1] ?? 0); k += 1) {
              const i = index.items[k] ?? 0;
              const id = chunk.ids[i] ?? 0;
              const width = floats[i * FLOATS + 2] ?? 0;

              // A hidden copy (the live layer draws the brick), the arrow's own brick or one hidden
              if (
                width === 0 ||
                id === idA ||
                id === idB ||
                clips?.hidesAll(chunk.frames?.[i] ?? 0) === true
              ) {
                continue;
              }

              if (
                !this.gather(
                  minX,
                  minY,
                  maxX,
                  maxY,
                  ox + (floats[i * FLOATS] ?? 0),
                  oy + (floats[i * FLOATS + 1] ?? 0),
                  width,
                  floats[i * FLOATS + 3] ?? 0,
                )
              ) {
                full = true;
                break;
              }
            }
          }
        }
      }
    }

    // The live bricks
    this.indexLive();
    const keyA = typeof skipA === 'string' ? skipA : undefined;
    const keyB = typeof skipB === 'string' ? skipB : undefined;
    const own = (i: number): boolean => {
      const id = this.liveIds[i] ?? NaN;
      const key = this.liveKeys[i];
      return id === idA || id === idB || (key !== undefined && (key === keyA || key === keyB));
    };
    const gathered = (i: number): boolean =>
      this.gather(
        minX,
        minY,
        maxX,
        maxY,
        this.liveBoxes[i * 4] ?? 0,
        this.liveBoxes[i * 4 + 1] ?? 0,
        this.liveBoxes[i * 4 + 2] ?? 0,
        this.liveBoxes[i * 4 + 3] ?? 0,
      );

    for (const i of this.liveLarge) {
      if (!full && !own(i) && !gathered(i)) {
        full = true;
      }
    }

    for (
      let cy = Math.floor((top - this.liveReach) / LIVE_CELL);
      cy <= Math.floor(bottom / LIVE_CELL) && !full;
      cy += 1
    ) {
      for (
        let cx = Math.floor((left - this.liveReach) / LIVE_CELL);
        cx <= Math.floor(right / LIVE_CELL) && !full;
        cx += 1
      ) {
        for (let i = this.liveHead(cx, cy); i >= 0; i = this.liveNext[i] ?? -1) {
          if (!own(i) && !gathered(i)) {
            full = true;
            break;
          }
        }
      }
    }

    return this.keepNearest(this.count, fromX, fromY, toX, toY);
  }

  // A brick's box kept when, grown by the clearance, it meets the window; false once MAX_FOUND
  // are gathered
  private gather(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): boolean {
    if (
      x - CLEARANCE >= maxX ||
      y - CLEARANCE >= maxY ||
      x + width + CLEARANCE <= minX ||
      y + height + CLEARANCE <= minY
    ) {
      return true;
    }

    const at = this.count * 4;
    this.found[at] = x - CLEARANCE;
    this.found[at + 1] = y - CLEARANCE;
    this.found[at + 2] = x + width + CLEARANCE;
    this.found[at + 3] = y + height + CLEARANCE;
    this.count += 1;

    return this.count < MAX_FOUND;
  }

  // The boxes found copied into `boxes`: all when they fit, else the MAX_OBSTACLES nearest the
  // segment between the ends (their centres' distances, a selection without sorting)
  private keepNearest(count: number, fx: number, fy: number, tx: number, ty: number): number {
    const found = this.found;

    if (count <= MAX_OBSTACLES) {
      this.boxes.set(found.subarray(0, count * 4));
      return count;
    }

    const lx = tx - fx;
    const ly = ty - fy;
    const length2 = lx * lx + ly * ly;

    for (let i = 0; i < count; i += 1) {
      const cx = ((found[i * 4] ?? 0) + (found[i * 4 + 2] ?? 0)) / 2;
      const cy = ((found[i * 4 + 1] ?? 0) + (found[i * 4 + 3] ?? 0)) / 2;
      const t =
        length2 > 0 ? Math.min(Math.max(((cx - fx) * lx + (cy - fy) * ly) / length2, 0), 1) : 0;
      this.distances[i] = Math.hypot(cx - (fx + lx * t), cy - (fy + ly * t));
    }

    for (let k = 0; k < MAX_OBSTACLES; k += 1) {
      let nearest = k;

      for (let i = k + 1; i < count; i += 1) {
        if ((this.distances[i] ?? 0) < (this.distances[nearest] ?? 0)) {
          nearest = i;
        }
      }

      // Swapped into place k
      const d = this.distances[k] ?? 0;
      this.distances[k] = this.distances[nearest] ?? 0;
      this.distances[nearest] = d;

      for (let j = 0; j < 4; j += 1) {
        const v = found[k * 4 + j] ?? 0;
        found[k * 4 + j] = found[nearest * 4 + j] ?? 0;
        found[nearest * 4 + j] = v;
      }
    }

    this.boxes.set(found.subarray(0, MAX_OBSTACLES * 4));
    return MAX_OBSTACLES;
  }

  // A chunk's index, built the first time it is asked for: its bricks (frames left out) sorted
  // by their top-left corner's cell, by counting
  private indexOf(chunk: BakedChunk): ChunkIndex {
    const kept = this.indexes.get(chunk);

    if (kept) {
      return kept;
    }

    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const count = chunk.instances.byteLength / INSTANCE_BYTES;
    const starts = new Uint32Array(CELLS * CELLS + 1);
    const cells = new Uint32Array(count);
    const large: number[] = [];
    let reach = 0;
    let listed = 0;

    for (let i = 0; i < count; i += 1) {
      // Neither a frame nor a stroke is in an arrow's way (a stroke is drawn over, docs/specs/pencil.md)
      if (shapeAt(bytes, i) === SHAPE_FRAME || shapeAt(bytes, i) === SHAPE_STROKE) {
        cells[i] = CELLS * CELLS;
        continue;
      }

      const side = Math.max(floats[i * FLOATS + 2] ?? 0, floats[i * FLOATS + 3] ?? 0);

      if (side > MAX_USUAL_SIDE) {
        cells[i] = CELLS * CELLS;
        large.push(i);
        continue;
      }

      const cell =
        clampCell(Math.floor((floats[i * FLOATS + 1] ?? 0) / CELL)) * CELLS +
        clampCell(Math.floor((floats[i * FLOATS] ?? 0) / CELL));
      cells[i] = cell;
      starts[cell + 1] = (starts[cell + 1] ?? 0) + 1;
      reach = Math.max(reach, side);
      listed += 1;
    }

    for (let cell = 0; cell < CELLS * CELLS; cell += 1) {
      starts[cell + 1] = (starts[cell + 1] ?? 0) + (starts[cell] ?? 0);
    }

    const items = new Uint32Array(listed);
    const filled = starts.slice(0, CELLS * CELLS);

    for (let i = 0; i < count; i += 1) {
      const cell = cells[i] ?? 0;

      if (cell < CELLS * CELLS) {
        items[filled[cell] ?? 0] = i;
        filled[cell] = (filled[cell] ?? 0) + 1;
      }
    }

    // The sizes of the copies hidden now are not known: such a brick, shown again wider than
    // every other of its chunk, is missed until the chunk is loaded again (a brick changed is
    // baked into a new chunk soon after)
    const index = { floats, starts, items, reach, large };
    this.indexes.set(chunk, index);
    this.indexed += 1;

    return index;
  }

  // The live bricks indexed again when the layer changed: their boxes, ids and keys in kept
  // arrays (grown by doubling), hashed by their top-left corner's cell (open addressing)
  private indexLive(): void {
    if (this.liveEdits === this.source.edits) {
      return;
    }

    this.liveEdits = this.source.edits;
    let n = 0;
    let reach = 0;
    this.liveLarge.length = 0;
    const clips = this.source.clips;

    for (const brick of this.source.all) {
      const fields = brick.fields;

      if (
        !fields ||
        fields.shape === SHAPE_FRAME ||
        fields.shape === SHAPE_STROKE ||
        clips?.hidesAll(brick.clip) === true
      ) {
        continue;
      }

      if (n * 4 >= this.liveBoxes.length) {
        this.growLive(n * 2);
      }

      this.liveBoxes[n * 4] = fields.x;
      this.liveBoxes[n * 4 + 1] = fields.y;
      this.liveBoxes[n * 4 + 2] = fields.width;
      this.liveBoxes[n * 4 + 3] = fields.height;
      this.liveIds[n] = brick.id ?? NaN;
      this.liveKeys[n] = brick.key;
      const side = Math.max(fields.width, fields.height);

      if (side > MAX_USUAL_SIDE) {
        this.liveLarge.push(n);
      } else {
        reach = Math.max(reach, side);
      }

      n += 1;
    }

    this.liveCount = n;
    this.liveReach = reach;

    if (this.tableKeys.length < n * 2) {
      let size = this.tableKeys.length;

      while (size < n * 2) {
        size *= 2;
      }

      this.tableKeys = new Float64Array(size);
      this.tableHeads = new Int32Array(size);
    }

    this.tableHeads.fill(-1);

    for (let i = 0; i < n; i += 1) {
      if (
        Math.max(this.liveBoxes[i * 4 + 2] ?? 0, this.liveBoxes[i * 4 + 3] ?? 0) > MAX_USUAL_SIDE
      ) {
        continue;
      }

      const cx = Math.floor((this.liveBoxes[i * 4] ?? 0) / LIVE_CELL);
      const cy = Math.floor((this.liveBoxes[i * 4 + 1] ?? 0) / LIVE_CELL);
      const slot = this.tableSlot(cx, cy, true);
      this.liveNext[i] = this.tableHeads[slot] ?? -1;
      this.tableHeads[slot] = i;
    }
  }

  // The first live brick of a cell, -1 for none
  private liveHead(cx: number, cy: number): number {
    if (this.liveCount === 0) {
      return -1;
    }

    const slot = this.tableSlot(cx, cy, false);
    return slot < 0 ? -1 : (this.tableHeads[slot] ?? -1);
  }

  // A cell's place in the hash table: found, or (with `claim`) the empty one it takes; -1 when
  // not found
  private tableSlot(cx: number, cy: number, claim: boolean): number {
    const key = cy * 4_194_304 + cx;
    const mask = this.tableKeys.length - 1;
    let slot = (Math.imul(cx, 73_856_093) ^ Math.imul(cy, 19_349_663)) & mask;

    for (;;) {
      if ((this.tableHeads[slot] ?? -1) < 0) {
        if (!claim) {
          return -1;
        }

        this.tableKeys[slot] = key;
        return slot;
      }

      if (this.tableKeys[slot] === key) {
        return slot;
      }

      slot = (slot + 1) & mask;
    }
  }

  private growLive(length: number): void {
    const boxes = new Float64Array(length * 4);
    boxes.set(this.liveBoxes);
    this.liveBoxes = boxes;
    const ids = new Float64Array(length);
    ids.set(this.liveIds);
    this.liveIds = ids;
    this.liveNext = new Int32Array(length);
  }
}

function clampCell(cell: number): number {
  return Math.min(Math.max(cell, 0), CELLS - 1);
}
