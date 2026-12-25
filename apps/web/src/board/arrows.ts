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
// within a budget per update, the others waiting on their route. An arrow's own values
// (docs/specs/arrow-free-values.md) are its line's width, its dots and its label's size and line
// height: the heads and the hit test follow the width.
import {
  BORDER_WIDTHS,
  NO_GROUPS,
  TEXT_SIZES,
  textSizeCode,
  textUnits,
} from '@applied/contracts/brick';
import {
  HEAD_MANY,
  ARROW_TEXT_SIZE,
  ARROW_THICK,
  ARROW_THIN,
  HEAD_NONE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
  LABEL_MIDDLE,
  NO_ARROW_ORDER,
  bendsOf,
  groupsOf,
  textOf,
  type ArrowColumns,
  type ArrowFields,
} from '@applied/contracts/arrow';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import {
  HEAD_BACK,
  HEAD_HALF,
  HEAD_REACH,
  headScale,
  SMALL_MANY,
  SMALL_ONE,
} from './arrow-heads.js';
import type { Lanes } from '../database/lanes.js';
import type { Obstacles } from './arrow-obstacles.js';
import {
  anchorEnd,
  curvePoint,
  curveTangent,
  flattenCurve,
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
import { seenThrough, type ClipBox, type ClipTable } from './clips.js';
import { OVER_ALL } from './depth.js';
import { angleAt, INSTANCE_BYTES, lookAt, shapeAt } from './gpu-layout.js';
import { keyOf } from './live-layer.js';
import type { Rect } from './rect.js';
import {
  layoutLabel,
  LINE_HEIGHT_RATIO,
  TEXT_MIN_PIXELS,
  type LabelLayout,
  type Measure,
} from './text-layout.js';

/**
 * PageArrow
 *
 * Usage:  an arrow as the page holds it: its ends name their bricks by their keys in the live
 * layer (`#id`, or the page's reference of a brick created), null for a free end.
 */
export type PageArrow = ArrowFields<string | null>;

/** The radius of an arrow's corners, in board units (less on a short segment). */
const ARROW_RADIUS = 8;

/** The floats of an instance of the arrows' mesh: (x0, y0, x1, y1), (cx, cy, phase, width),
 * (kind, flags, radius or head's half width, head's length), (chunk x, chunk y); the places from
 * that chunk's corner; the flags: dashed (1), selected (2, drawn in the selection's colour), the
 * colour's index in the board's paints (bits 2–9, docs/specs/free-values.md), dotted (1024), the
 * end's head (2048: the line's phase falls from its tip, it rises from the start's), a database's
 * relation (4096 fainter, 8192 to come, 16384 not enforced, 32768 every one); its depth; the
 * slot of the frame it is drawn within (clips.ts). */
export const ARROW_INSTANCE_FLOATS = 16;

/** The kinds of instances: a straight piece, a corner (a quarter circle), a head, nothing, a
 * curve's quadratic piece. A head's instance holds its kind in the phase's float (aMore.z), its
 * scale and its reach in aKind.z and w, and in aMore.xy what the shader needs to leave the line
 * under a see-through head: how far from its tip the line stops, the line's phase at its tip (for
 * a dotted line, the dots' period in place of the first). A quadratic piece holds its control
 * point in aMore.xy and its length in aKind.z. Any piece of a dotted line holds the dots' period
 * in aKind.w. */
export const KIND_SEGMENT = 0;
export const KIND_ARC = 1;
export const KIND_HEAD = 2;
export const KIND_NONE = 3;
export const KIND_QUAD = 4;

// The flags of a dotted line and of the end's head (ARROW_INSTANCE_FLOATS)
const DOTTED_FLAG = 1_024;
const END_HEAD_FLAG = 2_048;

// The flags of a database's relation (docs/specs/database-diagram.md): fainter than the rest while another
// one is lit up; to come, in dashes; not enforced, in dots; the last two at once, a dash and a dot
const FAINT_FLAG = 4_096;
const PLANNED_FLAG = 8_192;
const LOOSE_FLAG = 16_384;
const RELATION_FLAG = 32_768;

// A relation's own look: its line, wider when it is lit up or selected, its corners, and its two ends'
// small heads (arrow-heads.ts)
const RELATION_WIDTH = 1.25;
const RELATION_LIT = 1.5;
const RELATION_RADIUS = 6;

// A head's distance to a line that never comes under it, for the shader
const NO_STEM = 1e9;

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

// The most arrows followed from one to the one it is on, when one of them is hidden
const MAX_HOSTS = 16;

/** The frames as the arrows read them: which slot cuts an arrow, and what is hidden. */
export type ArrowClips = Pick<ClipTable, 'shared' | 'clipsOf' | 'hidesAll' | 'hiddenSlot'>;

/** What an arrow's fields leave out when it has none of its own: said in an update, or the server would keep the one it
 * had (a dotted line made dashed, an arrow brought back over every brick). */
export const PLAIN_ARROW = {
  lineWidth: 0,
  textPx: 0,
  lineHeight: 0,
  dotted: false,
  order: null,
  hidden: false,
  name: '',
  definition: '',
};

/**
 * Label
 *
 * Usage:  an arrow's label as drawn now: its text, its size's code (textSizeCode), its line height
 * in percent (0 for the default), its lines and box (arrowLabelLayout), its
 * centre on the route, whether the line is cut around it (not when it would reach a head), and
 * the places along the route, by length, its centre is kept between (`low`, `high`, of `length`).
 */
export interface Label {
  text: string;
  textSize: number;
  lineHeight: number;
  /** Its arrow's colour, an index in the board's paints (palette-glsl.ts). */
  color: number;
  layout: LabelLayout;
  x: number;
  y: number;
  cut: boolean;
  low: number;
  high: number;
  length: number;
  /** Its arrow's place among the bricks, undefined for over them all. */
  order: number | undefined;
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

// The largest of the labels' presets (S to XL), an index in TEXT_SIZES
const LARGEST_LABEL = 3;

/**
 * labelLineRatio
 *
 * Args:    lineHeight: a label's line height in percent of its size, 0 for the default
 * Returns: its lines' height, as a share of its size (docs/specs/arrow-free-values.md, item 5)
 */
export const labelLineRatio = (lineHeight: number | undefined): number =>
  lineHeight ? lineHeight / 100 : LINE_HEIGHT_RATIO;

/**
 * arrowLabelLayout
 *
 * Args:    text; size: its size's code (textSizeCode); lineHeight: in percent, 0 for the default;
 *          measure: the font's widths
 * Returns: the label laid out as layoutLabel does, at its own line height; a label larger than XL
 *          wraps where XL does, its room growing with it, so that its words are never cut for
 *          their size (docs/specs/arrow-free-values.md)
 */
export function arrowLabelLayout(
  text: string,
  size: number,
  lineHeight: number,
  measure: Measure,
): LabelLayout {
  const grown = Math.max(1, textUnits(size) / TEXT_SIZES[LARGEST_LABEL]);
  const layout = layoutLabel(text, grown > 1 ? LARGEST_LABEL : size, measure);

  if (grown === 1 && lineHeight === 0) {
    return layout;
  }

  const fontSize = layout.fontSize * grown;
  const line = fontSize * labelLineRatio(lineHeight);

  return {
    ...layout,
    fontSize,
    lineHeight: line,
    width: layout.width * grown,
    height: layout.lines.length * line,
  };
}

/**
 * smallestLabel
 *
 * Args:    scale: screen pixels per board unit
 * Returns: the smallest label's size drawn at that zoom, in whole board units: as readable()
 *          (text-layout.ts) says for each size, as one number that any size is compared with
 */
export function smallestLabel(scale: number): number {
  return Math.ceil(TEXT_MIN_PIXELS / scale - 1e-9);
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
  /** The slot of the frame its arrow is drawn within (clips.ts), and the outlines it is seen
   * through: none for most. */
  clip: number;
  clips: readonly ClipBox[];
}

const NO_CLIPS: readonly ClipBox[] = [];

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
 * Args:    width: an arrow's (ARROW_THIN or ARROW_THICK); lineWidth: its own width in half units,
 *          0 or left out for none (docs/specs/arrow-free-values.md)
 * Returns: its line's width in board units (its heads' sizes are in arrow-heads.ts)
 */
export const strokeWidth = (width: number, lineWidth = 0): number =>
  lineWidth > 0 ? lineWidth / 2 : (BORDER_WIDTHS[width] ?? 1.5);

/** An arrow's line's kinds, as the inspector sets them (docs/specs/arrow-free-values.md). */
export const LINE_SOLID = 0;
export const LINE_DASHED = 1;
export const LINE_DOTTED = 2;

/**
 * arrowWidthOf
 *
 * Args:    fields: an arrow's
 * Returns: its line's width in board units: its own, or Thin's or Thick's
 */
export const arrowWidthOf = (fields: PageArrow): number =>
  strokeWidth(fields.width, fields.lineWidth);

/**
 * arrowDashOf
 *
 * Args:    fields: an arrow's
 * Returns: its line's kind: LINE_SOLID, LINE_DASHED or LINE_DOTTED
 */
export const arrowDashOf = (fields: PageArrow): number =>
  fields.dashed ? (fields.dotted === true ? LINE_DOTTED : LINE_DASHED) : LINE_SOLID;

/**
 * arrowTextPxOf
 *
 * Args:    fields: an arrow's
 * Returns: its label's size in board units: its own, or its preset's
 */
export const arrowTextPxOf = (fields: PageArrow): number =>
  textUnits(textSizeCode(fields.textSize, fields.textPx));

/**
 * headReach
 *
 * Args:    head: a head's kind; width: its line's, in board units (strokeWidth)
 * Returns: how far it reaches back from the anchor along the route, in board units (0 for none)
 */
export const headReach = (head: number, width: number): number =>
  (HEAD_REACH[head] ?? 0) * headScale(width);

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
const ROUTING_BUDGET_MS = 1.5;

/** The budget while arrows' ends move (a drag), in ms: a frame of a drag on a display at 180 Hz
 * has little to spare, and the bench's drag of 1 000 bricks with their arrows missed one frame
 * in ten with the full budget; the arrows left go around the bricks once the drag stops. */
const MOVING_BUDGET_MS = 0.5;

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

// The bits kept of a brick's id to tell quickly that no arrow is anchored to it: 2^20 bits, 128 KB.
// Two ids may share one, which only costs a lookup in the map
const ANCHORED_MASK = (1 << 20) - 1;

// The slots and the bricks' rectangles held at first; doubled when full
const FIRST_SLOTS = 64;

// A slot's style bytes: width, the line's kind (solid, dashed, dotted), the start's head, the end's
// head, the route, then its own values (docs/specs/arrow-free-values.md), 0 for none: the line's
// width in half units, the label's size in units and its line height in percent
const STYLE_BYTES = 8;
const START_HEAD = 2;
const END_HEAD = 3;
const ROUTE = 4;
const LINE_WIDTH = 5;
const TEXT_PX = 6;
const LINE_HEIGHT = 7;

// The line's kinds, in a slot's second style byte
const SOLID = 0;
const DASHED = 1;
const DOTTED = 2;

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
  private labelAts = new Float64Array(FIRST_SLOTS);
  private readonly texts = new Map<number, string>();
  // The groups of the arrows in some, by slot (docs/specs/groups.md): few arrows are
  private readonly groups = new Map<number, readonly number[]>();
  private readonly labels = new Map<number, Label>();
  // The font's widths, once loaded: no label is laid out before
  private measure: Measure | undefined;
  // The smallest label's size drawn at the view's zoom, in board units: a line is cut around a
  // label only while it is drawn
  private drawnFrom = Infinity;
  /** The largest label's size met, in board units: none is drawn at a zoom where it is not. */
  largestLabel = 0;
  /** The largest of the labels the last labelsIn() left out as too small, 0 for none. */
  largestHidden = 0;
  private routes = new Float64Array(FIRST_SLOTS * ROUTE_FLOATS);
  // The bends of the arrows shaped by hand, x then y, by slot (most arrows have none, so not a
  // column); the routes longer than the column holds, by slot; the array the last routeBase()
  // read a slot's route from
  private readonly bends = new Map<number, Float64Array>();
  // The arrows with a place among the bricks (docs/specs/layouts-without-limits.md): few
  private readonly orders = new Map<number, number>();
  private readonly longRoutes = new Map<number, Float64Array>();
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
  // A bit an id, folded: 0 when no arrow was ever anchored to that brick. Read before `anchorsById`
  // for every brick of a chunk that arrives: a million lookups in a map were a tenth of the opening
  private readonly anchoredBits = new Uint32Array((ANCHORED_MASK + 1) >> 5);
  // The ids of the bricks created on the page and saved since, by the reference they were made
  // by: the page goes on naming such a brick by its reference while it stays in the live layer,
  // so an arrow drawn to it after its save is anchored by its id, which still finds it once it
  // leaves the live layer for its chunk (renameBrick)
  private readonly brickIds = new Map<string, number>();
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
  // The bricks that lie in a frame that clips, by each of their keys: the slot of the frame they are
  // in; the arrows drawn within one, by slot; the frames (docs/specs/layouts-without-limits.md,
  // step 3: an arrow is clipped when both its ends are in the frame)
  private within: ReadonlyMap<string, number> = new Map();
  private readonly clips = new Map<number, number>();
  private table: ArrowClips | undefined;
  // The arrows hidden on their own and those with a name, by slot (docs/specs/layers-and-modes.md),
  // and the ids of those the server says an end hides while the page does not hold that end's brick
  private readonly hides = new Set<number>();
  private readonly names = new Map<number, string>();
  // The relations of a database, by slot (docs/specs/database-diagram.md): what each one says
  private readonly definitions = new Map<number, string>();
  // What keeps their lines apart, once a database page has its code
  private lanes: Lanes | undefined;
  /** Grows whenever a relation may have changed, or the key of a table one is on. */
  relationEdits = 0;
  // Those lit up, and those made fainter, while something of the database is pointed at or selected
  private readonly lights = new Map<number, number>();
  // Where the ends of a relation are drawn on their sides, until those the server set are read (expect)
  private readonly awaited = new Map<number, readonly [number, number]>();
  private away: ReadonlySet<number> = new Set();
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
   *   - obstacles: the bricks the elbow arrows near the view go around (none: they go around
   *             only their own, docs/specs/routing-around-bricks.md)
   */
  constructor(
    private readonly boxOf: BoxOf,
    private readonly lookup: BakedLookup = () => undefined,
    private readonly obstacles?: Obstacles,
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
      this.relationEdits += this.definitions.has(slot) ? 1 : 0;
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
   * Purpose: the ends anchored to it name it by its new key, and so do those anchored to it by
   * its reference later (writeFields): an end left on a reference would lose its brick once the
   * brick leaves the live layer, the arrow not drawn until the next snapshot
   */
  renameBrick(from: string, to: string): void {
    const renamed = idOfKey(to);

    if (renamed !== undefined) {
      this.brickIds.set(from, renamed);
    }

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

    this.relationEdits += 1;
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
   * passBrick
   *
   * Args:    brickKey: a brick hidden or shown with the frame it is in
   * Purpose: the elbow arrows near it routed again: it is in their way, or no longer is
   */
  passBrick(brickKey: string): void {
    if (this.obstacles && this.avoidingCount > 0) {
      this.moved.add(brickKey);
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
   * from them at the next update(); the other bricks cost a lookup in a map. The elbow arrows near them
   * are queued too: one whose own bricks came first was routed straight through them
   */
  bricksArrived(cx: number, cy: number, ids: Uint32Array, instances: ArrayBuffer): void {
    const floats = new Float32Array(instances);
    const bytes = new Uint8Array(instances);
    const shorts = new Uint16Array(instances);

    if (this.obstacles && this.avoidingCount > 0) {
      this.passArrived(cx * CHUNK_SIZE, cy * CHUNK_SIZE, floats, ids.length);
    }

    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i] ?? 0;

      const bit = id & ANCHORED_MASK;

      if (((this.anchoredBits[bit >> 5] ?? 0) & (1 << (bit & 31))) === 0) {
        continue;
      }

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
          angleAt(shorts, at / (INSTANCE_BYTES / 4)),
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
   * light
   *
   * Args:    keys: the relations of a database lit up, the others being made fainter; undefined for none
   * Purpose: what a table is tied to stands out (docs/specs/database-diagram.md, item 13): only those that
   *          change are written again, and none is routed again
   */
  light(keys: ReadonlySet<string> | undefined): void {
    for (const slot of this.definitions.keys()) {
      const flag = keys === undefined ? 0 : keys.has(this.keyOf(slot)) ? 2 : FAINT_FLAG;

      if (flag !== (this.lights.get(slot) ?? 0)) {
        this.lights.set(slot, flag);
        this.rewrite.add(slot);
      }
    }
  }

  /**
   * expect
   *
   * Args:    key: a relation's; start, end: where its ends are to be on their sides, as shares of its
   *          blocks' heights as the board has them now (past 1 when a block is about to grow)
   * Purpose: a database's tables show another level of detail at once, while the server's bake of it takes
   *          seconds: the relations are drawn on the rows meanwhile. Drawn only: nothing is saved, and what
   *          is read or edited of the relation next takes its place
   */
  expect(key: string, start: number, end: number): void {
    const slot = this.slotOf(key);

    if (slot !== undefined && this.states[slot] === HELD) {
      this.awaited.set(slot, [start, end]);
      this.stale.add(slot);
    }
  }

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
   * Args:    from: the smallest label's size drawn at the view's zoom, in board units
   *          (smallestLabel); Infinity for none
   * Purpose: the arrows whose label starts or stops being drawn written again, cut around it
   * while it is drawn, whole when not (docs/specs/arrow-text.md, Key functionality 9)
   */
  setDrawnSizes(from: number): void {
    const before = this.drawnFrom;

    if (from === before) {
      return;
    }

    this.drawnFrom = from;

    if (Math.min(from, before) > this.largestLabel) {
      return;
    }

    for (const [slot, label] of this.labels) {
      const size = textUnits(label.textSize);

      if (size >= from !== size >= before) {
        this.rewrite.add(slot);
      }
    }
  }

  /**
   * reclip
   *
   * Args:    within: the bricks in a frame that clips, at any depth, by each of their keys: the
   *          slot of the frame they are in, the hidden bricks with theirs; table: the frames; away:
   *          the ids of the arrows hidden by a brick the page does not hold
   * Purpose: the arrows whose both ends are in such a frame cut to it, at the next update(), those
   *          with an end hidden no longer drawn; the others given back whole
   */
  reclip(
    within: ReadonlyMap<string, number>,
    table: ArrowClips,
    away: ReadonlySet<number> = new Set(),
  ): void {
    const before = this.within;
    const gone = this.away;
    this.within = within;
    this.table = table;
    this.away = away;

    for (const ids of [gone, away]) {
      for (const id of ids) {
        const slot = gone.has(id) === away.has(id) ? undefined : this.byId.get(id);

        if (slot !== undefined) {
          this.reclipOne(slot, 0);
        }
      }
    }

    for (const keys of [before.keys(), within.keys()]) {
      for (const key of keys) {
        const id = idOfKey(key);
        const slots = id === undefined ? this.anchorsByRef.get(key) : this.anchoredSlots(id);

        for (const slot of slots ?? []) {
          this.reclipOne(slot, 0);
        }
      }
    }
  }

  // The arrow written again when what it is drawn within changed, and those on it with it: they are
  // hidden with their host
  private reclipOne(slot: number, depth: number): void {
    if (this.clipOf(slot) === (this.clips.get(slot) ?? 0) && depth === 0) {
      return;
    }

    this.rewrite.add(slot);

    if (depth < MAX_HOSTS) {
      for (const guest of this.guests.get(this.keyOf(slot)) ?? []) {
        this.reclipOne(guest, depth + 1);
      }
    }
  }

  // Whether an arrow is hidden: on its own, by a brick or a frame hidden at either end, or with the
  // arrow it is on (docs/specs/layers-and-modes.md, item 27)
  private hiddenAt(slot: number, depth: number): boolean {
    if (this.hides.has(slot) || this.away.has(this.ids[slot] ?? NaN)) {
      return true;
    }

    for (let end = 0; end < 2; end += 1) {
      const within = this.within.get(this.ownKey(slot, end)) ?? 0;

      if (within !== 0 && this.table?.hidesAll(within) === true) {
        return true;
      }

      const host = this.hostOf.get(slot * 2 + end);
      const on = host === undefined ? undefined : this.slotOf(host);

      if (on !== undefined && depth < MAX_HOSTS && this.hiddenAt(on, depth + 1)) {
        return true;
      }
    }

    return false;
  }

  // The slot of the innermost frame holding both ends of an arrow, when one of those above clips;
  // the hidden bricks' for an arrow that is hidden
  private clipOf(slot: number): number {
    if (this.within.size === 0 && this.hides.size === 0 && this.away.size === 0) {
      return 0;
    }

    if (this.table && this.hiddenAt(slot, 0)) {
      return this.table.hiddenSlot;
    }

    const a = this.within.get(this.ownKey(slot, 0)) ?? 0;
    const b = this.within.get(this.ownKey(slot, 1)) ?? 0;

    return a === 0 || b === 0 ? 0 : a === b ? a : (this.table?.shared(a, b) ?? 0);
  }

  private ownKey(slot: number, end: number): string {
    const brick = this.ownBrick(slot, end);

    return typeof brick === 'string' ? brick : Number.isNaN(brick) ? '' : keyOf(brick);
  }

  // The outlines an arrow is seen through
  private clipsOf(slot: number): readonly ClipBox[] {
    const clip = this.clips.get(slot);

    return clip === undefined ? NO_CLIPS : (this.table?.clipsOf(clip) ?? NO_CLIPS);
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
   * Args:    rect: a rectangle of the board; out: the labels meeting it are appended to it; from:
   *          the smallest size appended, in board units (every one when left out)
   * Purpose: the labels to draw, without an array made a frame; `largestHidden` the largest size
   *          left out
   */
  labelsIn(rect: Rect, out: ShownLabel[], from = 0): void {
    this.largestHidden = 0;

    for (const [slot, label] of this.labels) {
      const size = label.layout.fontSize;

      if (size < from) {
        this.largestHidden = Math.max(this.largestHidden, size);
        continue;
      }

      const halfWidth = label.layout.width / 2;
      const halfHeight = label.layout.height / 2;

      if (
        label.x + halfWidth >= rect.minX &&
        label.x - halfWidth <= rect.maxX &&
        label.y + halfHeight >= rect.minY &&
        label.y - halfHeight <= rect.maxY
      ) {
        out.push({
          key: this.keyOf(slot),
          label,
          selected: this.selected.has(slot),
          clip: this.clips.get(slot) ?? 0,
          clips: this.clipsOf(slot),
        });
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

  // The arrows routed around the bricks whose windows meet the box of a chunk's bricks, which may reach out
  // of it, queued: they are in their way only now
  private passArrived(x: number, y: number, floats: Float32Array, count: number): void {
    const near = movedBox;
    near.fill(Infinity, 0, 2);
    near.fill(-Infinity, 2, 4);

    for (let at = 0; at < count * CHUNK_FLOATS; at += CHUNK_FLOATS) {
      const left = x + (floats[at] ?? 0);
      const top = y + (floats[at + 1] ?? 0);
      near[0] = Math.min(near[0] ?? 0, left);
      near[1] = Math.min(near[1] ?? 0, top);
      near[2] = Math.max(near[2] ?? 0, left + (floats[at + 2] ?? 0));
      near[3] = Math.max(near[3] ?? 0, top + (floats[at + 3] ?? 0));
    }

    near[0] = (near[0] ?? 0) - MOVED_REACH;
    near[1] = (near[1] ?? 0) - MOVED_REACH;
    near[2] = (near[2] ?? 0) + MOVED_REACH;
    near[3] = (near[3] ?? 0) + MOVED_REACH;

    // Those in the grid are the ones near the view, fewer than the cells of a chunk
    for (const cell of this.grid.values()) {
      for (const slot of cell) {
        this.queueNear(slot);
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
   *          under: the order of the brick seen on top there, asked for once an arrow with a place
   *          among the bricks is met: it is under it, and not met there
   * Returns: the key of the arrow whose line, as wide as it is drawn, or a wide line's head, is
   * nearest the point within `reach`, the one drawn last on a tie (two lines under the point); undefined when none is
   */
  arrowAt(x: number, y: number, reach: number, under?: () => number): string | undefined {
    let top: number | undefined;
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
          : Math.min(this.distanceTo(slot, x, y, nearest), this.headsDistance(slot, x, y, nearest));

      if (distance <= nearest) {
        // Cut there by a frame
        if (this.clips.has(slot) && !seenThrough(this.clipsOf(slot), x, y)) {
          continue;
        }

        const order = this.orders.get(slot);

        if (order !== undefined && under && (top ??= under()) > order) {
          continue;
        }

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
      const around = reach + this.widthOf(slot) / 2;

      // Its routing window first: most arrows lie far from the pointer
      if (
        this.states[slot] !== HELD ||
        (this.counts[slot] ?? 0) < 2 ||
        slot === draft ||
        x < (this.windows[w] ?? 0) - around ||
        y < (this.windows[w + 1] ?? 0) - around ||
        x > (this.windows[w + 2] ?? 0) + around ||
        y > (this.windows[w + 3] ?? 0) + around
      ) {
        continue;
      }

      const distance = this.distanceTo(slot, x, y, reach);

      if (
        distance <= nearest &&
        !except(this.keyOf(slot)) &&
        seenThrough(this.clipsOf(slot), x, y)
      ) {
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
   * Returns: the keys of the arrows whose whole route lies within it, or, of one a frame cuts, the
   *          points seen of it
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
      const clips = this.clipsOf(slot);
      let inside = true;
      let seen = 0;

      for (let i = 0; i < points && inside; i += 1) {
        const px = route[base + i * 2] ?? 0;
        const py = route[base + i * 2 + 1] ?? 0;

        if (clips.length > 0 && !seenThrough(clips, px, py)) {
          continue;
        }

        seen += 1;
        inside = px >= rect.minX && px <= rect.maxX && py >= rect.minY && py <= rect.maxY;
      }

      // Its label too, when it has one
      const label = this.labels.get(slot);

      inside &&= seen > 0;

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

  // A slot's line's width, in board units
  private widthOf(slot: number): number {
    const at = slot * STYLE_BYTES;
    return strokeWidth(this.styles[at] ?? 1, this.styles[at + LINE_WIDTH] ?? 0);
  }

  // The distance from a point to a slot's line as wide as it is drawn (0 on it), in board units; a
  // curve flattened only when the point lies within `reach` of its control points' box (which
  // holds the curve)
  private distanceTo(slot: number, x: number, y: number, margin: number): number {
    const base = this.routeBase(slot);
    const half = this.widthOf(slot) / 2;
    const reach = margin + half;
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
    return Math.max(0, routeDistance(this.pathData, this.pathBase, points, x, y) - half);
  }

  // The distance from a point to the nearer of a slot's heads, each taken as its box, in board
  // units; Infinity past `margin`. Only for a line wider than Thick: up to it, the pointer's reach
  // around the line covers the heads
  private headsDistance(slot: number, x: number, y: number, margin: number): number {
    const width = this.widthOf(slot);

    if (width <= BORDER_WIDTHS[ARROW_THICK]) {
      return Infinity;
    }

    const scale = headScale(width);
    let nearest = Infinity;

    for (let end = 0; end < 2; end += 1) {
      const kind = this.styles[slot * STYLE_BYTES + (end === 0 ? START_HEAD : END_HEAD)] ?? 0;

      if (kind === HEAD_NONE) {
        continue;
      }

      const long = (HEAD_REACH[kind] ?? 0) * scale;
      const half = (HEAD_HALF[kind] ?? 0) * scale;
      // A route's ends are its curve's: the path is read only for a point near the tip
      const at = this.routeBase(slot) + (end === 0 ? 0 : ((this.counts[slot] ?? 0) - 1) * 2);
      const px = x - (this.routeData[at] ?? 0);
      const py = y - (this.routeData[at + 1] ?? 0);

      if (Math.hypot(px, py) > long + half + margin) {
        continue;
      }

      const points = this.pathOf(slot);
      const tip = this.pathBase + (end === 0 ? 0 : (points - 1) * 2);
      const next = end === 0 ? tip + 2 : tip - 2;
      const dx = (this.pathData[next] ?? 0) - (this.pathData[tip] ?? 0);
      const dy = (this.pathData[next + 1] ?? 0) - (this.pathData[tip + 1] ?? 0);
      const length = Math.hypot(dx, dy);

      if (length === 0) {
        continue;
      }

      const back = (px * dx + py * dy) / length;
      const across = Math.abs(px * dy - py * dx) / length;
      const away = Math.hypot(Math.max(-back, back - long, 0), Math.max(across - half, 0));
      nearest = Math.min(nearest, away);
    }

    return nearest;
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

    const fields: PageArrow = {
      start: end(0),
      end: end(1),
      width: this.styles[slot * STYLE_BYTES] ?? 1,
      dashed: this.styles[slot * STYLE_BYTES + 1] !== SOLID,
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
    };
    // Its own values only when it has some, as a snapshot is read (decodeArrows)
    const lineWidth = this.styles[slot * STYLE_BYTES + LINE_WIDTH] ?? 0;
    const textPx = this.styles[slot * STYLE_BYTES + TEXT_PX] ?? 0;
    const lineHeight = this.styles[slot * STYLE_BYTES + LINE_HEIGHT] ?? 0;

    if (lineWidth !== 0) {
      fields.lineWidth = lineWidth;
    }

    if (textPx !== 0) {
      fields.textPx = textPx;
    }

    if (lineHeight !== 0) {
      fields.lineHeight = lineHeight;
    }

    if (this.styles[slot * STYLE_BYTES + 1] === DOTTED) {
      fields.dotted = true;
    }

    const order = this.orders.get(slot);

    if (order !== undefined) {
      fields.order = order;
    }

    // Absent for an arrow shown or with no name, as the server sends them
    // (docs/specs/layers-and-modes.md)
    if (this.hides.has(slot)) {
      fields.hidden = true;
    }

    const name = this.names.get(slot);

    if (name !== undefined) {
      fields.name = name;
    }

    const definition = this.definitions.get(slot);

    if (definition !== undefined) {
      fields.definition = definition;
    }

    return fields;
  }

  // A slot's columns written from fields
  private writeFields(slot: number, fields: PageArrow): void {
    for (let e = 0; e < 2; e += 1) {
      const end = e === 0 ? fields.start : fields.end;
      // A brick named by the reference it was made by, saved since: by its id
      const id =
        end.brick === null ? undefined : (idOfKey(end.brick) ?? this.brickIds.get(end.brick));
      this.setEndBrick(slot, e, id, id === undefined ? (end.brick ?? undefined) : undefined);
      this.sides[slot * 2 + e] = end.side;
      this.ats[slot * 2 + e] = end.at;
      this.places[slot * 4 + e * 2] = end.x;
      this.places[slot * 4 + e * 2 + 1] = end.y;
      this.setHost(slot, e, end.arrow ?? undefined, end.carried === true);
    }

    this.styles[slot * STYLE_BYTES] = fields.width;
    this.styles[slot * STYLE_BYTES + 1] = lineKind(fields.dashed, fields.dotted === true);
    this.styles[slot * STYLE_BYTES + LINE_WIDTH] = fields.lineWidth ?? 0;
    this.styles[slot * STYLE_BYTES + TEXT_PX] = fields.textPx ?? 0;
    this.styles[slot * STYLE_BYTES + LINE_HEIGHT] = fields.lineHeight ?? 0;
    this.styles[slot * STYLE_BYTES + START_HEAD] = fields.startHead;
    this.styles[slot * STYLE_BYTES + END_HEAD] = fields.endHead;
    this.styles[slot * STYLE_BYTES + ROUTE] = fields.route;
    this.textSizes[slot] = fields.textSize;
    this.colors[slot] = fields.color;
    this.locks[slot] = fields.locked ? 1 : 0;
    this.labelAts[slot] = fields.labelAt;
    this.setText(slot, fields.text);
    this.setGroups(slot, fields.groups);

    this.setBends(slot, fields.bends);
    this.setOrder(slot, fields.order ?? undefined);
    this.setLayer(slot, fields.hidden === true, fields.name ?? '');
    this.setDefinition(slot, fields.definition ?? '');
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

  /** The keys of the relations of a database the page holds (docs/specs/database-diagram.md). */
  relationKeys(): string[] {
    return [...this.definitions.keys()]
      .filter((slot) => this.states[slot] === HELD)
      .map((slot) => this.keyOf(slot));
  }

  /** Whether an arrow is hidden, on its own or by what it is on. */
  hidden(key: string): boolean {
    const slot = this.slotOf(key);
    return slot !== undefined && this.hiddenAt(slot, 0);
  }

  /** The keys of the arrows hidden on their own that the page holds. */
  hiddenKeys(): string[] {
    return [...this.hides]
      .filter((slot) => this.states[slot] === HELD)
      .map((slot) => this.keyOf(slot));
  }

  // A slot's text: kept apart only when there is one
  private setText(slot: number, text: string): void {
    if (text === '') {
      this.texts.delete(slot);
    } else {
      this.texts.set(slot, text);
    }
  }

  // A slot's place among the bricks: kept apart only for the few that have one
  private setOrder(slot: number, order: number | undefined): void {
    if (order === undefined) {
      this.orders.delete(slot);
    } else {
      this.orders.set(slot, order);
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
    this.styles[slot * STYLE_BYTES + 1] = lineKind(
      (flags & 32) !== 0,
      ((snapshot.lines[i] ?? 0) & 1) !== 0,
    );
    this.styles[slot * STYLE_BYTES + LINE_WIDTH] = snapshot.lineWidths[i] ?? 0;
    this.styles[slot * STYLE_BYTES + TEXT_PX] = snapshot.textPxs[i] ?? 0;
    this.styles[slot * STYLE_BYTES + LINE_HEIGHT] = snapshot.lineHeights[i] ?? 0;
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
    this.colors[slot] = snapshot.colors[i] ?? 0;
    this.locks[slot] = (style >> 5) & 1;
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
    const order = snapshot.orders[i] ?? NO_ARROW_ORDER;
    this.setOrder(slot, order === NO_ARROW_ORDER ? undefined : order);
    this.setLayer(slot, snapshot.hidden[i] === 1, snapshot.names.get(i) ?? '');
    this.setDefinition(slot, snapshot.definitions.get(i) ?? '');
  }

  /** The relations' lines kept apart from now on (database/lanes.ts). */
  layLanes(lanes: Lanes): void {
    this.lanes = lanes;

    for (const slot of this.definitions.keys()) {
      this.stale.add(slot);
    }
  }

  // What a slot's relation says, '' for an arrow that is none: kept apart only for those that are
  private setDefinition(slot: number, definition: string): void {
    if (definition !== '') {
      this.definitions.set(slot, definition);
    } else if (!this.definitions.delete(slot)) {
      return;
    }

    this.lanes?.remove(slot);
    this.relationEdits += 1;
  }

  // Whether a slot's arrow is hidden, and its name: kept apart only for the few that are or have one
  private setLayer(slot: number, hidden: boolean, name: string): void {
    if (hidden) {
      this.hides.add(slot);
    } else {
      this.hides.delete(slot);
    }

    if (name === '') {
      this.names.delete(slot);
    } else {
      this.names.set(slot, name);
    }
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
    this.lights.delete(slot);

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
    this.orders.delete(slot);
    this.setLayer(slot, false, '');
    this.setDefinition(slot, '');
    this.texts.delete(slot);
    this.groups.delete(slot);
    this.dropLabel(slot);
    this.longRoutes.delete(slot);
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
    const count = routeArrow(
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

    if (bendCount === 0 && this.definitions.has(slot)) {
      this.lanes?.place(slot, routeScratch, count, obstacles?.boxes, obstacleCount);
    } else {
      // Shaped by hand since, it leaves its lane to others
      this.lanes?.remove(slot);
    }

    // A search left for a later update: today's route drawn meanwhile
    if (takeDeferred()) {
      this.queued.add(slot);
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

    if (text === undefined || measure === undefined || count < 2) {
      this.dropLabel(slot);
      return;
    }

    const textSize = textSizeCode(
      this.textSizes[slot] ?? ARROW_TEXT_SIZE,
      this.styles[slot * STYLE_BYTES + TEXT_PX],
    );
    const lineHeight = this.styles[slot * STYLE_BYTES + LINE_HEIGHT] ?? 0;
    let label = this.labels.get(slot);

    if (label?.text !== text || label.textSize !== textSize || label.lineHeight !== lineHeight) {
      const layout = arrowLabelLayout(text, textSize, lineHeight, measure);

      if (layout.lines.length === 0) {
        this.dropLabel(slot);
        return;
      }

      label = {
        text,
        textSize,
        lineHeight,
        color: 0,
        layout,
        x: 0,
        y: 0,
        cut: false,
        low: 0,
        high: 0,
        length: 0,
        order: undefined,
      };
      this.labels.set(slot, label);
      this.largestLabel = Math.max(this.largestLabel, layout.fontSize);
    }

    label.color = this.colors[slot] ?? 0;
    label.order = this.orders.get(slot);

    const points = this.pathOf(slot);
    const base = this.pathBase;
    const route = this.pathData;
    const total = routeLength(route, base, points);
    const width = this.widthOf(slot);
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
      this.awaited.get(slot)?.[end] ?? this.ats[at] ?? 0,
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
      const bit = id & ANCHORED_MASK;
      this.anchoredBits[bit >> 5] = (this.anchoredBits[bit >> 5] ?? 0) | (1 << (bit & 31));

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
    this.awaited.delete(slot);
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
    arrowClip = this.clipOf(slot);

    if (arrowClip !== (this.clips.get(slot) ?? 0)) {
      if (arrowClip === 0) {
        this.clips.delete(slot);
      } else {
        this.clips.set(slot, arrowClip);
      }

      this.labelEdits += this.labels.has(slot) ? 1 : 0;
    }

    // Read first: routeBase() sets the array the route lies in
    const base = this.routeBase(slot);
    const label = this.labels.get(slot);
    const cut = label?.cut === true && textUnits(label.textSize) >= this.drawnFrom;

    if (label && cut) {
      cutBox[0] = label.x - label.layout.width / 2 - LABEL_GAP;
      cutBox[1] = label.y - label.layout.height / 2 - LABEL_GAP;
      cutBox[2] = label.x + label.layout.width / 2 + LABEL_GAP;
      cutBox[3] = label.y + label.layout.height / 2 + LABEL_GAP;
    }

    const relation = this.definitions.size === 0 ? 0 : this.relationFlags(slot);
    const count =
      this.states[slot] === HELD
        ? emit(
            this.routeData,
            base,
            this.counts[slot] ?? 0,
            relation === 0
              ? this.widthOf(slot)
              : (relation & 2) !== 0 || this.selected.has(slot)
                ? RELATION_LIT
                : RELATION_WIDTH,
            this.styles[slot * STYLE_BYTES + 1] ?? SOLID,
            headDrawn(this.styles[slot * STYLE_BYTES + START_HEAD] ?? 0, relation),
            headDrawn(this.styles[slot * STYLE_BYTES + END_HEAD] ?? 0, relation),
            this.styles[slot * STYLE_BYTES + ROUTE] ?? ROUTE_ELBOW,
            this.selected.has(slot),
            cut,
            this.colors[slot] ?? 0,
            this.orders.get(slot),
            relation,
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

  // How a relation is drawn past its arrow's own look, 0 for an arrow that is none
  private relationFlags(slot: number): number {
    const definition = this.definitions.get(slot);

    return definition === undefined
      ? 0
      : RELATION_FLAG |
          (this.lights.get(slot) ?? 0) |
          (definition.includes('"state":"planned"') ? PLANNED_FLAG : 0) |
          (definition.includes('"unenforced":true') ? LOOSE_FLAG : 0);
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

// A moved brick's box, or that of the bricks arrived, grown by MOVED_REACH: minX, minY, maxX, maxY
const movedBox = new Float64Array(4);

/** The key of the arrow being drawn (docs/specs/arrows.md, Key functionality 4): never saved. */
export const DRAFT_KEY = 'a:draft';

// A line's kind, from its fields: a dotted line is a dashed one with dots (figma-like-pocs.md)
function lineKind(dashed: boolean, dotted: boolean): number {
  return dashed ? (dotted ? DOTTED : DASHED) : SOLID;
}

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

// The instance being written in `scratch`, and the arrow's place and look it takes: its chunk's
// corner (positions from it, exact in float32 there and the same whatever the view, the shader
// adding the chunks between it and the view's, so a pan writes nothing), its line's width, its
// flags
let emitted = 0;
let cellX = 0;
let cellY = 0;
// The arrow's order among the bricks (docs/specs/layouts-without-limits.md), OVER_ALL for none
let arrowOrder = OVER_ALL;
let arrowClip = 0;
let originX = 0;
let originY = 0;
let lineWidth = 0;
let lineFlags = 0;
// The dots' period along the route being written, 0 for a line without dots
let dotPeriod = 0;
// The corners' radius of the route being written
let cornerRadius = ARROW_RADIUS;

// An instance written: its kind, its first and second points (a head's second is its direction,
// not a place), its third (a corner's centre, a quadratic piece's control point, a head's two
// distances), its phase (a head's kind) and two more values (aKind.z and w)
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
  scratch[at + 4] = kind === KIND_HEAD ? cx : cx - originX;
  scratch[at + 5] = kind === KIND_HEAD ? cy : cy - originY;
  scratch[at + 6] = phase;
  scratch[at + 7] = lineWidth;
  scratch[at + 8] = kind;
  scratch[at + 9] = lineFlags;
  scratch[at + 10] = extra;
  scratch[at + 11] = extra2;
  scratch[at + 12] = cellX;
  scratch[at + 13] = cellY;
  scratch[at + 14] = arrowOrder;
  scratch[at + 15] = arrowClip;
  emitted += 1;
}

// A relation's ends are its own small heads, whatever kind of many or of one they are
const headDrawn = (head: number, relation: number): number =>
  relation === 0 || head === 0 ? head : head === HEAD_MANY ? SMALL_MANY : SMALL_ONE;

// An arrow's instances written into `scratch` from its route (`n` points from `base` in
// `route`: an elbow's or a straight line's points, a curve's control points), positions from the
// origin; `width` in board units, `line` its kind (SOLID, DASHED, DOTTED); their number
function emit(
  route: Float64Array,
  base: number,
  n: number,
  width: number,
  line: number,
  startHead: number,
  endHead: number,
  routeKind: number,
  selected: boolean,
  cut: boolean,
  color: number,
  order: number | undefined,
  relation: number,
): number {
  if (n < 2) {
    return 0;
  }

  const scale = headScale(width);
  // A relation's dashes and dots are the shader's own, for them to be told apart from afar
  const own = (relation & (PLANNED_FLAG | LOOSE_FLAG)) !== 0;
  const dotted = line === DOTTED && !own;
  lineWidth = width;
  cornerRadius = relation === 0 ? ARROW_RADIUS : RELATION_RADIUS;
  lineFlags =
    (line === DASHED && !own ? 1 : 0) |
    relation |
    (selected ? 2 : 0) |
    ((color & 255) << 2) |
    (dotted ? DOTTED_FLAG : 0);
  dotPeriod = 0;
  arrowOrder = order ?? OVER_ALL;
  cellX = Math.floor((route[base] ?? 0) / CHUNK_SIZE);
  cellY = Math.floor((route[base + 1] ?? 0) / CHUNK_SIZE);
  originX = cellX * CHUNK_SIZE;
  originY = cellY * CHUNK_SIZE;
  emitted = 0;
  const startBack = lineBack(startHead, scale, dotted);
  const endBack = lineBack(endHead, scale, dotted);
  const curved = routeKind === ROUTE_CURVED && n >= 4;
  let total: number;

  if (dotted) {
    // The dots' period: twice the width, fitted so that a whole dot ends the line as one starts
    // it. Its length is known once written, so it is written once for it
    total = emitLine(route, base, n, startBack, endBack, false, curved);
    const dots = Math.round((total - width) / (2 * width));
    dotPeriod = dots > 0 ? (total - width) / dots : 2 * width;
    emitted = 0;
  }

  total = emitLine(route, base, n, startBack, endBack, cut, curved);
  // The phase at the line's first point: an elbow's dashes count from the anchor, the others from
  // where the line starts
  const first = curved || dotted ? 0 : startBack;

  if (curved) {
    curveTangent(route, base, 0, 0, onCurve);
    head(
      startHead,
      scale,
      route[base] ?? 0,
      route[base + 1] ?? 0,
      -onCurve.x,
      -onCurve.y,
      startBack,
      first - startBack,
      false,
    );
    const last = (n - 1) / 3 - 1;
    curveTangent(route, base, last, 1, onCurve);
    const ex = route[base + (n - 1) * 2] ?? 0;
    const ey = route[base + (n - 1) * 2 + 1] ?? 0;
    head(endHead, scale, ex, ey, onCurve.x, onCurve.y, endBack, total + endBack, true);
    return emitted;
  }

  const px = (i: number): number => route[base + i * 2] ?? 0;
  const py = (i: number): number => route[base + i * 2 + 1] ?? 0;
  // A head points along the route's first or last segment, out of it
  const pointing = (tip: number, from: number): boolean => {
    const span = Math.hypot(px(tip) - px(from), py(tip) - py(from));
    onCurve.x = span > 0 ? (px(tip) - px(from)) / span : 0;
    onCurve.y = span > 0 ? (py(tip) - py(from)) / span : 0;
    return span > 0;
  };

  // The line lies straight under a head only as far as its first corner
  const under = (kind: number, back: number, corner: number): number =>
    (HEAD_REACH[kind] ?? 0) * scale <= corner ? back : NO_STEM;

  if (pointing(0, 1)) {
    const back = under(startHead, startBack, (lengths[0] ?? 0) - (n > 2 ? (radii[1] ?? 0) : 0));
    head(
      startHead,
      scale,
      px(0),
      py(0),
      onCurve.x,
      onCurve.y,
      back,
      first - Math.min(startBack, lengths[0] ?? 0),
      false,
    );
  }

  if (pointing(n - 1, n - 2)) {
    const back = under(endHead, endBack, (lengths[n - 2] ?? 0) - (n > 2 ? (radii[n - 2] ?? 0) : 0));
    head(
      endHead,
      scale,
      px(n - 1),
      py(n - 1),
      onCurve.x,
      onCurve.y,
      back,
      total + Math.min(endBack, lengths[n - 2] ?? 0),
      true,
    );
  }

  return emitted;
}

// Where the line stops under a head, from the anchor: at its back (HEAD_BACK); a dotted line a
// dot's width past it, so its last dot stands clear of the head
function lineBack(kind: number, scale: number, dotted: boolean): number {
  const back = HEAD_BACK[kind] ?? 0;

  return dotted && back > 0 ? (HEAD_REACH[kind] ?? 0) * scale + lineWidth : back * scale;
}

// The line's pieces written, a curve's or an elbow's; the phase at its end
function emitLine(
  route: Float64Array,
  base: number,
  n: number,
  startBack: number,
  endBack: number,
  cut: boolean,
  curved: boolean,
): number {
  return curved
    ? emitCurve(route, base, n, startBack, endBack, cut)
    : emitPolyline(route, base, n, startBack, endBack, cut);
}

// The last place along the line, at or before `along`, where a dot ends; the first at or after it
// where one starts: a label cuts a dotted line between two dots, never through one
const dotsEnd = (along: number): number =>
  Math.floor((along - lineWidth) / dotPeriod + 1e-6) * dotPeriod + lineWidth;
const dotsStart = (along: number): number => Math.ceil(along / dotPeriod - 1e-6) * dotPeriod;

// A head's instance: its tip, the way it points (out of the line), its kind, its scale and its
// reach (the quad the shader draws it in); `back`: where its line stops from its tip (NO_STEM when
// no line lies straight under it), `phase`: the line's phase at its tip, `end`: whether it is the
// end's head; none for HEAD_NONE
function head(
  kind: number,
  scale: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  back: number,
  phase: number,
  end: boolean,
): void {
  if (kind === HEAD_NONE || (dx === 0 && dy === 0)) {
    return;
  }

  const reach = (HEAD_REACH[kind] ?? 0) * scale;
  const flags = lineFlags;
  let stem = back;

  if (dotPeriod > 0) {
    // Dots lie under a head only when they run to its tip
    if (back > 0) {
      lineFlags &= ~DOTTED_FLAG;
      stem = NO_STEM;
    } else {
      stem = dotPeriod;
    }
  }

  lineFlags |= end ? END_HEAD_FLAG : 0;
  put(KIND_HEAD, x, y, dx, dy, stem, phase, kind, scale, reach);
  lineFlags = flags;
}

// An elbow's or a straight line's pieces and rounded corners, short of its heads' backs, cut
// around its label; the phase at its end
function emitPolyline(
  route: Float64Array,
  base: number,
  n: number,
  startBack: number,
  endBack: number,
  cut: boolean,
): number {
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
    // Dots count from where the line starts, so that it starts with a whole one
    along += i === 0 && (lineFlags & DOTTED_FLAG) === 0 ? from : 0;
    const piece = Math.max(0, segment - from - to);

    if (piece > 0) {
      // The parts of the piece outside the label's box: before it and after it (cutBox)
      if (cut) {
        crossing(sx, sy, dx, dy, piece);
      } else {
        crossed[0] = piece;
        crossed[1] = piece;
      }

      let enter = crossed[0] ?? piece;
      let leave = crossed[1] ?? piece;

      if (dotPeriod > 0 && enter < leave) {
        enter = enter > 0 ? dotsEnd(along + enter) - along : 0;
        leave = leave < piece ? dotsStart(along + leave) - along : piece;
      }

      // A part of a hundredth of a unit is none: the label's edge on the piece's end
      if (enter > MIN_PART) {
        put(KIND_SEGMENT, sx, sy, sx + dx * enter, sy + dy * enter, 0, 0, along, 0, dotPeriod);
      }

      if (piece - leave > MIN_PART) {
        put(
          KIND_SEGMENT,
          sx + dx * leave,
          sy + dy * leave,
          ex,
          ey,
          0,
          0,
          along + leave,
          0,
          dotPeriod,
        );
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
          dotPeriod,
        );
        along += (to * Math.PI) / 2;
      }
    }
  }

  return along;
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
// the label; the phase at its end
function emitCurve(
  route: Float64Array,
  base: number,
  n: number,
  startBack: number,
  endBack: number,
  cut: boolean,
): number {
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

  return along;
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
      partFrom =
        dotPeriod > 0 && previous > 0
          ? (dotsStart(along + previous * length) - along) / length
          : previous;
    }

    if (!out && outside) {
      const partTo =
        dotPeriod > 0 ? (dotsEnd(along + previous * length) - along) / length : previous;
      quadPart(ax, ay, qx, qy, cx, cy, partFrom, partTo, along, length);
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

  if (span <= 0 || Math.hypot(ex - sx, ey - sy) <= MIN_PART) {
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
    put(KIND_SEGMENT, sx, sy, ex, ey, 0, 0, phase, 0, dotPeriod);
  } else {
    put(KIND_QUAD, sx, sy, ex, ey, kx, ky, phase, span * length, dotPeriod);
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
function routeLength(route: Float64Array, base: number, count: number): number {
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
function pointOnRoute(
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
function pointAlong(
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
