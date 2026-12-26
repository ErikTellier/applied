// The selection (docs/specs/selection.md, Key functionality 1 to 7): the bricks selected, the
// one hovered, and the gesture under way: a click, a rectangle dragged over the empty board, a
// move of the selection, a resize of a brick selected alone by one of its eight handles; and the
// brick whose text is open (docs/specs/text-editing.md): opened by a double click or Enter, its
// text changed as typed, the brick growing to hold it, closed by Escape or a press elsewhere. Pure
// logic: it reads the bricks through hit testing and the editing API, changes them through
// `apply` only, and says when the overlay is to be drawn again; the controls feed it the
// pointer's and the keyboard's events. A move or a resize snaps to the bricks around it on the
// screen, guides showing each alignment (docs/specs/snap-guides.md). A frame (docs/specs/frames.md)
// is met on its title or near its border; moved, deleted, copied or cut, it takes what lies inside
// it (its contents, found when it is pressed: frame-contents.ts), a drag's contents moved with it
// as a selection of all of them would be, in the same step, without being selected. A curve
// selected alone is shaped by its pills (a point added) and its points (moved, removed when
// dropped near the line between their neighbours; docs/specs/arrow-heads-and-curves.md, Key
// functionality 3). The brick hovered or selected alone shows its quick-connect handles, a press
// on one starting a quick connect that the engine carries out (docs/specs/quick-connect.md).
import { firstLine } from './first-line.js';
import { type LayoutParent, shownSizes } from './layouts.js';
import {
  isDatabaseBlock,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SIZING_FIXED,
  SIZING_HUG,
  textSizeCode,
  SHAPE_GRID,
} from '@applied/contracts/brick';
import {
  MAX_BRICK_SIDE,
  MAX_TEXT_LENGTH,
  MIN_HAND_SIDE,
  MIN_SIDE,
  MIN_TEXT_SIDE,
  SHAPE_FRAME,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { extentAt } from './insides.js';
import {
  curveMiddle,
  dragSegment,
  FREE as FREE_SIDE,
  MAX_SHAPED_POINTS,
  PILL_LABEL_CLEAR_PX,
  PILL_MIN_SEGMENT_PX,
  gripClearOf,
  pointNearChord,
  routeBends,
  segmentGrip,
  tidyRoute,
  type SegmentGrip,
} from './arrow-route.js';
import { MAX_BENDS, ROUTE_CURVED, ROUTE_STRAIGHT } from '@applied/contracts/arrow';

/** A curve's point dropped within this many CSS pixels of the line between its neighbours is
 * removed (docs/specs/arrow-heads-and-curves.md, Key functionality 3). */
const POINT_MERGE_PX = 6;
import {
  LABEL_GAP,
  arrowTarget,
  isArrowKey,
  labelBox,
  type ArrowRoute,
  type Label,
  type PageArrow,
} from './arrows.js';
import type { EditChange } from './board-editor.js';
import type { Point } from './camera.js';
import { contentsIn, isFrame, type StepEntry } from './containers.js';
import { frameArrows, type FrameArrow } from './frame-contents.js';
import { seenRect } from './clips.js';
import {
  brickAt,
  frameInsideAt,
  bricksMeeting,
  bricksWithin,
  FRAME_REACH_PX,
  MAX_SELECTED,
  seenAt,
  type Found,
  type FrameReach,
  type HitSource,
  type Met,
  RankRange,
} from './hit-test.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import { distancesBetween, type Distance } from './measure.js';
import { soleGroup, unitOf, within } from './groups.js';
import type { Rect } from './rect.js';
import {
  handleAngle,
  resizedTurned,
  turnedAbout,
  turnedBox,
  turnPoint,
  unturned,
  type Box,
} from './rotation.js';
import {
  MAX_SNAP_NEIGHBOURS,
  NO_LINES,
  SNAP_PX,
  snapLines,
  withGuides,
  snapMove,
  snapResize,
  type Guide,
  type SnapLines,
} from './snap.js';
import type { SnapGrid } from './page-look.js';
import { parseStyle } from '@applied/contracts/style-more';
import { refitted } from './refit.js';
import { fitBox, fitFreeText, textHeight, type Measure } from './text-layout.js';
import { handleAt as connectHandleAt, keepsHandles, showsHandles } from './quick-connect.js';

/** The most objects the menu's "Select layer" lists (docs/specs/variables-and-prefabs.md, item 4). */
const MAX_LAYERS_AT = 12;

// The longest label an object has in that list, in characters
const LAYER_LABEL_MAX = 40;

/** How far the pointer moves, in screen pixels, before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 3;

/** How far from a handle's centre, or a side's line, in screen pixels, it reacts. */
const HANDLE_REACH_PX = 4;

/** The rotation handle (docs/specs/rotation.md): its diameter, and how far above the frame's top
 * side its centre lies for several objects, in CSS pixels. */
export const TURN_HANDLE_PX = 14;
const TURN_HANDLE_GAP_PX = 24;

/** For one object, how far above its top its centre lies, and its line's start: clear of the
 * quick-connect handle above it (docs/specs/quick-connect.md), 24 px above its top and 16 across. */
export const TURN_HANDLE_ALONE_PX = 56;
const TURN_LINE_ALONE_PX = 34;

/** How far from an arrow's line a click selects it, in CSS pixels (docs/specs/arrows.md). */
const ARROW_REACH_PX = 6;

/** How near an arrow's end disc or segment pill a press grabs it, in CSS pixels. */
const GRIP_REACH_PX = 8;

// An arrow selected at the start of a move: its fields, and whether each middle segment of its
// route was vertical
interface ArrowStart {
  fields: PageArrow;
}

// A segment's drag: the route it writes, and the bends read from it
const dragged = new Float64Array(MAX_SHAPED_POINTS * 2);
const draggedBends = new Float64Array(MAX_BENDS * 2);

/**
 * movedArrow
 *
 * Args:
 *   - start:  an arrow selected, as it was at the press
 *   - dx, dy: the selection's move, in board units
 *   - moves:  whether a brick (by key) moves with the selection
 *
 *   - slide:  for an end on another arrow, its place along it slid by (dx, dy); none: it stays
 *
 * Returns: its fields moved: its free ends by (dx, dy); an end on an arrow that does not move slid
 * along it, a carried end kept at its offset (docs/specs/free-anchors.md, item 4); its bends too
 * when both its ends move (free, slid, or anchored to a brick or an arrow moved); undefined when
 * nothing of it moves
 */
export function movedArrow(
  start: ArrowStart,
  dx: number,
  dy: number,
  moves: (brick: string) => boolean,
  slide?: (host: string, at: number) => { at: number; x: number; y: number } | undefined,
): Partial<PageArrow> | undefined {
  const { fields } = start;
  const hostOf = (end: PageArrow['start']): string | undefined => end.arrow ?? undefined;
  // Whether an end moves with the selection, a carried one as the other end does
  const own = (end: PageArrow['start']): boolean => {
    const host = hostOf(end);

    return host !== undefined
      ? moves(host) || slide !== undefined
      : end.brick === null || moves(end.brick);
  };
  const moving = (end: PageArrow['start'], other: PageArrow['start']): boolean =>
    end.carried === true ? own(other) : own(end);
  const whole = moving(fields.start, fields.end) && moving(fields.end, fields.start);
  // Whether an end itself changes: a free end, or one sliding along an arrow that stays
  const changes = (end: PageArrow['start']): boolean => {
    const host = hostOf(end);

    return host !== undefined
      ? !moves(host) && slide !== undefined
      : end.brick === null && end.carried !== true;
  };

  if (!changes(fields.start) && !changes(fields.end) && !whole) {
    return undefined;
  }

  const shift = (end: PageArrow['start']): PageArrow['start'] => {
    const host = hostOf(end);

    if (host !== undefined) {
      const slid = changes(end) ? slide?.(host, end.at) : undefined;
      return slid ? { ...end, at: slid.at, x: slid.x, y: slid.y } : end;
    }

    return changes(end) ? { ...end, x: end.x + dx, y: end.y + dy } : end;
  };

  return {
    start: shift(fields.start),
    end: shift(fields.end),
    bends: whole ? fields.bends.map((place, k) => place + (k % 2 === 0 ? dx : dy)) : fields.bends,
  };
}

/**
 * ArrowEnds
 *
 * Usage:  where an end of an arrow dragged is dropped (the A tool's anchors, ArrowCreation): the
 * end at the pointer, anchored to a brick near it (not `except`) or free; clearTarget() once
 * dropped.
 */
export interface ArrowEnds {
  endFor: (input: PointerInput, except: string | null, own?: string) => PageArrow['start'];
  clearTarget: () => void;
}

/**
 * QuickConnector
 *
 * Usage:  how a quick connect is carried out (docs/specs/quick-connect.md; the engine implements
 * it): drag() at each move of a handle's drag past the threshold, finish() at its release (a
 * click when not dragged), cancel() when it is dropped (Escape).
 */
export interface QuickConnector {
  drag: (key: string, side: number, input: PointerInput) => void;
  finish: (key: string, side: number, input: PointerInput, dragged: boolean) => void;
  cancel: () => void;
}

/** How far outside its brick a selection's frame is drawn, in screen pixels. */
export const FRAME_OFFSET_PX = 4;

/** The units an arrow key moves the selection, and with Shift. */
const ARROW_STEP = 1;
const ARROW_STEP_SHIFT = 10;

// The farthest a brick's corner may lie (the change's limits)

/**
 * Handle
 *
 * Usage:  what resizes a brick selected alone, by the sides it moves: n, s, e, w (a side of its
 *         frame, grabbed along its length) and the corners between them (a corner's handle).
 */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * PointerInput
 *
 * Usage:  a pointer's event as the selection reads it.
 * Fields:
 *   - screen: where, on the screen (CSS pixels)
 *   - board:  where, on the board
 *   - scale:  the view's zoom, screen pixels per board unit
 *   - shift:  whether Shift is held
 *   - alt:    whether Alt is held: a drag then copies what it moves, and the hover shows the
 *             distances to what is under the pointer (docs/specs/variables-and-prefabs.md, items
 *             5 and 6)
 *   - ctrl:   whether Ctrl is held: a click takes the deepest object at once, and a move or a
 *             resize snaps to nothing (items 1 and 5)
 *   - view:   the board's rectangle the screen shows: the neighbours a gesture snaps to are
 *             there (none without it)
 */
export interface PointerInput {
  screen: Point;
  board: Point;
  scale: number;
  shift: boolean;
  alt?: boolean;
  ctrl?: boolean;
  view?: Rect;
}

/**
 * SelectionEditor
 *
 * Usage:  the editing API as the selection uses it (BoardEditor implements it).
 */
export interface SelectionEditor {
  /** `settled`: the frames of the bricks changed are left as they are, the caller seeing to them. */
  apply: (changes: EditChange[], settled?: boolean) => void;
  fieldsOf: (key: string) => BrickFields | undefined;
  hold: (key: string) => boolean;
  release: (key: string) => void;
  renamed?: (key: string) => string | undefined;
  /** The key the page holds an object by now, from its reference or its `#id`. */
  keyNow?: (key: string) => string;
  /** Whether a frame is a prefab's copy or original (docs/specs/variables-and-prefabs.md). */
  isPrefab?: (key: string) => boolean;
  /** Whether a frame is a database page's group: a click on its ground selects it. */
  isTableGroup?: (key: string) => boolean;
  /** A brick deleted made again under a reference: a brick of a prefab's copy stays one. */
  carryPart?: (from: string, to: string) => void;
  /** The arrows (docs/specs/arrows.md): one by key, the one whose line is within `reach` of a
   * point, those a rectangle holds whole, and a batch with the arrows its deletes free. */
  arrowOf?: (key: string) => PageArrow | undefined;
  /** An arrow's route as drawn now, and its fields. */
  arrowRoute?: (key: string) => ArrowRoute | undefined;
  slideOn?: (
    host: string,
    at: number,
    dx: number,
    dy: number,
  ) => { at: number; x: number; y: number } | undefined;
  arrowAt?: (x: number, y: number, reach: number) => string | undefined;
  arrowsWithin?: (rect: Rect) => string[];
  /** The arrows with an end anchored to a brick (a frame's contents, docs/specs/frames.md). */
  arrowsAnchoredTo?: (key: string) => string[];
  /** An arrow's label as drawn now, and the place along its route nearest a point
   * (docs/specs/arrow-text.md). */
  labelOf?: (key: string) => Label | undefined;
  labelPlace?: (key: string, x: number, y: number) => number | undefined;
  expand?: (changes: EditChange[]) => EditChange[];
  /** A member's groups, from the outermost, and a group's members (docs/specs/groups.md). */
  groupsOf?: (key: string) => readonly number[];
  inGroup?: (group: number) => string[];
  /** A step of the history opened and closed (docs/specs/undo-redo.md): the changes between
   * are undone as one. */
  begin?: () => void;
  end?: () => void;
  /** A drag's bricks floated out of their layouts, the pointer where it is; and the moves that
   * drop them into the slot open under it, the drag over (docs/specs/container-layout.md). */
  float?: (keys: ReadonlySet<string>, x: number, y: number) => void;
  land?: () => EditChange[];
  /** The layout frame a brick is a child of, its mode and whether its children fill it. */
  layoutParentOf?: (key: string) => LayoutParent | undefined;
  /** The frame a brick is in, and the bricks a frame holds (docs/specs/layouts-without-limits.md,
   * step 2); the changes that put the bricks of a step in the frames they now lie in. */
  frameOf?: (key: string) => string | undefined;
  childrenOf?: (frame: string) => string[];
  joins?: (entries: readonly StepEntry[]) => EditChange[];
  /** Every key a brick is known by: an arrow may name it by its reference or by its id. */
  keysOf?: (key: string) => string[];
  /** Whether an object is hidden, on its own or by what holds it (docs/specs/layers-and-modes.md). */
  hides?: (key: string) => boolean;
  /** Whether an object is locked, and what keeps it so: itself, or the frames that hold it (docs/specs/lock.md). */
  locks?: (key: string) => boolean | undefined;
  lockHolders?: (key: string) => string[] | undefined;
}

// The gesture under way, from its press (on the screen) on
type Gesture =
  | { kind: 'none' }
  | {
      // A quick-connect handle pressed: a click or a drag from it (docs/specs/quick-connect.md)
      kind: 'connect';
      press: Point;
      moved: boolean;
      key: string;
      side: number;
    }
  | {
      kind: 'move';
      press: Point;
      moved: boolean;
      // What a release without moving does: the object pressed (a brick, or a group's members)
      // selected alone, or taken out
      click: { keys: string[]; then: 'alone' | 'out' } | undefined;
      starts: Map<string, { x: number; y: number }>;
      // The arrows selected, as they were at the press
      arrows: Map<string, ArrowStart>;
      // The common frame of the bricks moved at the press, and the lines they snap to, read at
      // the first move past the threshold
      box?: Rect | undefined;
      lines?: SnapLines;
      guides: Guide[];
      // The bricks floated out of their layouts while the drag lasts, read with the box
      floating?: ReadonlySet<string>;
    }
  | {
      kind: 'rect';
      press: Point;
      moved: boolean;
      from: Point;
      to: Point;
      shift: boolean;
      /** The locked object pressed (docs/specs/lock.md): selected alone by a click. */
      locked?: string[] | undefined;
    }
  | {
      // An end of the arrow selected alone dragged (anchored where it is dropped, or free)
      kind: 'arrow-end';
      press: Point;
      moved: boolean;
      key: string;
      which: 'start' | 'end';
      start: PageArrow;
    }
  | {
      // A segment of the arrow selected alone dragged across its axis by its pill, from its
      // route at the press (docs/specs/arrow-shaping.md)
      kind: 'arrow-segment';
      press: Point;
      moved: boolean;
      key: string;
      segment: number;
      vertical: boolean;
      from: number;
      start: PageArrow;
      route: Float64Array;
      count: number;
      insets: [number, number];
    }
  | {
      // A curve's piece given a point at its pill, the point following the pointer; or one of its
      // points moved (docs/specs/arrow-heads-and-curves.md, Key functionality 3): the point's
      // index among the bends at the press
      kind: 'curve-piece';
      press: Point;
      moved: boolean;
      key: string;
      point: number;
      start: PageArrow;
    }
  | {
      kind: 'curve-point';
      press: Point;
      moved: boolean;
      key: string;
      point: number;
      start: PageArrow;
    }
  | {
      // The label of the arrow selected slid along its route (docs/specs/arrow-text.md)
      kind: 'label';
      press: Point;
      moved: boolean;
      key: string;
    }
  | {
      // The group selected resized by its frame's handles: its members scaled about the opposite
      // side or corner, from where they were at the press (docs/specs/groups.md, functionality 4)
      kind: 'group-resize';
      press: Point;
      moved: boolean;
      handle: Handle;
      start: Rect;
      bricks: Map<string, Rect>;
      arrows: Map<string, ArrowStart>;
    }
  | {
      kind: 'resize';
      press: Point;
      moved: boolean;
      key: string;
      handle: Handle;
      start: Rect;
      // The brick's angle: a turned brick is resized along its own sides, and snaps to nothing
      angle: number;
      lines?: SnapLines;
      guides: Guide[];
    }
  | {
      // The rotation handle dragged (docs/specs/rotation.md): the selection turned about its
      // frame's centre, from where it was at the press; Escape puts it back
      kind: 'rotate';
      press: Point;
      moved: boolean;
      centre: Point;
      // The handle's angle at the press: the brick's own, alone; 0 for several
      from: number;
      // The angle shown beside the pointer, and where
      angle: number;
      at: Point;
      bricks: Map<string, Box & { frame: boolean }>;
      arrows: Map<string, ArrowStart>;
    };

/**
 * TurnHandle
 *
 * Usage:  the rotation handle of the selection (docs/specs/rotation.md), in board units: the
 * centre it turns about, the middle of the frame's top side and the handle's centre (both turned
 * with an object selected alone), and the angle of the frame.
 */
export interface TurnHandle {
  centre: Point;
  base: Point;
  handle: Point;
  angle: number;
}

/**
 * Selection
 *
 * Usage:  press(), move() and release() as the pointer does; key() as the keyboard does; prune()
 *         when bricks changed. Read `selected`, `hovered`, `rect`, `cursor` and `version` (which
 *         grows on every change the overlay draws) to draw it.
 */
export class Selection {
  /** The keys of the bricks selected, in the order they were added. */
  readonly selected = new Set<string>();
  /** Whether a delete may take these bricks: a prefab's copy keeps its contents
   * (docs/specs/variables-and-prefabs.md, item 26); the engine tells and shows why not. */
  guard: (keys: readonly string[]) => boolean = () => true;
  /** The brick hovered, unless selected, a gesture under way or below the bricks' level. */
  hovered: string | undefined;
  /** What the overlay draws changed this many times. */
  version = 0;
  /** The grid the gestures land on, when the page snaps to it (docs/specs/page-settings.md). */
  grid: SnapGrid | undefined;
  /** The page's guides on the board's plane while the rulers show them, which moves and resizes
   * snap to as to a neighbour's edge (docs/specs/variables-and-prefabs.md, item 8). */
  rulerGuides: { x: number[]; y: number[] } | undefined;
  /** The version the last frame drew (the renderer sets it): drawn once it reaches `version`. */
  drawnVersion = 0;
  /** The cursor the pointer shows over the board. */
  cursor = 'default';
  /** Called when the overlay is to be drawn again. */
  onChange: () => void = () => undefined;
  /** The font's widths, once loaded: a free text resized by hand is as tall as its lines. */
  measure: () => Measure | undefined = () => undefined;
  /** The brick whose text is open, if any. */
  editing: string | undefined;
  /** Where an end dragged is dropped, its anchors shown (the A tool's, set by the renderer). */
  arrowEnds: ArrowEnds | undefined;

  /** The brick whose quick-connect handles are shown (hovered or selected alone), if any, and
   * the side of the handle under the pointer, -1 for none (docs/specs/quick-connect.md). */
  connecting: string | undefined;
  connectSide = -1;
  /** Carries out a quick connect (the engine); without it, no handles. */
  connector: QuickConnector | undefined;
  /** Whether the handles may show: the Select tool is on (the engine sets it). */
  connectable = true;
  /** Copies of the objects given, where they stand, on top, in the step open (the engine): the
   * keys of the copies of those given, arrows included (Alt and a drag,
   * docs/specs/variables-and-prefabs.md, item 5); none when nothing could be copied, the originals
   * then dragged; 'refused' for what may not be copied (a prefab's copy's contents alone, item 26),
   * the drag then dropped. Without it, Alt and a drag only move. */
  copier: ((keys: readonly string[]) => string[] | 'refused' | undefined) | undefined;
  /** The free text and the arrow a quick connect just made: the text closed empty, both go. */
  connected: { brick: string; arrow: string } | undefined;

  /** The groups the selection is inside, from the outermost, entered by double clicks
   * (docs/specs/groups.md, functionality 3): a click there picks the members' inner units. */
  scope: readonly number[] = [];
  /** The members of the group under the pointer, whose dashed outline is drawn; none when the
   * brick hovered is in no group at the scope. */
  hoverGroup: readonly string[] = [];

  /** The frame the clicks are inside (docs/specs/variables-and-prefabs.md, item 1): a click takes
   * the object at the level just below it, the outermost below a frame lying on the page when it
   * is none. Entered by a double click or Enter, left by Shift+Enter, a click elsewhere or on the
   * empty board. */
  inside: string | undefined;
  /** The distances Alt shows from the selection to the object under the pointer (item 6). */
  distances: readonly Distance[] = [];

  private gesture: Gesture = { kind: 'none' };
  // The sides the brick selected alone may be resized by, and what they were read for
  private axes = { x: true, y: true };
  private axesAt = '';
  // The group the selection is, and the version it was read at
  private soleAt = -1;
  private sole: number | undefined;
  // Whether the selection holds a locked object, and the version it was read at
  private lockedAt = -1;
  private holdsLocked = false;

  constructor(
    private readonly source: HitSource,
    private readonly editor: SelectionEditor,
  ) {}

  /** What the press under way moves, for the session recorder; undefined while it moves nothing. */
  get gestureKind(): string | undefined {
    return this.gesture.kind !== 'none' && this.gesture.moved ? this.gesture.kind : undefined;
  }

  /** Whether a press is under way (the hover then waits). */
  get busy(): boolean {
    return this.gesture.kind !== 'none';
  }

  /** Whether the selection is being moved by a drag. */
  get moving(): boolean {
    return this.gesture.kind === 'move' && this.gesture.moved;
  }

  /** The bricks a drag moves, those inside the frames among them: drawn whole until they are dropped
   * (docs/specs/layouts-without-limits.md, step 3). The same set all along a drag. */
  get carried(): ReadonlySet<string> | undefined {
    return this.gesture.kind === 'move' ? this.gesture.floating : undefined;
  }

  /** Whether a press has moved past the threshold: a drag, a resize or a rectangle under way. */
  get dragging(): boolean {
    return this.gesture.kind !== 'none' && this.gesture.moved;
  }

  /** The selection rectangle being dragged, in board units, if any. */
  get rect(): Rect | undefined {
    const gesture = this.gesture;

    return gesture.kind === 'rect' && gesture.moved ? rectOf(gesture.from, gesture.to) : undefined;
  }

  /** The guides of the move or the resize under way, in board units. */
  get guides(): readonly Guide[] {
    const gesture = this.gesture;
    return gesture.kind === 'move' || gesture.kind === 'resize' ? gesture.guides : [];
  }

  /** The angle the rotation handle's drag shows, in turns, and the board point beside which it
   * shows, while one is under way. */
  get turning(): { angle: number; at: Point } | undefined {
    const gesture = this.gesture;
    return gesture.kind === 'rotate' && gesture.moved
      ? { angle: gesture.angle, at: gesture.at }
      : undefined;
  }

  /**
   * turnHandle
   *
   * Args:    scale: the view's zoom
   * Returns: the rotation handle of the selection, if it has one: some brick other than a frame
   * selected, no text open, no gesture under way but its own, at the bricks' level
   */
  turnHandle(scale: number): TurnHandle | undefined {
    const kind = this.gesture.kind;

    if (
      scale < SQUARES_MIN_SCALE ||
      this.editing !== undefined ||
      (kind !== 'none' && kind !== 'rotate') ||
      this.fixed
    ) {
      return undefined;
    }

    const alone = this.alone;
    const single = alone === undefined ? undefined : this.editor.fieldsOf(alone);

    if (single) {
      // A frame has none, nor a table, an enum or a named type
      if (single.shape === SHAPE_FRAME || neverTurned(single.shape)) {
        return undefined;
      }

      const cx = single.x + single.width / 2;
      const cy = single.y + single.height / 2;
      const top = single.y - TURN_LINE_ALONE_PX / scale;

      return {
        centre: { x: cx, y: cy },
        base: turnPoint(cx, top, cx, cy, single.angle),
        handle: turnPoint(cx, single.y - TURN_HANDLE_ALONE_PX / scale, cx, cy, single.angle),
        angle: single.angle,
      };
    }

    const above = (FRAME_OFFSET_PX + TURN_HANDLE_GAP_PX) / scale;

    const keys = [...this.selected].filter((key) => {
      const fields = this.editor.fieldsOf(key);
      return fields !== undefined && fields.shape !== SHAPE_FRAME;
    });
    // Nor several with one of these among them: it would have to turn too
    const tables = keys.some((key) => neverTurned(this.editor.fieldsOf(key)?.shape ?? 0));
    const box = keys.length > 0 && !tables ? this.boxOf([...this.selected]) : undefined;

    if (!box) {
      return undefined;
    }

    const cx = (box.minX + box.maxX) / 2;

    return {
      centre: { x: cx, y: (box.minY + box.maxY) / 2 },
      base: { x: cx, y: box.minY - FRAME_OFFSET_PX / scale },
      handle: { x: cx, y: box.minY - above },
      angle: 0,
    };
  }

  /** Whether the selection holds a locked object (docs/specs/lock.md): it then shows a grey
   * frame and no handle. */
  get locked(): boolean {
    if (this.lockedAt !== this.version) {
      this.lockedAt = this.version;
      this.holdsLocked = [...this.selected].some((key) => this.isLocked(key));
    }

    return this.holdsLocked;
  }

  /**
   * isLocked
   *
   * Args:    key: a brick's or an arrow's
   * Returns: whether it is locked (docs/specs/lock.md), on its own or by a frame that holds it
   */
  isLocked(key: string): boolean {
    return this.editor.locks?.(key) ?? this.lockHolders(key).length > 0;
  }

  // What keeps an object locked: itself, or the frames that hold it
  private lockHolders(key: string): string[] {
    const held = this.editor.lockHolders?.(key);

    if (held) {
      return held;
    }

    const own = isArrowKey(key)
      ? this.editor.arrowOf?.(key)?.locked === true
      : this.editor.fieldsOf(key)?.locked === true;
    return own ? [key] : [];
  }

  /** Whether the selection takes no handle: it holds a locked object, or one that is not drawn
   * (docs/specs/layers-and-modes.md, item 27). */
  get fixed(): boolean {
    return this.locked || [...this.selected].some((key) => this.isHidden(key));
  }

  /**
   * isHidden
   *
   * Args:    key: a brick's or an arrow's
   * Returns: whether it is hidden, on its own or by what holds it
   */
  isHidden(key: string): boolean {
    return this.editor.hides?.(key) === true;
  }

  /** Whether all that is selected is hidden on its own. */
  get hidden(): boolean {
    return this.selected.size > 0 && [...this.selected].every((key) => this.hiddenAlone(key));
  }

  private hiddenAlone(key: string): boolean {
    const fields = isArrowKey(key) ? this.editor.arrowOf?.(key) : this.editor.fieldsOf(key);
    return fields?.hidden === true;
  }

  /**
   * hoverRow
   *
   * Args:    key: the object whose row is under the pointer in the layers, undefined for none
   * Purpose: it is outlined on the board, as one under the pointer there
   */
  hoverRow(key: string | undefined): void {
    if (this.gesture.kind === 'none') {
      this.setHovered(key);
    }
  }

  /**
   * toggleHide
   *
   * Returns: whether there was a selection to hide or show
   * Purpose: the selection hidden, all of it, when some of it is not on its own; else shown again
   *          (docs/specs/layers-and-modes.md, item 27): one step of the history
   */
  toggleHide(): boolean {
    this.close();
    this.prune();
    const keys = [...this.selected];

    if (keys.length === 0) {
      return false;
    }

    const hidden = !this.hidden;
    this.editor.apply(
      keys
        .filter((key) => this.hiddenAlone(key) !== hidden)
        .map((key): EditChange =>
          isArrowKey(key)
            ? { op: 'update', kind: 'arrow', id: arrowTarget(key), fields: { hidden } }
            : { op: 'update', id: target(key), fields: { hidden } },
        ),
    );
    this.changed();
    return true;
  }

  /**
   * toggleLock
   *
   * Returns: whether there was a selection to lock or unlock
   * Purpose: the selection locked, all of it, when some of it is not; else unlocked, with the frames
   * that held it locked
   * (docs/specs/lock.md, Key functionality 1): one step of the history
   */
  toggleLock(): boolean {
    this.close();
    this.prune();
    const keys = [...this.selected];

    if (keys.length === 0) {
      return false;
    }

    const lock = keys.some((key) => !this.isLocked(key));
    const changing = lock
      ? keys.filter((key) => !this.isLocked(key))
      : [...new Set(keys.flatMap((key) => this.lockHolders(key)))];
    this.editor.apply(
      changing.map((key): EditChange =>
        isArrowKey(key)
          ? { op: 'update', kind: 'arrow', id: arrowTarget(key), fields: { locked: lock } }
          : { op: 'update', id: target(key), fields: { locked: lock } },
      ),
    );
    this.changed();
    return true;
  }

  /** The brick selected alone, whose handles are drawn, if any. */
  get alone(): string | undefined {
    return this.selected.size === 1 ? this.selected.values().next().value : undefined;
  }

  /**
   * press
   *
   * Args:    input: the left button pressed
   * Purpose: a handle of the brick selected alone starts a resize; a brick, a move (selecting it
   * first when it is not); the empty board, a rectangle. Nothing below the bricks' level. A press
   * on the brick whose text is open does nothing; elsewhere, it closes the text first.
   */
  press(input: PointerInput): void {
    if (input.scale < SQUARES_MIN_SCALE) {
      return;
    }

    this.distances = [];

    if (this.editing !== undefined) {
      if (this.onEdited(input)) {
        return;
      }

      this.close();
    }

    const connect = this.connectAt(input);

    if (connect) {
      this.gesture = { kind: 'connect', press: input.screen, moved: false, ...connect };
      return;
    }

    const grip = this.gripAt(input);

    if (grip) {
      this.gesture = { ...grip, press: input.screen, moved: false };
      this.editor.begin?.();
      this.setHovered(undefined);
      return;
    }

    const turn = this.turnHandleAt(input);

    if (turn) {
      this.gesture = {
        kind: 'rotate',
        press: input.screen,
        moved: false,
        centre: turn.centre,
        from: turn.angle,
        angle: turn.angle,
        at: input.board,
        ...this.turnStarts(),
      };
      this.editor.begin?.();
      this.setHovered(undefined);
      return;
    }

    const handle = this.handleAt(input);

    if (handle) {
      this.gesture = { kind: 'resize', press: input.screen, moved: false, ...handle, guides: [] };
      this.editor.begin?.();
      this.setHovered(undefined);
      return;
    }

    const groupHandle = this.groupHandleAt(input);

    if (groupHandle) {
      this.gesture = {
        kind: 'group-resize',
        press: input.screen,
        moved: false,
        ...groupHandle,
        ...this.resizeStarts(),
      };
      this.editor.begin?.();
      this.setHovered(undefined);
      return;
    }

    // An arrow's line first, then the brick under it, taken at the level of the clicks
    const hit = this.takenAt(input);

    // The label of an arrow selected: slid along its route
    if (hit !== undefined && this.selected.has(hit) && this.onLabel(hit, input)) {
      this.gesture = { kind: 'label', press: input.screen, moved: false, key: hit };
      this.editor.begin?.();
      this.setHovered(undefined);
      return;
    }

    // Inside a frame selected: a drag moves it with all it holds, from wherever it starts; a click
    // selects what is there, as ever (docs/specs/frames.md, As built)
    if (!input.shift && this.carriedAt(hit, input)) {
      this.startMove(input, {
        keys: hit === undefined ? [] : this.unitKeys(hit),
        then: 'alone',
      });
      return;
    }

    if (hit === undefined) {
      // A press outside goes back out of the groups and the frames entered
      if (!input.shift) {
        this.scope = [];
        this.inside = undefined;
      }

      this.gesture = {
        kind: 'rect',
        press: input.screen,
        moved: false,
        from: input.board,
        to: input.board,
        shift: input.shift,
        ...(input.shift ? {} : { locked: this.groupAt(input) }),
      };
      this.setHovered(undefined);
      return;
    }

    let click: { keys: string[]; then: 'alone' | 'out' } | undefined;
    // The object pressed: the member's group at the scope, all its members
    const keys = this.unitKeys(hit);

    // A locked object (docs/specs/lock.md): a drag from it draws a marquee, as on the empty
    // board; a click selects it alone
    if (keys.some((key) => this.isLocked(key))) {
      this.gesture = {
        kind: 'rect',
        press: input.screen,
        moved: false,
        from: input.board,
        to: input.board,
        shift: false,
        locked: keys,
      };
      this.setHovered(undefined);
      return;
    }

    if (this.selected.has(hit)) {
      click = { keys, then: input.shift ? 'out' : 'alone' };
    } else {
      if (!input.shift) {
        this.selected.clear();
      }

      this.add(keys);
    }

    this.startMove(input, click);
  }

  // The group of tables whose ground is under a pointer (docs/specs/database-diagram.md, item 10): a click
  // there selects it, for its panel and to move it from anywhere, and a drag still draws a marquee
  private groupAt({ board }: PointerInput): string[] | undefined {
    const key = this.editor.isTableGroup ? frameInsideAt(this.source, board.x, board.y) : undefined;
    return key !== undefined && this.editor.isTableGroup?.(key) === true ? [key] : undefined;
  }

  // The object under a pointer, as a press takes it: an arrow's line first, else the brick seen
  // there at the level of the clicks (or the deepest, with Ctrl)
  private takenAt(input: PointerInput): string | undefined {
    const arrow = this.editor.arrowAt?.(input.board.x, input.board.y, ARROW_REACH_PX / input.scale);

    if (arrow !== undefined) {
      return arrow;
    }

    return this.takenFrom(this.seenBy(input), input.ctrl === true, true);
  }

  // What is seen under a pointer, a frame's inside included
  private seenBy(input: PointerInput): Found | undefined {
    return seenAt(this.source, input.board.x, input.board.y, this.reachOf(input));
  }

  // The brick a click takes where `seen` is on top: itself with `deep` (Ctrl), else at the level of
  // the clicks; on a frame's empty inside, the prefab's copy or original it belongs to, if any.
  // `leave` as levelOf has it
  private takenFrom(seen: Found | undefined, deep: boolean, leave: boolean): string | undefined {
    if (!seen) {
      return undefined;
    }

    if (seen.hollow) {
      return deep || !this.inPrefab(seen.key) ? undefined : this.levelOf(seen.key, leave);
    }

    return deep ? seen.key : this.levelOf(seen.key, leave);
  }

  // Whether a frame is a prefab's copy or original, or is held by one, below the frame entered: the
  // empty inside of one entered is the empty board's
  private inPrefab(frame: string): boolean {
    for (
      let at: string | undefined = frame;
      at !== undefined && at !== this.inside;
      at = this.editor.frameOf?.(at)
    ) {
      if (this.editor.isPrefab?.(at) === true) {
        return true;
      }
    }

    return false;
  }

  /**
   * levelOf
   *
   * Args:    deepest: the brick seen under the pointer
   * Returns: the object a click there takes (docs/specs/variables-and-prefabs.md, item 1): the one
   *          just below the frame the clicks are inside, when it holds the brick; else the outermost
   *          frame holding it below a frame that lies on the page (whose children are taken, so that
   *          a screen does not get in the way); else the brick itself. A prefab's copy or original on
   *          the page is taken itself: it would come apart otherwise. A frame entered that no longer
   *          holds the brick is left, unless `leave` is false (a hover changes nothing).
   */
  levelOf(deepest: string, leave = true): string {
    const editor = this.editor;

    if (!editor.frameOf) {
      return deepest;
    }

    // The frame entered itself (its border, its title) is taken as it is
    if (this.inside === deepest) {
      return deepest;
    }

    // Out through the frames holding it: the last one met, and the one before it. Nothing is
    // allocated, as a hover asks this at each move
    let outermost = deepest;
    let below = deepest;

    for (let at = editor.frameOf(deepest); at !== undefined; at = editor.frameOf(at)) {
      if (at === this.inside) {
        return outermost;
      }

      below = outermost;
      outermost = at;
    }

    if (leave) {
      this.inside = undefined;
    }

    return outermost !== deepest && editor.isPrefab?.(outermost) === true ? outermost : below;
  }

  // Whether a press lands inside a frame selected: on what it holds, or where its own inside is seen
  private carriedAt(hit: string | undefined, input: PointerInput): boolean {
    if (this.selected.size === 0 || (hit !== undefined && this.selected.has(hit)) || this.fixed) {
      return false;
    }

    if (hit !== undefined && isArrowKey(hit)) {
      return this.contentsOf(this.selected).arrows.includes(hit);
    }

    const seen = hit ?? frameInsideAt(this.source, input.board.x, input.board.y);

    // Seen itself, for an empty place; a brick met is carried by a frame around it
    for (
      let at = hit === undefined ? seen : seen && this.editor.frameOf?.(seen);
      at !== undefined;
      at = this.editor.frameOf?.(at)
    ) {
      if (this.selected.has(at)) {
        return true;
      }
    }

    return false;
  }

  // The drag under way carried on copies of what it moves: the originals put back where they
  // were, their copies made there and selected, the move's starts read again from them. Nothing
  // happens when the editor cannot copy or nothing could be copied. False when the copy is refused.
  private copyForDrag(gesture: Extract<Gesture, { kind: 'move' }>): boolean {
    const keys = [...this.selected].filter((key) => !this.isLocked(key));
    const copies = keys.length > 0 ? this.copier?.(keys) : undefined;

    if (copies === 'refused') {
      return false;
    }

    if (!copies || copies.length === 0) {
      return true;
    }

    gesture.click = undefined;
    this.selected.clear();
    this.add(copies);
    const { starts, arrows } = this.moveStarts();
    gesture.starts = starts;
    gesture.arrows = arrows;
    this.changed();
    return true;
  }

  // The selection moved from this press on; a click without a move does what `click` says
  private startMove(
    input: PointerInput,
    click: { keys: string[]; then: 'alone' | 'out' } | undefined,
  ): void {
    const { starts, arrows } = this.moveStarts();

    this.gesture = {
      kind: 'move',
      press: input.screen,
      moved: false,
      click,
      starts,
      arrows,
      guides: [],
    };
    this.editor.begin?.();
    this.setHovered(undefined);
    this.changed();
  }

  /**
   * move
   *
   * Args:    input: the pointer moved, a button held or not
   * Purpose: the gesture under way followed once past DRAG_THRESHOLD_PX: the selection moved
   * from its press, the brick resized, the rectangle drawn; with none, the hover and the cursor
   */
  move(input: PointerInput): void {
    const gesture = this.gesture;

    if (gesture.kind === 'none') {
      this.hover(input);
      return;
    }

    if (!gesture.moved) {
      const dx = input.screen.x - gesture.press.x;
      const dy = input.screen.y - gesture.press.y;

      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        return;
      }

      gesture.moved = true;

      // Alt and a drag: copies left where the originals stand, the copies moved
      // (docs/specs/variables-and-prefabs.md, item 5), in the drag's step
      if (gesture.kind === 'move' && input.alt === true && !this.copyForDrag(gesture)) {
        this.gesture = { kind: 'none' };
        this.editor.end?.();
        this.changed();
        return;
      }

      if (gesture.kind === 'move') {
        gesture.box = this.boxOf([...gesture.starts.keys()]);
        gesture.lines = this.neighbours(input.view, gesture.starts);
        gesture.floating = new Set(gesture.starts.keys());
      } else if (gesture.kind === 'resize') {
        gesture.lines = this.neighbours(input.view, new Set([gesture.key]));
      }
    }

    if (gesture.kind === 'rotate') {
      const angle = handleAngle(gesture.centre, input.board, input.shift);
      gesture.angle = angle;
      gesture.at = input.board;
      this.cursor = 'grabbing';
      this.turnFrom(gesture, angle - gesture.from);
      return;
    }

    if (gesture.kind === 'group-resize') {
      const dx = (input.screen.x - gesture.press.x) / input.scale;
      const dy = (input.screen.y - gesture.press.y) / input.scale;
      this.cursor = `${gesture.handle}-resize`;
      const least = handLeast(SHAPE_FRAME, gesture.start);
      let next = resized(gesture.start, gesture.handle, dx, dy, input.shift, least);

      // The group's frame onto the page's grid, as a brick's sides
      if (this.grid && input.ctrl !== true && !input.shift) {
        const { rect } = snapResize(
          {
            minX: next.x,
            minY: next.y,
            maxX: next.x + next.width,
            maxY: next.y + next.height,
          },
          gesture.handle,
          NO_LINES,
          0,
          this.grid,
        );
        next = {
          x: rect.minX,
          y: rect.minY,
          width: rect.maxX - rect.minX,
          height: rect.maxY - rect.minY,
        };
      }

      this.scaleGroup(gesture, next);
      return;
    }

    const dx = (input.screen.x - gesture.press.x) / input.scale;
    const dy = (input.screen.y - gesture.press.y) / input.scale;
    // The reach in board units; none with Ctrl held (docs/specs/variables-and-prefabs.md, item 5)
    const reach = input.ctrl === true ? -1 : SNAP_PX / input.scale;

    if (gesture.kind === 'connect') {
      this.connector?.drag(gesture.key, gesture.side, input);
    } else if (gesture.kind === 'arrow-end') {
      const other = gesture.which === 'start' ? gesture.start.end : gesture.start.start;
      let end = this.arrowEnds?.endFor(input, other.brick, gesture.key);

      // A carried end dragged stays carried, at its new offset from the other end
      // (docs/specs/free-anchors.md, item 3)
      if (
        end &&
        gesture.start[gesture.which].carried === true &&
        end.brick === null &&
        (end.arrow ?? null) === null
      ) {
        const drawn = this.editor.arrowRoute?.(gesture.key);
        const last = Math.max(0, (drawn?.count ?? 1) - 1) * 2;
        const at = gesture.which === 'start' ? last : 0;
        const ox = drawn?.route[at] ?? 0;
        const oy = drawn?.route[at + 1] ?? 0;
        end = { brick: null, side: 0, at: 0, x: end.x - ox, y: end.y - oy, carried: true };
      }

      if (end) {
        // An end moved: an elbow's shape is forgotten (docs/specs/arrow-shaping.md,
        // functionality 6); a curve keeps its points (docs/specs/arrow-heads-and-curves.md)
        const bends = gesture.start.route === ROUTE_CURVED ? gesture.start.bends : [];
        this.applyArrow(gesture.key, { [gesture.which]: end, bends });
      }
    } else if (gesture.kind === 'label') {
      const at = this.editor.labelPlace?.(gesture.key, input.board.x, input.board.y);

      if (at !== undefined) {
        this.applyArrow(gesture.key, { labelAt: at });
      }
    } else if (gesture.kind === 'curve-piece' || gesture.kind === 'curve-point') {
      // The point under the pointer: added at the piece's place among the points, or moved
      const bends = [...gesture.start.bends];
      const at = gesture.point * 2;
      bends.splice(at, gesture.kind === 'curve-piece' ? 0 : 2, input.board.x, input.board.y);
      this.applyArrow(gesture.key, { bends });
    } else if (gesture.kind === 'arrow-segment') {
      const count = dragSegment(
        dragged,
        gesture.route,
        gesture.count,
        gesture.segment,
        gesture.from + (gesture.vertical ? dx : dy),
      );
      this.applyShape(gesture.key, gesture.start, dragged, count, false, gesture.insets);
    } else if (gesture.kind === 'move') {
      this.cursor = 'move';

      if (gesture.floating) {
        this.editor.float?.(gesture.floating, input.board.x, input.board.y);
      }

      gesture.guides = this.moveFrom(
        gesture.starts,
        dx,
        dy,
        gesture.box,
        gesture.lines,
        reach,
        gesture.arrows,
      );
    } else if (gesture.kind === 'resize') {
      // A turned brick's sides follow the pointer's move in its own frame
      const cos = Math.cos(gesture.angle * 2 * Math.PI);
      const sin = Math.sin(gesture.angle * 2 * Math.PI);
      gesture.guides = this.resizeFrom(
        gesture.key,
        gesture.handle,
        gesture.start,
        gesture.angle === 0 ? dx : dx * cos + dy * sin,
        gesture.angle === 0 ? dy : dy * cos - dx * sin,
        input.shift,
        gesture.lines,
        reach,
        gesture.angle,
      );
    } else {
      gesture.to = input.board;
      this.changed();
    }
  }

  /**
   * release
   *
   * Args:    input: the left button released
   * Purpose: the gesture ended: a rectangle selects the bricks wholly within it (added with
   * Shift); a click on a brick selected selects it alone (Shift: takes it out); a click on the
   * empty board empties the selection
   */
  release(input: PointerInput): void {
    const gesture = this.gesture;
    this.gesture = { kind: 'none' };

    // A quick connect: carried out by the engine, which selects what it made
    if (gesture.kind === 'connect') {
      this.setConnecting(undefined, -1);
      this.connector?.finish(gesture.key, gesture.side, input, gesture.moved);
      this.changed();
      return;
    }

    // A segment dropped: its route tidied, in the drag's step
    if (gesture.kind === 'arrow-segment' && gesture.moved) {
      const drawn = this.editor.arrowRoute?.(gesture.key);

      if (drawn) {
        dragged.set(drawn.route.subarray(0, drawn.count * 2));
        this.applyShape(gesture.key, gesture.start, dragged, drawn.count, true, drawn.insets);
      }
    }

    // A curve's point dropped near the line between its neighbours: removed, the curve smoothed
    if ((gesture.kind === 'curve-piece' || gesture.kind === 'curve-point') && gesture.moved) {
      this.dropPoint(gesture.key, gesture.point, POINT_MERGE_PX / input.scale);
    }

    // A drag dropped: its bricks into the slot open under the pointer, if any, in its step
    if (gesture.kind === 'move') {
      const landing = this.editor.land?.() ?? [];

      if (landing.length > 0) {
        this.editor.apply(landing);
      }
    }

    // A drag or a resize: one step of the history, from its press
    if (
      gesture.kind === 'curve-piece' ||
      gesture.kind === 'curve-point' ||
      gesture.kind === 'move' ||
      gesture.kind === 'resize' ||
      gesture.kind === 'group-resize' ||
      gesture.kind === 'rotate' ||
      gesture.kind === 'arrow-end' ||
      gesture.kind === 'arrow-segment' ||
      gesture.kind === 'label'
    ) {
      this.editor.end?.();
    }

    if (gesture.kind === 'arrow-end') {
      this.arrowEnds?.clearTarget();
    }

    if (gesture.kind === 'rect') {
      if (gesture.moved) {
        if (!gesture.shift) {
          this.selected.clear();
        }

        const rect = rectOf(gesture.from, input.board);
        const met = [
          ...bricksWithin(this.source, rect).map((hit) => hit.key),
          ...(this.editor.arrowsWithin?.(rect) ?? []).filter((key) => !this.isLocked(key)),
        ];
        // A group met takes all its members (docs/specs/groups.md, functionality 2)
        const taken = new Set<string>();

        for (const key of met) {
          if (!taken.has(key)) {
            for (const member of this.unitKeys(key)) {
              if (!this.isLocked(member)) {
                taken.add(member);
              }
            }
          }
        }

        this.add([...taken]);
      } else if (gesture.locked) {
        this.selected.clear();
        this.add(gesture.locked);
      } else if (!gesture.shift) {
        this.selected.clear();
      }
    } else if (gesture.kind === 'move' && !gesture.moved && gesture.click) {
      if (gesture.click.then === 'out') {
        for (const key of gesture.click.keys) {
          this.selected.delete(key);
        }
      } else {
        this.selected.clear();
        this.add(gesture.click.keys);
      }
    }

    this.changed();
    this.hover(input);
  }

  /**
   * doubleClick
   *
   * Args:    input: where the board was double clicked
   * Purpose: the brick there selected alone and its text opened (nothing on the empty board, or
   * below the bricks' level)
   */
  doubleClick(input: PointerInput): void {
    if (input.scale < SQUARES_MIN_SCALE) {
      return;
    }

    // An arrow's line or label first, as a press does
    const key =
      this.editor.arrowAt?.(input.board.x, input.board.y, ARROW_REACH_PX / input.scale) ??
      brickAt(this.source, input.board.x, input.board.y, this.reachOf(input))?.key;

    if (key === undefined || key === this.editing) {
      return;
    }

    // A frame taken at the level of the clicks that holds the brick deeper: in at once, however many
    // frames hold it, the brick itself selected (docs/specs/page-cards-names.md, item 8)
    const frame = isArrowKey(key) ? undefined : this.editor.frameOf?.(key);

    if (frame !== undefined && this.levelOf(key) !== key) {
      this.enter(frame, [key]);
      return;
    }

    // A member of a group at the scope: inside that group, its member there selected
    // (docs/specs/groups.md, functionality 3); the text opens once the member is alone
    const groups = this.editor.groupsOf?.(key) ?? [];

    if (!within(groups, this.scope)) {
      this.scope = [];
    }

    if (unitOf(groups, this.scope) !== undefined) {
      this.scope = groups.slice(0, this.scope.length + 1);
      this.selected.clear();
      this.add(this.unitKeys(key));
      this.changed();
      return;
    }

    this.selected.clear();
    this.selected.add(key);
    this.open(key);
  }

  /**
   * openNew
   *
   * Args:    key: a brick just created (docs/specs/interface-shell.md, Key functionality 4)
   * Purpose: the brick selected alone and its text opened
   */
  openNew(key: string): void {
    this.selected.clear();
    this.selected.add(key);
    this.open(key);
  }

  /**
   * selectOnly
   *
   * Args:    keys: bricks, those of a duplicate (docs/specs/inspector.md, Key functionality 6);
   *          keepScope: whether the selection stays inside the groups it is in (a group made or
   *          undone there, docs/specs/groups.md)
   * Purpose: they become the selection, alone; the open text closed
   */
  selectOnly(keys: string[], keepScope = false): void {
    this.close();

    if (this.gesture.kind === 'move' || this.gesture.kind === 'resize') {
      this.editor.end?.();
    }

    this.gesture = { kind: 'none' };

    if (!keepScope) {
      this.scope = [];
    }

    this.selected.clear();
    // Each by the key the page holds it by, as a press gives it: `#id` finds a brick made here too
    this.add(keys.map((key) => this.editor.keyNow?.(key) ?? key));
    this.changed();
  }

  /**
   * selectRows
   *
   * Args:    keys: the objects whose rows are selected in the layers; scope: the groups their list is
   *          in, from the outermost (docs/specs/groups.md)
   * Purpose: they become the selection, alone, as if reached inside those groups on the board
   */
  selectRows(keys: string[], scope: readonly number[]): void {
    this.scope = [...scope];
    this.selectOnly(keys, true);
  }

  /**
   * selectWithin
   *
   * Args:    rect: a board rectangle (Select all: the level's)
   * Purpose: the objects wholly within it become the selection, as a marquee over it selects
   * them: a group met with all its members, the locked ones left out; the open text closed
   */
  selectWithin(rect: Rect): void {
    this.scope = [];
    const met = [
      ...bricksWithin(this.source, rect).map((hit) => hit.key),
      ...(this.editor.arrowsWithin?.(rect) ?? []),
    ];
    const taken = new Set<string>();

    for (const key of met) {
      if (!taken.has(key)) {
        for (const member of this.unitKeys(key)) {
          if (!this.isLocked(member) && !this.isHidden(member)) {
            taken.add(member);
          }
        }
      }
    }

    this.selectOnly([...taken]);
  }

  /**
   * pickAt
   *
   * Args:    input: where a right-click happened (docs/specs/whiteboard-shell.md, item 6)
   * Returns: whether an object is there: the object under it selected first, its group with it,
   * unless it already is; nothing changed on the empty board or during a gesture
   */
  pickAt(input: PointerInput): boolean {
    if (this.gesture.kind !== 'none') {
      return this.selected.size > 0;
    }

    const hit = this.takenAt(input);

    if (hit === undefined) {
      return false;
    }

    if (!this.selected.has(hit)) {
      this.selectOnly(this.unitKeys(hit), true);
    }

    return true;
  }

  /**
   * shiftChanges
   *
   * Args:    shifts: objects of the selection (their bricks' and arrows' keys), each with its
   *          own move in board units (align and distribute, docs/specs/whiteboard-shell.md)
   * Returns: the changes moving each as a drag moves it: its bricks and what lies inside its
   * frames, its arrows' free ends (an end on a brick moved follows it); a locked one left
   */
  shiftChanges(
    shifts: readonly { keys: readonly string[]; dx: number; dy: number }[],
  ): EditChange[] {
    const moves = shifts.filter((shift) => shift.dx !== 0 || shift.dy !== 0);
    const bricks = new Map<string, { dx: number; dy: number }>();
    const arrows = new Map<string, { dx: number; dy: number }>();

    for (const shift of moves) {
      const contents = this.contentsOf(shift.keys);

      for (const key of [...shift.keys, ...contents.bricks, ...contents.arrows]) {
        (isArrowKey(key) ? arrows : bricks).set(key, shift);
      }
    }

    const changes: EditChange[] = [];

    for (const [key, { dx, dy }] of bricks) {
      const fields = this.editor.fieldsOf(key);

      if (fields && !this.isLocked(key)) {
        changes.push({
          op: 'update',
          id: target(key),
          fields: { x: fields.x + dx, y: fields.y + dy },
        });
      } else {
        bricks.delete(key);
      }
    }

    for (const [key, { dx, dy }] of arrows) {
      const arrow = this.editor.arrowRoute?.(key);

      if (!arrow || this.isLocked(key)) {
        continue;
      }

      const fields = movedArrow(
        { fields: arrow.fields },
        dx,
        dy,
        (moved) => bricks.get(moved) === arrows.get(key) || arrows.get(moved) === arrows.get(key),
        this.editor.slideOn ? (host, at) => this.editor.slideOn?.(host, at, dx, dy) : undefined,
      );

      if (fields) {
        changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields });
      }
    }

    return changes;
  }

  /**
   * deleteSelected
   *
   * Returns: whether some were: the bricks selected deleted, the open text closed first
   */
  deleteSelected(): boolean {
    this.close();
    this.prune();

    if (this.selected.size === 0) {
      return false;
    }

    // A frame deleted deletes what lies inside it (docs/specs/frames.md, Key functionality 6); a
    // locked object is skipped (docs/specs/lock.md), and stays selected
    const free = [...this.selected].filter((key) => !this.isLocked(key));

    if (free.length === 0) {
      return false;
    }

    const contents = this.contentsOf(free);

    if (!this.guard([...free, ...contents.bricks])) {
      return false;
    }

    this.editor.apply(
      [...free, ...contents.bricks, ...contents.arrows]
        .filter((key) => !this.isLocked(key))
        .map((selected): EditChange =>
          isArrowKey(selected)
            ? { op: 'delete', kind: 'arrow', id: arrowTarget(selected) }
            : { op: 'delete', id: target(selected) },
        ),
    );
    free.forEach((key) => this.selected.delete(key));
    this.changed();
    return true;
  }

  /**
   * open
   *
   * Args:    key: a brick's
   * Returns: whether it opened (the page holds the brick)
   * Purpose: its text opened: the brick held in the live layer, the overlay drawing it edited
   */
  open(key: string): boolean {
    if (this.editing !== undefined) {
      this.close();
    }

    // A stroke and a picture have no text (docs/specs/pencil.md, images.md), an icon's is its name
    // (docs/specs/icon-library.md), a table's are its definition's; a locked object's is not edited (docs/specs/lock.md)
    const fields = isArrowKey(key) ? undefined : this.editor.fieldsOf(key);
    const shape = fields?.shape;

    if (
      shape === SHAPE_STROKE ||
      shape === SHAPE_IMAGE ||
      shape === SHAPE_ICON ||
      // A small table's cells are written in place (grid-desk.ts)
      (shape !== undefined && neverTurned(shape)) ||
      this.isLocked(key)
    ) {
      return false;
    }

    // An arrow's label is not held: the arrows are all drawn from the page
    if (isArrowKey(key) ? !this.editor.arrowOf?.(key) : !this.editor.hold(key)) {
      return false;
    }

    this.gesture = { kind: 'none' };
    this.editing = key;
    // The text, from its opening to its closing: one step of the history
    this.editor.begin?.();
    this.setHovered(undefined);
    this.changed();
    return true;
  }

  /**
   * write
   *
   * Args:    text: the open text as typed; measure: the font's widths, once loaded; rich: the
   *          brick made rich with it, its text read as Markdown (docs/specs/rich-text.md): a style
   *          applied, or a marker typed. A rich brick stays rich
   * Returns: the text kept: cut at MAX_TEXT_LENGTH code points
   * Purpose: the text applied; a brick that follows its text grows to fit it, wider then taller
   * (never smaller than it is; docs/specs/note.md), one sized by hand keeps its size
   */
  write(text: string, measure: Measure | undefined, rich = false): string {
    const key = this.editing;
    const characters = Array.from(text);
    const kept =
      characters.length > MAX_TEXT_LENGTH
        ? // A formula among the words goes whole
          characters
            .slice(0, MAX_TEXT_LENGTH)
            .join('')
            .replace(/\u{E006}[^\u{E007}]*$/u, '')
        : text;

    // An arrow's label: its text alone (docs/specs/arrow-text.md)
    if (key !== undefined && isArrowKey(key)) {
      const arrow = this.editor.arrowOf?.(key);

      if (arrow && arrow.text !== kept) {
        this.applyArrow(key, { text: kept });
      }

      return kept;
    }

    const fields = key === undefined ? undefined : this.editor.fieldsOf(key);

    if (key === undefined || !fields) {
      return text;
    }

    // A frame's title is one line, its box its own (docs/specs/frames.md): a line break is a space
    if (fields.shape === SHAPE_FRAME) {
      const title = kept.split(String.fromCharCode(10)).join(' ');
      const becomes = rich && fields.rich !== true;

      if (title !== fields.text || becomes) {
        this.editor.apply([
          {
            op: 'update',
            id: target(key),
            fields: becomes ? { text: title, rich: true } : { text: title },
          },
        ]);
        this.changed();
      }

      return title;
    }

    const change: Partial<BrickFields> = { text: kept };
    const isRich = rich || fields.rich === true;

    if (rich && fields.rich !== true) {
      change.rich = true;
    }

    // A free text hugs its text, smaller as well as larger: its width follows its longest line
    // until sized by hand, its height always follows its lines (docs/specs/free-text.md)
    if (measure && fields.shape === SHAPE_TEXT) {
      const box = fitFreeText(
        kept,
        textSizeCode(fields.textSize, fields.textPx),
        fields.width,
        fields.handSized,
        measure,
        isRich,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
        parseStyle(fields.styleMore),
      );

      if (box.width !== fields.width) {
        change.width = box.width;
      }

      if (box.height !== fields.height) {
        change.height = box.height;
      }
    } else if (measure && !fields.handSized) {
      const box = fitBox(
        kept,
        textSizeCode(fields.textSize, fields.textPx),
        fields.width,
        fields.height,
        measure,
        fields.shape,
        isRich,
        fields.look ?? 0,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
        parseStyle(fields.styleMore),
      );

      if (box.width > fields.width) {
        change.width = box.width;
      }

      if (box.height > fields.height) {
        change.height = box.height;
      }
    }

    if (
      kept !== fields.text ||
      change.width !== undefined ||
      change.height !== undefined ||
      change.rich !== undefined
    ) {
      this.editor.apply([{ op: 'update', id: target(key), fields: change }]);
      this.changed();
    }

    return kept;
  }

  /** The open text closed: the brick stays selected, a free text left empty removed. */
  close(): void {
    const key = this.editing;

    if (key === undefined) {
      return;
    }

    this.editing = undefined;

    if (!isArrowKey(key)) {
      const fields = this.editor.fieldsOf(key);
      this.editor.release(key);

      // A free text left empty is removed, in the step its text made (docs/specs/free-text.md)
      if (fields?.shape === SHAPE_TEXT && fields.text.trim() === '') {
        // Its quick connect's arrow first, so that nothing of the step is left
        // (docs/specs/quick-connect.md, Key functionality 6)
        const arrow = this.connected?.brick === key ? this.connected.arrow : undefined;
        this.editor.apply([
          ...(arrow !== undefined && this.editor.arrowOf?.(arrow)
            ? [{ op: 'delete' as const, kind: 'arrow' as const, id: target(arrow) }]
            : []),
          { op: 'delete', id: target(key) },
        ]);
        this.selected.delete(key);
      }
    }

    this.connected = undefined;

    this.editor.end?.();
    this.changed();
  }

  /**
   * meeting
   *
   * Args:    rect: a board rectangle; ranks: the ranks kept (all by default)
   * Returns: the bricks the page holds that meet it (bricksMeeting): what the stacking commands
   * may move a selection past (docs/specs/stacking-order.md)
   */
  meeting(rect: Rect, ranks?: RankRange): Met[] {
    return bricksMeeting(this.source, rect, Infinity, ranks);
  }

  /**
   * contentsOf
   *
   * Args:    keys: bricks and arrows, a selection
   * Returns: what lies inside the frames among them (docs/specs/frames.md, Key functionality 4),
   * found now: their bricks (frames nested in them included) and their arrows, those given left
   * out
   */
  contentsOf(keys: Iterable<string>): { bricks: string[]; arrows: string[] } {
    const given = new Set(keys);
    const world = {
      fieldsOf: (key: string) => this.editor.fieldsOf(key),
      childrenOf: (frame: string) => this.editor.childrenOf?.(frame) ?? [],
    };
    const bricks = new Set<string>();
    const arrows = new Set<string>();

    for (const key of given) {
      const fields = isArrowKey(key) ? undefined : this.editor.fieldsOf(key);

      // A portal carries nothing on its board: what it holds is in its inside
      // (docs/specs/portals.md)
      if (!isFrame(fields)) {
        continue;
      }

      const contents = contentsIn([key], world);
      // Each under every name an arrow may know it by
      const inside = new Set([key, ...contents].flatMap((one) => this.editor.keysOf?.(one) ?? one));
      // The arrows that may lie inside: anchored to the frame or a brick inside, or within it
      const candidates = new Set(
        this.editor.arrowsWithin?.({
          minX: fields.x,
          minY: fields.y,
          maxX: fields.x + fields.width,
          maxY: fields.y + fields.height,
        }) ?? [],
      );

      for (const brick of [key, ...contents]) {
        for (const arrow of this.editor.arrowsAnchoredTo?.(brick) ?? []) {
          candidates.add(arrow);
        }
      }

      const ends: FrameArrow[] = [];

      for (const arrow of candidates) {
        const own = this.editor.arrowOf?.(arrow);

        if (own) {
          ends.push({ key: arrow, start: own.start, end: own.end });
        }
      }

      contents.forEach((brick) => bricks.add(brick));
      frameArrows(fields, inside, ends).forEach((arrow) => arrows.add(arrow));
    }

    return {
      bricks: [...bricks].filter((brick) => !given.has(brick)),
      arrows: [...arrows].filter((arrow) => !given.has(arrow)),
    };
  }

  /**
   * key
   *
   * Args:    key: KeyboardEvent.key; shift: whether Shift is held
   * Returns: whether the selection took it: Escape closes the open text or empties the selection,
   * Enter opens the text of a brick selected alone, an arrow moves the selection by ARROW_STEP
   * (ARROW_STEP_SHIFT with Shift), Delete or Backspace deletes its bricks
   */
  key(key: string, shift: boolean): boolean {
    if (this.gesture.kind === 'rotate') {
      if (key === 'Escape') {
        // Back where it was at the press, the step closed with nothing in it
        const gesture = this.gesture;
        this.gesture = { kind: 'none' };
        this.turnFrom(gesture, 0);
        this.editor.end?.();
        this.changed();
        return true;
      }

      return false;
    }

    if (this.gesture.kind === 'connect') {
      if (key === 'Escape') {
        this.gesture = { kind: 'none' };
        this.connector?.cancel();
        this.changed();
        return true;
      }

      return false;
    }

    if (this.editing !== undefined) {
      if (key === 'Escape') {
        this.close();
        return true;
      }

      return false;
    }

    if (key === 'Enter') {
      if (this.gesture.kind !== 'none') {
        return false;
      }

      // Shift+Enter: out to the frame that holds the selection
      if (shift) {
        return this.goOut();
      }

      const alone = this.alone;

      if (alone === undefined) {
        return false;
      }

      // A frame holding objects: in, all of them selected; else its text opened
      const children = this.childrenInOrder(alone);

      if (children.length > 0) {
        this.enter(alone, children);
        return true;
      }

      return this.open(alone);
    }

    // Tab and Shift+Tab: the next and the previous object at the same level
    if (key === 'Tab') {
      return this.gesture.kind === 'none' && this.toSibling(shift ? -1 : 1);
    }

    if (key === 'Escape') {
      // Inside a group: back out of it, the group selected
      const inner = this.scope[this.scope.length - 1];

      if (inner !== undefined) {
        this.scope = this.scope.slice(0, -1);
        this.selected.clear();
        this.add(this.editor.inGroup?.(inner) ?? []);
        this.changed();
        return true;
      }

      if (this.selected.size === 0) {
        return false;
      }

      this.inside = undefined;
      this.selected.clear();
      this.changed();
      return true;
    }

    if (this.selected.size === 0 || this.gesture.kind !== 'none') {
      return false;
    }

    if (key === 'Delete' || key === 'Backspace') {
      return this.deleteSelected();
    }

    const step = shift ? ARROW_STEP_SHIFT : ARROW_STEP;
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = steps[key];

    if (!delta) {
      return false;
    }

    const { starts, arrows } = this.moveStarts();
    this.moveFrom(starts, delta[0], delta[1], undefined, undefined, -1, arrows);
    return true;
  }

  /** The pointer left the board: nothing hovered. */
  leave(): void {
    this.setHovered(undefined);
    this.measureTo(undefined);
    this.setConnecting(this.connector ? this.alone : undefined, -1);
    this.cursor = 'default';
  }

  /**
   * prune
   *
   * Purpose: the bricks the page no longer holds (deleted, by this page or another) leave the
   * selection, and the hover
   */
  prune(): void {
    let left = false;

    const editing = this.editing;

    if (
      editing !== undefined &&
      (isArrowKey(editing) ? !this.editor.arrowOf?.(editing) : !this.editor.fieldsOf(editing))
    ) {
      this.close();
    }

    // The frame entered, made here and baked since: entered still, by its id
    if (this.inside !== undefined) {
      this.inside = this.editor.renamed?.(this.inside) ?? this.inside;
    }

    for (const key of [...this.selected]) {
      if (isArrowKey(key)) {
        if (!this.editor.arrowOf?.(key)) {
          this.selected.delete(key);
          left = true;
        }

        continue;
      }

      if (!this.editor.fieldsOf(key)) {
        // A brick created here, baked: selected still, by its id
        const now = this.editor.renamed?.(key);
        this.selected.delete(key);

        if (now !== undefined && this.editor.fieldsOf(now)) {
          this.selected.add(now);
        }

        left = true;
      }
    }

    if (
      this.hovered !== undefined &&
      !(isArrowKey(this.hovered)
        ? this.editor.arrowOf?.(this.hovered)
        : this.editor.fieldsOf(this.hovered))
    ) {
      this.hovered = undefined;
      left = true;
    }

    if (left) {
      this.changed();
    }
  }

  /**
   * handleAt
   *
   * Args:    input: a pointer's place
   * Returns: the corner handle or the side of the brick selected alone's frame within
   * HANDLE_REACH_PX of the pointer (a corner first), with the brick's key and rectangle, if any
   * (none below the bricks' level)
   */
  handleAt(
    input: PointerInput,
  ): { key: string; handle: Handle; start: Rect; angle: number } | undefined {
    const key = this.alone;
    const fields = key === undefined ? undefined : this.editor.fieldsOf(key);

    if (
      key === undefined ||
      !fields ||
      fields.locked ||
      // A table's size follows its content (docs/specs/database-diagram.md, item 4)
      isDatabaseBlock(fields.shape) ||
      this.isHidden(key) ||
      input.scale < SQUARES_MIN_SCALE ||
      this.editing !== undefined
    ) {
      return undefined;
    }

    const start = {
      minX: fields.x,
      minY: fields.y,
      maxX: fields.x + fields.width,
      maxY: fields.y + fields.height,
    };
    // A turned brick's handles are found in its own frame: the pointer turned back about its
    // centre, on the screen as on the board
    const angle = fields.angle;
    const local = angle === 0 ? input.board : unturned(input.board.x, input.board.y, fields);
    const found = handleOn(start, {
      ...input,
      board: local,
      screen: {
        x: input.screen.x + (local.x - input.board.x) * input.scale,
        y: input.screen.y + (local.y - input.board.y) * input.scale,
      },
    });
    const handle = found && onFreeAxes(found, this.freeAxes(key, fields));
    return handle ? { key, handle, start, angle } : undefined;
  }

  // The sides of a brick a layout leaves to the hand (docs/specs/container-layout.md, items 4 and
  // 9): not the ones it hugs or fills (docs/specs/frame-sizing.md), a layout frame's length along
  // its direction being its children's and a stretched child's side its frame's; a free text out
  // of any setting keeps its own; read again when the selection or the brick changed
  private freeAxes(key: string, fields: BrickFields): { x: boolean; y: boolean } {
    const at = `${key} ${String(this.version)} ${String(fields.x)} ${String(fields.y)} ${String(
      fields.width,
    )} ${String(fields.height)} ${String(fields.layout ?? 0)} ${String(fields.sizing ?? 0)} ${String(
      fields.handSized,
    )}`;

    if (this.axesAt !== at) {
      this.axesAt = at;
      const parent = this.editor.layoutParentOf?.(key);
      const sizes = shownSizes(fields, parent);
      const set = (fields.sizing ?? 0) !== 0 && parent !== undefined;
      const left = (sizing: number): boolean =>
        sizing === SIZING_FIXED || (sizing === SIZING_HUG && fields.shape !== SHAPE_FRAME && !set);

      this.axes = { x: left(sizes.width), y: left(sizes.height) };
    }

    return this.axes;
  }

  /**
   * turnHandleAt
   *
   * Args:    input: a pointer's place
   * Returns: the selection's rotation handle, if the pointer is on it (within HANDLE_REACH_PX
   * of its disc)
   */
  turnHandleAt(input: PointerInput): TurnHandle | undefined {
    const turn = this.turnHandle(input.scale);
    const reach = (TURN_HANDLE_PX / 2 + HANDLE_REACH_PX) / input.scale;

    return turn && Math.hypot(input.board.x - turn.handle.x, input.board.y - turn.handle.y) <= reach
      ? turn
      : undefined;
  }

  // The hover and the cursor where the pointer is, no gesture under way
  private hover(input: PointerInput): void {
    if (input.scale < SQUARES_MIN_SCALE) {
      this.setHovered(undefined);
      this.setConnecting(undefined, -1);
      this.setCursor('default');
      return;
    }

    // A quick-connect handle under the pointer, before anything else
    const connect = this.connectAt(input);

    if (connect) {
      this.setConnecting(connect.key, connect.side);
      this.setCursor('pointer');
      return;
    }

    const grip = this.gripAt(input);

    if (grip) {
      // An end: moved anywhere; a pill: across its segment
      this.setHovered(undefined);
      this.setCursor(!('vertical' in grip) ? 'move' : grip.vertical ? 'ew-resize' : 'ns-resize');
      return;
    }

    if (this.turnHandleAt(input)) {
      this.setHovered(undefined);
      this.setCursor('grab');
      return;
    }

    const handle = this.handleAt(input);

    if (handle) {
      this.setHovered(undefined);
      this.setCursor(`${turnedHandle(handle.handle, handle.angle)}-resize`);
      return;
    }

    // What a click would take there, outlined (docs/specs/variables-and-prefabs.md, item 3)
    const taken = this.takenFrom(this.seenBy(input), input.ctrl === true, false);
    let hovered = taken !== undefined && !this.selected.has(taken) ? taken : undefined;
    this.measureTo(input.alt === true ? taken : undefined);

    // No brick under the pointer: the brick hovered keeps its halo and its handles while the
    // pointer travels from it to one of them
    if (taken === undefined && this.hovered !== undefined && this.connector && input.alt !== true) {
      const kept = this.editor.fieldsOf(this.hovered);

      if (
        kept &&
        showsHandles(kept, input.scale) &&
        keepsHandles(kept, input.board.x, input.board.y, input.scale)
      ) {
        hovered = this.hovered;
      }
    }

    this.setHovered(hovered);
    this.setConnecting(this.connector ? (hovered ?? this.alone) : undefined, -1);
    this.setCursor('default');
  }

  // The distances Alt shows from the selection to an object (docs/specs/variables-and-prefabs.md,
  // item 6): none when nothing is selected, or the object is part of the selection
  private measureTo(key: string | undefined): void {
    const target =
      key === undefined || this.selected.size === 0 || this.selected.has(key)
        ? undefined
        : this.boxOf([key]);
    const from = target ? this.boxOf([...this.selected]) : undefined;
    const next = from && target ? distancesBetween(from, target) : [];

    if (next.length !== 0 || this.distances.length !== 0) {
      this.distances = next;
      this.changed();
    }
  }

  /**
   * connectAt
   *
   * Args:    input: a pointer's place
   * Returns: the quick-connect handle under it, of the brick showing its handles (hovered, or
   * selected alone), if any: none with a text open, below the bricks' level, on a frame or a brick
   * too small on the screen (docs/specs/quick-connect.md, Key functionality 1)
   */
  connectAt(input: PointerInput): { key: string; side: number } | undefined {
    if (
      !this.connector ||
      !this.connectable ||
      this.editing !== undefined ||
      input.scale < SQUARES_MIN_SCALE
    ) {
      return undefined;
    }

    for (const key of [this.connecting, this.alone]) {
      const fields = key === undefined || isArrowKey(key) ? undefined : this.editor.fieldsOf(key);

      if (key === undefined || !fields || !showsHandles(fields, input.scale)) {
        continue;
      }

      // The brick selected alone, or the one hovered (several selected show none)
      if (key !== this.alone && (key !== this.hovered || this.selected.has(key))) {
        continue;
      }

      const side = connectHandleAt(fields, input.board.x, input.board.y, input.scale);

      if (side >= 0) {
        return { key, side };
      }
    }

    return undefined;
  }

  // Each brick moved by (dx, dy) from where it started, the move stopped at the board's extent
  // The selection moved by (dx, dy) from its press, within the board's extent; snapped, when lines
  // are given, by its common frame at the press (box); the guides of that snap
  private moveFrom(
    starts: Map<string, { x: number; y: number }>,
    dx: number,
    dy: number,
    box?: Rect,
    lines?: SnapLines,
    reach = -1,
    arrows = new Map<string, ArrowStart>(),
  ): Guide[] {
    let minDx = -Infinity;
    let maxDx = Infinity;
    let minDy = -Infinity;
    let maxDy = Infinity;
    const bricks = [...starts].filter(([key]) => this.editor.fieldsOf(key));

    // Each brick stays in its level: the board, or the inside it is in (docs/specs/insides.md)
    for (const [, start] of bricks) {
      const extent = extentAt(start.x, start.y);
      minDx = Math.max(minDx, extent.minX - start.x);
      maxDx = Math.min(maxDx, extent.maxX - start.x);
      minDy = Math.max(minDy, extent.minY - start.y);
      maxDy = Math.min(maxDy, extent.maxY - start.y);
    }

    const snap =
      box && lines && reach >= 0
        ? snapMove(
            { minX: box.minX + dx, minY: box.minY + dy, maxX: box.maxX + dx, maxY: box.maxY + dy },
            lines,
            reach,
            this.grid,
          )
        : undefined;
    const mx = clamp(dx + (snap?.dx ?? 0), minDx, maxDx);
    const my = clamp(dy + (snap?.dy ?? 0), minDy, maxDy);

    const moved = bricks.length > 0 ? { x: mx, y: my } : { x: dx, y: dy };
    const changes: EditChange[] = bricks.map(([key, start]) => ({
      op: 'update',
      id: target(key),
      fields: { x: start.x + mx, y: start.y + my },
    }));

    // The arrows selected: their free ends moved with the selection (an end anchored to a brick
    // follows it, moved or not); when both ends move, the segments set by hand too
    for (const [key, start] of arrows) {
      const fields = movedArrow(
        start,
        moved.x,
        moved.y,
        // A host arrow moved with the selection carries the ends on it
        (key) => starts.has(key) || arrows.has(key),
        this.editor.slideOn
          ? (host, at) => this.editor.slideOn?.(host, at, moved.x, moved.y)
          : undefined,
      );

      if (fields) {
        changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields });
      }
    }

    if (changes.length === 0) {
      return [];
    }

    this.editor.apply(changes);
    this.changed();
    return snap?.guides ?? [];
  }

  // The grip of the arrow selected alone under the pointer: an end's disc, or a middle segment's
  // pill (docs/specs/arrows.md, Key functionality 7)
  private gripAt(
    input: PointerInput,
  ):
    | Omit<Extract<Gesture, { kind: 'arrow-end' }>, 'press' | 'moved'>
    | Omit<Extract<Gesture, { kind: 'arrow-segment' }>, 'press' | 'moved'>
    | Omit<Extract<Gesture, { kind: 'curve-piece' | 'curve-point' }>, 'press' | 'moved'>
    | undefined {
    const key = this.alone;
    const arrow = key !== undefined && isArrowKey(key) ? this.editor.arrowRoute?.(key) : undefined;

    if (
      key === undefined ||
      !arrow ||
      arrow.count < 2 ||
      arrow.fields.locked ||
      this.isHidden(key)
    ) {
      return undefined;
    }

    const { route, count, insets, fields } = arrow;
    const reach = GRIP_REACH_PX / input.scale;
    const near = (x: number, y: number): boolean =>
      Math.hypot(input.board.x - x, input.board.y - y) <= reach;

    if (near(route[(count - 1) * 2] ?? 0, route[(count - 1) * 2 + 1] ?? 0)) {
      return { kind: 'arrow-end', key, which: 'end', start: fields };
    }

    if (near(route[0] ?? 0, route[1] ?? 0)) {
      return { kind: 'arrow-end', key, which: 'start', start: fields };
    }

    const box = labelBox(this.editor.labelOf?.(key));

    if (fields.route === ROUTE_CURVED) {
      return this.curveGripAt(input, key, arrow.route, count, fields, box);
    }

    const grip: SegmentGrip = { x: 0, y: 0, length: 0, vertical: false };

    for (let segment = 0; segment < count - 1 && fields.route !== ROUTE_STRAIGHT; segment += 1) {
      if (
        segmentGrip(grip, route, count, segment) &&
        grip.length * input.scale >= PILL_MIN_SEGMENT_PX &&
        (!box || gripClearOf(grip, route, segment, box, PILL_LABEL_CLEAR_PX / input.scale)) &&
        near(grip.x, grip.y)
      ) {
        return {
          kind: 'arrow-segment',
          key,
          segment,
          vertical: grip.vertical,
          from: grip.vertical ? grip.x : grip.y,
          start: fields,
          route: route.slice(0, count * 2),
          count,
          insets,
        };
      }
    }

    return undefined;
  }

  // The grip of a curve selected alone under the pointer: a point's disc, or a piece's pill (at its
  // middle, the piece long enough on the screen and clear of the label, as the overlay draws it;
  // none once the curve has MAX_BENDS points)
  private curveGripAt(
    input: PointerInput,
    key: string,
    route: Float64Array,
    count: number,
    fields: PageArrow,
    box: Rect | undefined,
  ):
    Omit<Extract<Gesture, { kind: 'curve-piece' | 'curve-point' }>, 'press' | 'moved'> | undefined {
    const reach = GRIP_REACH_PX / input.scale;
    const pieces = (count - 1) / 3;
    const near = (x: number, y: number): boolean =>
      Math.hypot(input.board.x - x, input.board.y - y) <= reach;

    for (let piece = 1; piece < pieces; piece += 1) {
      if (near(route[piece * 6] ?? 0, route[piece * 6 + 1] ?? 0)) {
        return { kind: 'curve-point', key, point: piece - 1, start: fields };
      }
    }

    if (fields.bends.length >= MAX_BENDS * 2) {
      return undefined;
    }

    const middle = { x: 0, y: 0 };
    const clear = PILL_LABEL_CLEAR_PX / input.scale;

    for (let piece = 0; piece < pieces; piece += 1) {
      const chord = Math.hypot(
        (route[piece * 6 + 6] ?? 0) - (route[piece * 6] ?? 0),
        (route[piece * 6 + 7] ?? 0) - (route[piece * 6 + 1] ?? 0),
      );
      curveMiddle(route, 0, piece, middle);
      const covered =
        box !== undefined &&
        middle.x >= box.minX - clear &&
        middle.x <= box.maxX + clear &&
        middle.y >= box.minY - clear &&
        middle.y <= box.maxY + clear;

      if (chord * input.scale >= PILL_MIN_SEGMENT_PX && !covered && near(middle.x, middle.y)) {
        return { kind: 'curve-piece', key, point: piece, start: fields };
      }
    }

    return undefined;
  }

  // A curve's point, the `point`th of its bends, removed when it lies within `reach` of the
  // straight line between its neighbours: the points beside it, or the curve's ends as drawn
  private dropPoint(key: string, point: number, reach: number): void {
    const drawn = this.editor.arrowRoute?.(key);

    if (drawn?.fields.route !== ROUTE_CURVED || drawn.count < 4) {
      return;
    }

    const { route, count } = drawn;
    const bends = [...drawn.fields.bends];
    const last = bends.length / 2 - 1;
    const x = (k: number): number =>
      k < 0 ? (route[0] ?? 0) : k > last ? (route[count * 2 - 2] ?? 0) : (bends[k * 2] ?? 0);
    const y = (k: number): number =>
      k < 0 ? (route[1] ?? 0) : k > last ? (route[count * 2 - 1] ?? 0) : (bends[k * 2 + 1] ?? 0);

    if (
      point <= last &&
      pointNearChord(
        x(point - 1),
        y(point - 1),
        x(point),
        y(point),
        x(point + 1),
        y(point + 1),
        reach,
      )
    ) {
      bends.splice(point * 2, 2);
      this.applyArrow(key, { bends });
    }
  }

  // An arrow given the shape of a route (its bends), tidied when dropped; nothing when it would
  // have more than MAX_BENDS bends (the pill stops)
  private applyShape(
    key: string,
    start: PageArrow,
    route: Float64Array,
    count: number,
    drop: boolean,
    insets: [number, number],
  ): void {
    const startSide = start.start.brick === null ? FREE_SIDE : start.start.side;
    const endSide = start.end.brick === null ? FREE_SIDE : start.end.side;
    const n = drop ? tidyRoute(route, count, startSide, endSide) : count;
    const bends = routeBends(draggedBends, route, n, startSide, endSide, insets[0], insets[1]);

    if (bends >= 0) {
      this.applyArrow(key, { bends: Array.from(draggedBends.subarray(0, bends * 2)) });
    }
  }

  // The arrows selected, and those inside a frame selected, as they are now
  private arrowStarts(contents: readonly string[] = []): Map<string, ArrowStart> {
    const arrows = new Map<string, ArrowStart>();

    for (const key of [...this.selected, ...contents]) {
      const arrow = isArrowKey(key) ? this.editor.arrowRoute?.(key) : undefined;

      if (arrow && !this.isLocked(key)) {
        arrows.set(key, { fields: arrow.fields });
      }
    }

    return arrows;
  }

  // Where a move starts from: the bricks selected and those inside a frame selected, as they are
  // now, and the arrows selected or inside
  private moveStarts(): {
    starts: Map<string, { x: number; y: number }>;
    arrows: Map<string, ArrowStart>;
  } {
    const contents = this.contentsOf(this.selected);
    const starts = new Map<string, { x: number; y: number }>();

    for (const key of [...this.selected, ...contents.bricks]) {
      const fields = this.editor.fieldsOf(key);

      if (fields && !this.isLocked(key)) {
        starts.set(key, { x: fields.x, y: fields.y });
      }
    }

    return { starts, arrows: this.arrowStarts(contents.arrows) };
  }

  // How a frame is met at this zoom: near its border, or on its title as wide as it is drawn
  private reachOf(input: PointerInput): FrameReach {
    return { band: FRAME_REACH_PX / input.scale, measure: this.measure(), scale: input.scale };
  }

  // Whether a press is on what is being written: the brick, or the arrow's label (or its line)
  private onEdited(input: PointerInput): boolean {
    const editing = this.editing;

    if (editing === undefined) {
      return false;
    }

    if (!isArrowKey(editing)) {
      return (
        brickAt(this.source, input.board.x, input.board.y, this.reachOf(input))?.key === editing
      );
    }

    return (
      this.onLabel(editing, input) ||
      this.editor.arrowAt?.(input.board.x, input.board.y, ARROW_REACH_PX / input.scale) === editing
    );
  }

  // Whether a press is on an arrow's label, its gap around it included
  private onLabel(key: string, input: PointerInput): boolean {
    const label = isArrowKey(key) ? this.editor.labelOf?.(key) : undefined;

    return (
      label !== undefined &&
      Math.abs(input.board.x - label.x) <= label.layout.width / 2 + LABEL_GAP &&
      Math.abs(input.board.y - label.y) <= label.layout.height / 2 + LABEL_GAP
    );
  }

  // The arrow given these fields, drawn as it will be at the next frame
  private applyArrow(key: string, fields: Partial<PageArrow>): void {
    this.editor.apply([{ op: 'update', kind: 'arrow', id: arrowTarget(key), fields }]);
    this.changed();
  }

  // The brick resized by a handle moved by (dx, dy) from the press: its opposite side or corner
  // in place, each side within the brick's limits; Shift on a corner keeps its ratio, and then
  // snaps to nothing; otherwise the sides moved snap to the lines given; the guides of that snap
  private resizeFrom(
    key: string,
    handle: Handle,
    start: Rect,
    dx: number,
    dy: number,
    keepRatio: boolean,
    lines?: SnapLines,
    reach = -1,
    angle = 0,
  ): Guide[] {
    const fields = this.editor.fieldsOf(key);

    if (!fields) {
      this.gesture = { kind: 'none' };
      return [];
    }

    const free = fields.shape === SHAPE_TEXT;
    // A picture keeps its proportions on a corner, and Shift frees them (docs/specs/images.md)
    const ratio = fields.shape === SHAPE_IMAGE ? !keepRatio : keepRatio && !free;
    const least = handLeast(fields.shape, start);
    let next = resized(start, handle, dx, dy, ratio, least);

    // An icon stays square (docs/specs/icon-library.md): the side moved the most leads
    if (fields.shape === SHAPE_ICON) {
      next = squared(start, handle, next, least);
    }

    const corner = handle.length === 2;
    let guides: Guide[] = [];

    if (lines && reach >= 0 && !(ratio && corner) && fields.shape !== SHAPE_ICON && angle === 0) {
      const snapped = snapResize(
        {
          minX: next.x,
          minY: next.y,
          maxX: next.x + next.width,
          maxY: next.y + next.height,
        },
        handle,
        lines,
        reach,
        this.grid,
        least,
      );
      const r = snapped.rect;
      next = { x: r.minX, y: r.minY, width: r.maxX - r.minX, height: r.maxY - r.minY };
      guides = snapped.guides;
    }

    // A free text takes the width alone, its height following its lines wrapped in it
    // (docs/specs/free-text.md); its top stays where it was
    const measure = this.measure();

    if (free && measure) {
      next = {
        x: next.x,
        y: start.minY,
        width: next.width,
        height: textHeight(
          fields.text,
          textSizeCode(fields.textSize, fields.textPx),
          next.width,
          measure,
          SHAPE_TEXT,
          fields.rich === true,
          0,
          fields.font ?? 0,
          fields.lineHeight ?? 0,
          parseStyle(fields.styleMore),
        ),
      };
    }

    // A small table's height follows its rows in the same way (docs/specs/one-simple-app.md, item 21)
    if (fields.shape === SHAPE_GRID) {
      next = {
        ...next,
        y: start.minY,
        ...refitted(fields, { ...fields, width: next.width }, measure),
      };
    }

    // A turned brick: the new box placed so that what the handle held stays where it was
    if (angle !== 0) {
      const placed = resizedTurned(
        {
          x: start.minX,
          y: start.minY,
          width: start.maxX - start.minX,
          height: start.maxY - start.minY,
          angle,
        },
        next,
      );
      next = { x: placed.x, y: placed.y, width: placed.width, height: placed.height };
    }

    this.cursor = `${turnedHandle(handle, angle)}-resize`;
    // Sized by hand from now on: its box no longer fits its text (docs/specs/note.md)
    this.editor.apply([{ op: 'update', id: target(key), fields: { ...next, handSized: true } }]);
    this.changed();
    return guides;
  }

  /**
   * group
   *
   * Returns: the group the selection is, at the scope (all its members, and only them), if it is
   * one (docs/specs/groups.md): Ctrl+Shift+G undoes it, its frame has handles
   */
  get group(): number | undefined {
    if (this.soleAt !== this.version) {
      this.soleAt = this.version;
      const editor = this.editor;
      this.sole =
        editor.groupsOf && this.selected.size > 0
          ? soleGroup(
              [...this.selected].map((key) => editor.groupsOf?.(key) ?? []),
              this.scope,
            )
          : undefined;
    }

    return this.sole;
  }

  /**
   * groupFrame
   *
   * Returns: the common frame of the group selected's bricks, as they are now, if the selection
   *          is a group holding some
   */
  groupFrame(): Rect | undefined {
    return this.group === undefined ? undefined : this.boxOf([...this.selected]);
  }

  /**
   * groupHandleAt
   *
   * Args:    input: a pointer's place
   * Returns: the handle of the group selected's frame within reach of the pointer, and the frame
   */
  groupHandleAt(input: PointerInput): { handle: Handle; start: Rect } | undefined {
    if (input.scale < SQUARES_MIN_SCALE || this.editing !== undefined || this.fixed) {
      return undefined;
    }

    const frame = this.groupFrame();
    const handle = frame ? handleOn(frame, input) : undefined;
    return frame && handle ? { handle, start: frame } : undefined;
  }

  // Into a frame: the clicks at the level below it, `keys` selected there
  private enter(frame: string, keys: string[]): void {
    this.close();
    this.scope = [];
    this.inside = frame;
    this.selected.clear();
    this.add(keys);
    this.changed();
  }

  // Out of the level of the selection: the frame holding its first object selected, the clicks
  // at that frame's level; false when it lies on the page
  private goOut(): boolean {
    const first = [...this.selected].find((key) => !isArrowKey(key));
    const frame = first === undefined ? undefined : this.editor.frameOf?.(first);

    if (frame === undefined) {
      return false;
    }

    this.close();
    this.scope = [];
    this.inside = this.editor.frameOf?.(frame);
    this.selected.clear();
    this.add([frame]);
    this.changed();
    return true;
  }

  // A frame's children as the layers list them: the front first
  private childrenInOrder(frame: string): string[] {
    const children = this.editor.childrenOf?.(frame) ?? [];
    const order = (key: string): number => this.editor.fieldsOf(key)?.order ?? 0;
    return [...children].sort((a, b) => order(b) - order(a));
  }

  // The object selected alone replaced by the next (step 1) or the previous (-1) one of its frame,
  // round; false for none, or for an object on the page
  private toSibling(step: 1 | -1): boolean {
    const alone = this.alone;
    const frame =
      alone === undefined || isArrowKey(alone) ? undefined : this.editor.frameOf?.(alone);

    if (alone === undefined || frame === undefined) {
      return false;
    }

    const siblings = this.childrenInOrder(frame);
    const at = siblings.indexOf(alone);

    if (at < 0 || siblings.length < 2) {
      return at >= 0;
    }

    const next = siblings[(at + step + siblings.length) % siblings.length];

    if (next === undefined) {
      return false;
    }

    this.close();
    this.inside = frame;
    this.selected.clear();
    this.selected.add(next);
    this.changed();
    return true;
  }

  /**
   * layersAt
   *
   * Args:    input: where the board's menu was opened
   * Returns: what lies under the pointer, the front first (docs/specs/variables-and-prefabs.md,
   *          item 4): the arrow there, then every brick whose box holds the point, at most
   *          MAX_LAYERS_AT; nothing below the bricks' level
   */
  layersAt(input: PointerInput): string[] {
    if (input.scale < SQUARES_MIN_SCALE) {
      return [];
    }

    const { x, y } = input.board;
    const arrow = this.editor.arrowAt?.(x, y, ARROW_REACH_PX / input.scale);
    const met = bricksMeeting(this.source, { minX: x, minY: y, maxX: x, maxY: y })
      .filter((hit) => !this.isHidden(hit.key))
      .sort((a, b) => b.rank - a.rank)
      .map((hit) => hit.key);
    const keys = [...new Set([...(arrow === undefined ? [] : [arrow]), ...met])];
    return keys.slice(0, MAX_LAYERS_AT);
  }

  /**
   * layerOf
   *
   * Args:    key: an object `layersAt` gave
   * Returns: how the menu names it: its kind (a brick's shape, or 'arrow') and its label (its
   *          name in the layers, else its text's first line, else '' for the kind's name)
   */
  layerOf(key: string): { kind: number | 'arrow'; label: string } {
    if (isArrowKey(key)) {
      return { kind: 'arrow', label: this.editor.arrowOf?.(key)?.text.split('\n')[0] ?? '' };
    }

    const fields = this.editor.fieldsOf(key);
    const name = fields?.name ?? '';
    const label = name !== '' ? name : firstLine(fields?.text ?? '');
    return { kind: fields?.shape ?? 0, label: label.slice(0, LAYER_LABEL_MAX) };
  }

  /**
   * selectLayer
   *
   * Args:    key: an object `layersAt` gave
   * Purpose: it becomes the selection, alone, the clicks at its level
   */
  selectLayer(key: string): void {
    this.selectOnly([key]);
    this.inside = isArrowKey(key) ? undefined : this.editor.frameOf?.(key);
  }

  // The keys a press on a member takes: its group's members at the scope (the scope left when
  // the member lies outside it), or the member alone
  private unitKeys(key: string): string[] {
    const groups = this.editor.groupsOf?.(key) ?? [];

    if (!within(groups, this.scope)) {
      this.scope = [];
    }

    const unit = unitOf(groups, this.scope);
    const members = unit === undefined ? undefined : this.editor.inGroup?.(unit);
    return members && members.length > 0 ? members : [key];
  }

  // Where a group's resize starts from: its bricks' rectangles and its arrows, as they are now
  private resizeStarts(): { bricks: Map<string, Rect>; arrows: Map<string, ArrowStart> } {
    const bricks = new Map<string, Rect>();
    const arrows = new Map<string, ArrowStart>();

    for (const key of this.selected) {
      if (isArrowKey(key)) {
        const arrow = this.editor.arrowOf?.(key);

        if (arrow) {
          arrows.set(key, { fields: arrow });
        }

        continue;
      }

      const fields = this.editor.fieldsOf(key);

      if (fields) {
        bricks.set(key, {
          minX: fields.x,
          minY: fields.y,
          maxX: fields.x + fields.width,
          maxY: fields.y + fields.height,
        });
      }
    }

    return { bricks, arrows };
  }

  // The group's members scaled from their places at the press so that its frame becomes `next`:
  // each brick's sides kept in proportion, the arrows' free ends and points too (an end anchored
  // follows its brick); the texts' sizes kept
  private scaleGroup(
    gesture: Extract<Gesture, { kind: 'group-resize' }>,
    next: { x: number; y: number; width: number; height: number },
  ): void {
    const from = gesture.start;
    const sx = next.width / Math.max(from.maxX - from.minX, 1e-9);
    const sy = next.height / Math.max(from.maxY - from.minY, 1e-9);
    const x = (at: number): number => next.x + (at - from.minX) * sx;
    const y = (at: number): number => next.y + (at - from.minY) * sy;
    const changes: EditChange[] = [];

    for (const [key, r] of gesture.bricks) {
      const member = this.editor.fieldsOf(key);
      // An icon stays square (docs/specs/icon-library.md): its side by the factors' mean, about
      // its centre scaled
      const icon = member?.shape === SHAPE_ICON;
      const side = icon
        ? Math.min(MAX_BRICK_SIDE, Math.max(MIN_SIDE, (r.maxX - r.minX) * Math.sqrt(sx * sy)))
        : 0;
      const width = icon ? side : Math.max(1, (r.maxX - r.minX) * sx);
      const height = icon ? side : Math.max(1, (r.maxY - r.minY) * sy);
      // A turned member: its centre scaled, its own sides by the same factors
      const turned = icon || (member?.angle ?? 0) !== 0;
      changes.push({
        op: 'update',
        id: target(key),
        fields: {
          x: turned ? x((r.minX + r.maxX) / 2) - width / 2 : x(r.minX),
          y: turned ? y((r.minY + r.maxY) / 2) - height / 2 : y(r.minY),
          width,
          height,
          handSized: true,
          ...(member?.shape === SHAPE_GRID
            ? refitted(member, { ...member, width }, this.measure())
            : {}),
        },
      });
    }

    for (const [key, { fields }] of gesture.arrows) {
      const end = (e: PageArrow['start']): PageArrow['start'] =>
        e.brick === null ? { ...e, x: x(e.x), y: y(e.y) } : e;

      changes.push({
        op: 'update',
        kind: 'arrow',
        id: arrowTarget(key),
        fields: {
          start: end(fields.start),
          end: end(fields.end),
          bends: fields.bends.map((at, k) => (k % 2 === 0 ? x(at) : y(at))),
        },
      });
    }

    this.editor.apply(changes);
    this.changed();
  }

  // The common frame of these bricks, as they are now: the boxes that hold them turned
  private boxOf(keys: string[]): Rect | undefined {
    let box: Rect | undefined;

    for (const key of keys) {
      const f = this.editor.fieldsOf(key);

      if (f) {
        const r = turnedBox(f);
        box = {
          minX: Math.min(box?.minX ?? Infinity, r.minX),
          minY: Math.min(box?.minY ?? Infinity, r.minY),
          maxX: Math.max(box?.maxX ?? -Infinity, r.maxX),
          maxY: Math.max(box?.maxY ?? -Infinity, r.maxY),
        };
      }
    }

    return box;
  }

  // Where a rotation starts from: the bricks selected and the arrows, as they are now
  private turnStarts(): {
    bricks: Map<string, Box & { frame: boolean }>;
    arrows: Map<string, ArrowStart>;
  } {
    const bricks = new Map<string, Box & { frame: boolean }>();
    const arrows = new Map<string, ArrowStart>();

    for (const key of this.selected) {
      if (isArrowKey(key)) {
        const arrow = this.editor.arrowOf?.(key);

        if (arrow) {
          arrows.set(key, { fields: arrow });
        }

        continue;
      }

      const f = this.editor.fieldsOf(key);

      if (f) {
        bricks.set(key, {
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          angle: f.angle,
          frame: f.shape === SHAPE_FRAME,
        });
      }
    }

    return { bricks, arrows };
  }

  // The selection turned by `turn` about the gesture's centre, from where it was at the press:
  // each brick's centre turned about it and its angle turned as much (a frame's centre only,
  // square to the board); the arrows' free ends and points turned (an end anchored follows its
  // brick)
  private turnFrom(gesture: Extract<Gesture, { kind: 'rotate' }>, turn: number): void {
    const { centre } = gesture;
    const changes: EditChange[] = [];

    for (const [key, start] of gesture.bricks) {
      const next = turnedAbout(start, centre, turn);
      changes.push({
        op: 'update',
        id: target(key),
        fields: { x: next.x, y: next.y, angle: start.frame ? start.angle : next.angle },
      });
    }

    for (const [key, { fields }] of gesture.arrows) {
      const end = (e: PageArrow['start']): PageArrow['start'] => {
        if (e.brick !== null) {
          return e;
        }

        const p = turnPoint(e.x, e.y, centre.x, centre.y, turn);
        return { ...e, x: p.x, y: p.y };
      };
      const bends: number[] = [];

      for (let k = 0; k + 1 < fields.bends.length; k += 2) {
        const p = turnPoint(
          fields.bends[k] ?? 0,
          fields.bends[k + 1] ?? 0,
          centre.x,
          centre.y,
          turn,
        );
        bends.push(p.x, p.y);
      }

      changes.push({
        op: 'update',
        kind: 'arrow',
        id: arrowTarget(key),
        fields: { start: end(fields.start), end: end(fields.end), bends },
      });
    }

    this.editor.apply(changes);
    this.changed();
  }

  // The lines of the bricks on the screen, those of the gesture left out, and the page's guides
  private neighbours(view: Rect | undefined, moved: { has: (key: string) => boolean }): SnapLines {
    return withGuides(this.brickLines(view, moved), this.rulerGuides);
  }

  // The lines of the bricks on the screen, those of the gesture left out; none without the
  // screen's rectangle, or with more than MAX_SNAP_NEIGHBOURS there
  private brickLines(view: Rect | undefined, moved: { has: (key: string) => boolean }): SnapLines {
    if (!view) {
      return NO_LINES;
    }

    const met = bricksMeeting(this.source, view, MAX_SNAP_NEIGHBOURS + MAX_SELECTED);

    if (met.length > MAX_SNAP_NEIGHBOURS + MAX_SELECTED) {
      return NO_LINES;
    }

    // One a frame hides whole has no line to show
    const rects = met
      .filter((brick) => !moved.has(brick.key) && seenRect(brick.clips, brick) !== undefined)
      .map((brick) => ({
        minX: brick.x,
        minY: brick.y,
        maxX: brick.x + brick.width,
        maxY: brick.y + brick.height,
      }));

    return rects.length > MAX_SNAP_NEIGHBOURS ? NO_LINES : snapLines(rects);
  }

  private add(keys: string[]): void {
    for (const key of keys) {
      if (this.selected.size >= MAX_SELECTED) {
        return;
      }

      this.selected.add(key);
    }
  }

  private setHovered(key: string | undefined): void {
    if (this.hovered !== key) {
      this.hovered = key;
      this.hoverGroup = key === undefined ? [] : this.hoverMembers(key);
      this.changed();
    }
  }

  // The members of the group a member hovered stands for at the scope, none for a member alone
  private hoverMembers(key: string): readonly string[] {
    const groups = this.editor.groupsOf?.(key) ?? [];
    const unit = unitOf(groups, within(groups, this.scope) ? this.scope : []);
    return unit === undefined ? [] : (this.editor.inGroup?.(unit) ?? []);
  }

  private setConnecting(key: string | undefined, side: number): void {
    if (this.connecting !== key || this.connectSide !== side) {
      this.connecting = key;
      this.connectSide = side;
      this.changed();
    }
  }

  private setCursor(cursor: string): void {
    this.cursor = cursor;
  }

  private changed(): void {
    this.version += 1;
    this.onChange();
  }
}

