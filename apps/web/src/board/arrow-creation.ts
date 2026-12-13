// An arrow or a line drawn with the Flèche coudée (A) or Ligne (L) tool (docs/specs/arrows.md, Key
// functionality 2 to 5): over a brick, the tool shows its anchors and the one under the pointer; a
// press starts from it (or from a free point on the empty board); while dragging, the arrow is the
// arrows' store's draft, routed and drawn by the same mesh as every arrow, its end anchored to the
// brick within END_REACH_PX of the pointer or free; released, it is created. A release within the
// drag threshold makes nothing.
//
// Free anchors (docs/specs/free-anchors.md): away from every brick, an end within reach of another
// arrow's line sits on it (Alt keeps it free), the host and the point shown; a line drawn from a
// brick out onto the empty board has its free end carried by its start.
import {
  ARROW_TEXT_SIZE,
  ARROW_THIN,
  HEAD_ARROW,
  HEAD_NONE,
  LABEL_MIDDLE,
  ROUTE_ELBOW,
} from '@applied/contracts/arrow';
import { COLOR_INK, SHAPE_FRAME, NO_ROLE } from '@applied/contracts/brick';
import { anchorEnd, nearestAnchor, routeEnd, type Anchor } from './arrow-route.js';
import {
  DRAFT_KEY,
  MAX_HOST_DEPTH,
  type ArrowStore,
  type BrickBox,
  type PageArrow,
} from './arrows.js';
import type { Point } from './camera.js';
import { DRAG_THRESHOLD_PX, type PointerInput } from './selection.js';
import { unturned } from './rotation.js';

/** How near a side's middle an anchor snaps to it, in CSS pixels. */
export const ANCHOR_SNAP_PX = 8;

/** How near a brick the end being drawn is anchored to it, in CSS pixels. */
export const END_REACH_PX = 24;

/** How near an arrow's line a press of the tool starts on it, in CSS pixels. */
const HOST_PRESS_PX = 12;

/**
 * ToolBrick
 *
 * Usage:  a brick the tool meets: its key and rectangle (with its shape).
 */
export interface ToolBrick {
  key: string;
  box: BrickBox;
}

/**
 * BricksNear
 *
 * Usage:  the brick under a board point, or the nearest within `reach` board units of it (one
 * under it first), leaving out `except`; undefined when none is.
 */
export type BricksNear = (
  x: number,
  y: number,
  reach: number,
  except: string | undefined,
) => ToolBrick | undefined;

/**
 * ToolTarget
 *
 * Usage:  what the overlay shows for the tool: the brick met, its anchor under the pointer, and
 * whether it is the end's brick of an arrow being drawn (its halo shown).
 */
export interface ToolTarget {
  brick: ToolBrick;
  anchor: Anchor;
  ending: boolean;
}

/**
 * ArrowCreation
 *
 * Usage:  set `endHead` for the tool (an arrow, a line) and `route` (the one last chosen in the
 *         inspector, docs/specs/arrow-heads-and-curves.md); press(), move(), release() the left
 *         button; move() alone shows the anchors of the brick under the pointer. `target` and
 *         `start` are what the overlay draws; `onChange` is called when they or the draft change.
 */
export class ArrowCreation {
  /** The brick met and the anchor under the pointer, if any. */
  target: ToolTarget | undefined;
  /** The arrow an end sits on, and the point, while one is drawn or dragged onto it. */
  host: { key: string; x: number; y: number } | undefined;
  /** The end's head of what the tool draws: an arrow's, or none for a line. */
  endHead = HEAD_ARROW;
  /** The route it draws: the one last chosen in the inspector on this page. */
  route = ROUTE_ELBOW;
  /** The start's head, the dash and the colour it draws: the Arrow tool's settings
   * (docs/specs/whiteboard-shell.md, §4), none, solid and Ink for the other tools. */
  startHead = HEAD_NONE;
  dashed = false;
  color = COLOR_INK;
  /** Called when the target or the arrow drawn changed, for a frame to be drawn. */
  onChange: () => void = () => undefined;
  /** On a Database page, the anchor on a table's row for an end at a board point (undefined:
   * the brick's own anchors), so a relation's end lands on a column (relation-links.ts). */
  rowAnchor: ((met: ToolBrick, x: number, y: number) => Anchor | undefined) | undefined;

