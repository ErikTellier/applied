// The arrows the page holds (docs/specs/arrows.md, Front): the snapshot's, those changed since
// (other pages' and the page's own), and the one being drawn; each arrow's route, computed from
// its ends and its bends (arrow-route.ts, docs/specs/arrow-shaping.md) when they change, never
// stored; the arrows anchored to each brick, to
// route them again when it moves; and the instances the arrows' mesh draws (board-arrows.ts):
// for each arrow its straight pieces, its rounded corners and its heads, written again only for
// an arrow routed again. Pure bookkeeping on the CPU, unit tested; the renderer sends `instances`
// to the GPU when `dirty`.
import { BORDER_WIDTHS } from '@applied/contracts/brick';
import {
  ARROW_THICK,
  ARROW_THIN,
  HEAD_END,
  HEAD_START,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
  bendsOf,
  type ArrowColumns,
  type ArrowFields,
} from '@applied/contracts/arrow';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import {
  anchorEnd,
  freeEnd,
  MAX_ROUTE_POINTS,
  MAX_SHAPED_POINTS,
  routeArrow,
  routeEnd,
  type RouteEnd,
} from './arrow-route.js';
import { INSTANCE_BYTES, shapeAt } from './gpu-layout.js';
import { keyOf } from './live-layer.js';
import type { Rect } from './rect.js';

/**
 * PageArrow
 *
 * Usage:  an arrow as the page holds it: its ends name their bricks by their keys in the live
 * layer (`#id`, or the page's reference of a brick created), null for a free end.
 */
export type PageArrow = ArrowFields<string | null>;

/** The radius of an arrow's corners, in board units (less on a short segment). */
export const ARROW_RADIUS = 8;

/** The floats of an instance of the arrows' mesh: (x0, y0, x1, y1), (cx, cy, phase, width),
 * (kind, flags, radius or head's half width, head's length), (chunk x, chunk y); the places from
 * that chunk's corner; the flags: dashed (1), selected (2, drawn in the selection's colour). */
export const ARROW_INSTANCE_FLOATS = 14;

/** The kinds of instances: a straight piece, a corner (a quarter circle), a head, nothing. */
export const KIND_SEGMENT = 0;
export const KIND_ARC = 1;
export const KIND_HEAD = 2;
export const KIND_NONE = 3;

// The most instances an arrow draws: its pieces, its corners and its two heads
const MAX_INSTANCES = MAX_SHAPED_POINTS * 2 + 2;

// The instances the buffer holds at first; it doubles when full
const FIRST_CAPACITY = 256;

// The instances left unused (an arrow removed, or moved to the end as it grew) past which the
// buffer is packed again: this many, and half of it
const PACK_AFTER = 1_024;

/**
 * arrowKeyOf
 *
 * Args:    id: an arrow's
 * Returns: its key on the page
 */
export function arrowKeyOf(id: number): string {
  return `a#${String(id)}`;
}

/**
 * isArrowKey
 *
 * Args:    key: a key of the page
 * Returns: whether it names an arrow: `a#id`, or a reference `a:…` of an arrow created here
 */
export function isArrowKey(key: string): boolean {
  return key.startsWith('a#') || key.startsWith('a:');
}

/**
 * arrowTarget
 *
 * Args:    key: an arrow's key
 * Returns: how a change names it: its id for a saved arrow (`a#id`), its reference otherwise
 */
export function arrowTarget(key: string): number | string {
  return key.startsWith('a#') ? Number(key.slice(2)) : key;
}

/**
 * strokeWidth, headLength, headHalf
 *
 * Args:    width: an arrow's (ARROW_THIN or ARROW_THICK)
 * Returns: its line's width, its heads' length and half width, in board units
 */
export const strokeWidth = (width: number): number => BORDER_WIDTHS[width] ?? 1.5;
export const headLength = (stroke: number): number => 9 + 2 * stroke;
export const headHalf = (stroke: number): number => 4 + stroke;

/**
 * BrickBox
 *
 * Usage:  a brick's rectangle as the arrows read it, and its shape (a rectangle when left out),
 * which puts the anchors on an ellipse's outline (docs/specs/ellipse.md).
 */
export interface BrickBox {
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: number;
}

/**
 * BoxOf
 *
 * Usage:  a brick's rectangle from the page's changes: by id for a saved brick, by reference for
 * one created here; null once deleted, undefined when the page has no change of it.
 */
export type BoxOf = (brick: number | string) => BrickBox | null | undefined;

/**
 * BakedLookup
 *
 * Usage:  a saved brick's rectangle as a loaded chunk holds it, by id; undefined when none does.
 * Slow (it searches the chunks): asked once a brick, the first time an arrow is anchored to it.
 */
export type BakedLookup = (id: number) => BrickBox | undefined;

// The floats of a brick in a chunk's instances: x, y, width and height first
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// A saved brick's box kept: x, y, width, height, then its shape
const BOX_FLOATS = 5;

/**
 * ArrowRoute
 *
 * Usage:  an arrow as drawn now: its route (`count` points, x then y), how far inside their
 * bricks its ends lie (start, then end: RouteEnd's inset) and its fields.
 */
export interface ArrowRoute {
  route: Float64Array;
  count: number;
  insets: [number, number];
  fields: PageArrow;
}

/**
 * ArrowEntry
 *
 * Usage:  an arrow of the page: its key (`a#id`, or its reference), its id once known, its fields
 * (null once deleted), the number of its last change saved or baked (0 while none is), its route
 * (`count` points, x then y), how far inside their bricks its ends lie (`insets`, start then end:
 * RouteEnd's inset), and its range of instances.
 */
export interface ArrowEntry {
  key: string;
  id: number | undefined;
  fields: PageArrow | null;
  seq: number;
  route: Float64Array;
  count: number;
  insets: [number, number];
  first: number;
  capacity: number;
}

// The routing's ends, a route and the instances of one arrow, written in place
const startEnd = routeEnd();
const endEnd = routeEnd();
const routeScratch = new Float64Array(MAX_SHAPED_POINTS * 2);
const scratch = new Float32Array(MAX_INSTANCES * ARROW_INSTANCE_FLOATS);
const lengths = new Float64Array(MAX_SHAPED_POINTS);
const radii = new Float64Array(MAX_SHAPED_POINTS);