/**
 * handleOn
 *
 * Args:    frame: a rectangle of the board (a brick's, a group's); input: a pointer's place
 * Returns: the corner handle or the side of the frame drawn around it within HANDLE_REACH_PX of
 *          the pointer (a corner first), if any
 */
function handleOn(frame: Rect, input: PointerInput): Handle | undefined {
  // The frame's edges on the screen, from the pointer
  const toScreenX = (x: number): number => input.screen.x + (x - input.board.x) * input.scale;
  const toScreenY = (y: number): number => input.screen.y + (y - input.board.y) * input.scale;
  const left = toScreenX(frame.minX) - FRAME_OFFSET_PX;
  const right = toScreenX(frame.maxX) + FRAME_OFFSET_PX;
  const top = toScreenY(frame.minY) - FRAME_OFFSET_PX;
  const bottom = toScreenY(frame.maxY) + FRAME_OFFSET_PX;

  const x = input.screen.x;
  const y = input.screen.y;
  const nearX = (at: number): boolean => Math.abs(x - at) <= HANDLE_REACH_PX;
  const nearY = (at: number): boolean => Math.abs(y - at) <= HANDLE_REACH_PX;
  const alongX = x > left && x < right;
  const alongY = y > top && y < bottom;
  // A corner where both of its sides are in reach (selection-frame.md, Key functionality 3);
  // otherwise a side anywhere between its corners
  const vertical = nearY(top) ? 'n' : nearY(bottom) ? 's' : '';
  const horizontal = nearX(left) ? 'w' : nearX(right) ? 'e' : '';

  return vertical && horizontal
    ? (`${vertical}${horizontal}` as Handle)
    : vertical && alongX
      ? vertical
      : horizontal && alongY
        ? horizontal
        : undefined;
}