  // A quick connect's drag (pressFrom) ends on a brick, never on a frame: dropped in a frame, it
  // makes its copy there (docs/specs/quick-connect.md)
  private gesture:
    | {
        start: PageArrow['start'];
        brick: string | undefined;
        screen: Point;
        dragged: boolean;
        quick?: boolean;
      }
    | undefined;

  constructor(
    private readonly store: ArrowStore,
    private readonly near: BricksNear,
  ) {}

  /** Whether a press is under way. */
  get busy(): boolean {
    return this.gesture !== undefined;
  }

  /** Whether the tool draws lines (no head). */
  get lines(): boolean {
    return this.endHead === HEAD_NONE;
  }

  press(input: PointerInput): void {
    const met = this.near(input.board.x, input.board.y, 0, undefined);
    this.gesture = {
      start: met ? this.endAt(met, input) : this.hostedOrFree(input, HOST_PRESS_PX, DRAFT_KEY),
      brick: met?.key,
      screen: input.screen,
      dragged: false,
    };
  }

  /**
   * pressFrom
   *
   * Args:    brick: a brick met; side: the side of its quick-connect handle; input: the press
   * Purpose: an arrow drawn from the middle of that side, as a press of the A tool on that anchor
   * starts it, a head at its end (docs/specs/quick-connect.md, Key functionality 4)
   */
  pressFrom(brick: ToolBrick, side: number, input: PointerInput): void {
    const { x, y, width, height, shape, angle, look } = brick.box;
    const place = anchorEnd(routeEnd(), x, y, width, height, side, 0.5, shape, angle, look);
    this.endHead = HEAD_ARROW;
    this.startHead = HEAD_NONE;
    this.dashed = false;
    this.color = COLOR_INK;
    this.gesture = {
      start: { brick: brick.key, side, at: 0.5, x: place.x, y: place.y },
      brick: brick.key,
      screen: input.screen,
      dragged: false,
      quick: true,
    };
  }

  move(input: PointerInput): void {
    const gesture = this.gesture;

    if (!gesture) {
      // No press: the anchors of the brick under the pointer
      const met = this.near(input.board.x, input.board.y, 0, undefined);
      this.setTarget(
        met ? { brick: met, anchor: this.anchorOf(met, input), ending: false } : undefined,
      );
      return;
    }

    gesture.dragged ||= beyond(gesture.screen, input.screen);

    if (!gesture.dragged) {
      return;
    }

    this.store.put(DRAFT_KEY, undefined, this.arrowTo(input), 0);
    this.onChange();
  }

  /**
   * release
   *
   * Args:    input: the left button released
   * Returns: the arrow to create, undefined when no press was under way or it did not move past
   * the drag threshold
   */
  release(input: PointerInput): PageArrow | undefined {
    const gesture = this.gesture;

    if (!gesture) {
      return undefined;
    }

    const dragged = gesture.dragged || beyond(gesture.screen, input.screen);
    const arrow = dragged ? this.arrowTo(input) : undefined;
    this.cancel();

    return arrow;
  }

  /**
   * endFor
   *
   * Args:    input: the pointer, dragging an end of an arrow selected; except: the brick of its
   *          other end (it does not anchor to it)
   * Returns: the end there: on the anchor of the brick within END_REACH_PX, snapped as when
   * drawn, or free; that brick and anchor shown (target) meanwhile
   */
  endFor(input: PointerInput, except: string | null, own = DRAFT_KEY): PageArrow['start'] {
    const met = this.near(
      input.board.x,
      input.board.y,
      END_REACH_PX / input.scale,
      except ?? undefined,
    );
    this.setTarget(
      met ? { brick: met, anchor: this.anchorOf(met, input), ending: true } : undefined,
    );

    return met ? this.endAt(met, input) : this.hostedOrFree(input, END_REACH_PX, own);
  }

  /** The anchors shown by endFor() hidden. */
  clearTarget(): void {
    this.setTarget(undefined);
    this.setHost(undefined);
  }

  /** The arrow being drawn dropped (Escape, another tool), the anchors hidden. */
  cancel(): void {
    const drawing = this.gesture?.dragged === true;
    this.gesture = undefined;

    if (drawing) {
      this.store.remove(DRAFT_KEY);
    }

    if (drawing || this.target || this.host) {
      this.target = undefined;
      this.host = undefined;
      this.onChange();
    }
  }

