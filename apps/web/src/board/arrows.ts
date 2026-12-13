// The arrows the page holds (docs/specs/arrows.md, Front): the snapshot's, those changed since
// (other pages' and the page's own), and the one being drawn; each arrow's route, computed from
// its ends and its bends (arrow-route.ts, docs/specs/arrow-shaping.md) when they change, never
// stored; the arrows anchored to each brick, to
// route them again when it moves; and the instances the arrows' mesh draws (board-arrows.ts):
// for each arrow its straight pieces, its rounded corners and its heads, written again only for
// an arrow routed again; a curve (docs/specs/arrow-heads-and-curves.md) as quadratic pieces, its
// heads of fourteen kinds (arrow-heads.ts). Each label (docs/specs/arrow-text.md) is laid out when its text changes
// and placed on its route when the route does, at its place along the route's length; the line is
// cut around it, its pieces written as the parts outside the label's box. Pure bookkeeping on the
// CPU, unit tested; the renderer sends `instances` to the GPU when `dirty`. The elbows near the
// view go around the bricks in their way (docs/specs/routing-around-bricks.md): each one's search
// window kept and listed in a grid, so a brick moved routes again the arrows it may block or free,
// within a budget per update, the others waiting on their route. On a Database page a relation
// is drawn as workbench's (docs/specs/database-tables.md, items 9 and 10): grey and thin, its
// corners rounder, its heads the pills `1` and `N`, its ends on the sides of their rows that face
// each other whatever the sides saved, its inner segments in lanes (arrow-lanes.ts); hovered or
// selected, in the accent.
import { BORDER_WIDTHS, NO_GROUPS } from '@applied/contracts/brick';
import {
  ARROW_TEXT_SIZE,
  ARROW_THICK,
  ARROW_THIN,
  HEAD_DOT,
  HEAD_NONE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
  LABEL_MIDDLE,
  bendsOf,
  groupsOf,
  textOf,
  type ArrowColumns,
  type ArrowFields,
} from '@applied/contracts/arrow';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { ROLE_RELATION } from '../diagrams/database.js';
import { endMinimum, pairsOf, readRelation, type TableDef } from '../diagrams/database-model.js';
import { headerAt } from '../diagrams/database-layout.js';
import { facingSides, relationOfText } from '../diagrams/database-relations.js';
import { endOfHead, headOf, normalHead, rowMiddles, selfLoop } from '../diagrams/relation-ends.js';
import { ROLE_VIEW_READ } from '../diagrams/database-view-links.js';
import {
  HEAD_BACK,
  HEAD_REACH,
  headScale,
  RELATION_RADIUS,
  RELATION_WIDTH,
} from './arrow-heads.js';
import { Lanes } from './arrow-lanes.js';
import type { Obstacles } from './arrow-obstacles.js';
import {
  anchorEnd,
  curvePoint,
  curveTangent,
  flattenCurve,
  FREE as FREE_END,
  freeEnd,
  MAX_ANY_ROUTE_POINTS,
  MAX_BENDS_PIECES,
  MAX_FLAT_POINTS,
  MAX_ROUTE_POINTS,
  MAX_SHAPED_POINTS,
  routeArrow,
  routeEnd,
  takeDeferred,
  routeWindow,
  type RouteEnd,
} from './arrow-route.js';
import { ANGLE_FLOAT, INSTANCE_BYTES, lookAt, shapeAt } from './gpu-layout.js';
import { keyOf } from './live-layer.js';
import type { Rect } from './rect.js';
import { layoutLabel, type LabelLayout, type Measure } from './text-layout.js';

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
 * that chunk's corner; the flags: dashed (1), selected (2, drawn in the selection's colour), the
 * colour's index in BRICK_COLORS (bits 2–4, docs/specs/diamond-and-colours.md). */
export const ARROW_INSTANCE_FLOATS = 14;

/** The kinds of instances: a straight piece, a corner (a quarter circle), a head, nothing, a
 * curve's quadratic piece. A head's instance holds its kind in the phase's float (aMore.z), its
 * scale and its reach in aKind.z and w; a quadratic piece its control point in aMore.xy and its
 * length in aKind.z. */
export const KIND_SEGMENT = 0;
export const KIND_ARC = 1;
export const KIND_HEAD = 2;
export const KIND_NONE = 3;
export const KIND_QUAD = 4;

// The most ranges of instances sent apart in a frame; past them, a range written joins the
// nearest one
const MAX_DIRTY_RANGES = 256;

// The most instances an arrow draws: an elbow's pieces (one more where its label cuts one in two)
// and corners, or a curve's quadratic pieces (QUADS_A_PIECE a cubic piece, a few more where its
// label cuts them), and its two heads
const QUADS_A_PIECE = 8;

// The farthest a curve's quadratic pieces stray from it, in board units: a fortieth of a pixel at
// 100 %, a tenth at 400 %
const QUAD_TOLERANCE = 0.025;
const MAX_INSTANCES = Math.max(MAX_SHAPED_POINTS * 2, MAX_BENDS_PIECES * QUADS_A_PIECE + 6) + 3;

/** The space between a label's text and the line cut around it, in board units. */
export const LABEL_GAP = 4;

/**
 * Label
 *
 * Usage:  an arrow's label as drawn now: its text and size, its lines and box (layoutLabel), its
 * centre on the route, whether the line is cut around it (not when it would reach a head), and
 * the places along the route, by length, its centre is kept between (`low`, `high`, of `length`).
 */
export interface Label {
  text: string;
  textSize: number;
  /** Its arrow's colour, an index in BRICK_COLORS. */
  color: number;
  layout: LabelLayout;
  x: number;
  y: number;
  cut: boolean;
  low: number;
  high: number;
  length: number;
}

/**
 * labelBox
 *
 * Args:    label: an arrow's label, if it has one
 * Returns: its box with its gap, the box the line is cut around, in board units
 */
export function labelBox(label: Label | undefined): Rect | undefined {
  return label
    ? {
        minX: label.x - label.layout.width / 2 - LABEL_GAP,
        minY: label.y - label.layout.height / 2 - LABEL_GAP,
        maxX: label.x + label.layout.width / 2 + LABEL_GAP,
        maxY: label.y + label.layout.height / 2 + LABEL_GAP,
      }
    : undefined;
}

/**
 * ShownLabel
 *
 * Usage:  a label to draw: its arrow's key, the label, and whether the arrow is selected.
 */
export interface ShownLabel {
  key: string;
  label: Label;
  selected: boolean;
}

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
 * strokeWidth
 *
 * Args:    width: an arrow's (ARROW_THIN or ARROW_THICK)
 * Returns: its line's width in board units (its heads' sizes are in arrow-heads.ts)
 */
export const strokeWidth = (width: number): number => BORDER_WIDTHS[width] ?? 1.5;

/**
 * headReach
 *
 * Args:    head: a head's kind; width: its arrow's
 * Returns: how far it reaches back from the anchor along the route, in board units (0 for none)
 */
export const headReach = (head: number, width: number): number =>
  (HEAD_REACH[head] ?? 0) * headScale(width);

/**
 * DatabaseRows
 *
 * Usage:  how the arrows read a Database page's tables (docs/specs/database-editor.md, item 3).
 * Fields:
 *   - nullable: whether a table's column may be null (not `notNull`, not a key), by the table
 *               brick's id or reference and the column's id
 *   - table:    a table brick's definition, by its id or reference (undefined for another
 *               brick): a relation's end's minimum and a composite end's rows are read from it
 *               (docs/specs/database-relations-plus.md, items 2 and 6)
 */
export interface DatabaseRows {
  nullable: (brick: number | string, column: number) => boolean;
  table: (brick: number | string) => TableDef | undefined;
}

// A composite relation's rows at each end, the bracket drawn along them: their middles' heights
// on the board, from the top
interface Bracket {
  start: number[];
  end: number[];
}

export { FACING_GAP } from '../diagrams/database-relations.js';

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
  /** Its angle, in turns (docs/specs/rotation.md). */
  angle?: number;
  /** Its look (docs/specs/shape-settings.md): an end meets a rectangle's outline. */
  look?: number;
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
const BOX_FLOATS = 7;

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
// The style bits of a snapshot marking a carried start and end, and the longest chain of arrows
// on arrows (docs/specs/free-anchors.md)
const CARRIED_START = 64;
const CARRIED_END = 128;
export const MAX_HOST_DEPTH = 4;

const startEnd = routeEnd();
const endEnd = routeEnd();
const routeScratch = new Float64Array(MAX_ANY_ROUTE_POINTS * 2);
// An arrow's search window (routeWindow)
const windowScratch = new Float64Array(4);

/** The time the arrows waiting to be routed around the bricks may take in an update(), in ms
 * (docs/specs/routing-around-bricks.md, The store). */
export const ROUTING_BUDGET_MS = 1.5;

/** The budget while arrows' ends move (a drag), in ms: a frame of a drag on a display at 180 Hz
 * has little to spare, and the bench's drag of 1 000 bricks with their arrows missed one frame
 * in ten with the full budget; the arrows left go around the bricks once the drag stops. */
export const MOVING_BUDGET_MS = 0.5;

// The side of the cells the arrows routed around the bricks are listed in, by their windows, and
// the most cells an arrow is listed in (beyond, it is in the short list read whole)
const GRID_CELL = CHUNK_SIZE / 16;
const MAX_GRID_CELLS = 16;
// How far around a moved brick the arrows are routed again: those that went around its former
// place, a frame of a drag before, are found too
const MOVED_REACH = 256;

// The clock the budget is read from (performance.now, Date.now where there is none)
const now: () => number =
  typeof performance === 'undefined' ? () => Date.now() : () => performance.now();
const scratch = new Float32Array(MAX_INSTANCES * ARROW_INSTANCE_FLOATS);
const lengths = new Float64Array(MAX_ANY_ROUTE_POINTS);
const radii = new Float64Array(MAX_ANY_ROUTE_POINTS);
// A curve flattened (flattenCurve), for its hit test, its label and the rectangle selection
const flat = new Float64Array(MAX_FLAT_POINTS * 2);
// A curve's point and direction, written in place
const onCurve = { x: 0, y: 0 };
const along2 = { x: 0, y: 0 };
// A label's cut of a quadratic piece: the places where it crosses the box's edges
const cuts = new Float64Array(10);
// The box the line is cut around (minX, minY, maxX, maxY), when cutting, and where a piece
// enters and leaves it (crossing)
const cutBox = new Float64Array(4);
const crossed = new Float64Array(2);
// The shortest part of a piece cut that is drawn, in board units
const MIN_PART = 0.01;

// A slot's state: free, an arrow held, an arrow deleted (held for its change's number)
const FREE = 0;
const HELD = 1;
const DELETED = 2;

// The floats of a slot's route in the routes' column: MAX_ROUTE_POINTS points, x then y (a
// longer route, shaped by hand, is kept apart: longRoutes)
const ROUTE_FLOATS = MAX_ROUTE_POINTS * 2;

// The slots and the bricks' rectangles held at first; doubled when full
const FIRST_SLOTS = 64;