/**
 * squared
 *
 * Args:
 *   - start:  the icon's rectangle at the press
 *   - handle: the handle dragged
 *   - next:   its box as resized() gives it
 *   - least:  its smallest side (handLeast)
 *
 * Returns: the box made square (docs/specs/icon-library.md): its side the one the handle moved,
 * the one moved the most on a corner, within `least` and MAX_BRICK_SIDE; the side or corner
 * opposite the handle in place, a side's middle on its axis
 */
export function squared(
  start: Rect,
  handle: Handle,
  next: Pick<BrickFields, 'x' | 'y' | 'width' | 'height'>,
  least = MIN_HAND_SIDE,
): Pick<BrickFields, 'x' | 'y' | 'width' | 'height'> {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const horizontal = west || east;
  const vertical = north || south;
  const width0 = start.maxX - start.minX;
  const height0 = start.maxY - start.minY;
  const side = Math.max(
    least,
    Math.min(
      MAX_BRICK_SIDE,
      horizontal && vertical
        ? Math.abs(next.width - width0) >= Math.abs(next.height - height0)
          ? next.width
          : next.height
        : horizontal
          ? next.width
          : next.height,
    ),
  );
  // The side or corner opposite the handle stays; a side's middle stays on its axis
  const x = west ? start.maxX - side : east ? start.minX : (start.minX + start.maxX) / 2 - side / 2;
  const y = north
    ? start.maxY - side
    : south
      ? start.minY
      : (start.minY + start.maxY) / 2 - side / 2;

  return { x, y, width: side, height: side };
}