  // The arrow from the press to the pointer: its end on the brick near the pointer, or free
  private arrowTo(input: PointerInput): PageArrow {
    const gesture = this.gesture;
    const near = this.near(
      input.board.x,
      input.board.y,
      END_REACH_PX / input.scale,
      gesture?.brick,
    );
    const met = gesture?.quick === true && near?.box.shape === SHAPE_FRAME ? undefined : near;
    this.setTarget(
      met ? { brick: met, anchor: this.anchorOf(met, input), ending: true } : undefined,
    );

    const start = gesture?.start ?? this.endAt(undefined, input);
    let end = met ? this.endAt(met, input) : this.hostedOrFree(input, END_REACH_PX, DRAFT_KEY);

    // A line from a brick (or an arrow) out onto the board hangs from it: its end carried
    if (
      this.lines &&
      (start.brick !== null || (start.arrow ?? null) !== null) &&
      end.brick === null &&
      (end.arrow ?? null) === null
    ) {
      end = {
        brick: null,
        side: 0,
        at: 0,
        x: end.x - start.x,
        y: end.y - start.y,
        carried: true,
      };
    }

    return {
      locked: false,
      role: NO_ROLE,
      start,
      end,
      width: ARROW_THIN,
      dashed: this.dashed,
      startHead: this.startHead,
      endHead: this.endHead,
      route: this.route,
      bends: [],
      text: '',
      textSize: ARROW_TEXT_SIZE,
      labelAt: LABEL_MIDDLE,
      color: this.color,
      groups: [],
    };
  }

  // An end at the pointer: on the brick's anchor nearest it, or free there
  private endAt(met: ToolBrick | undefined, input: PointerInput): PageArrow['start'] {
    if (!met) {
      return { brick: null, side: 0, at: 0.5, x: input.board.x, y: input.board.y };
    }

    const anchor = this.anchorOf(met, input);
    const { x, y, width, height, shape, angle, look } = met.box;
    const place = anchorEnd(
      routeEnd(),
      x,
      y,
      width,
      height,
      anchor.side,
      anchor.at,
      shape,
      angle,
      look,
    );

    return { brick: met.key, side: anchor.side, at: anchor.at, x: place.x, y: place.y };
  }

  // An end away from every brick: on the arrow within `reach` CSS pixels of the pointer (not
  // `own`, nor one on it, nor one at the end of a chain already MAX_HOST_DEPTH long), else free.
  // Alt keeps it free
  private hostedOrFree(input: PointerInput, reach: number, own: string): PageArrow['start'] {
    const host =
      input.alt === true
        ? undefined
        : this.store.hostAt(input.board.x, input.board.y, reach / input.scale, (key) => {
            if (key === own) {
              return true;
            }

            const chain = this.store.hostChain(key);
            return chain.includes(own) || chain.length >= MAX_HOST_DEPTH;
          });
    this.setHost(host ? { key: host.key, x: host.x, y: host.y } : undefined);

    return host
      ? { brick: null, side: 0, at: host.at, x: host.x, y: host.y, arrow: host.key }
      : this.endAt(undefined, input);
  }

  private setHost(host: { key: string; x: number; y: number } | undefined): void {
    if (host?.key !== this.host?.key || host?.x !== this.host?.x || host?.y !== this.host?.y) {
      this.host = host;
      this.onChange();
    }
  }

  // The anchor nearest the pointer, found in the brick's own frame when it is turned
  // (docs/specs/rotation.md)
  private anchorOf(met: ToolBrick, input: PointerInput): Anchor {
    const row = this.rowAnchor?.(met, input.board.x, input.board.y);

    if (row) {
      return row;
    }

    const { x, y, width, height, shape, angle = 0 } = met.box;
    const at = unturned(input.board.x, input.board.y, { x, y, width, height, angle });

    return nearestAnchor(
      { side: 0, at: 0.5 },
      x,
      y,
      width,
      height,
      at.x,
      at.y,
      ANCHOR_SNAP_PX / input.scale,
      shape,
    );
  }

  private setTarget(target: ToolTarget | undefined): void {
    const same =
      target?.brick.key === this.target?.brick.key &&
      target?.anchor.side === this.target?.anchor.side &&
      target?.anchor.at === this.target?.anchor.at &&
      target?.ending === this.target?.ending &&
      target?.brick.box.x === this.target?.brick.box.x &&
      target?.brick.box.y === this.target?.brick.box.y;

    if (!same) {
      this.target = target;
      this.onChange();
    }
  }
}

// Whether the pointer went beyond the drag threshold from the press, on the screen
function beyond(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD_PX;
}