// A slot's style bytes: width, dashed, the start's head, the end's head, the route
const STYLE_BYTES = 5;
const START_HEAD = 2;
const END_HEAD = 3;
const ROUTE = 4;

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
 *         `dirty`, the ranges written (`dirtyRanges`, within `dirtyFrom` to `dirtyTo`), and
 *         clean().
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
  /** The same as ranges, from and to in turn, the first `dirtyCount` of them: the arrows a drag
   * reroutes lie anywhere in the buffer, and one range from the first to the last would send
   * most of it. Past MAX_DIRTY_RANGES, a range joins the nearest one. */
  readonly dirtyRanges = new Uint32Array(MAX_DIRTY_RANGES * 2);
  dirtyCount = 0;
  /** The origin the mesh is placed at, a chunk's corner near the view (instances hold theirs). */
  origin = { x: 0, y: 0 };
  /** Grows with every change of what is drawn. */
  edits = 0;
  /** Grows with every change of a label: its text, size, place or selection. */
  labelEdits = 0;
  // Grows with every change of an arrow's text (a relation's definition, read by the blocks)
  private textEdits = 0;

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
  // The labels: each arrow's text size and place along its route; the texts of those that have one
  // and their labels laid out and placed, by slot (most arrows have none, so not columns)
  private textSizes = new Uint8Array(FIRST_SLOTS);
  // Each arrow's colour (docs/specs/diamond-and-colours.md)
  private colors = new Uint8Array(FIRST_SLOTS);
  // 1 for a locked arrow (docs/specs/lock.md)
  private locks = new Uint8Array(FIRST_SLOTS);
  // Each arrow's role on a diagram page, 0 for none (docs/specs/diagram-pages.md)
  private roles = new Uint8Array(FIRST_SLOTS);
  private labelAts = new Float64Array(FIRST_SLOTS);
  private readonly texts = new Map<number, string>();
  // The groups of the arrows in some, by slot (docs/specs/groups.md): few arrows are
  private readonly groups = new Map<number, readonly number[]>();
  private readonly labels = new Map<number, Label>();
  // The font's widths, once loaded: no label is laid out before
  private measure: Measure | undefined;
  // The text sizes drawn at the view's zoom (a bit a size): a line is cut around a label only
  // while it is drawn
  private drawnSizes = 0;
  private routes = new Float64Array(FIRST_SLOTS * ROUTE_FLOATS);
  // The bends of the arrows shaped by hand, x then y, by slot (most arrows have none, so not a
  // column); the routes longer than the column holds, by slot; the array the last routeBase()
  // read a slot's route from
  private readonly bends = new Map<number, Float64Array>();
  private readonly longRoutes = new Map<number, Float64Array>();
  // The brackets of the composite relations, by slot (docs/specs/database-relations-plus.md,
  // item 2): written when such a relation is routed, so none is made per frame
  private readonly brackets = new Map<number, Bracket>();
  private routeData: Float64Array = this.routes;
  // The polyline the last pathOf() read a slot's line from: its route, or its curve flattened
  private pathData: Float64Array = this.routes;
  private pathBase = 0;
  private counts = new Uint8Array(FIRST_SLOTS);
  private firsts = new Int32Array(FIRST_SLOTS);
  private capacities = new Uint8Array(FIRST_SLOTS);
  // Routing around the bricks (docs/specs/routing-around-bricks.md): each arrow's search window
  // (minX, minY, maxX, maxY), whether it was routed among the obstacles (listed in the grid then),
  // and the cells of the grid it is listed in (x0, y0, x1, y1; x1 < x0 for the short list)
  private windows = new Float64Array(FIRST_SLOTS * 4);
  private avoiding = new Uint8Array(FIRST_SLOTS);
  private cellRects = new Int32Array(FIRST_SLOTS * 4);
  private readonly grid = new Map<number, number[]>();
  private readonly wide = new Set<number>();
  // The arrows to route around the bricks again when the budget allows (keeping their route
  // meanwhile), the bricks moved since the last update, the routing area (the view grown, in
  // grid cells; none below the arrows' zoom) and where the reading of the arrows against it is
  private readonly queued = new Set<number>();
  private readonly moved = new Set<string>();
  private area: [number, number, number, number] | undefined;
  private scanAt = 0;
  private deadline = Infinity;
  // The snapshot that last listed each slot (loadSnapshot), and the one loading
  private marks = new Uint32Array(FIRST_SLOTS);
  private loads = 0;

  // The keys: by id for a saved arrow (`a#id`), by reference for one created here
  private readonly byId = new Map<number, number>();
  private readonly byRef = new Map<string, number>();
  private readonly refOf = new Map<number, string>();
  // The ends naming a brick created here by its reference, by slot * 2 + end
  private readonly refBricks = new Map<number, string>();
  // Free anchors (docs/specs/free-anchors.md): the ends on another arrow, by slot * 2 + end, the
  // host's key; the carried ends, by slot * 2 + end; and the ends on each host, by its key. Few
  // ends are of either kind, so not columns
  private readonly hostOf = new Map<number, string>();
  private readonly carriedEnds = new Set<number>();
  private readonly guests = new Map<string, Set<number>>();
  // Whether each hosted end of the arrow routed last meets a vertical part of its host
  private readonly hostVertical = [false, false];
  // The arrows anchored to each brick: by id (a slot, or several), by reference
  private readonly anchorsById = new Map<number, number | number[]>();
  private readonly anchorsByRef = new Map<string, Set<number>>();
  // The rectangles of the saved bricks arrows are anchored to, by id, as their chunks hold them
  // (a brick changed on the page is read from the live layer first): an index into `boxes`
  private readonly baked = new Map<number, number>();
  private boxes = new Float64Array(FIRST_SLOTS * BOX_FLOATS);
  // The arrows listed in the grid
  private avoided = 0;
  // The arrows to route again, and those drawn selected, by slot
  private readonly stale = new Set<number>();
  // The arrows written again without being routed again (their labels' cut changed)
  private readonly rewrite = new Set<number>();
  private selected = new Set<number>();
  // The arrow hovered, -1 for none: a relation's is drawn in the accent
  private hoveredSlot = -1;
  // On a Database page: whether a row's column may be null (its relations' optional pills);
  // undefined on any other page, where a relation is drawn as any arrow
  private rows: DatabaseRows | undefined;
  // The relations' inner segments in their lanes, on a Database page
  private readonly lanes = new Lanes();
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
   *   - obstacles: the bricks the elbow arrows near the view go around (none: they go around
   *             only their own, docs/specs/routing-around-bricks.md)
   */
  constructor(
    private readonly boxOf: BoxOf,
    private readonly lookup: BakedLookup = () => undefined,
    private readonly obstacles?: Obstacles,
  ) {}

  /** Whether the page is a Database page: its relations drawn as such (setDatabase). */
  get database(): boolean {
    return this.rows !== undefined;
  }

  /**
   * setDatabase
   *
   * Args:    rows: on a Database page, how its rows are read (their columns, their tables);
   *          undefined on any other page
   * Purpose: the relations drawn as a Database page draws them (docs/specs/database-tables.md,
   * items 9 and 10), or as any arrow again, from the next update(); a no-op when unchanged
   */
  setDatabase(rows: DatabaseRows | undefined): void {
    this.restaleRelations(rows === this.rows ? undefined : () => (this.rows = rows));
  }

  /**
   * setHeadersOnly
   *
   * Args:    on: whether the view is far enough out that a table is drawn as its header alone
   *          (under HEADER_ONLY_BELOW, table-blocks.ts)
   * Purpose: the relations joined to their tables' headers while it is on, at their columns' rows
   * again once off (docs/specs/database-detail-levels.md, item 8): for the drawing alone, the
   * saved ends untouched; the relations routed again once when it changes, never per frame
   */
  setHeadersOnly(on: boolean): void {
    this.restaleRelations(on === this.headersOnly ? undefined : () => (this.headersOnly = on));
  }

  // Whether relations join their tables' headers (setHeadersOnly)
  private headersOnly = false;

  // A change of how relations are drawn: made, then every relation routed again from the next
  // update(); nothing when there is no change
  private restaleRelations(change: (() => unknown) | undefined): void {
    if (!change) {
      return;
    }

    change();
    this.lanes.clear();

    for (let slot = 0; slot < this.slots; slot += 1) {
      if (this.states[slot] === HELD && this.roles[slot] === ROLE_RELATION) {
        this.stale.add(slot);
      }
    }
  }

  /**
   * hover
   *
   * Args:    key: the arrow under the pointer, undefined for none (or a brick's key)
   * Purpose: a relation hovered drawn in the accent, as one selected (docs/specs/database-tables.md,
   * item 9); written again only when it changes
   */
  hover(key: string | undefined): void {
    const slot = key !== undefined && isArrowKey(key) ? (this.slotOf(key) ?? -1) : -1;

    if (slot === this.hoveredSlot) {
      return;
    }

    if (this.hoveredSlot >= 0) {
      this.rewrite.add(this.hoveredSlot);
    }

    if (slot >= 0) {
      this.rewrite.add(slot);
    }

    this.hoveredSlot = slot;
  }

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

  /**
   * startsHash
   *
   * Args:    role: an arrow's role on a diagram page (a Database page's relation)
   * Returns: a number that changes when the starts or the texts of the arrows of that role
   *          change: read every frame by the blocks (board-blocks.ts) without making a key,
   *          relationColumns() being called only when it changed
   */
  startsHash(role: number): number {
    let hash = this.textEdits;

    for (let slot = 0; slot < this.slots; slot += 1) {
      if (this.states[slot] !== HELD || this.roles[slot] !== role) {
        continue;
      }

      const brick = this.bricks[slot * 2] ?? NaN;
      const part = Number.isNaN(brick) ? (this.refBricks.get(slot * 2)?.length ?? 0) + 0.5 : brick;
      hash = (Math.imul(hash, 31) + Math.round(part * 2) + slot) | 0;
    }

    return hash;
  }

  /**
   * relationColumns
   *
   * Args:    role: an arrow's role; out: the map filled
   * Purpose: the columns the arrows of that role start from, their ids by their start brick's key
   *          (a Database page's foreign keys: a relation's `from` in its start's table,
   *          docs/specs/database-editor.md), `out` cleared first; a relation with no column chosen
   *          at its start gives none
   */
  relationColumns(role: number, out: Map<string, Set<number>>): void {
    out.clear();

    for (let slot = 0; slot < this.slots; slot += 1) {
      if (this.states[slot] !== HELD || this.roles[slot] !== role) {
        continue;
      }

      const brick = this.bricks[slot * 2] ?? NaN;
      const key = Number.isNaN(brick) ? this.refBricks.get(slot * 2) : keyOf(brick);
      const from = readRelation(this.texts.get(slot) ?? '').from;

      if (key !== undefined && from > 0) {
        const ids = out.get(key);

        if (ids) {
          ids.add(from);
        } else {
          out.set(key, new Set([from]));
        }
      }
    }
  }

  /** The number of arrows held, deleted ones included. */
  get size(): number {
    return this.held;
  }

  /** Whether some arrows wait to be routed again. */
  get pending(): boolean {
    return this.stale.size > 0;
  }

  /** Whether some work is left for the next frames: arrows to route again, or to route around
   * the bricks within the budget. */
  get working(): boolean {
    return (
      this.stale.size > 0 ||
      this.queued.size > 0 ||
      this.moved.size > 0 ||
      (this.area !== undefined && this.scanAt < this.slots)
    );
  }

  /**
   * setArea
   *
   * Args:    rect: the board's rectangle the view shows, undefined below the zoom arrows are
   *          drawn from
   * Purpose: the routing area (docs/specs/routing-around-bricks.md, Key functionality 6): the
   * view grown by half its size on each side, in whole grid cells; when it changes, the arrows
   * are read again against it, those meeting it routed around the bricks within the budget
   */
  setArea(rect: Rect | undefined): void {
    if (!rect || !this.obstacles) {
      this.area = undefined;
      return;
    }

    const halfW = (rect.maxX - rect.minX) / 2;
    const halfH = (rect.maxY - rect.minY) / 2;
    const x0 = Math.floor((rect.minX - halfW) / GRID_CELL);
    const y0 = Math.floor((rect.minY - halfH) / GRID_CELL);
    const x1 = Math.floor((rect.maxX + halfW) / GRID_CELL);
    const y1 = Math.floor((rect.maxY + halfH) / GRID_CELL);
    const area = this.area;

    if (area?.[0] === x0 && area[1] === y0 && area[2] === x1 && area[3] === y1) {
      return;
    }

    this.area = [x0, y0, x1, y1];
    this.scanAt = 0;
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
    if (this.obstacles && this.avoidingCount > 0) {
      this.moved.add(brickKey);
    }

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
    const shorts = new Uint16Array(instances);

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
          this.keepBox(
            id,
            box.x,
            box.y,
            box.width,
            box.height,
            box.shape ?? 0,
            box.angle ?? 0,
            box.look ?? 0,
          );
        }
      } else {
        this.keepBox(
          id,
          cx * CHUNK_SIZE + (floats[at] ?? 0),
          cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
          width,
          height,
          shapeAt(bytes, i),
          floats[at + ANGLE_FLOAT] ?? 0,
          lookAt(shorts, i),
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
      angle: this.boxes[at + 5] ?? 0,
      look: this.boxes[at + 6] ?? 0,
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

    // A carried end is saved as its offset from the other end (docs/specs/free-anchors.md)
    if (end.carried === true) {
      return { x: end.x, y: end.y };
    }

    // An end on a host at its point of the host as drawn
    if (end.arrow !== undefined && end.arrow !== null) {
      const out = which === 'start' ? startEnd : endEnd;

      if (!this.hostedEnd(end.arrow, end.at, end.x, end.y, out, which === 'start' ? 0 : 1)) {
        freeEnd(out, end.x, end.y);
      }

      return { x: out.x, y: out.y };
    }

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
    // The labels drawn in the selection's colour
    this.labelEdits += 1;
  }

  /**
   * setFocus
   *
   * Args:    faded: the relations drawn faded; lit: those drawn in the selection's colour (a
   *          path's), both by key; empty for none
   * Purpose: a Database page's focus and path (docs/specs/database-detail-levels.md, items 9 and
   * 11): the arrows whose look changes written again from the next update(), never routed again
   */
  setFocus(faded: Iterable<string>, lit: Iterable<string>): void {
    const slots = (keys: Iterable<string>): Set<number> => {
      const found = new Set<number>();

      for (const key of keys) {
        const slot = isArrowKey(key) ? this.slotOf(key) : undefined;

        if (slot !== undefined) {
          found.add(slot);
        }
      }

      return found;
    };
    const nextFaded = slots(faded);
    const nextLit = slots(lit);

    for (const [before, next] of [
      [this.faded, nextFaded],
      [this.lit, nextLit],
    ] as const) {
      for (const slot of before) {
        if (!next.has(slot)) {
          this.rewrite.add(slot);
        }
      }

      for (const slot of next) {
        if (!before.has(slot)) {
          this.rewrite.add(slot);
        }
      }
    }

    this.faded = nextFaded;
    this.lit = nextLit;
  }

  // The relations faded and lit by a focus or a path (setFocus), by slot
  private faded = new Set<number>();
  private lit = new Set<number>();

  /**
   * setMeasure
   *
   * Args:    measure: the font's widths, once loaded
   * Purpose: every label laid out and placed at the next update(), their lines cut around them
   */
  setMeasure(measure: Measure): void {
    this.measure = measure;

    for (const slot of this.texts.keys()) {
      this.stale.add(slot);
    }
  }

  /**
   * setDrawnSizes
   *
   * Args:    sizes: the text sizes drawn at the view's zoom, a bit a size (bit 1 << textSize)
   * Purpose: the arrows with a label written again when it changes, cut around their labels
   * while these are drawn, whole when not (docs/specs/arrow-text.md, Key functionality 9)
   */
  setDrawnSizes(sizes: number): void {
    if (sizes === this.drawnSizes) {
      return;
    }

    this.drawnSizes = sizes;

    for (const slot of this.labels.keys()) {
      this.rewrite.add(slot);
    }
  }

  /**
   * labelOf
   *
   * Args:    key: an arrow's
   * Returns: its label as drawn now; undefined when it has none, or none is laid out yet
   */
  labelOf(key: string): Label | undefined {
    const slot = this.slotOf(key);
    return slot === undefined ? undefined : this.labels.get(slot);
  }

  /**
   * labelsIn
   *
   * Args:    rect: a rectangle of the board; out: the labels meeting it are appended to it
   * Purpose: the labels to draw, without an array made a frame
   */
  labelsIn(rect: Rect, out: ShownLabel[]): void {
    for (const [slot, label] of this.labels) {
      const halfWidth = label.layout.width / 2;
      const halfHeight = label.layout.height / 2;

      if (
        label.x + halfWidth >= rect.minX &&
        label.x - halfWidth <= rect.maxX &&
        label.y + halfHeight >= rect.minY &&
        label.y - halfHeight <= rect.maxY
      ) {
        out.push({ key: this.keyOf(slot), label, selected: this.selected.has(slot) });
      }
    }
  }

  /**
   * labelPlace
   *
   * Args:    key: an arrow's; x, y: a board point
   * Returns: the place along its route (0 at its start to 1 at its end, by length) nearest the
   * point, kept where its label clears the heads and ends; undefined when the arrow is not drawn
   */
  labelPlace(key: string, x: number, y: number): number | undefined {
    const slot = this.slotOf(key);
    const count = slot === undefined ? 0 : (this.counts[slot] ?? 0);

    if (slot === undefined || count < 2) {
      return undefined;
    }

    const points = this.pathOf(slot);
    const base = this.pathBase;
    const route = this.pathData;
    let total = 0;
    let best = Infinity;
    let along = 0;

    for (let i = 0; i < points - 1; i += 1) {
      const x0 = route[base + i * 2] ?? 0;
      const y0 = route[base + i * 2 + 1] ?? 0;
      const x1 = route[base + i * 2 + 2] ?? 0;
      const y1 = route[base + i * 2 + 3] ?? 0;
      const length = Math.hypot(x1 - x0, y1 - y0);
      const t =
        length > 0
          ? Math.min(Math.max(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / length ** 2, 0), 1)
          : 0;
      const distance = Math.hypot(x - (x0 + (x1 - x0) * t), y - (y0 + (y1 - y0) * t));

      if (distance < best) {
        best = distance;
        along = total + t * length;
      }

      total += length;
    }

    if (total <= 0) {
      return LABEL_MIDDLE;
    }

    const label = this.labels.get(slot);
    const kept = label ? Math.min(Math.max(along, label.low), label.high) : along;
    return Math.min(Math.max(kept / total, 0), 1);
  }

  /**
   * routePoint
   *
   * Args:    key: an arrow's; at: a place along its route, 0 to 1 by length
   * Returns: that point of its route as drawn now; undefined when the arrow is not drawn
   */
  routePoint(key: string, at: number): { x: number; y: number } | undefined {
    const slot = this.slotOf(key);
    const count = slot === undefined ? 0 : (this.counts[slot] ?? 0);

    if (slot === undefined || count < 2) {
      return undefined;
    }

    const points = this.pathOf(slot);
    const point = { x: 0, y: 0 };
    const base = this.pathBase;
    pointAlong(this.pathData, base, points, at * routeLength(this.pathData, base, points), point);
    return point;
  }

  /**
   * update
   *
   * Returns: whether the instances changed
   * Purpose: the arrows to route again routed, their instances written; the buffer packed when
   * too much of it is unused
   */
  update(): boolean {
    if (this.stale.size === 0 && this.rewrite.size === 0 && !this.working) {
      return false;
    }

    const written = this.edits;
    this.deadline = now() + (this.stale.size > 0 ? MOVING_BUDGET_MS : ROUTING_BUDGET_MS);

    if (this.guests.size > 0 && this.stale.size > 0) {
      this.orderStale();
    }

    // The arrows whose ends moved, whatever it costs: they follow their bricks at this frame.
    // Around the bricks by the cheap candidates only, and within the budget: past it, today's
    // route. An arrow that needs the search, or past the budget, is queued and goes around the
    // bricks once its ends stay still (a drag stopped), so a drag of many arrows costs at most
    // the budget more than before
    for (const slot of this.stale) {
      this.queued.delete(slot);

      if (this.states[slot] !== FREE) {
        this.reroute(slot, now() > this.deadline, false);
        this.write(slot);
      }
    }

    for (const slot of this.rewrite) {
      if (this.states[slot] !== FREE && !this.stale.has(slot)) {
        this.write(slot);
      }
    }

    this.rewrite.clear();
    this.routeAround();
    this.stale.clear();

    if (this.unused > PACK_AFTER && this.unused * 2 > this.used) {
      this.pack();
    }

    return this.edits !== written;
  }

  // Within the budget: the arrows near the bricks moved, those waiting, and those the routing
  // area meets not routed around the bricks yet (docs/specs/routing-around-bricks.md, The store)
  private routeAround(): void {
    for (const key of this.moved) {
      this.touchAround(key);
    }

    this.moved.clear();

    for (const slot of this.queued) {
      if (now() > this.deadline) {
        return;
      }

      // Routed at this frame already, its ends moving: left queued until they stop
      if (this.stale.has(slot)) {
        continue;
      }

      this.queued.delete(slot);

      if (this.states[slot] === HELD) {
        this.reroute(slot);
        this.write(slot);
      }
    }

    const area = this.area;

    if (!area) {
      return;
    }

    for (; this.scanAt < this.slots; this.scanAt += 1) {
      const slot = this.scanAt;

      if (
        this.states[slot] === HELD &&
        this.avoiding[slot] === 0 &&
        (this.counts[slot] ?? 0) >= 2 &&
        this.styles[slot * STYLE_BYTES + ROUTE] === ROUTE_ELBOW &&
        this.meetsArea(slot)
      ) {
        if ((this.scanAt & 15) === 0 && now() > this.deadline) {
          return;
        }

        this.reroute(slot);
        this.write(slot);
      }
    }
  }

  // The arrows routed around the bricks whose windows meet a moved brick's box (grown by
  // MOVED_REACH) queued, but those anchored to it (routed again anyway)
  private touchAround(brickKey: string): void {
    const id = idOfKey(brickKey);
    const box = this.boxOf(id ?? brickKey) ?? (id === undefined ? undefined : this.lookup(id));

    if (!box) {
      return;
    }

    const near = movedBox;
    near[0] = box.x - MOVED_REACH;
    near[1] = box.y - MOVED_REACH;
    near[2] = box.x + box.width + MOVED_REACH;
    near[3] = box.y + box.height + MOVED_REACH;

    for (let cy = cellOf(near[1]); cy <= cellOf(near[3]); cy += 1) {
      for (let cx = cellOf(near[0]); cx <= cellOf(near[2]); cx += 1) {
        const cell = this.grid.get(gridKey(cx, cy));

        for (let i = 0; cell && i < cell.length; i += 1) {
          this.queueNear(cell[i] ?? 0);
        }
      }
    }

    for (const slot of this.wide) {
      this.queueNear(slot);
    }
  }

  // A slot queued when its window meets the moved brick's box (movedBox), unless routed again
  // anyway
  private queueNear(slot: number): void {
    const at = slot * 4;

    if (
      !this.stale.has(slot) &&
      (this.windows[at] ?? 0) < (movedBox[2] ?? 0) &&
      (this.windows[at + 2] ?? 0) > (movedBox[0] ?? 0) &&
      (this.windows[at + 1] ?? 0) < (movedBox[3] ?? 0) &&
      (this.windows[at + 3] ?? 0) > (movedBox[1] ?? 0)
    ) {
      this.queued.add(slot);
    }
  }

  // Whether a slot's window meets the routing area
  private meetsArea(slot: number): boolean {
    const area = this.area;

    if (!area) {
      return false;
    }

    const at = slot * 4;
    return (
      (this.windows[at] ?? 0) < (area[2] + 1) * GRID_CELL &&
      (this.windows[at + 2] ?? 0) > area[0] * GRID_CELL &&
      (this.windows[at + 1] ?? 0) < (area[3] + 1) * GRID_CELL &&
      (this.windows[at + 3] ?? 0) > area[1] * GRID_CELL
    );
  }

  // The arrows listed in the grid: routed around the bricks
  private get avoidingCount(): number {
    return this.avoided;
  }

  // A slot listed in the grid by its window (moved between cells only when they change), or
  // taken out of it
  private gridPut(slot: number, listed: boolean): void {
    const at = slot * 4;
    let x0 = Math.floor((this.windows[at] ?? 0) / GRID_CELL);
    let y0 = Math.floor((this.windows[at + 1] ?? 0) / GRID_CELL);
    let x1 = Math.floor((this.windows[at + 2] ?? 0) / GRID_CELL);
    let y1 = Math.floor((this.windows[at + 3] ?? 0) / GRID_CELL);

    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_GRID_CELLS) {
      // The short list
      x0 = 0;
      y0 = 0;
      x1 = -1;
      y1 = -1;
    }

    const was = this.avoiding[slot] === 1;

    if (
      was &&
      listed &&
      this.cellRects[at] === x0 &&
      this.cellRects[at + 1] === y0 &&
      this.cellRects[at + 2] === x1 &&
      this.cellRects[at + 3] === y1
    ) {
      return;
    }

    if (was) {
      this.gridTake(slot);
    }

    if (!listed) {
      return;
    }

    this.avoiding[slot] = 1;
    this.avoided += 1;
    this.cellRects[at] = x0;
    this.cellRects[at + 1] = y0;
    this.cellRects[at + 2] = x1;
    this.cellRects[at + 3] = y1;

    if (x1 < x0) {
      this.wide.add(slot);
      return;
    }

    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        const key = gridKey(cx, cy);
        const cell = this.grid.get(key);

        if (cell) {
          cell.push(slot);
        } else {
          this.grid.set(key, [slot]);
        }
      }
    }
  }

  // A slot taken out of the grid
  private gridTake(slot: number): void {
    if (this.avoiding[slot] !== 1) {
      return;
    }

    this.avoiding[slot] = 0;
    this.avoided -= 1;
    const at = slot * 4;
    const x0 = this.cellRects[at] ?? 0;
    const y0 = this.cellRects[at + 1] ?? 0;
    const x1 = this.cellRects[at + 2] ?? 0;
    const y1 = this.cellRects[at + 3] ?? 0;

    if (x1 < x0) {
      this.wide.delete(slot);
      return;
    }

    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        const key = gridKey(cx, cy);
        const cell = this.grid.get(key);
        const i = cell ? cell.indexOf(slot) : -1;

        if (cell && i >= 0) {
          cell[i] = cell[cell.length - 1] ?? slot;
          cell.pop();

          if (cell.length === 0) {
            this.grid.delete(key);
          }
        }
      }
    }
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
    this.dirtyCount = 0;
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

      const label = this.labels.get(slot);
      // A label is part of its arrow's hit area: a point on it is on the arrow
      const distance =
        label &&
        Math.abs(x - label.x) <= label.layout.width / 2 + LABEL_GAP &&
        Math.abs(y - label.y) <= label.layout.height / 2 + LABEL_GAP
          ? 0
          : this.distanceTo(slot, x, y, nearest);

      if (distance <= nearest) {
        nearest = distance;
        found = slot;
      }
    }

    return found === undefined ? undefined : this.keyOf(found);
  }

  /**
   * hostAt
   *
   * Args:
   *   - x, y:   a board point (the pointer, dragging an arrow's end)
   *   - reach:  how far from a line it may be, in board units
   *   - except: the arrows it may not be (the arrow whose end it is, those on it)
   *
   * Returns: the arrow whose line passes nearest the point within `reach`, its key and the place
   *          along it (docs/specs/free-anchors.md, item 2); undefined when none is
   */
  hostAt(
    x: number,
    y: number,
    reach: number,
    except: (key: string) => boolean,
  ): { key: string; at: number; x: number; y: number } | undefined {
    const draft = this.byRef.get(DRAFT_KEY);
    let found: number | undefined;
    let nearest = reach;

    for (let slot = 0; slot < this.slots; slot += 1) {
      const w = slot * 4;

      // Its routing window first: most arrows lie far from the pointer
      if (
        this.states[slot] !== HELD ||
        (this.counts[slot] ?? 0) < 2 ||
        slot === draft ||
        x < (this.windows[w] ?? 0) - reach ||
        y < (this.windows[w + 1] ?? 0) - reach ||
        x > (this.windows[w + 2] ?? 0) + reach ||
        y > (this.windows[w + 3] ?? 0) + reach
      ) {
        continue;
      }

      const distance = this.distanceTo(slot, x, y, reach);

      if (distance <= nearest && !except(this.keyOf(slot))) {
        nearest = distance;
        found = slot;
      }
    }

    if (found === undefined) {
      return undefined;
    }

    const key = this.keyOf(found);
    const along = this.nearestAlong(key, x, y);
    return along ? { key, ...along } : undefined;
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

      const points = this.pathOf(slot);
      const base = this.pathBase;
      const route = this.pathData;
      let inside = true;

      for (let i = 0; i < points && inside; i += 1) {
        const px = route[base + i * 2] ?? 0;
        const py = route[base + i * 2 + 1] ?? 0;
        inside = px >= rect.minX && px <= rect.maxX && py >= rect.minY && py <= rect.maxY;
      }

      // Its label too, when it has one
      const label = this.labels.get(slot);

      if (label && inside) {
        inside =
          label.x - label.layout.width / 2 >= rect.minX &&
          label.x + label.layout.width / 2 <= rect.maxX &&
          label.y - label.layout.height / 2 >= rect.minY &&
          label.y + label.layout.height / 2 <= rect.maxY;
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

  // The polyline a slot's line follows: `pathData` set to its array (its route, or its curve
  // flattened into a kept array), `pathBase` to its first value; its number of points returned
  private pathOf(slot: number): number {
    const base = this.routeBase(slot);
    const count = this.counts[slot] ?? 0;

    if (this.styles[slot * STYLE_BYTES + ROUTE] === ROUTE_CURVED && count >= 4) {
      this.pathData = flat;
      this.pathBase = 0;
      return flattenCurve(flat, this.routeData, base, count);
    }

    this.pathData = this.routeData;
    this.pathBase = base;
    return count;
  }

  // The distance from a point to a slot's line, in board units; a curve flattened only when the
  // point lies within `reach` of its control points' box (which holds the curve)
  private distanceTo(slot: number, x: number, y: number, reach: number): number {
    const base = this.routeBase(slot);
    const count = this.counts[slot] ?? 0;

    if (this.styles[slot * STYLE_BYTES + ROUTE] === ROUTE_CURVED) {
      const route = this.routeData;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < count; i += 1) {
        const px = route[base + i * 2] ?? 0;
        const py = route[base + i * 2 + 1] ?? 0;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
      }

      if (x < minX - reach || x > maxX + reach || y < minY - reach || y > maxY + reach) {
        return Infinity;
      }
    }

    const points = this.pathOf(slot);
    return routeDistance(this.pathData, this.pathBase, points, x, y);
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
      const fields: PageArrow['start'] = {
        brick: Number.isNaN(brick) ? (this.refBricks.get(slot * 2 + e) ?? null) : keyOf(brick),
        side: this.sides[slot * 2 + e] ?? 0,
        at: this.ats[slot * 2 + e] ?? 0,
        x: this.places[slot * 4 + e * 2] ?? 0,
        y: this.places[slot * 4 + e * 2 + 1] ?? 0,
      };
      const host = this.hostOf.get(slot * 2 + e);

      if (host !== undefined) {
        fields.arrow = host;
      }

      if (this.carriedEnds.has(slot * 2 + e)) {
        fields.carried = true;
      }

      return fields;
    };

    return {
      start: end(0),
      end: end(1),
      width: this.styles[slot * STYLE_BYTES] ?? 1,
      dashed: this.styles[slot * STYLE_BYTES + 1] === 1,
      startHead: this.styles[slot * STYLE_BYTES + START_HEAD] ?? HEAD_NONE,
      endHead: this.styles[slot * STYLE_BYTES + END_HEAD] ?? HEAD_NONE,
      route: this.styles[slot * STYLE_BYTES + ROUTE] ?? ROUTE_ELBOW,
      bends: Array.from(this.bends.get(slot) ?? []),
      text: this.texts.get(slot) ?? '',
      textSize: this.textSizes[slot] ?? ARROW_TEXT_SIZE,
      labelAt: this.labelAts[slot] ?? LABEL_MIDDLE,
      color: this.colors[slot] ?? 0,
      groups: [...(this.groups.get(slot) ?? [])],
      locked: this.locks[slot] === 1,
      role: this.roles[slot] ?? 0,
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
      this.setHost(slot, e, end.arrow ?? undefined, end.carried === true);
    }

    this.styles[slot * STYLE_BYTES] = fields.width;
    this.styles[slot * STYLE_BYTES + 1] = fields.dashed ? 1 : 0;
    this.styles[slot * STYLE_BYTES + START_HEAD] = fields.startHead;
    this.styles[slot * STYLE_BYTES + END_HEAD] = fields.endHead;
    this.styles[slot * STYLE_BYTES + ROUTE] = fields.route;
    this.textSizes[slot] = fields.textSize;
    this.colors[slot] = fields.color;
    this.locks[slot] = fields.locked ? 1 : 0;
    this.roles[slot] = fields.role;
    this.labelAts[slot] = fields.labelAt;
    this.setText(slot, fields.text);
    this.setGroups(slot, fields.groups);

    this.setBends(slot, fields.bends);
  }

  // A slot's groups: kept apart only when there are some
  private setGroups(slot: number, groups: readonly number[]): void {
    if (groups.length > 0) {
      this.groups.set(slot, [...groups]);
    } else {
      this.groups.delete(slot);
    }
  }

  /**
   * inGroup
   *
   * Args:    group: a group's id (docs/specs/groups.md)
   * Returns: the keys of the arrows the page holds in it, at any depth
   */
  inGroup(group: number): string[] {
    const keys: string[] = [];

    for (const [slot, groups] of this.groups) {
      if (this.states[slot] === HELD && groups.includes(group)) {
        keys.push(this.keyOf(slot));
      }
    }

    return keys;
  }

  // A slot's text: kept apart only when there is one
  private setText(slot: number, text: string): void {
    if (text !== (this.texts.get(slot) ?? '')) {
      this.textEdits += 1;
    }

    if (text === '') {
      this.texts.delete(slot);
    } else {
      this.texts.set(slot, text);
    }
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
    const heads = snapshot.heads[i] ?? 0;
    this.styles[slot * STYLE_BYTES + START_HEAD] = heads & 15;
    this.styles[slot * STYLE_BYTES + END_HEAD] = heads >> 4;
    this.styles[slot * STYLE_BYTES + ROUTE] = (flags >> 6) & 3;
    const style = snapshot.styles[i] ?? ARROW_TEXT_SIZE;
    const startHost = snapshot.startArrow[i] ?? 0;
    const endHost = snapshot.endArrow[i] ?? 0;
    this.setHost(
      slot,
      0,
      startHost === 0 ? undefined : arrowKeyOf(startHost),
      (style & CARRIED_START) !== 0,
    );
    this.setHost(
      slot,
      1,
      endHost === 0 ? undefined : arrowKeyOf(endHost),
      (style & CARRIED_END) !== 0,
    );
    this.textSizes[slot] = style & 3;
    this.colors[slot] = (style >> 2) & 7;
    this.locks[slot] = (style >> 5) & 1;
    this.roles[slot] = snapshot.roles[i] ?? 0;
    this.labelAts[slot] = snapshot.labelAt[i] ?? LABEL_MIDDLE;
    // Decoded only for an arrow that has a text
    this.setText(
      slot,
      snapshot.textOffsets[i] === snapshot.textOffsets[i + 1] ? '' : textOf(snapshot, i),
    );
    this.setGroups(
      slot,
      snapshot.groupOffsets[i] === snapshot.groupOffsets[i + 1] ? NO_GROUPS : groupsOf(snapshot, i),
    );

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

  // An end's host and whether it is carried (docs/specs/free-anchors.md)
  private setHost(slot: number, end: number, host: string | undefined, carried: boolean): void {
    if (host === undefined) {
      this.hostOf.delete(slot * 2 + end);
    } else {
      this.hostOf.set(slot * 2 + end, host);
    }

    if (carried) {
      this.carriedEnds.add(slot * 2 + end);
    } else {
      this.carriedEnds.delete(slot * 2 + end);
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
      this.textSizes = resized(this.textSizes, length);
      this.colors = resized(this.colors, length);
      this.locks = resized(this.locks, length);
      this.roles = resized(this.roles, length);
      this.labelAts = resized(this.labelAts, length);
      this.routes = resized(this.routes, length * ROUTE_FLOATS);
      this.counts = resized(this.counts, length);
      this.firsts = resized(this.firsts, length);
      this.capacities = resized(this.capacities, length);
      this.marks = resized(this.marks, length);
      this.windows = resized(this.windows, length * 4);
      this.avoiding = resized(this.avoiding, length);
      this.cellRects = resized(this.cellRects, length * 4);
    }

    this.states[slot] = DELETED;
    this.ids[slot] = NaN;
    this.seqs[slot] = 0;
    this.counts[slot] = 0;
    this.firsts[slot] = 0;
    this.capacities[slot] = 0;
    this.marks[slot] = 0;
    this.avoiding[slot] = 0;
    this.held += 1;

    return slot;
  }

  // A slot let go: not anchored, not drawn, its keys forgotten
  private removeSlot(slot: number): void {
    this.unanchor(slot);
    this.release(slot);
    this.stale.delete(slot);
    this.queued.delete(slot);
    this.gridTake(slot);
    this.selected.delete(slot);
    this.faded.delete(slot);
    this.lit.delete(slot);
    this.lanes.remove(slot);

    if (this.hoveredSlot === slot) {
      this.hoveredSlot = -1;
    }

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
    this.setHost(slot, 0, undefined, false);
    this.setHost(slot, 1, undefined, false);
    this.bends.delete(slot);
    this.texts.delete(slot);
    this.groups.delete(slot);
    this.dropLabel(slot);
    this.longRoutes.delete(slot);
    this.brackets.delete(slot);
    this.states[slot] = FREE;
    this.counts[slot] = 0;
    this.free.push(slot);
    this.held -= 1;
  }

  // The route of a slot's arrow computed from its ends now; none (not drawn) while the page does
  // not hold a brick it is anchored to: routed once from them when their chunks arrive, never
  // drawn first in a shape it will lose. Plainly: today's route, not around the bricks, the
  // arrow queued to go around them later (its ends moved past the budget); without the search:
  // the cheap candidates only, the arrow queued when they are not clear
  private reroute(slot: number, plainly = false, search = true): void {
    if (
      this.states[slot] !== HELD ||
      !this.endOf(slot, 0, startEnd) ||
      !this.endOf(slot, 1, endEnd)
    ) {
      this.counts[slot] = 0;
      this.dropLabel(slot);
      this.gridTake(slot);
      return;
    }

    this.carryAndFace(slot);
    const bends = this.bends.get(slot);
    const bendCount = bends ? bends.length >> 1 : 0;
    const route = this.styles[slot * STYLE_BYTES + ROUTE] ?? ROUTE_ELBOW;
    const relation = this.isRelation(slot);

    // A relation's ends on the facing sides of their tables, each at its column's row (its
    // saved `at`, kept on its column by the editor, database-relations.ts)
    // (their headers' middles when the view is far out: docs/specs/database-detail-levels.md)
    if (relation) {
      faceRows(
        startEnd,
        endEnd,
        this.headersOnly ? headerAt(startEnd.height) : (this.ats[slot * 2] ?? 0.5),
        this.headersOnly ? headerAt(endEnd.height) : (this.ats[slot * 2 + 1] ?? 0.5),
      );
    }

    routeWindow(windowScratch, startEnd, endEnd, bends, bendCount);
    this.windows.set(windowScratch, slot * 4);
    // Around the bricks when an elbow near the view (docs/specs/routing-around-bricks.md)
    const around = route === ROUTE_ELBOW && this.meetsArea(slot);
    const obstacles = around && !plainly ? this.obstacles : undefined;
    let obstacleCount = 0;

    if (around && plainly) {
      this.queued.add(slot);
    }

    if (obstacles) {
      obstacleCount = obstacles.query(
        windowScratch[0] ?? 0,
        windowScratch[1] ?? 0,
        windowScratch[2] ?? 0,
        windowScratch[3] ?? 0,
        this.ownBrick(slot, 0),
        this.ownBrick(slot, 1),
        startEnd.x,
        startEnd.y,
        endEnd.x,
        endEnd.y,
      );
    }

    takeDeferred();
    // A self relation: a C out of its table's side, deeper the more rows it spans, so the loops
    // of one table nest (docs/specs/database-relations-plus.md, item 13)
    const self =
      relation &&
      bendCount === 0 &&
      startEnd.side === endEnd.side &&
      this.ownBrick(slot, 0) === this.ownBrick(slot, 1);
    const count = self
      ? selfLoop(routeScratch, startEnd.side, startEnd.x, startEnd.y, endEnd.y)
      : routeArrow(
          routeScratch,
          startEnd,
          endEnd,
          bends,
          bendCount,
          route,
          obstacles?.boxes,
          obstacleCount,
          search && now() <= this.deadline,
        );

    if (relation) {
      this.placeBracket(slot);
    }

    // A search left for a later update: today's route drawn meanwhile
    if (takeDeferred()) {
      this.queued.add(slot);
    }

    // A relation's inner segments in their lanes, apart from the other relations'
    if (
      relation &&
      !self &&
      route === ROUTE_ELBOW &&
      bendCount === 0 &&
      count <= MAX_ROUTE_POINTS
    ) {
      const source = this.bricks[slot * 2] ?? NaN;
      this.lanes.place(slot, Number.isNaN(source) ? -1 - slot : source, routeScratch, count);
    } else {
      this.lanes.remove(slot);
    }

    this.gridPut(slot, obstacles !== undefined);
    this.insets[slot * 2] = startEnd.inset;
    this.insets[slot * 2 + 1] = endEnd.inset;

    if (count > MAX_ROUTE_POINTS) {
      let long = this.longRoutes.get(slot);

      if (!long) {
        long = new Float64Array(MAX_ANY_ROUTE_POINTS * 2);
        this.longRoutes.set(slot, long);
      }

      long.set(routeScratch.subarray(0, count * 2));
    } else {
      this.longRoutes.delete(slot);
      this.routes.set(routeScratch.subarray(0, count * 2), slot * ROUTE_FLOATS);
    }

    this.counts[slot] = count;
    this.placeLabel(slot);
  }

  // Whether a slot's arrow is drawn as a relation: one on a Database page
  private isRelation(slot: number): boolean {
    return this.rows !== undefined && this.roles[slot] === ROLE_RELATION;
  }

  // A relation end's table brick: its id, or its reference while unsaved
  private tableAt(slot: number, end: number): TableDef | undefined {
    const id = this.bricks[slot * 2 + end] ?? NaN;
    const brick = Number.isNaN(id) ? this.refBricks.get(slot * 2 + end) : id;
    return brick === undefined ? undefined : this.rows?.table(brick);
  }

  // The minimum at a relation's end, from its foreign key's not null, read live so a relation
  // saved before its heads were kept draws right (docs/specs/database-relations-plus.md, item 8)
  private endMinimum(slot: number): number {
    return endMinimum(this.tableAt(slot, 0), relationOfText(this.texts.get(slot) ?? ''));
  }

  // A composite relation's bracket, from its columns' rows (none for one pair)
  private placeBracket(slot: number): void {
    const relation = relationOfText(this.texts.get(slot) ?? '');
    const start = this.tableAt(slot, 0);
    const end = this.tableAt(slot, 1);

    if (!relation.more?.length || !start || !end) {
      this.brackets.delete(slot);
      return;
    }

    const pairs = pairsOf(relation);
    const ys = (table: TableDef, routeEnd: RouteEnd, which: 0 | 1): number[] =>
      rowMiddles(
        table,
        pairs.map((pair) => pair[which]),
        routeEnd.height,
      ).map((at) => routeEnd.top + at * routeEnd.height);

    this.brackets.set(slot, { start: ys(start, startEnd, 0), end: ys(end, endEnd, 1) });
  }

  // An end's brick as the obstacles' query skips it: its id, its reference, NaN for a free end
  private ownBrick(slot: number, end: number): number | string {
    return this.refBricks.get(slot * 2 + end) ?? this.bricks[slot * 2 + end] ?? NaN;
  }

  // A slot's label laid out (again when its text or size changed) and placed on its route at its
  // place along it, kept clear of the heads; none without a text or a font
  private placeLabel(slot: number): void {
    const text = this.texts.get(slot);
    const count = this.counts[slot] ?? 0;
    const measure = this.measure;

    // A relation's text is its definition, never drawn (docs/specs/database-editor.md), nor is a
    // view's read link's (docs/specs/database-schemas-views.md)
    if (
      text === undefined ||
      measure === undefined ||
      count < 2 ||
      this.isRelation(slot) ||
      this.roles[slot] === ROLE_VIEW_READ
    ) {
      this.dropLabel(slot);
      return;
    }

    const textSize = this.textSizes[slot] ?? ARROW_TEXT_SIZE;
    let label = this.labels.get(slot);

    if (label?.text !== text || label.textSize !== textSize) {
      const layout = layoutLabel(text, textSize, measure);

      if (layout.lines.length === 0) {
        this.dropLabel(slot);
        return;
      }

      label = {
        text,
        textSize,
        color: 0,
        layout,
        x: 0,
        y: 0,
        cut: false,
        low: 0,
        high: 0,
        length: 0,
      };
      this.labels.set(slot, label);
    }

    label.color = this.colors[slot] ?? 0;

    const points = this.pathOf(slot);
    const base = this.pathBase;
    const route = this.pathData;
    const total = routeLength(route, base, points);
    const width = this.styles[slot * STYLE_BYTES] ?? 1;
    const startReach = headReach(this.styles[slot * STYLE_BYTES + START_HEAD] ?? 0, width);
    const endReach = headReach(this.styles[slot * STYLE_BYTES + END_HEAD] ?? 0, width);
    // The room the label takes along the first and the last segments, and their heads
    const halfAlong = (from: number): number =>
      Math.abs((route[base + from * 2 + 2] ?? 0) - (route[base + from * 2] ?? 0)) >=
      Math.abs((route[base + from * 2 + 3] ?? 0) - (route[base + from * 2 + 1] ?? 0))
        ? label.layout.width / 2
        : label.layout.height / 2;
    const fromStart = halfAlong(0) + LABEL_GAP + startReach;
    const fromEnd = halfAlong(points - 2) + LABEL_GAP + endReach;
    const wanted = (this.labelAts[slot] ?? LABEL_MIDDLE) * total;
    // On a route too short for it, the label lies over the line, which it does not cut
    label.cut = fromStart + fromEnd <= total;
    label.low = label.cut ? fromStart : 0;
    label.high = label.cut ? total - fromEnd : total;
    label.length = total;
    const along = Math.min(Math.max(wanted, label.low), label.high);
    pointAlong(route, base, points, along, label);
    this.labelEdits += 1;
  }

  // A slot's label no longer drawn
  private dropLabel(slot: number): void {
    if (this.labels.delete(slot)) {
      this.labelEdits += 1;
    }
  }

  // A slot's end as the routing takes it; false while the page does not hold its brick
  private endOf(slot: number, end: number, out: RouteEnd): boolean {
    const at = slot * 2 + end;
    const host = this.hostOf.get(at);

    if (host !== undefined) {
      return this.hostedEnd(
        host,
        this.ats[at] ?? 0,
        this.places[slot * 4 + end * 2] ?? 0,
        this.places[slot * 4 + end * 2 + 1] ?? 0,
        out,
        end,
      );
    }

    // A carried end is placed once the other end is (reroute)
    if (this.carriedEnds.has(at)) {
      freeEnd(out, this.places[slot * 4 + end * 2] ?? 0, this.places[slot * 4 + end * 2 + 1] ?? 0);
      return true;
    }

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
      anchorEnd(
        out,
        live.x,
        live.y,
        live.width,
        live.height,
        side,
        at,
        live.shape ?? 0,
        live.angle ?? 0,
        live.look ?? 0,
      );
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
      this.boxes[b + 5] ?? 0,
      this.boxes[b + 6] ?? 0,
    );
    return true;
  }

  // An end on a host arrow (docs/specs/free-anchors.md): at `at` along the host's line as drawn,
  // as an end on a brick of no size, so an elbow leaves it square to the host (its side set once
  // the other end is known, carryAndFace); free at its saved place once the host is deleted, and
  // false while the host is not routed
  private hostedEnd(
    host: string,
    at: number,
    x: number,
    y: number,
    out: RouteEnd,
    end: number,
  ): boolean {
    const hostSlot = this.slotOf(host);

    if (hostSlot === undefined || this.states[hostSlot] !== HELD) {
      freeEnd(out, x, y);
      return true;
    }

    const count = this.counts[hostSlot] ?? 0;

    if (count < 2) {
      return false;
    }

    const points = this.pathOf(hostSlot);
    const length = routeLength(this.pathData, this.pathBase, points);
    this.hostVertical[end] = pointOnRoute(this.pathData, this.pathBase, points, at * length, out);
    out.left = out.x;
    out.top = out.y;
    out.width = 0;
    out.height = 0;
    out.inset = 0;
    out.side = SIDE_E;
    return true;
  }

  // A slot's ends made whole once both are placed: a carried end at its offset from the other,
  // a hosted end leaving its host square, toward the other end
  private carryAndFace(slot: number): void {
    if (this.hostOf.size === 0 && this.carriedEnds.size === 0) {
      return;
    }

    for (let end = 0; end < 2; end += 1) {
      const out = end === 0 ? startEnd : endEnd;
      const other = end === 0 ? endEnd : startEnd;

      if (this.carriedEnds.has(slot * 2 + end)) {
        freeEnd(
          out,
          other.x + (this.places[slot * 4 + end * 2] ?? 0),
          other.y + (this.places[slot * 4 + end * 2 + 1] ?? 0),
        );
      }
    }

    for (let end = 0; end < 2; end += 1) {
      if (this.hostOf.has(slot * 2 + end)) {
        const out = end === 0 ? startEnd : endEnd;
        const other = end === 0 ? endEnd : startEnd;
        out.side = this.hostVertical[end]
          ? other.x >= out.x
            ? SIDE_E
            : SIDE_W
          : other.y >= out.y
            ? SIDE_S
            : SIDE_N;
      }
    }
  }

  // The stale arrows with their guests, hosts first: an arrow on another is routed after it, along
  // chains of at most MAX_HOST_DEPTH (docs/specs/free-anchors.md, item 5)
  private orderStale(): void {
    const all = [...this.stale];

    for (let i = 0; i < all.length && all.length < this.slots + 1; i += 1) {
      const slot = all[i] ?? 0;

      for (const key of this.keysOfSlot(slot)) {
        for (const guest of this.guests.get(key) ?? []) {
          if (!this.stale.has(guest)) {
            this.stale.add(guest);
            all.push(guest);
          }
        }
      }
    }

    all.sort((a, b) => this.hostDepth(a, 0) - this.hostDepth(b, 0));
    this.stale.clear();

    for (const slot of all) {
      this.stale.add(slot);
    }
  }

  // How many hosts an arrow sits on, one after the other (0 for none)
  private hostDepth(slot: number, depth: number): number {
    if (depth > MAX_HOST_DEPTH) {
      return depth;
    }

    let deepest = 0;

    for (let end = 0; end < 2; end += 1) {
      const host = this.hostOf.get(slot * 2 + end);
      const hostSlot = host === undefined ? undefined : this.slotOf(host);

      if (hostSlot !== undefined) {
        deepest = Math.max(deepest, this.hostDepth(hostSlot, depth + 1) + 1);
      }
    }

    return deepest;
  }

  // The keys an arrow's guests may name it by: its reference, and `a#id` once it has one
  private keysOfSlot(slot: number): string[] {
    const id = this.ids[slot] ?? NaN;
    const ref = this.refOf.get(slot);
    const keys = Number.isNaN(id) ? [] : [arrowKeyOf(id)];
    return ref === undefined ? keys : [...keys, ref];
  }

  /**
   * guestsOf
   *
   * Args:    key: an arrow's
   * Returns: the keys of the arrows with an end on it (docs/specs/free-anchors.md)
   */
  guestsOf(key: string): string[] {
    const slot = this.slotOf(key);
    const keys = slot === undefined ? [key] : this.keysOfSlot(slot);
    const found = new Set<string>();

    for (const own of keys) {
      for (const guest of this.guests.get(own) ?? []) {
        found.add(this.keyOf(guest));
      }
    }

    return [...found];
  }

  /**
   * hostChain
   *
   * Args:    key: an arrow's
   * Returns: the arrows it sits on, one after the other, through either end, as far as
   *          MAX_HOST_DEPTH + 1 of them (a loop shows as the arrow itself among them)
   */
  hostChain(key: string): string[] {
    const chain: string[] = [];
    const walk = (at: string, depth: number): void => {
      const slot = this.slotOf(at);

      if (slot === undefined || depth > MAX_HOST_DEPTH) {
        return;
      }

      for (let end = 0; end < 2; end += 1) {
        const host = this.hostOf.get(slot * 2 + end);

        if (host !== undefined) {
          chain.push(host);
          walk(host, depth + 1);
        }
      }
    };

    walk(key, 0);
    return chain;
  }

  /**
   * nearestAlong
   *
   * Args:    key: an arrow's; x, y: a point
   * Returns: the place along its line as drawn nearest the point, 0 to 1 by length, and that
   *          point; undefined when the arrow is not drawn
   */
  nearestAlong(
    key: string,
    x: number,
    y: number,
  ): { at: number; x: number; y: number } | undefined {
    const slot = this.slotOf(key);

    if (slot === undefined || this.states[slot] !== HELD || (this.counts[slot] ?? 0) < 2) {
      return undefined;
    }

    const points = this.pathOf(slot);
    const data = this.pathData;
    const base = this.pathBase;
    let best = Infinity;
    let bestAlong = 0;
    let walked = 0;
    let bx = 0;
    let by = 0;

    for (let i = 0; i < points - 1; i += 1) {
      const x0 = data[base + i * 2] ?? 0;
      const y0 = data[base + i * 2 + 1] ?? 0;
      const x1 = data[base + i * 2 + 2] ?? 0;
      const y1 = data[base + i * 2 + 3] ?? 0;
      const length = Math.hypot(x1 - x0, y1 - y0);
      const t =
        length === 0
          ? 0
          : Math.min(
              Math.max(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (length * length), 0),
              1,
            );
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      const distance = Math.hypot(x - px, y - py);

      if (distance < best) {
        best = distance;
        bestAlong = walked + t * length;
        bx = px;
        by = py;
      }

      walked += length;
    }

    return { at: walked === 0 ? 0 : bestAlong / walked, x: bx, y: by };
  }

  // A saved brick's rectangle kept
  private keepBox(
    id: number,
    x: number,
    y: number,
    width: number,
    height: number,
    shape: number,
    angle = 0,
    look = 0,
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
    this.boxes[at + 5] = angle;
    this.boxes[at + 6] = look;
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
      const host = this.hostOf.get(slot * 2 + end);

      if (host !== undefined) {
        let slots = this.guests.get(host);

        if (!slots) {
          slots = new Set();
          this.guests.set(host, slots);
        }

        slots.add(slot);
      }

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
          this.keepBox(
            id,
            box.x,
            box.y,
            box.width,
            box.height,
            box.shape ?? 0,
            box.angle ?? 0,
            box.look ?? 0,
          );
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
      const host = this.hostOf.get(slot * 2 + end);

      if (host !== undefined) {
        const slots = this.guests.get(host);
        slots?.delete(slot);

        if (slots?.size === 0) {
          this.guests.delete(host);
        }
      }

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
    const label = this.labels.get(slot);
    const cut = label?.cut === true && (this.drawnSizes & (1 << label.textSize)) !== 0;

    if (label && cut) {
      cutBox[0] = label.x - label.layout.width / 2 - LABEL_GAP;
      cutBox[1] = label.y - label.layout.height / 2 - LABEL_GAP;
      cutBox[2] = label.x + label.layout.width / 2 + LABEL_GAP;
      cutBox[3] = label.y + label.layout.height / 2 + LABEL_GAP;
    }

    const relation = this.isRelation(slot);
    const count =
      this.states[slot] === HELD
        ? emit(
            this.routeData,
            base,
            this.counts[slot] ?? 0,
            this.styles[slot * STYLE_BYTES] ?? 1,
            this.styles[slot * STYLE_BYTES + 1] === 1,
            this.styles[slot * STYLE_BYTES + START_HEAD] ?? 0,
            this.styles[slot * STYLE_BYTES + END_HEAD] ?? 0,
            this.styles[slot * STYLE_BYTES + ROUTE] ?? ROUTE_ELBOW,
            this.selected.has(slot) ||
              this.lit.has(slot) ||
              (relation && slot === this.hoveredSlot),
            cut,
            this.colors[slot] ?? 0,
            relation,
            relation ? this.endMinimum(slot) : 1,
            relation ? this.brackets.get(slot) : undefined,
            this.faded.has(slot) && !this.selected.has(slot),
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
    const ranges = this.dirtyRanges;
    const last = this.dirtyCount - 1;

    // Next to the last range (arrows written in turn): it grows
    if (last >= 0 && from <= (ranges[last * 2 + 1] ?? 0) && to >= (ranges[last * 2] ?? 0)) {
      ranges[last * 2] = Math.min(ranges[last * 2] ?? 0, from);
      ranges[last * 2 + 1] = Math.max(ranges[last * 2 + 1] ?? 0, to);
    } else if (this.dirtyCount < MAX_DIRTY_RANGES) {
      ranges[this.dirtyCount * 2] = from;
      ranges[this.dirtyCount * 2 + 1] = to;
      this.dirtyCount += 1;
    } else {
      // Too many: the range joins the nearest one, the gap between them sent with it
      let nearest = 0;
      let gap = Infinity;

      for (let i = 0; i < this.dirtyCount; i += 1) {
        const apart = Math.max((ranges[i * 2] ?? 0) - to, from - (ranges[i * 2 + 1] ?? 0), 0);

        if (apart < gap) {
          gap = apart;
          nearest = i;
        }
      }

      ranges[nearest * 2] = Math.min(ranges[nearest * 2] ?? 0, from);
      ranges[nearest * 2 + 1] = Math.max(ranges[nearest * 2 + 1] ?? 0, to);
    }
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

// The grid's cell along an axis
function cellOf(v: number | undefined): number {
  return Math.floor((v ?? 0) / GRID_CELL);
}

// A grid cell's key
function gridKey(cx: number, cy: number): number {
  return cy * 4_194_304 + cx;
}

// A moved brick's box, grown by MOVED_REACH: minX, minY, maxX, maxY
const movedBox = new Float64Array(4);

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
    start: pageEndOf(fields.start),
    end: pageEndOf(fields.end),
    bends: [...fields.bends],
  };
}