// A slot's state: free, an arrow held, an arrow deleted (held for its change's number)
const FREE = 0;
const HELD = 1;
const DELETED = 2;

// The floats of a slot's route in the routes' column: MAX_ROUTE_POINTS points, x then y (a
// longer route, shaped by hand, is kept apart: longRoutes)
const ROUTE_FLOATS = MAX_ROUTE_POINTS * 2;

// The slots and the bricks' rectangles held at first; doubled when full
const FIRST_SLOTS = 64;

// A slot's style bytes: width, dashed, heads
const STYLE_BYTES = 3;

// A typed array of another length, its values copied
function resized<T extends Float64Array | Uint8Array | Int32Array | Uint32Array>(
  values: T,
  length: number,
): T {
  const grown = new (values.constructor as new (length: number) => T)(length);
  grown.set(values);
  return grown;
}

/**
 * ArrowStore
 *
 * Usage:  put() and remove() as arrows change; touchBrick() when a brick moves; bricksArrived()
 *         when a chunk arrives; update() before a frame (the arrows to route again routed, their
 *         instances written), then `instances` and `used` (positions from `origin`) when
 *         `dirty`, the range written from `dirtyFrom` to `dirtyTo`, and clean().
 *
 * The arrows are held in columns (typed arrays, a slot an arrow, grown by doubling), not an
 * object each: 100 000 arrows load in one pass over the snapshot's columns, without garbage. An
 * arrow's fields are made into an object only when asked for one (get, byIdOf).
 */
export class ArrowStore {
  /** The instances, ARROW_INSTANCE_FLOATS each, the first `used` drawn. */
  instances = new Float32Array(FIRST_CAPACITY * ARROW_INSTANCE_FLOATS);
  used = 0;
  /** Whether `instances` changed since the last clean(). */
  dirty = false;
  /** The instances written since clean(): from `dirtyFrom` to `dirtyTo`, excluded. */
  dirtyFrom = Infinity;
  dirtyTo = 0;
  /** The origin the mesh is placed at, a chunk's corner near the view (instances hold theirs). */
  origin = { x: 0, y: 0 };
  /** Grows with every change of what is drawn. */
  edits = 0;

  // The slots used so far, those free again, and the arrows held (deleted ones included)
  private slots = 0;
  private readonly free: number[] = [];
  private held = 0;

  // The columns, a value (or two, one an end) a slot
  private states = new Uint8Array(FIRST_SLOTS);
  private ids = new Float64Array(FIRST_SLOTS);
  private seqs = new Float64Array(FIRST_SLOTS);
  // An end's brick: its id, NaN for a free end or one naming a brick by reference (refBricks)
  private bricks = new Float64Array(FIRST_SLOTS * 2);
  private sides = new Uint8Array(FIRST_SLOTS * 2);
  private ats = new Float64Array(FIRST_SLOTS * 2);
  // How far inside its brick each end lay when last routed (RouteEnd's inset)
  private insets = new Float64Array(FIRST_SLOTS * 2);
  private places = new Float64Array(FIRST_SLOTS * 4);
  private styles = new Uint8Array(FIRST_SLOTS * STYLE_BYTES);
  private routes = new Float64Array(FIRST_SLOTS * ROUTE_FLOATS);
  // The bends of the arrows shaped by hand, x then y, by slot (most arrows have none, so not a
  // column); the routes longer than the column holds, by slot; the array the last routeBase()
  // read a slot's route from
  private readonly bends = new Map<number, Float64Array>();
  private readonly longRoutes = new Map<number, Float64Array>();
  private routeData: Float64Array = this.routes;
  private counts = new Uint8Array(FIRST_SLOTS);
  private firsts = new Int32Array(FIRST_SLOTS);
  private capacities = new Uint8Array(FIRST_SLOTS);
  // The snapshot that last listed each slot (loadSnapshot), and the one loading
  private marks = new Uint32Array(FIRST_SLOTS);
  private loads = 0;

  // The keys: by id for a saved arrow (`a#id`), by reference for one created here
  private readonly byId = new Map<number, number>();
  private readonly byRef = new Map<string, number>();
  private readonly refOf = new Map<number, string>();
  // The ends naming a brick created here by its reference, by slot * 2 + end
  private readonly refBricks = new Map<number, string>();
  // The arrows anchored to each brick: by id (a slot, or several), by reference
  private readonly anchorsById = new Map<number, number | number[]>();
  private readonly anchorsByRef = new Map<string, Set<number>>();
  // The rectangles of the saved bricks arrows are anchored to, by id, as their chunks hold them
  // (a brick changed on the page is read from the live layer first): an index into `boxes`
  private readonly baked = new Map<number, number>();
  private boxes = new Float64Array(FIRST_SLOTS * BOX_FLOATS);
  // The arrows to route again, and those drawn selected, by slot
  private readonly stale = new Set<number>();
  private selected = new Set<number>();
  // The instances no arrow uses
  private unused = 0;
  // While a snapshot loads: no brick looked up one by one, its chunks given after
  private deferring = false;

  /**
   * Args:
   *   - boxOf:  a brick's rectangle from the page's changes (live layer), by id for a saved
   *             brick or by reference for one created here; undefined when the page has none,
   *             null once deleted
   *   - lookup: a saved brick's rectangle from the loaded chunks, by id
   */
  constructor(
    private readonly boxOf: BoxOf,
    private readonly lookup: BakedLookup = () => undefined,
  ) {}

  /** The arrows, deleted ones included, made into entries (for tests and tools, not frames). */
  get all(): ArrowEntry[] {
    const entries: ArrowEntry[] = [];

    for (let slot = 0; slot < this.slots; slot += 1) {
      if (this.states[slot] !== FREE) {
        entries.push(this.entryOf(slot));
      }
    }

    return entries;
  }

  /** The number of arrows held, deleted ones included. */
  get size(): number {
    return this.held;
  }

  /** Whether some arrows wait to be routed again. */
  get pending(): boolean {
    return this.stale.size > 0;
  }