// What has no angle: a table of a database page, its enums, and a small table
const neverTurned = (shape: number): boolean => shape === SHAPE_GRID || isDatabaseBlock(shape);

/**
 * handLeast
 *
 * Args:    shape: a brick's; start: its rectangle at the press
 * Returns: the smallest side a handle gives it (docs/specs/layouts-without-limits.md): a free
 *          text's own, or MIN_HAND_SIDE, so it can be caught again; one that is smaller already
 *          keeps its side rather than jump
 */
function handLeast(shape: number, start: Rect): number {
  return shape === SHAPE_TEXT
    ? MIN_TEXT_SIDE
    : Math.max(MIN_SIDE, Math.min(MIN_HAND_SIDE, start.maxX - start.minX, start.maxY - start.minY));
}

/**
 * resized
 *
 * Args:
 *   - start:     the brick's rectangle at the press
 *   - handle:    the handle dragged
 *   - dx, dy:    the pointer's move since the press, in board units
 *   - keepRatio: whether the width to height ratio is kept (a corner only)
 *   - least:     the smallest side (handLeast; MIN_HAND_SIDE when left out)
 *
 * Returns: the brick's corner and size: the sides the handle moves follow the pointer, the
 * opposite ones stay, each side within `least` and MAX_BRICK_SIDE (and the corner within
 * the board's extent), never flipped
 */
