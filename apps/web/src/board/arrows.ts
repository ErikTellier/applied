// The arrows the page holds (docs/specs/arrows.md, Front): the snapshot's, those changed since
// (other pages' and the page's own), and the one being drawn; each arrow's route, computed from
// its ends (arrow-route.ts) when they change, never stored; the arrows anchored to each brick, to
// route them again when it moves; and the instances the arrows' mesh draws (board-arrows.ts):
// for each arrow its straight pieces, its rounded corners and its heads, written again only for
// an arrow routed again. Pure bookkeeping on the CPU, unit tested; the renderer sends `instances`
// to the GPU when `dirty`.
import { BORDER_WIDTHS } from '@applied/contracts/brick';
import {
  HEAD_END,
  HEAD_START,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
  type ArrowFields,
  type Arrows,
} from '@applied/contracts/arrow';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { anchorEnd, freeEnd, MAX_ROUTE_POINTS, routeArrow, routeEnd } from './arrow-route.js';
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
 * (kind, flags, radius or head's half width, head's length); the flags: dashed (1), selected (2,
 * drawn in the selection's colour). */
export const ARROW_INSTANCE_FLOATS = 12;

/** The kinds of instances: a straight piece, a corner (a quarter circle), a head, nothing. */
export const KIND_SEGMENT = 0;
export const KIND_ARC = 1;
export const KIND_HEAD = 2;
export const KIND_NONE = 3;

// The most instances an arrow draws: its pieces, its corners and its two heads
const MAX_INSTANCES = MAX_ROUTE_POINTS * 2 + 2;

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
 * Usage:  a brick's rectangle as the arrows read it.
 */
export interface BrickBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * BoxOf
 *
 * Usage:  a brick's rectangle now, by key: null once deleted, undefined when the page does not
 * hold it (its chunk not loaded yet).
 */
export type BoxOf = (brickKey: string) => BrickBox | null | undefined;

/**
 * ArrowEntry
 *
 * Usage:  an arrow of the page: its key (`a#id`, or its reference), its id once known, its fields
 * (null once deleted), the number of its last change saved or baked (0 while none is), its route
 * (`count` points, x then y), and its range of instances.
 */
export interface ArrowEntry {
  key: string;
  id: number | undefined;
  fields: PageArrow | null;
  seq: number;
  route: Float64Array;
  count: number;
  first: number;
  capacity: number;
}

// The routing's ends and the instances of one arrow, written in place
const startEnd = routeEnd();
const endEnd = routeEnd();
const scratch = new Float32Array(MAX_INSTANCES * ARROW_INSTANCE_FLOATS);
const lengths = new Float64Array(MAX_ROUTE_POINTS);
const radii = new Float64Array(MAX_ROUTE_POINTS);

/**
 * ArrowStore
 *
 * Usage:  put() and remove() as arrows change; touchBrick() when a brick moves; update() before
 *         a frame (the arrows to route again routed, their instances written), then `instances`
 *         and `used` (positions from `origin`) when `dirty`.
 */
export class ArrowStore {
  /** The instances, ARROW_INSTANCE_FLOATS each, the first `used` drawn. */
  instances = new Float32Array(FIRST_CAPACITY * ARROW_INSTANCE_FLOATS);
  used = 0;
  /** Whether `instances` changed since the last frame. */
  dirty = false;
  /** The origin of the instances' positions, a chunk's corner near the view. */
  origin = { x: 0, y: 0 };
  /** Grows with every change of what is drawn. */
  edits = 0;

  private readonly entries = new Map<string, ArrowEntry>();
  private readonly byId = new Map<number, ArrowEntry>();
  // The arrows anchored to each brick, by its key
  private readonly anchors = new Map<string, Set<string>>();
  // The arrows to route again, and those with an end whose brick the page does not hold yet
  private readonly stale = new Set<string>();
  private readonly unresolved = new Set<string>();
  // The instances no arrow uses
  private unused = 0;
  // The arrows drawn selected
  private selected = new Set<string>();

  constructor(private readonly boxOf: BoxOf) {}

  /** The arrows, deleted ones included. */
  get all(): IterableIterator<ArrowEntry> {
    return this.entries.values();
  }

  /** The number of arrows held, deleted ones included. */
  get size(): number {
    return this.entries.size;
  }

  /** Whether some arrows wait to be routed again. */
  get pending(): boolean {
    return this.stale.size > 0;
  }

  /** An arrow, by key. */
  get(key: string): ArrowEntry | undefined {
    return this.entries.get(key);
  }

  /** An arrow, by id. */
  byIdOf(id: number): ArrowEntry | undefined {
    return this.byId.get(id);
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
    let entry = this.entries.get(key);

    if (!entry) {
      entry = {
        key,
        id,
        fields: null,
        seq,
        route: new Float64Array(MAX_ROUTE_POINTS * 2),
        count: 0,
        first: 0,
        capacity: 0,
      };
      this.entries.set(key, entry);
    }

    if (id !== undefined) {
      entry.id = id;
      this.byId.set(id, entry);
    }

    this.unanchor(entry);
    entry.seq = Math.max(entry.seq, seq);
    entry.fields = fields;
    this.anchor(entry);
    this.stale.add(key);
  }

  /**
   * identify
   *
   * Args:    key: an arrow created, by its reference; id: the id the API gave it
   * Purpose: the arrow known by its id from now on (its key stays)
   */
  identify(key: string, id: number): void {
    const entry = this.entries.get(key);

    if (entry) {
      entry.id = id;
      this.byId.set(id, entry);
    }
  }

  /**
   * remove
   *
   * Args:    key: an arrow's
   * Purpose: the arrow no longer held nor drawn
   */
  remove(key: string): void {
    const entry = this.entries.get(key);

    if (!entry) {
      return;
    }

    this.unanchor(entry);
    this.release(entry);
    this.entries.delete(key);
    this.stale.delete(key);
    this.unresolved.delete(key);

    if (entry.id !== undefined && this.byId.get(entry.id) === entry) {
      this.byId.delete(entry.id);
    }
  }

  /**
   * renameBrick
   *
   * Args:    from: a brick's key (a reference); to: its key now (`#id`, once saved)
   * Purpose: the ends anchored to it name it by its new key
   */
  renameBrick(from: string, to: string): void {
    const keys = this.anchors.get(from);

    if (!keys) {
      return;
    }

    for (const key of [...keys]) {
      const entry = this.entries.get(key);
      const fields = entry?.fields;

      if (!entry || !fields) {
        continue;
      }

      this.unanchor(entry);
      entry.fields = {
        ...fields,
        start: fields.start.brick === from ? { ...fields.start, brick: to } : fields.start,
        end: fields.end.brick === from ? { ...fields.end, brick: to } : fields.end,
      };
      this.anchor(entry);
    }
  }

  /**
   * touchBrick
   *
   * Args:    brickKey: a brick that moved, was resized, deleted or made again
   * Purpose: the arrows anchored to it routed again at the next update()
   */
  touchBrick(brickKey: string): void {
    const keys = this.anchors.get(brickKey);

    if (keys) {
      for (const key of keys) {
        this.stale.add(key);
      }
    }
  }

  /**
   * anchoredTo
   *
   * Args:    brickKey: a brick's key
   * Returns: the keys of the arrows with an end anchored to it
   */
  anchoredTo(brickKey: string): string[] {
    return [...(this.anchors.get(brickKey) ?? [])];
  }

  /**
   * retryUnresolved
   *
   * Purpose: the arrows with an end whose brick the page did not hold routed again (a chunk
   * arrived)
   */
  retryUnresolved(): void {
    for (const key of this.unresolved) {
      this.stale.add(key);
    }
  }

  /**
   * endPlace
   *
   * Args:    fields: an arrow's; which: one of its ends
   * Returns: where that end is now: on its brick's side when the page holds the brick, at its
   * place saved otherwise
   */
  endPlace(fields: PageArrow, which: 'start' | 'end'): { x: number; y: number } {
    const end = this.routeEndOf(fields[which], which === 'start' ? startEnd : endEnd);
    return { x: end.x, y: end.y };
  }

  /**
   * select
   *
   * Args:    keys: the keys selected (bricks' among them, left aside)
   * Purpose: the arrows selected drawn in the selection's colour (docs/specs/arrows.md, Key
   * functionality 7), the others in the ink again
   */
  select(keys: Iterable<string>): void {
    const next = new Set<string>();

    for (const key of keys) {
      if (this.entries.has(key)) {
        next.add(key);
      }
    }

    for (const key of this.selected) {
      if (!next.has(key)) {
        this.stale.add(key);
      }
    }

    for (const key of next) {
      if (!this.selected.has(key)) {
        this.stale.add(key);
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

    for (const key of this.stale) {
      const entry = this.entries.get(key);

      if (entry) {
        this.reroute(entry);
        this.write(entry);
      }
    }

    this.stale.clear();

    if (this.unused > PACK_AFTER && this.unused * 2 > this.used) {
      this.pack();
    }

    return true;
  }

  /**
   * setOrigin
   *
   * Args:    x, y: a board point (the view's centre)
   * Purpose: the origin moved to its chunk's corner, every arrow written again from there, so
   * float32 keeps their places exact near the view; nothing when it is the same chunk
   */
  setOrigin(x: number, y: number): void {
    const ox = Math.floor(x / CHUNK_SIZE) * CHUNK_SIZE;
    const oy = Math.floor(y / CHUNK_SIZE) * CHUNK_SIZE;

    if (ox === this.origin.x && oy === this.origin.y) {
      return;
    }

    this.origin = { x: ox, y: oy };

    for (const entry of this.entries.values()) {
      this.write(entry);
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
    let found: string | undefined;
    let nearest = reach;

    for (const entry of this.entries.values()) {
      if (!entry.fields || entry.count < 2 || isDraft(entry.key)) {
        continue;
      }

      const distance = routeDistance(entry.route, entry.count, x, y);

      if (distance <= nearest) {
        nearest = distance;
        found = entry.key;
      }
    }

    return found;
  }

  /**
   * arrowsWithin
   *
   * Args:    rect: a rectangle of the board
   * Returns: the keys of the arrows whose whole route lies within it
   */
  arrowsWithin(rect: Rect): string[] {
    const keys: string[] = [];

    for (const entry of this.entries.values()) {
      if (!entry.fields || entry.count < 2 || isDraft(entry.key)) {
        continue;
      }

      let inside = true;

      for (let i = 0; i < entry.count && inside; i += 1) {
        const px = entry.route[i * 2] ?? 0;
        const py = entry.route[i * 2 + 1] ?? 0;
        inside = px >= rect.minX && px <= rect.maxX && py >= rect.minY && py <= rect.maxY;
      }

      if (inside) {
        keys.push(entry.key);
      }
    }

    return keys;
  }

  /**
   * loadSnapshot
   *
   * Args:
   *   - snapshot: the arrows baked, read from the API
   *   - rev:      the last change it holds
   *   - keep:     whether an arrow has a change of the page not saved yet (kept as it is)
   *
   * Purpose: every arrow held as the snapshot has it, unless changed since (by the page, or a
   * later change read live); the arrows it no longer holds, deleted before it, let go
   */
  loadSnapshot(snapshot: Arrows, rev: number, keep: (key: string) => boolean): void {
    const seen = new Set<number>();

    snapshot.ids.forEach((id, i) => {
      const fields = snapshot.arrows[i];
      seen.add(id);

      if (!fields) {
        return;
      }

      const entry = this.byId.get(id);

      if (entry && (keep(entry.key) || entry.seq > rev)) {
        return;
      }

      this.put(entry?.key ?? arrowKeyOf(id), id, pageArrowOf(fields), rev);
    });

    for (const entry of [...this.entries.values()]) {
      if (
        entry.id !== undefined &&
        !seen.has(entry.id) &&
        entry.seq <= rev &&
        entry.seq > 0 &&
        !keep(entry.key)
      ) {
        this.remove(entry.key);
      }
    }
  }

  // The route of an arrow computed from its ends now
  private reroute(entry: ArrowEntry): void {
    const fields = entry.fields;

    if (!fields) {
      entry.count = 0;
      this.unresolved.delete(entry.key);
      return;
    }

    // Whether the page holds every brick its ends are anchored to
    const holds = (brick: string | null): boolean =>
      brick === null || this.boxOf(brick) !== undefined;

    if (holds(fields.start.brick) && holds(fields.end.brick)) {
      this.unresolved.delete(entry.key);
    } else {
      this.unresolved.add(entry.key);
    }

    const start = this.routeEndOf(fields.start, startEnd);
    const end = this.routeEndOf(fields.end, endEnd);
    entry.count = routeArrow(entry.route, start, end);
  }

  // An end as the routing takes it: on its brick's side, or free at its place
  private routeEndOf(end: PageArrow['start'], out: typeof startEnd): typeof startEnd {
    const box = end.brick === null ? undefined : this.boxOf(end.brick);

    if (box) {
      return anchorEnd(out, box.x, box.y, box.width, box.height, end.side, end.at);
    }

    return freeEnd(out, end.x, end.y);
  }

  // The arrow's instances written in its range, moved to the buffer's end when it grew
  private write(entry: ArrowEntry): void {
    const count = entry.fields
      ? emit(entry, this.origin.x, this.origin.y, this.selected.has(entry.key))
      : 0;

    if (count > entry.capacity) {
      this.release(entry);
      entry.first = this.used;
      // Room for a bend more, so a route that changes a little stays where it is
      entry.capacity = Math.min(MAX_INSTANCES, count + 2);
      this.grow(this.used + entry.capacity);
      this.used += entry.capacity;
    }

    const at = entry.first * ARROW_INSTANCE_FLOATS;
    this.instances.set(scratch.subarray(0, count * ARROW_INSTANCE_FLOATS), at);

    for (let i = count; i < entry.capacity; i += 1) {
      this.instances[(entry.first + i) * ARROW_INSTANCE_FLOATS + 8] = KIND_NONE;
    }

    this.dirty = true;
    this.edits += 1;
  }

  // The arrow's range given up, its instances drawing nothing
  private release(entry: ArrowEntry): void {
    for (let i = 0; i < entry.capacity; i += 1) {
      this.instances[(entry.first + i) * ARROW_INSTANCE_FLOATS + 8] = KIND_NONE;
    }

    this.unused += entry.capacity;
    entry.capacity = 0;
    this.dirty = true;
    this.edits += 1;
  }

  // Every arrow written again from the buffer's start, without the ranges unused
  private pack(): void {
    this.used = 0;
    this.unused = 0;

    for (const entry of this.entries.values()) {
      entry.capacity = 0;
      this.write(entry);
    }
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

  private anchor(entry: ArrowEntry): void {
    for (const brick of bricksOf(entry.fields)) {
      let keys = this.anchors.get(brick);

      if (!keys) {
        keys = new Set();
        this.anchors.set(brick, keys);
      }

      keys.add(entry.key);
    }
  }

  private unanchor(entry: ArrowEntry): void {
    for (const brick of bricksOf(entry.fields)) {
      const keys = this.anchors.get(brick);
      keys?.delete(entry.key);

      if (keys?.size === 0) {
        this.anchors.delete(brick);
      }
    }
  }
}

/** The key of the arrow being drawn (docs/specs/arrows.md, Key functionality 4): never saved. */
export const DRAFT_KEY = 'a:draft';

const isDraft = (key: string): boolean => key === DRAFT_KEY;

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
    offsets: [...fields.offsets],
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

// The bricks an arrow's ends are anchored to
function bricksOf(fields: PageArrow | null): string[] {
  if (!fields) {
    return [];
  }

  const bricks: string[] = [];

  if (fields.start.brick !== null) {
    bricks.push(fields.start.brick);
  }

  if (fields.end.brick !== null && fields.end.brick !== fields.start.brick) {
    bricks.push(fields.end.brick);
  }

  return bricks;
}

// The arrow's instances written into `scratch`, positions from the origin; their number
function emit(entry: ArrowEntry, ox: number, oy: number, selected: boolean): number {
  const fields = entry.fields;
  const route = entry.route;
  const n = entry.count;

  if (!fields || n < 2) {
    return 0;
  }

  const stroke = strokeWidth(fields.width);
  const length = headLength(stroke);
  const half = headHalf(stroke);
  const flags = (fields.dashed ? 1 : 0) | (selected ? 2 : 0);
  const px = (i: number): number => route[i * 2] ?? 0;
  const py = (i: number): number => route[i * 2 + 1] ?? 0;

  for (let i = 0; i < n - 1; i += 1) {
    lengths[i] = Math.abs(px(i + 1) - px(i)) + Math.abs(py(i + 1) - py(i));
  }

  // Each corner's radius; the line drawn short of a head, which covers its end
  radii[0] = (fields.heads & HEAD_START) !== 0 ? Math.min(length * 0.7, lengths[0] ?? 0) : 0;
  radii[n - 1] = (fields.heads & HEAD_END) !== 0 ? Math.min(length * 0.7, lengths[n - 2] ?? 0) : 0;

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

  if ((fields.heads & HEAD_START) !== 0) {
    head(0, 1);
  }

  if ((fields.heads & HEAD_END) !== 0) {
    head(n - 1, n - 2);
  }

  return count;
}

// The distance from a point to a route's line, in board units
function routeDistance(route: Float64Array, count: number, x: number, y: number): number {
  let nearest = Infinity;

  for (let i = 0; i < count - 1; i += 1) {
    const x0 = route[i * 2] ?? 0;
    const y0 = route[i * 2 + 1] ?? 0;
    const x1 = route[i * 2 + 2] ?? 0;
    const y1 = route[i * 2 + 3] ?? 0;
    const cx = Math.min(Math.max(x, Math.min(x0, x1)), Math.max(x0, x1));
    const cy = Math.min(Math.max(y, Math.min(y0, y1)), Math.max(y0, y1));
    nearest = Math.min(nearest, Math.hypot(x - cx, y - cy));
  }

  return nearest;
}

/** The sides, for the anchors drawn: their middles' places along them. */
export const SIDES = [SIDE_N, SIDE_E, SIDE_S, SIDE_W] as const;