  /** An arrow, by key (`a#id` finds an arrow created here once it has that id). */
  get(key: string): ArrowEntry | undefined {
    const slot = this.slotOf(key);
    return slot === undefined ? undefined : this.entryOf(slot);
  }

  /** An arrow, by id. */
  byIdOf(id: number): ArrowEntry | undefined {
    const slot = this.byId.get(id);
    return slot === undefined ? undefined : this.entryOf(slot);
  }

  /**
   * put
   *
   * Args:
   *   - key:    the arrow's key
   *   - id:     its id, if it has one
   *   - fields: its state now, null once deleted
   *   - seq:    the number of its last change saved or baked, 0 if none is yet
   *
   * Purpose: the arrow held as it is now, routed again at the next update()
   */
  put(key: string, id: number | undefined, fields: PageArrow | null, seq: number): void {
    let slot = this.slotOf(key);

    if (slot === undefined) {
      slot = this.allocate();

      if (key.startsWith('a#')) {
        const own = Number(key.slice(2));
        this.ids[slot] = own;
        this.byId.set(own, slot);
      } else {
        this.byRef.set(key, slot);
        this.refOf.set(slot, key);
      }
    }

    if (id !== undefined) {
      this.ids[slot] = id;
      this.byId.set(id, slot);
    }

    this.seqs[slot] = Math.max(this.seqs[slot] ?? 0, seq);
    this.unanchor(slot);

    if (fields) {
      this.writeFields(slot, fields);
      this.states[slot] = HELD;
      this.anchor(slot);
    } else {
      this.states[slot] = DELETED;
    }

    this.stale.add(slot);
  }

  /**
   * identify
   *
   * Args:    key: an arrow created, by its reference; id: the id the API gave it
   * Purpose: the arrow known by its id from now on (its key stays)
   */
  identify(key: string, id: number): void {
    const slot = this.slotOf(key);

    if (slot !== undefined) {
      this.ids[slot] = id;
      this.byId.set(id, slot);
    }
  }

  /**
   * remove
   *
   * Args:    key: an arrow's
   * Purpose: the arrow no longer held nor drawn
   */
  remove(key: string): void {
    const slot = this.slotOf(key);

    if (slot !== undefined) {
      this.removeSlot(slot);
    }
  }

  /**
   * renameBrick
   *
   * Args:    from: a brick's key (a reference); to: its key now (`#id`, once saved)
   * Purpose: the ends anchored to it name it by its new key
   */
  renameBrick(from: string, to: string): void {
    const slots = this.anchorsByRef.get(from);

    if (!slots) {
      return;
    }

    const id = idOfKey(to);

    for (const slot of [...slots]) {
      this.unanchor(slot);

      for (let end = 0; end < 2; end += 1) {
        if (this.refBricks.get(slot * 2 + end) === from) {
          this.setEndBrick(slot, end, id, id === undefined ? to : undefined);
        }
      }

      this.anchor(slot);
    }
  }

  /**
   * touchBrick
   *
   * Args:    brickKey: a brick that moved, was resized, deleted or made again
   * Purpose: the arrows anchored to it routed again at the next update()
   */
  touchBrick(brickKey: string): void {
    const id = idOfKey(brickKey);

    if (id !== undefined) {
      this.touchId(id);
      return;
    }

    for (const slot of this.anchorsByRef.get(brickKey) ?? []) {
      this.stale.add(slot);
    }
  }

  /**
   * anchoredTo
   *
   * Args:    brickKey: a brick's key
   * Returns: the keys of the arrows with an end anchored to it
   */
  anchoredTo(brickKey: string): string[] {
    const id = idOfKey(brickKey);
    const slots =
      id === undefined ? [...(this.anchorsByRef.get(brickKey) ?? [])] : this.anchoredSlots(id);

    return slots.map((slot) => this.keyOf(slot));
  }

  /**
   * bricksArrived
   *
   * Args:
   *   - cx, cy:    a chunk's place, in chunks
   *   - ids:       its bricks' ids, in its order
   *   - instances: its bricks' instances (positions from its corner)
   *
   * Purpose: the rectangles of its bricks arrows are anchored to kept, and those arrows routed
   * from them at the next update(); the other bricks cost a lookup in a map
   */
  bricksArrived(cx: number, cy: number, ids: Uint32Array, instances: ArrayBuffer): void {
    const floats = new Float32Array(instances);
    const bytes = new Uint8Array(instances);

    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i] ?? 0;

      if (!this.anchorsById.has(id)) {
        continue;
      }

      const at = i * CHUNK_FLOATS;
      const width = floats[at + 2] ?? 0;
      const height = floats[at + 3] ?? 0;

      // A brick the live layer draws has its baked copy hidden (no size): its size from there
      if (width === 0 && height === 0) {
        const box = this.lookup(id);

        if (box) {
          this.keepBox(id, box.x, box.y, box.width, box.height, box.shape ?? 0);
        }
      } else {
        this.keepBox(
          id,
          cx * CHUNK_SIZE + (floats[at] ?? 0),
          cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
          width,
          height,
          shapeAt(bytes, i),
        );
      }