// An end as the page holds it: its brick and its host (docs/specs/free-anchors.md) by key
function pageEndOf(end: ArrowFields['start']): PageArrow['start'] {
  const { arrow, ...rest } = end;
  const page: PageArrow['start'] = { ...rest, brick: end.brick === null ? null : keyOf(end.brick) };

  if (arrow !== undefined && arrow !== null) {
    page.arrow = arrowKeyOf(arrow);
  }

  return page;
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

/**
 * faceRows
 *
 * Args:    start, end: a relation's ends, each on its table, written in place; startAt, endAt:
 *          their places along their sides (their columns' rows' middles)
 * Purpose: the ends moved to the sides of their tables that face each other (facingSides,
 * docs/specs/database-tables.md, items 9 and 10), each kept at its row. So an end changes side
 * as its table moves past the other, whatever side was saved, even while a drag carries the
 * table and nothing is saved yet. A free end, or one on an arrow, is left alone.
 */
export function faceRows(start: RouteEnd, end: RouteEnd, startAt = 0.5, endAt = 0.5): void {
  if (start.side === FREE_END || end.side === FREE_END || start.width <= 0 || end.width <= 0) {
    return;
  }

  const sides = facingSides(start.left, start.width, end.left, end.width);
  anchorEnd(start, start.left, start.top, start.width, start.height, sides >> 2, startAt);
  anchorEnd(end, end.left, end.top, end.width, end.height, sides & 3, endAt);
}

// The instance being written in `scratch`, and the arrow's place and look it takes: its chunk's
// corner (positions from it, exact in float32 there and the same whatever the view, the shader
// adding the chunks between it and the view's, so a pan writes nothing), its line's width, its
// flags
let emitted = 0;
let cellX = 0;
let cellY = 0;
let originX = 0;
let originY = 0;
let lineWidth = 0;
let lineFlags = 0;
// The corners' radius of the route being written
let cornerRadius = ARROW_RADIUS;

// The flag of a Database page's relation: its line grey whatever its colour (board-arrows.ts)
const RELATION_FLAG = 32;
// The flag of a relation faded by a focus or a path: drawn at FADED_ALPHA (board-arrows.ts)
const FADED_FLAG = 64;

// An instance written: its kind, its first and second points (a head's second is its direction,
// not a place), its third (a corner's centre, a quadratic piece's control point), its phase (a
// head's kind) and two more values (aKind.z and w)
function put(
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
): void {
  if (emitted >= MAX_INSTANCES) {
    return;
  }

  const at = emitted * ARROW_INSTANCE_FLOATS;
  scratch[at] = x0 - originX;
  scratch[at + 1] = y0 - originY;
  scratch[at + 2] = kind === KIND_HEAD ? x1 : x1 - originX;
  scratch[at + 3] = kind === KIND_HEAD ? y1 : y1 - originY;
  scratch[at + 4] = cx - originX;
  scratch[at + 5] = cy - originY;
  scratch[at + 6] = phase;
  scratch[at + 7] = lineWidth;
  scratch[at + 8] = kind;
  scratch[at + 9] = lineFlags;
  scratch[at + 10] = extra;
  scratch[at + 11] = extra2;
  scratch[at + 12] = cellX;
  scratch[at + 13] = cellY;
  emitted += 1;
}

// An arrow's instances written into `scratch` from its route (`n` points from `base` in
// `route`: an elbow's or a straight line's points, a curve's control points), positions from the
// origin; their number
function emit(
  route: Float64Array,
  base: number,
  n: number,
  width: number,
  dashed: boolean,
  storedStart: number,
  storedEnd: number,
  routeKind: number,
  selected: boolean,
  cut: boolean,
  color: number,
  relation = false,
  endMin = 1,
  bracket?: Bracket,
  faded = false,
): number {
  if (n < 2) {
    return 0;
  }

  // A Database page's relation: thin, grey in Ink (flag 32) or in its colour, its corners
  // rounder, its heads crow's feet: the start's as stored, the end's minimum from its foreign
  // key (docs/specs/database-relations-plus.md, items 8, 9 and 12)
  const startHead = relation ? normalHead(storedStart) : storedStart;
  const endHead = relation ? headOf(endOfHead(storedEnd).many, endMin) : storedEnd;

  const scale = relation ? 1 : headScale(width);
  lineWidth = relation ? RELATION_WIDTH : strokeWidth(width);
  cornerRadius = relation ? RELATION_RADIUS : ARROW_RADIUS;
  lineFlags =
    (dashed ? 1 : 0) |
    (selected ? 2 : 0) |
    ((color & 7) << 2) |
    (relation && color === 0 ? RELATION_FLAG : 0) |
    (faded ? FADED_FLAG : 0);
  cellX = Math.floor((route[base] ?? 0) / CHUNK_SIZE);
  cellY = Math.floor((route[base + 1] ?? 0) / CHUNK_SIZE);
  originX = cellX * CHUNK_SIZE;
  originY = cellY * CHUNK_SIZE;
  emitted = 0;
  const startBack = (HEAD_BACK[startHead] ?? 0) * scale;
  const endBack = (HEAD_BACK[endHead] ?? 0) * scale;

  if (routeKind === ROUTE_CURVED && n >= 4) {
    emitCurve(route, base, n, startBack, endBack, cut);
    curveTangent(route, base, 0, 0, onCurve);
    head(startHead, scale, route[base] ?? 0, route[base + 1] ?? 0, -onCurve.x, -onCurve.y);
    const last = (n - 1) / 3 - 1;
    curveTangent(route, base, last, 1, onCurve);
    const ex = route[base + (n - 1) * 2] ?? 0;
    const ey = route[base + (n - 1) * 2 + 1] ?? 0;
    head(endHead, scale, ex, ey, onCurve.x, onCurve.y);
    return emitted;
  }

  emitPolyline(route, base, n, startBack, endBack, cut);
  const px = (i: number): number => route[base + i * 2] ?? 0;
  const py = (i: number): number => route[base + i * 2 + 1] ?? 0;
  // A head points along the route's first or last segment, out of it
  const pointing = (tip: number, from: number): boolean => {
    const span = Math.hypot(px(tip) - px(from), py(tip) - py(from));
    onCurve.x = span > 0 ? (px(tip) - px(from)) / span : 0;
    onCurve.y = span > 0 ? (py(tip) - py(from)) / span : 0;
    return span > 0;
  };

  if (pointing(0, 1)) {
    head(startHead, scale, px(0), py(0), onCurve.x, onCurve.y);
  }

  if (pointing(n - 1, n - 2)) {
    head(endHead, scale, px(n - 1), py(n - 1), onCurve.x, onCurve.y);
  }

  if (bracket) {
    emitBracket(px(0), px(1), bracket.start);
    emitBracket(px(n - 1), px(n - 2), bracket.end);
  }

  return emitted;
}

// A composite end's bracket (docs/specs/database-relations-plus.md, item 2): a line along the
// table's edge at x from its highest to its lowest row, and a dot on each row, just outside the
// edge (the line leaving towards `toward`)
function emitBracket(x: number, toward: number, rows: readonly number[]): void {
  if (rows.length < 2) {
    return;
  }

  let top = Infinity;
  let bottom = -Infinity;

  for (const y of rows) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }

  put(KIND_SEGMENT, x, top, x, bottom, 0, 0, 0, 0, 0);
  // A dot's tip on the edge, its circle outside it: it points into the table
  const inward = toward >= x ? -1 : 1;

  for (const y of rows) {
    head(HEAD_DOT, BRACKET_DOT_SCALE, x, y, inward, 0);
  }
}