export function resized(
  start: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  keepRatio: boolean,
  least = MIN_HAND_SIDE,
): Pick<BrickFields, 'x' | 'y' | 'width' | 'height'> {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const width0 = start.maxX - start.minX;
  const height0 = start.maxY - start.minY;
  // The most each side may be: a west or north side stops at its level's extent
  const extent = extentAt(start.minX, start.minY);
  const maxWidth = Math.min(MAX_BRICK_SIDE, west ? start.maxX - extent.minX : MAX_BRICK_SIDE);
  const maxHeight = Math.min(MAX_BRICK_SIDE, north ? start.maxY - extent.minY : MAX_BRICK_SIDE);
  let width = west ? width0 - dx : east ? width0 + dx : width0;
  let height = north ? height0 - dy : south ? height0 + dy : height0;

  if (keepRatio && (west || east) && (north || south)) {
    // The side moved the most leads; the other follows; both within their limits
    const wanted = Math.max(width / width0, height / height0);
    const smallest = Math.max(least / width0, least / height0);
    const most = Math.min(maxWidth / width0, maxHeight / height0);
    const factor = clamp(wanted, smallest, most);
    width = width0 * factor;
    height = height0 * factor;
  } else {
    width = clamp(width, least, maxWidth);
    height = clamp(height, least, maxHeight);
  }

  return {
    x: west ? start.maxX - width : start.minX,
    y: north ? start.maxY - height : start.minY,
    width,
    height,
  };
}