      this.touchId(id);
    }
  }

  /**
   * bakedBox
   *
   * Args:    id: a saved brick's
   * Returns: its rectangle as its chunk holds it, when an arrow is anchored to it and its chunk
   * was loaded; undefined otherwise
   */
  bakedBox(id: number): BrickBox | undefined {
    const index = this.baked.get(id);

    if (index === undefined) {
      return undefined;
    }

    const at = index * BOX_FLOATS;
    return {
      x: this.boxes[at] ?? 0,
      y: this.boxes[at + 1] ?? 0,
      width: this.boxes[at + 2] ?? 0,
      height: this.boxes[at + 3] ?? 0,
      shape: this.boxes[at + 4] ?? 0,
    };
  }

  /**
   * endPlace
   *
   * Args:    fields: an arrow's; which: one of its ends
   * Returns: where that end is now: on its brick's side when the page holds the brick, at its
   * place saved otherwise
   */
  endPlace(fields: PageArrow, which: 'start' | 'end'): { x: number; y: number } {
    const end = fields[which];
    const id = end.brick === null ? NaN : (idOfKey(end.brick) ?? NaN);
    const ref = end.brick !== null && Number.isNaN(id) ? end.brick : undefined;
    const out = which === 'start' ? startEnd : endEnd;

    if (!this.placeEnd(id, ref, end.side, end.at, end.x, end.y, out)) {
      freeEnd(out, end.x, end.y);
    }

    return { x: out.x, y: out.y };
  }

  /**
   * select
   *
   * Args:    keys: the keys selected (bricks' among them, left aside)
   * Purpose: the arrows selected drawn in the selection's colour (docs/specs/arrows.md, Key
   * functionality 7), the others in the ink again
   */
  select(keys: Iterable<string>): void {
    const next = new Set<number>();

    for (const key of keys) {
      const slot = isArrowKey(key) ? this.slotOf(key) : undefined;

      if (slot !== undefined) {
        next.add(slot);
      }
    }

    for (const slot of this.selected) {
      if (!next.has(slot)) {
        this.stale.add(slot);
      }
    }

    for (const slot of next) {
      if (!this.selected.has(slot)) {
        this.stale.add(slot);
      }
    }

    this.selected = next;
  }

  /**
   * update
   *
   * Returns: whether the instances changed
   * Purpose: the arrows to route again routed, their instances written; the buffer packed when
   * too much of it is unused
   */
  update(): boolean {
    if (this.stale.size === 0) {
      return false;
    }

    for (const slot of this.stale) {
      if (this.states[slot] !== FREE) {
        this.reroute(slot);
        this.write(slot);
      }
    }

    this.stale.clear();

    if (this.unused > PACK_AFTER && this.unused * 2 > this.used) {
      this.pack();
    }

    return true;
  }

  /**
   * clean
   *
   * Purpose: the instances written so far taken (uploaded): the range written starts afresh
   */
  clean(): void {
    this.dirty = false;
    this.dirtyFrom = Infinity;
    this.dirtyTo = 0;
  }

  /**
   * setOrigin
   *
   * Args:    x, y: a board point (the view's centre)
   * Purpose: the origin moved to its chunk's corner; nothing written again (each instance holds
   * its own chunk, the mesh adds the chunks between it and the origin)
   */
  setOrigin(x: number, y: number): void {
    const ox = Math.floor(x / CHUNK_SIZE) * CHUNK_SIZE;
    const oy = Math.floor(y / CHUNK_SIZE) * CHUNK_SIZE;

    if (ox !== this.origin.x || oy !== this.origin.y) {
      this.origin = { x: ox, y: oy };
    }
  }

  /**
   * arrowAt
   *
   * Args:    x, y: a board point; reach: how far from a line it may be, in board units
   * Returns: the key of the arrow whose line is nearest the point within `reach`, the one drawn
   * last on a tie; undefined when none is
   */
  arrowAt(x: number, y: number, reach: number): string | undefined {
    const draft = this.byRef.get(DRAFT_KEY);
    let found: number | undefined;
    let nearest = reach;

    for (let slot = 0; slot < this.slots; slot += 1) {
      const count = this.counts[slot] ?? 0;

      if (this.states[slot] !== HELD || count < 2 || slot === draft) {
        continue;
      }

      const base = this.routeBase(slot);
      const distance = routeDistance(this.routeData, base, count, x, y);

      if (distance <= nearest) {
        nearest = distance;
        found = slot;
      }
    }

    return found === undefined ? undefined : this.keyOf(found);
  }

  /**
   * arrowsWithin
   *
   * Args:    rect: a rectangle of the board
   * Returns: the keys of the arrows whose whole route lies within it
   */
  arrowsWithin(rect: Rect): string[] {
    const draft = this.byRef.get(DRAFT_KEY);
    const keys: string[] = [];

    for (let slot = 0; slot < this.slots; slot += 1) {
      const count = this.counts[slot] ?? 0;

      if (this.states[slot] !== HELD || count < 2 || slot === draft) {
        continue;
      }

      const base = this.routeBase(slot);
      const route = this.routeData;
      let inside = true;

      for (let i = 0; i < count && inside; i += 1) {
        const px = route[base + i * 2] ?? 0;
        const py = route[base + i * 2 + 1] ?? 0;
        inside = px >= rect.minX && px <= rect.maxX && py >= rect.minY && py <= rect.maxY;
      }

      if (inside) {
        keys.push(this.keyOf(slot));
      }
    }

    return keys;
  }

  /**
   * loadSnapshot
   *
   * Args:
   *   - snapshot: the arrows baked, read from the API, as columns
   *   - rev:      the last change it holds
   *   - keep:     whether an arrow has a change of the page not saved yet (kept as it is)
   *
   * Purpose: every arrow held as the snapshot has it, unless changed since (by the page, or a
   * later change read live); the arrows it no longer holds, deleted before it, let go. One pass
   * over the columns, no object an arrow; the bricks are read from their chunks after
   * (bricksArrived), not looked up one by one.
   */
  loadSnapshot(snapshot: ArrowColumns, rev: number, keep: (key: string) => boolean): void {
    this.loads += 1;
    this.deferring = true;

    for (let i = 0; i < snapshot.count; i += 1) {
      const id = snapshot.id[i] ?? 0;
      let slot = this.byId.get(id);

      if (slot !== undefined) {
        this.marks[slot] = this.loads;

        if ((this.seqs[slot] ?? 0) > rev || keep(this.keyOf(slot))) {
          continue;
        }

        this.unanchor(slot);
      } else {
        slot = this.allocate();
        this.ids[slot] = id;
        this.byId.set(id, slot);
        this.marks[slot] = this.loads;
      }

      this.readColumns(slot, snapshot, i);
      this.seqs[slot] = Math.max(this.seqs[slot] ?? 0, rev);
      this.states[slot] = HELD;
      this.anchor(slot);
      this.stale.add(slot);
    }

    for (let slot = 0; slot < this.slots; slot += 1) {
      const seq = this.seqs[slot] ?? 0;

      if (
        this.states[slot] !== FREE &&
        this.marks[slot] !== this.loads &&
        !Number.isNaN(this.ids[slot]) &&
        seq <= rev &&
        seq > 0 &&
        !keep(this.keyOf(slot))
      ) {
        this.removeSlot(slot);
      }
    }

    this.deferring = false;
  }

  // The slot of a key: `a#id` by its id, a reference by itself
  private slotOf(key: string): number | undefined {
    return key.startsWith('a#') ? this.byId.get(Number(key.slice(2))) : this.byRef.get(key);
  }

  // The key of a slot: its reference, else `a#id`
  private keyOf(slot: number): string {
    return this.refOf.get(slot) ?? arrowKeyOf(this.ids[slot] ?? 0);
  }

  // A slot's arrow as an entry (its route a view on the routes' column)
  private entryOf(slot: number): ArrowEntry {
    const id = this.ids[slot] ?? NaN;
    const base = this.routeBase(slot);
    const route = this.routeData;

    return {
      key: this.keyOf(slot),
      id: Number.isNaN(id) ? undefined : id,
      fields: this.states[slot] === HELD ? this.fieldsOf(slot) : null,
      seq: this.seqs[slot] ?? 0,
      route: route.subarray(base, base + (route === this.routes ? ROUTE_FLOATS : route.length)),
      count: this.counts[slot] ?? 0,
      insets: [this.insets[slot * 2] ?? 0, this.insets[slot * 2 + 1] ?? 0],
      first: this.firsts[slot] ?? 0,
      capacity: this.capacities[slot] ?? 0,
    };
  }

  // A slot's fields, as the page holds an arrow's
  private fieldsOf(slot: number): PageArrow {
    const end = (e: number): PageArrow['start'] => {
      const brick = this.bricks[slot * 2 + e] ?? NaN;

      return {
        brick: Number.isNaN(brick) ? (this.refBricks.get(slot * 2 + e) ?? null) : keyOf(brick),
        side: this.sides[slot * 2 + e] ?? 0,
        at: this.ats[slot * 2 + e] ?? 0,
        x: this.places[slot * 4 + e * 2] ?? 0,
        y: this.places[slot * 4 + e * 2 + 1] ?? 0,
      };
    };

    return {
      start: end(0),
      end: end(1),
      width: this.styles[slot * STYLE_BYTES] ?? 1,
      dashed: this.styles[slot * STYLE_BYTES + 1] === 1,
      heads: this.styles[slot * STYLE_BYTES + 2] ?? 0,
      bends: Array.from(this.bends.get(slot) ?? []),
    };
  }

  // A slot's columns written from fields
  private writeFields(slot: number, fields: PageArrow): void {
    for (let e = 0; e < 2; e += 1) {
      const end = e === 0 ? fields.start : fields.end;
      const id = end.brick === null ? undefined : idOfKey(end.brick);
      this.setEndBrick(slot, e, id, id === undefined ? (end.brick ?? undefined) : undefined);
      this.sides[slot * 2 + e] = end.side;
      this.ats[slot * 2 + e] = end.at;
      this.places[slot * 4 + e * 2] = end.x;
      this.places[slot * 4 + e * 2 + 1] = end.y;
    }

    this.styles[slot * STYLE_BYTES] = fields.width;
    this.styles[slot * STYLE_BYTES + 1] = fields.dashed ? 1 : 0;
    this.styles[slot * STYLE_BYTES + 2] = fields.heads;

    this.setBends(slot, fields.bends);
  }

  // A slot's bends: kept apart only when there are some
  private setBends(slot: number, bends: ArrayLike<number>): void {
    if (bends.length >= 2) {
      this.bends.set(slot, Float64Array.from(bends));
    } else {
      this.bends.delete(slot);
    }
  }

  // Where a slot's route lies: `routeData` set to its array, the index of its first value returned
  private routeBase(slot: number): number {
    const long = this.longRoutes.get(slot);
    this.routeData = long ?? this.routes;

    return long ? 0 : slot * ROUTE_FLOATS;
  }

  // A slot's columns read from a snapshot's arrow
  private readColumns(slot: number, snapshot: ArrowColumns, i: number): void {
    const flags = snapshot.flags[i] ?? 0;
    const start = snapshot.startBrick[i] ?? 0;
    const end = snapshot.endBrick[i] ?? 0;
    this.setEndBrick(slot, 0, start === 0 ? undefined : start, undefined);
    this.setEndBrick(slot, 1, end === 0 ? undefined : end, undefined);
    this.sides[slot * 2] = flags & 3;
    this.sides[slot * 2 + 1] = (flags >> 2) & 3;
    this.ats[slot * 2] = snapshot.at0[i] ?? 0;
    this.ats[slot * 2 + 1] = snapshot.at1[i] ?? 0;
    this.places[slot * 4] = snapshot.x0[i] ?? 0;
    this.places[slot * 4 + 1] = snapshot.y0[i] ?? 0;
    this.places[slot * 4 + 2] = snapshot.x1[i] ?? 0;
    this.places[slot * 4 + 3] = snapshot.y1[i] ?? 0;
    this.styles[slot * STYLE_BYTES] = flags & 16 ? ARROW_THICK : ARROW_THIN;
    this.styles[slot * STYLE_BYTES + 1] = flags & 32 ? 1 : 0;
    this.styles[slot * STYLE_BYTES + 2] = (flags >> 6) & 3;

    this.setBends(slot, bendsOf(snapshot, i));
  }

  // An end's brick: by id, by reference, or none (a free end)
  private setEndBrick(
    slot: number,
    end: number,
    id: number | undefined,
    ref: string | undefined,
  ): void {
    this.bricks[slot * 2 + end] = id ?? NaN;

    if (ref === undefined) {
      this.refBricks.delete(slot * 2 + end);
    } else {
      this.refBricks.set(slot * 2 + end, ref);
    }
  }

  // A slot taken: a free one again, else a new one (the columns doubled when full)
  private allocate(): number {
    const slot = this.free.pop() ?? this.slots++;

    if (slot >= this.states.length) {
      const length = this.states.length * 2;
      this.states = resized(this.states, length);
      this.ids = resized(this.ids, length);
      this.seqs = resized(this.seqs, length);
      this.bricks = resized(this.bricks, length * 2);
      this.sides = resized(this.sides, length * 2);
      this.ats = resized(this.ats, length * 2);
      this.insets = resized(this.insets, length * 2);
      this.places = resized(this.places, length * 4);
      this.styles = resized(this.styles, length * STYLE_BYTES);
      this.routes = resized(this.routes, length * ROUTE_FLOATS);
      this.counts = resized(this.counts, length);
      this.firsts = resized(this.firsts, length);
      this.capacities = resized(this.capacities, length);
      this.marks = resized(this.marks, length);
    }

    this.states[slot] = DELETED;
    this.ids[slot] = NaN;
    this.seqs[slot] = 0;
    this.counts[slot] = 0;
    this.firsts[slot] = 0;
    this.capacities[slot] = 0;
    this.marks[slot] = 0;
    this.held += 1;

    return slot;
  }

  // A slot let go: not anchored, not drawn, its keys forgotten
  private removeSlot(slot: number): void {
    this.unanchor(slot);
    this.release(slot);
    this.stale.delete(slot);
    this.selected.delete(slot);
    const id = this.ids[slot] ?? NaN;

    if (!Number.isNaN(id) && this.byId.get(id) === slot) {
      this.byId.delete(id);
    }

    const ref = this.refOf.get(slot);

    if (ref !== undefined) {
      this.byRef.delete(ref);
      this.refOf.delete(slot);
    }

    this.refBricks.delete(slot * 2);
    this.refBricks.delete(slot * 2 + 1);
    this.bends.delete(slot);
    this.longRoutes.delete(slot);
    this.states[slot] = FREE;
    this.counts[slot] = 0;
    this.free.push(slot);
    this.held -= 1;
  }

  // The route of a slot's arrow computed from its ends now; none (not drawn) while the page does
  // not hold a brick it is anchored to: routed once from them when their chunks arrive, never
  // drawn first in a shape it will lose
  private reroute(slot: number): void {
    if (
      this.states[slot] !== HELD ||
      !this.endOf(slot, 0, startEnd) ||
      !this.endOf(slot, 1, endEnd)
    ) {
      this.counts[slot] = 0;
      return;
    }

    const bends = this.bends.get(slot);
    const count = routeArrow(routeScratch, startEnd, endEnd, bends, bends ? bends.length >> 1 : 0);
    this.insets[slot * 2] = startEnd.inset;
    this.insets[slot * 2 + 1] = endEnd.inset;

    if (count > MAX_ROUTE_POINTS) {
      let long = this.longRoutes.get(slot);

      if (!long) {
        long = new Float64Array(MAX_SHAPED_POINTS * 2);
        this.longRoutes.set(slot, long);
      }

      long.set(routeScratch.subarray(0, count * 2));
    } else {
      this.longRoutes.delete(slot);
      this.routes.set(routeScratch.subarray(0, count * 2), slot * ROUTE_FLOATS);
    }

    this.counts[slot] = count;
  }

  // A slot's end as the routing takes it; false while the page does not hold its brick
  private endOf(slot: number, end: number, out: RouteEnd): boolean {
    const at = slot * 2 + end;

    return this.placeEnd(
      this.bricks[at] ?? NaN,
      this.refBricks.get(at),
      this.sides[at] ?? 0,
      this.ats[at] ?? 0,
      this.places[slot * 4 + end * 2] ?? 0,
      this.places[slot * 4 + end * 2 + 1] ?? 0,
      out,
    );
  }

  // An end on its brick's side (from the page's changes, else as its chunk holds it), free at
  // its place when it has none or its brick is deleted; false while the page does not hold it
  private placeEnd(
    id: number,
    ref: string | undefined,
    side: number,
    at: number,
    x: number,
    y: number,
    out: RouteEnd,
  ): boolean {
    if (Number.isNaN(id) && ref === undefined) {
      freeEnd(out, x, y);
      return true;
    }

    const live = this.boxOf(ref ?? id);

    if (live === null) {
      freeEnd(out, x, y);
      return true;
    }

    if (live) {
      anchorEnd(out, live.x, live.y, live.width, live.height, side, at, live.shape ?? 0);
      return true;
    }

    const index = Number.isNaN(id) ? undefined : this.baked.get(id);

    if (index === undefined) {
      return false;
    }

    const b = index * BOX_FLOATS;
    anchorEnd(
      out,
      this.boxes[b] ?? 0,
      this.boxes[b + 1] ?? 0,
      this.boxes[b + 2] ?? 0,
      this.boxes[b + 3] ?? 0,
      side,
      at,
      this.boxes[b + 4] ?? 0,
    );
    return true;
  }

  // A saved brick's rectangle kept
  private keepBox(
    id: number,
    x: number,
    y: number,
    width: number,
    height: number,
    shape: number,
  ): void {
    let index = this.baked.get(id);

    if (index === undefined) {
      index = this.baked.size;
      this.baked.set(id, index);

      if (index * BOX_FLOATS >= this.boxes.length) {
        this.boxes = resized(this.boxes, this.boxes.length * 2);
      }
    }

    const at = index * BOX_FLOATS;
    this.boxes[at] = x;
    this.boxes[at + 1] = y;
    this.boxes[at + 2] = width;
    this.boxes[at + 3] = height;
    this.boxes[at + 4] = shape;
  }

  // The arrows anchored to a saved brick routed again at the next update()
  private touchId(id: number): void {
    const anchored = this.anchorsById.get(id);

    if (typeof anchored === 'number') {
      this.stale.add(anchored);
    } else if (anchored) {
      for (const slot of anchored) {
        this.stale.add(slot);
      }
    }
  }

  // The slots anchored to a saved brick
  private anchoredSlots(id: number): number[] {
    const anchored = this.anchorsById.get(id);
    return anchored === undefined ? [] : typeof anchored === 'number' ? [anchored] : [...anchored];
  }

  // The slot listed under the bricks its ends are anchored to (a held arrow's only)
  private anchor(slot: number): void {
    for (let end = 0; end < 2; end += 1) {
      const id = this.bricks[slot * 2 + end] ?? NaN;
      const ref = this.refBricks.get(slot * 2 + end);

      if (!Number.isNaN(id)) {
        this.anchorId(id, slot);
      } else if (ref !== undefined) {
        let slots = this.anchorsByRef.get(ref);

        if (!slots) {
          slots = new Set();
          this.anchorsByRef.set(ref, slots);
        }

        slots.add(slot);
      }
    }
  }

  // The slot listed under a saved brick; the brick, anchored for the first time, looked up in
  // the loaded chunks (not while a snapshot loads: its chunks are read after, in one pass)
  private anchorId(id: number, slot: number): void {
    const anchored = this.anchorsById.get(id);

    if (anchored === undefined) {
      this.anchorsById.set(id, slot);

      if (!this.deferring && !this.baked.has(id)) {
        const box = this.lookup(id);

        if (box) {
          this.keepBox(id, box.x, box.y, box.width, box.height, box.shape ?? 0);
        }
      }
    } else if (typeof anchored === 'number') {
      if (anchored !== slot) {
        this.anchorsById.set(id, [anchored, slot]);
      }
    } else if (!anchored.includes(slot)) {
      anchored.push(slot);
    }
  }

  // The slot no longer listed under the bricks its ends are anchored to
  private unanchor(slot: number): void {
    if (this.states[slot] !== HELD) {
      return;
    }

    for (let end = 0; end < 2; end += 1) {
      const id = this.bricks[slot * 2 + end] ?? NaN;
      const ref = this.refBricks.get(slot * 2 + end);

      if (!Number.isNaN(id)) {
        const anchored = this.anchorsById.get(id);

        if (anchored === slot) {
          this.anchorsById.delete(id);
        } else if (Array.isArray(anchored)) {
          const left = anchored.filter((other) => other !== slot);
          this.anchorsById.set(id, left.length === 1 ? (left[0] ?? slot) : left);
        }
      } else if (ref !== undefined) {
        const slots = this.anchorsByRef.get(ref);
        slots?.delete(slot);

        if (slots?.size === 0) {
          this.anchorsByRef.delete(ref);
        }
      }
    }
  }

  // The slot's instances written in its range, moved to the buffer's end when it grew
  private write(slot: number): void {
    // Read first: routeBase() sets the array the route lies in
    const base = this.routeBase(slot);
    const count =
      this.states[slot] === HELD
        ? emit(
            this.routeData,
            base,
            this.counts[slot] ?? 0,
            this.styles[slot * STYLE_BYTES] ?? 1,
            this.styles[slot * STYLE_BYTES + 1] === 1,
            this.styles[slot * STYLE_BYTES + 2] ?? 0,
            this.selected.has(slot),
          )
        : 0;

    if (count > (this.capacities[slot] ?? 0)) {
      this.release(slot);
      this.firsts[slot] = this.used;
      // Room for a bend more, so a route that changes a little stays where it is
      const capacity = Math.min(MAX_INSTANCES, count + 2);
      this.capacities[slot] = capacity;
      this.grow(this.used + capacity);
      this.used += capacity;
    }

    const first = this.firsts[slot] ?? 0;
    const capacity = this.capacities[slot] ?? 0;

    if (capacity === 0) {
      return;
    }

    this.instances.set(
      scratch.subarray(0, count * ARROW_INSTANCE_FLOATS),
      first * ARROW_INSTANCE_FLOATS,
    );

    for (let i = count; i < capacity; i += 1) {
      this.instances[(first + i) * ARROW_INSTANCE_FLOATS + 8] = KIND_NONE;
    }

    this.written(first, first + capacity);
  }

  // Instances changed, from `from` to `to` excluded
  private written(from: number, to: number): void {
    this.dirty = true;
    this.dirtyFrom = Math.min(this.dirtyFrom, from);
    this.dirtyTo = Math.max(this.dirtyTo, to);
    this.edits += 1;
  }

  // The slot's range given up, its instances drawing nothing
  private release(slot: number): void {
    const first = this.firsts[slot] ?? 0;
    const capacity = this.capacities[slot] ?? 0;

    for (let i = 0; i < capacity; i += 1) {
      this.instances[(first + i) * ARROW_INSTANCE_FLOATS + 8] = KIND_NONE;
    }

    if (capacity > 0) {
      this.written(first, first + capacity);
    }

    this.unused += capacity;
    this.capacities[slot] = 0;
  }

  // Every arrow written again from the buffer's start, without the ranges unused
  private pack(): void {
    this.used = 0;
    this.unused = 0;

    for (let slot = 0; slot < this.slots; slot += 1) {
      this.capacities[slot] = 0;

      if (this.states[slot] !== FREE) {
        this.write(slot);
      }
    }

    this.written(0, this.used);
  }

  // Room for this many instances
  private grow(needed: number): void {
    if (needed * ARROW_INSTANCE_FLOATS <= this.instances.length) {
      return;
    }

    let length = this.instances.length * 2;

    while (needed * ARROW_INSTANCE_FLOATS > length) {
      length *= 2;
    }

    const grown = new Float32Array(length);
    grown.set(this.instances);
    this.instances = grown;
  }
}