// A bracket's dots: the Dot head at this scale, 5 across
const BRACKET_DOT_SCALE = 0.5;

// A head's instance: its tip, the way it points (out of the line), its kind, its scale and its
// reach (the quad the shader draws it in); none for HEAD_NONE
function head(kind: number, scale: number, x: number, y: number, dx: number, dy: number): void {
  if (kind !== HEAD_NONE && (dx !== 0 || dy !== 0)) {
    put(KIND_HEAD, x, y, dx, dy, x, y, kind, scale, (HEAD_REACH[kind] ?? 0) * scale);
  }
}

// An elbow's or a straight line's pieces and rounded corners, short of its heads' backs, cut
// around its label
function emitPolyline(
  route: Float64Array,
  base: number,
  n: number,
  startBack: number,
  endBack: number,
  cut: boolean,
): void {
  const px = (i: number): number => route[base + i * 2] ?? 0;
  const py = (i: number): number => route[base + i * 2 + 1] ?? 0;

  for (let i = 0; i < n - 1; i += 1) {
    lengths[i] = Math.hypot(px(i + 1) - px(i), py(i + 1) - py(i));
  }

  // Each corner's radius; the line drawn short of a head's back
  radii[0] = Math.min(startBack, lengths[0] ?? 0);
  radii[n - 1] = Math.min(endBack, lengths[n - 2] ?? 0);

  for (let i = 1; i < n - 1; i += 1) {
    radii[i] = Math.min(cornerRadius, (lengths[i - 1] ?? 0) / 2, (lengths[i] ?? 0) / 2);
  }

  let along = 0;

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
      // The parts of the piece outside the label's box: before it and after it (cutBox)
      if (cut) {
        crossing(sx, sy, dx, dy, piece);
      } else {
        crossed[0] = piece;
        crossed[1] = piece;
      }

      const enter = crossed[0] ?? piece;
      const leave = crossed[1] ?? piece;

      // A part of a hundredth of a unit is none: the label's edge on the piece's end
      if (enter > MIN_PART) {
        put(KIND_SEGMENT, sx, sy, sx + dx * enter, sy + dy * enter, 0, 0, along, 0, 0);
      }

      if (piece - leave > MIN_PART) {
        put(KIND_SEGMENT, sx + dx * leave, sy + dy * leave, ex, ey, 0, 0, along + leave, 0, 0);
      }
    }

    along += piece;

    // The corner after it, a quarter circle from the end of this piece to the next one's start
    if (i < n - 2 && to > 0) {
      const next = lengths[i + 1] ?? 0;

      const nx = next > 0 ? (px(i + 2) - px(i + 1)) / next : 0;
      const ny = next > 0 ? (py(i + 2) - py(i + 1)) / next : 0;
      // A corner within the label's box is left out, as the pieces are
      const hidden =
        cut &&
        Math.max(ex, px(i + 1) + nx * to) >= (cutBox[0] ?? 0) &&
        Math.min(ex, px(i + 1) + nx * to) <= (cutBox[2] ?? 0) &&
        Math.max(ey, py(i + 1) + ny * to) >= (cutBox[1] ?? 0) &&
        Math.min(ey, py(i + 1) + ny * to) <= (cutBox[3] ?? 0);

      if (next > 0 && !hidden) {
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
}

// The place along a curve's cubic piece `distance` away from its start (or its end, `fromEnd`),
// in a straight line: found by halving, the piece's ends near a head being nearly straight
function placeAt(
  route: Float64Array,
  base: number,
  piece: number,
  distance: number,
  fromEnd: boolean,
): number {
  const at = base + (fromEnd ? piece * 6 + 6 : piece * 6);
  const x = route[at] ?? 0;
  const y = route[at + 1] ?? 0;
  let low = 0;
  let high = 1;

  for (let k = 0; k < 24; k += 1) {
    const mid = (low + high) / 2;
    curvePoint(route, base, piece, fromEnd ? 1 - mid : mid, onCurve);

    if (Math.hypot(onCurve.x - x, onCurve.y - y) < distance) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return fromEnd ? 1 - high : high;
}

// A curve's quadratic pieces: each cubic piece, short of the heads' backs at the curve's ends,
// as two to eight quadratics (as many as keep them within QUAD_TOLERANCE of it), cut around
// the label
function emitCurve(
  route: Float64Array,
  base: number,
  n: number,
  startBack: number,
  endBack: number,
  cut: boolean,
): void {
  const pieces = (n - 1) / 3;
  let along = 0;

  for (let piece = 0; piece < pieces; piece += 1) {
    const from = piece === 0 && startBack > 0 ? placeAt(route, base, 0, startBack, false) : 0;
    const to = piece === pieces - 1 && endBack > 0 ? placeAt(route, base, piece, endBack, true) : 1;

    if (to - from <= 1e-4) {
      continue;
    }

    // As many quadratics as keep them within QUAD_TOLERANCE: a cubic made one quadratic strays
    // by √3 / 36 × |P3 − 3 P2 + 3 P1 − P0|, a k-th of it by that over k³
    const at = base + piece * 6;
    const v = (k: number): number => route[at + k] ?? 0;
    const third = Math.hypot(v(6) - 3 * v(4) + 3 * v(2) - v(0), v(7) - 3 * v(5) + 3 * v(3) - v(1));
    const stray = (Math.sqrt(3) / 36) * third * (to - from) ** 3;
    const quads = Math.min(
      Math.max(Math.ceil(Math.cbrt(stray / QUAD_TOLERANCE)), 2),
      QUADS_A_PIECE,
    );

    for (let q = 0; q < quads; q += 1) {
      const a = from + ((to - from) * q) / quads;
      const b = from + ((to - from) * (q + 1)) / quads;
      const span = b - a;
      // The cubic between a and b (its ends and their handles from the derivative), made a
      // quadratic whose control point is the mean of its handles' ends pushed out
      curvePoint(route, base, piece, a, onCurve);
      const ax = onCurve.x;
      const ay = onCurve.y;
      curvePoint(route, base, piece, b, along2);
      const bx = along2.x;
      const by = along2.y;
      const h1x = ax + (span / 3) * derivative(route, at, a, 0);
      const h1y = ay + (span / 3) * derivative(route, at, a, 1);
      const h2x = bx - (span / 3) * derivative(route, at, b, 0);
      const h2y = by - (span / 3) * derivative(route, at, b, 1);
      const qx = (3 * (h1x + h2x) - (ax + bx)) / 4;
      const qy = (3 * (h1y + h2y) - (ay + by)) / 4;
      along = emitQuad(ax, ay, qx, qy, bx, by, along, cut);
    }
  }
}

// A cubic piece's derivative at t along an axis (0 for x, 1 for y), its points from `at`
function derivative(route: Float64Array, at: number, t: number, axis: number): number {
  const v = (k: number): number => route[at + k * 2 + axis] ?? 0;
  const u = 1 - t;
  return 3 * u * u * (v(1) - v(0)) + 6 * u * t * (v(2) - v(1)) + 3 * t * t * (v(3) - v(2));
}

// A quadratic piece's point at t along an axis
function quadAt(a: number, q: number, c: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * q + t * t * c;
}

// A quadratic piece written, from (ax, ay) to (cx, cy) through the control (qx, qy), its dash's
// phase `along`; around the label's box when cut (the parts outside it, split where the piece
// crosses its edges); the phase after it returned
function emitQuad(
  ax: number,
  ay: number,
  qx: number,
  qy: number,
  cx: number,
  cy: number,
  along: number,
  cut: boolean,
): number {
  const chord = Math.hypot(cx - ax, cy - ay);
  const length = (2 * chord + Math.hypot(qx - ax, qy - ay) + Math.hypot(cx - qx, cy - qy)) / 3;
  let count = 0;

  if (cut) {
    // Where the piece crosses each edge's line: the roots of a quadratic in t, within (0, 1)
    for (let edge = 0; edge < 4; edge += 1) {
      const axis = edge & 1;
      const p0 = axis === 0 ? ax : ay;
      const p1 = axis === 0 ? qx : qy;
      const p2 = axis === 0 ? cx : cy;
      const value = cutBox[edge] ?? 0;
      const a = p0 - 2 * p1 + p2;
      const b = 2 * (p1 - p0);
      const c = p0 - value;

      if (Math.abs(a) < 1e-9) {
        if (Math.abs(b) > 1e-9) {
          count = addCut(count, -c / b);
        }

        continue;
      }

      const disc = b * b - 4 * a * c;

      if (disc >= 0) {
        const root = Math.sqrt(disc);
        count = addCut(count, (-b - root) / (2 * a));
        count = addCut(count, (-b + root) / (2 * a));
      }
    }
  }

  // The parts between the cuts, those outside the box written, joined when in turn
  let partFrom = 0;
  let previous = 0;
  let outside = false;

  for (let k = 0; k <= count; k += 1) {
    const next = k < count ? (cuts[k] ?? 1) : 1;
    const middle = (previous + next) / 2;
    const mx = quadAt(ax, qx, cx, middle);
    const my = quadAt(ay, qy, cy, middle);
    const out =
      !cut ||
      mx < (cutBox[0] ?? 0) ||
      mx > (cutBox[2] ?? 0) ||
      my < (cutBox[1] ?? 0) ||
      my > (cutBox[3] ?? 0);

    if (out && !outside) {
      partFrom = previous;
    }

    if (!out && outside) {
      quadPart(ax, ay, qx, qy, cx, cy, partFrom, previous, along, length);
    }

    outside = out;
    previous = next;
  }

  if (outside) {
    quadPart(ax, ay, qx, qy, cx, cy, partFrom, 1, along, length);
  }

  return along + length;
}

// A cut at t kept, in order, when within (0, 1); the cuts' number returned
function addCut(count: number, t: number): number {
  if (!(t > 1e-6 && t < 1 - 1e-6) || count >= cuts.length) {
    return count;
  }

  let k = count;

  while (k > 0 && (cuts[k - 1] ?? 0) > t) {
    cuts[k] = cuts[k - 1] ?? 0;
    k -= 1;
  }

  cuts[k] = t;
  return count + 1;
}

// The part of a quadratic piece from t0 to t1 written: a quadratic again (its control point from
// the tangent at t0), or a straight piece when it has no bend
function quadPart(
  ax: number,
  ay: number,
  qx: number,
  qy: number,
  cx: number,
  cy: number,
  t0: number,
  t1: number,
  along: number,
  length: number,
): void {
  const sx = quadAt(ax, qx, cx, t0);
  const sy = quadAt(ay, qy, cy, t0);
  const ex = quadAt(ax, qx, cx, t1);
  const ey = quadAt(ay, qy, cy, t1);
  const span = t1 - t0;

  if (Math.hypot(ex - sx, ey - sy) <= MIN_PART) {
    return;
  }

  // The derivative at t0, halved and scaled to the part
  const kx = sx + span * ((1 - t0) * (qx - ax) + t0 * (cx - qx));
  const ky = sy + span * ((1 - t0) * (qy - ay) + t0 * (cy - qy));
  const chord = Math.hypot(ex - sx, ey - sy);
  // The control point's distance from the chord: under a hundredth of a unit, a straight piece
  const bend = Math.abs((kx - sx) * (ey - sy) - (ky - sy) * (ex - sx)) / chord;
  const phase = along + t0 * length;

  if (bend < 0.01) {
    put(KIND_SEGMENT, sx, sy, ex, ey, 0, 0, phase, 0, 0);
  } else {
    put(KIND_QUAD, sx, sy, ex, ey, kx, ky, phase, span * length, 0);
  }
}

// Where a piece from (sx, sy) along (dx, dy), `piece` long, enters and leaves the cut box, as
// distances along it, written into `crossed`: (piece, piece) when it does not meet it
function crossing(sx: number, sy: number, dx: number, dy: number, piece: number): void {
  let enter = 0;
  let leave = piece;

  for (let axis = 0; axis < 2; axis += 1) {
    const start = axis === 0 ? sx : sy;
    const step = axis === 0 ? dx : dy;
    const min = cutBox[axis] ?? 0;
    const max = cutBox[axis + 2] ?? 0;

    if (step === 0) {
      if (start < min || start > max) {
        enter = piece;
        leave = piece;
        break;
      }

      continue;
    }

    const a = (min - start) / step;
    const b = (max - start) / step;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }

  crossed[0] = enter >= leave ? piece : enter;
  crossed[1] = enter >= leave ? piece : leave;
}

/**
 * routeLength
 *
 * Args:    route, base, count: a route's points, x then y, from `base`
 * Returns: its length, in board units, its corners square
 */
export function routeLength(route: Float64Array, base: number, count: number): number {
  let total = 0;

  for (let i = 0; i < count - 1; i += 1) {
    total += Math.hypot(
      (route[base + i * 2 + 2] ?? 0) - (route[base + i * 2] ?? 0),
      (route[base + i * 2 + 3] ?? 0) - (route[base + i * 2 + 1] ?? 0),
    );
  }

  return total;
}

/**
 * pointOnRoute
 *
 * Args:    route, base, count: a route's points; along: a distance along it; out: written
 * Returns: whether the route's part there runs up and down rather than across; out set to the
 *          point as pointAlong sets it
 */
export function pointOnRoute(
  route: Float64Array,
  base: number,
  count: number,
  along: number,
  out: { x: number; y: number },
): boolean {
  let left = Math.max(along, 0);
  let vertical = false;

  for (let i = 0; i < count - 1; i += 1) {
    const x0 = route[base + i * 2] ?? 0;
    const y0 = route[base + i * 2 + 1] ?? 0;
    const x1 = route[base + i * 2 + 2] ?? 0;
    const y1 = route[base + i * 2 + 3] ?? 0;
    const length = Math.hypot(x1 - x0, y1 - y0);

    if (length > 0) {
      vertical = Math.abs(y1 - y0) >= Math.abs(x1 - x0);
    }

    if (left <= length && length > 0) {
      out.x = x0 + ((x1 - x0) * left) / length;
      out.y = y0 + ((y1 - y0) * left) / length;
      return vertical;
    }

    left -= length;
  }

  out.x = route[base + (count - 1) * 2] ?? 0;
  out.y = route[base + (count - 1) * 2 + 1] ?? 0;
  return vertical;
}

/**
 * pointAlong
 *
 * Args:    route, base, count: a route's points; along: a distance along it; out: written
 * Purpose: out set to the route's point that far from its start, its last point past its end
 */
export function pointAlong(
  route: Float64Array,
  base: number,
  count: number,
  along: number,
  out: { x: number; y: number },
): void {
  let left = Math.max(along, 0);

  for (let i = 0; i < count - 1; i += 1) {
    const x0 = route[base + i * 2] ?? 0;
    const y0 = route[base + i * 2 + 1] ?? 0;
    const x1 = route[base + i * 2 + 2] ?? 0;
    const y1 = route[base + i * 2 + 3] ?? 0;
    const length = Math.hypot(x1 - x0, y1 - y0);

    if (left <= length && length > 0) {
      out.x = x0 + ((x1 - x0) * left) / length;
      out.y = y0 + ((y1 - y0) * left) / length;
      return;
    }

    left -= length;
  }

  out.x = route[base + (count - 1) * 2] ?? 0;
  out.y = route[base + (count - 1) * 2 + 1] ?? 0;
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
    const span = (x1 - x0) ** 2 + (y1 - y0) ** 2;
    const t =
      span > 0 ? Math.min(Math.max(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / span, 0), 1) : 0;
    nearest = Math.min(nearest, Math.hypot(x - (x0 + (x1 - x0) * t), y - (y0 + (y1 - y0) * t)));
  }

  return nearest;
}

/** The sides, for the anchors drawn: their middles' places along them. */
export const SIDES = [SIDE_N, SIDE_E, SIDE_S, SIDE_W] as const;