/**
 * target
 *
 * Args:    key: a brick's key in the live layer
 * Returns: how a change names it: its id for a saved brick (`#id`), its reference otherwise
 */
export function target(key: string): number | string {
  return key.startsWith('#') ? Number(key.slice(1)) : key;
}

/**
 * onFreeAxes
 *
 * Args:    handle: a handle pressed; free: the axes the brick may be resized along
 * Returns: the handle that changes those axes alone (a corner becomes its side), none when it
 *          would change none of them
 */
export function onFreeAxes(handle: Handle, free: { x: boolean; y: boolean }): Handle | undefined {
  if (free.x && free.y) {
    return handle;
  }

  const horizontal = handle.includes('e') ? 'e' : handle.includes('w') ? 'w' : undefined;
  const vertical = handle.includes('n') ? 'n' : handle.includes('s') ? 's' : undefined;
  return free.x ? horizontal : free.y ? vertical : undefined;
}

/**
 * turnedHandle
 *
 * Args:    handle: a handle in a brick's own frame; angle: the brick's, in turns
 * Returns: the handle whose direction on the screen is nearest the turned one's, for its cursor
 */
export function turnedHandle(handle: Handle, angle: number): Handle {
  const steps = Math.round(angle * HANDLES.length);
  const at = HANDLES.indexOf(handle) + steps;

  return HANDLES[((at % HANDLES.length) + HANDLES.length) % HANDLES.length] ?? handle;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

// The rectangle two corners span
const rectOf = (a: Point, b: Point): Rect => ({
  minX: Math.min(a.x, b.x),
  minY: Math.min(a.y, b.y),
  maxX: Math.max(a.x, b.x),
  maxY: Math.max(a.y, b.y),
});