/** The key of the arrow being drawn (docs/specs/arrows.md, Key functionality 4): never saved. */
export const DRAFT_KEY = 'a:draft';

// A saved brick's id from its key (`#id`), undefined for a reference
function idOfKey(key: string): number | undefined {
  return key.startsWith('#') ? Number(key.slice(1)) : undefined;
}

/**
 * pageArrowOf
 *
 * Args:    fields: an arrow as the API gives it (its ends' bricks by id)
 * Returns: the arrow as the page holds it (its ends' bricks by key)
 */
export function pageArrowOf(fields: ArrowFields): PageArrow {
  return {
    ...fields,
    start: {
      ...fields.start,
      brick: fields.start.brick === null ? null : keyOf(fields.start.brick),
    },
    end: { ...fields.end, brick: fields.end.brick === null ? null : keyOf(fields.end.brick) },
    bends: [...fields.bends],
  };
}

/**
 * sameArrow
 *
 * Args:    a, b: two arrows' fields, null for none
 * Returns: whether they are the same
 */
export function sameArrow(a: PageArrow | null, b: PageArrow | null): boolean {
  return a === null || b === null ? a === b : JSON.stringify(a) === JSON.stringify(b);
}

// An arrow's instances written into `scratch` from its route (`n` points from `base` in
// `route`), positions from the origin; their number
function emit(
  route: Float64Array,
  base: number,
  n: number,
  width: number,
  dashed: boolean,
  heads: number,
  selected: boolean,
): number {
  if (n < 2) {
    return 0;
  }

  const stroke = strokeWidth(width);
  const length = headLength(stroke);
  const half = headHalf(stroke);
  const flags = (dashed ? 1 : 0) | (selected ? 2 : 0);
  const px = (i: number): number => route[base + i * 2] ?? 0;
  const py = (i: number): number => route[base + i * 2 + 1] ?? 0;
  // Positions from the corner of the chunk of the arrow's start, that chunk given with them:
  // exact in float32 there, and the same whatever the view (the shader adds the chunks between
  // it and the view's), so a pan writes nothing
  const cellX = Math.floor(px(0) / CHUNK_SIZE);
  const cellY = Math.floor(py(0) / CHUNK_SIZE);
  const ox = cellX * CHUNK_SIZE;
  const oy = cellY * CHUNK_SIZE;

  for (let i = 0; i < n - 1; i += 1) {
    lengths[i] = Math.abs(px(i + 1) - px(i)) + Math.abs(py(i + 1) - py(i));
  }

  // Each corner's radius; the line drawn short of a head, which covers its end
  radii[0] = (heads & HEAD_START) !== 0 ? Math.min(length * 0.7, lengths[0] ?? 0) : 0;
  radii[n - 1] = (heads & HEAD_END) !== 0 ? Math.min(length * 0.7, lengths[n - 2] ?? 0) : 0;

  for (let i = 1; i < n - 1; i += 1) {
    radii[i] = Math.min(ARROW_RADIUS, (lengths[i - 1] ?? 0) / 2, (lengths[i] ?? 0) / 2);
  }

  let count = 0;
  let along = 0;
  const put = (
    kind: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    cx: number,
    cy: number,
    phase: number,
    extra: number,
    extra2: number,
  ): void => {
    const at = count * ARROW_INSTANCE_FLOATS;
    scratch[at] = x0 - ox;
    scratch[at + 1] = y0 - oy;
    // A head's second pair is its direction, not a place
    scratch[at + 2] = kind === KIND_HEAD ? x1 : x1 - ox;
    scratch[at + 3] = kind === KIND_HEAD ? y1 : y1 - oy;
    scratch[at + 4] = cx - ox;
    scratch[at + 5] = cy - oy;
    scratch[at + 6] = phase;
    scratch[at + 7] = stroke;
    scratch[at + 8] = kind;
    scratch[at + 9] = flags;
    scratch[at + 10] = extra;
    scratch[at + 11] = extra2;
    scratch[at + 12] = cellX;
    scratch[at + 13] = cellY;
    count += 1;
  };

  for (let i = 0; i < n - 1; i += 1) {
    const segment = lengths[i] ?? 0;

    if (segment <= 0) {
      continue;
    }

    const dx = (px(i + 1) - px(i)) / segment;
    const dy = (py(i + 1) - py(i)) / segment;
    const from = radii[i] ?? 0;
    const to = radii[i + 1] ?? 0;
    const sx = px(i) + dx * from;
    const sy = py(i) + dy * from;
    const ex = px(i + 1) - dx * to;
    const ey = py(i + 1) - dy * to;
    along += i === 0 ? from : 0;
    const piece = Math.max(0, segment - from - to);

    if (piece > 0) {
      put(KIND_SEGMENT, sx, sy, ex, ey, 0, 0, along, 0, 0);
    }

    along += piece;

    // The corner after it, a quarter circle from the end of this piece to the next one's start
    if (i < n - 2 && to > 0) {
      const next = lengths[i + 1] ?? 0;

      if (next > 0) {
        const nx = (px(i + 2) - px(i + 1)) / next;
        const ny = (py(i + 2) - py(i + 1)) / next;
        put(
          KIND_ARC,
          ex,
          ey,
          px(i + 1) + nx * to,
          py(i + 1) + ny * to,
          ex + nx * to,
          ey + ny * to,
          along,
          to,
          0,
        );
        along += (to * Math.PI) / 2;
      }
    }
  }

  // The heads: a filled triangle, its tip on the end, pointing out along the route
  const head = (tip: number, from: number): void => {
    const tx = px(tip);
    const ty = py(tip);
    const span = Math.abs(tx - px(from)) + Math.abs(ty - py(from));

    if (span <= 0) {
      return;
    }

    put(KIND_HEAD, tx, ty, (tx - px(from)) / span, (ty - py(from)) / span, 0, 0, 0, half, length);
  };

  if ((heads & HEAD_START) !== 0) {
    head(0, 1);
  }

  if ((heads & HEAD_END) !== 0) {
    head(n - 1, n - 2);
  }

  return count;
}

// The distance from a point to a route's line, in board units
function routeDistance(
  route: Float64Array,
  base: number,
  count: number,
  x: number,
  y: number,
): number {
  let nearest = Infinity;

  for (let i = 0; i < count - 1; i += 1) {
    const x0 = route[base + i * 2] ?? 0;
    const y0 = route[base + i * 2 + 1] ?? 0;
    const x1 = route[base + i * 2 + 2] ?? 0;
    const y1 = route[base + i * 2 + 3] ?? 0;
    const cx = Math.min(Math.max(x, Math.min(x0, x1)), Math.max(x0, x1));
    const cy = Math.min(Math.max(y, Math.min(y0, y1)), Math.max(y0, y1));
    nearest = Math.min(nearest, Math.hypot(x - cx, y - cy));
  }

  return nearest;
}

/** The sides, for the anchors drawn: their middles' places along them. */
export const SIDES = [SIDE_N, SIDE_E, SIDE_S, SIDE_W] as const;
