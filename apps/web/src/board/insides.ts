// Frames' insides (docs/specs/insides.md): a compact frame's contents live in a region of their
// own, far out on the same plane (board.brick.ts, insideOrigin), and are drawn shrunk into the
// frame's box. This file holds the pure part: the table of the frames that have an inside, the
// mapping between a frame's box and its region, the view moved into a region or out of it as the
// zoom crosses a frame (the continuous fractal of the prototype), and the fade of an inside as its
// frame grows on the screen. Keeping the regions on the plane is what lets every tool, the chunks
// and the hit test work inside a frame unchanged: only the camera and the drawing know of them.
import {
  insideAt,
  insideOrigin,
  INSIDE_PAD,
  INSIDE_SIDE,
  MAX_BRICK_SIDE,
} from '@applied/contracts/brick';
import { BOARD_EXTENT } from '@applied/contracts/change';
import type { Point, View, Viewport } from './camera.js';
import type { Rect } from './rect.js';

/**
 * The width a frame has on the screen, in CSS pixels, from which its inside starts to show, and
 * the one from which it shows whole (the prototype's 230 and 420).
 */
export const INSIDE_OPEN_LO = 230;
export const INSIDE_OPEN_HI = 420;

/**
 * The view enters a frame's inside once the frame is this many screens wide and covers the
 * centre, and leaves it once the frame is narrower than LEAVE_SCREENS of the screen. The gap
 * between the two keeps the view from going in and out at the same zoom.
 */
export const ENTER_SCREENS = 1.5;
export const LEAVE_SCREENS = 0.4;

/** The most insides drawn in one frame: the largest on the screen first. */
export const MAX_INSIDES_DRAWN = 32;

/**
 * InsideEntry
 *
 * Usage:  a frame that has an inside, as the page holds it now.
 * Fields:
 *   - id:                   its inside's id (its region, insideOrigin)
 *   - key:                  the frame's key in the live layer
 *   - x, y, width, height:  the frame's box, in the units of the space holding it
 *   - scale:                how many units outside one unit of its inside is
 *   - title:                the frame's title
 *   - fill:                 the frame's fill, an index in BRICK_FILLS
 *   - parent:               the inside holding the frame, 0 for the board
 */
export interface InsideEntry {
  id: number;
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  title: string;
  fill: number;
  parent: number;
}

/**
 * InsideFrame
 *
 * Usage:  what the table is built from: a frame with an inside, read from the live layer.
 */
export interface InsideFrame {
  key: string;
  inside: number;
  scale: number;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  fill: number;
}

/**
 * InsideTable
 *
 * Usage:  the frames with an inside the page holds, by inside id and by the space holding them;
 *         built again whenever the bricks the page holds change.
 */
export class InsideTable {
  private readonly byId = new Map<number, InsideEntry>();
  private readonly byParent = new Map<number, InsideEntry[]>();

  /**
   * rebuild
   *
   * Args:    frames: every frame with an inside the page holds
   * Purpose: the table made again from them; two frames claiming one inside (a copy not yet
   *          given its own) keep the first
   */
  rebuild(frames: Iterable<InsideFrame>): void {
    this.byId.clear();
    this.byParent.clear();

    for (const frame of frames) {
      if (frame.inside <= 0 || this.byId.has(frame.inside)) {
        continue;
      }

      const entry: InsideEntry = {
        id: frame.inside,
        key: frame.key,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
        scale: frame.scale,
        title: frame.title,
        fill: frame.fill,
        parent: insideAt(frame.x, frame.y),
      };
      this.byId.set(entry.id, entry);
      const siblings = this.byParent.get(entry.parent);

      if (siblings) {
        siblings.push(entry);
      } else {
        this.byParent.set(entry.parent, [entry]);
      }
    }
  }

  /** The frame of an inside, undefined when the page does not hold it. */
  get(id: number): InsideEntry | undefined {
    return this.byId.get(id);
  }

  /** The frames with an inside lying in a space (0, the board). */
  within(space: number): readonly InsideEntry[] {
    return this.byParent.get(space) ?? [];
  }

  /** How many frames have an inside. */
  get size(): number {
    return this.byId.size;
  }

  /** Every frame with an inside. */
  all(): IterableIterator<InsideEntry> {
    return this.byId.values();
  }
}

/**
 * toInside, toOutside
 *
 * Args:    entry: a frame with an inside; point: in the space holding the frame, or in its inside
 * Returns: the same point in the other space
 */
export function toInside(entry: InsideEntry, point: Point): Point {
  const origin = insideOrigin(entry.id);

  return {
    x: origin.x + (point.x - entry.x) / entry.scale,
    y: origin.y + (point.y - entry.y) / entry.scale,
  };
}

export function toOutside(entry: InsideEntry, point: Point): Point {
  const origin = insideOrigin(entry.id);

  return {
    x: entry.x + (point.x - origin.x) * entry.scale,
    y: entry.y + (point.y - origin.y) * entry.scale,
  };
}

/**
 * insideRect
 *
 * Args:    entry: a frame with an inside
 * Returns: the rectangle of its inside that its box shows, in the inside's units
 */
export function insideRect(entry: InsideEntry): Rect {
  const origin = insideOrigin(entry.id);

  return {
    minX: origin.x,
    minY: origin.y,
    maxX: origin.x + entry.width / entry.scale,
    maxY: origin.y + entry.height / entry.scale,
  };
}

/**
 * viewInside, viewOutside
 *
 * Args:    view: in the space holding the frame, or in its inside; entry: the frame
 * Returns: the same view in the other space: every point drawn where it was
 */
export function viewInside(view: View, entry: InsideEntry): View {
  const centre = toInside(entry, { x: view.centerX, y: view.centerY });
  return { centerX: centre.x, centerY: centre.y, scale: view.scale * entry.scale };
}

export function viewOutside(view: View, entry: InsideEntry): View {
  const centre = toOutside(entry, { x: view.centerX, y: view.centerY });
  return { centerX: centre.x, centerY: centre.y, scale: view.scale / entry.scale };
}

/**
 * spaceOf
 *
 * Args:    view: a view
 * Returns: the space it looks at: the inside holding its centre, 0 for the board
 */
export function spaceOf(view: View): number {
  return insideAt(view.centerX, view.centerY);
}

/**
 * reanchor
 *
 * Args:    view, viewport: the view asked for; table: the frames with an inside
 * Returns: the same picture, the view moved into the inside of the frame it zooms through, or
 *          out of the one it zoomed out of, as many levels as it crossed; the view itself when it
 *          crossed none
 * Purpose: the zoom never meets a bottom, and the scale stays within its usual range at every
 *          depth, so the positions keep their precision (docs/specs/insides.md, item 5)
 */
export function reanchor(view: View, viewport: Viewport, table: InsideTable): View {
  let next = view;

  // A few levels at most can be crossed by one step of the wheel; the bound guards a cycle
  for (let step = 0; step < 64; step += 1) {
    const space = spaceOf(next);
    const own = space === 0 ? undefined : table.get(space);

    if (own && (own.width / own.scale) * next.scale < viewport.width * LEAVE_SCREENS) {
      next = viewOutside(next, own);
      continue;
    }

    const entered = table
      .within(space)
      .find(
        (entry) =>
          entry.width * next.scale > viewport.width * ENTER_SCREENS &&
          next.centerX >= entry.x &&
          next.centerX <= entry.x + entry.width &&
          next.centerY >= entry.y &&
          next.centerY <= entry.y + entry.height,
      );

    if (entered) {
      next = viewInside(next, entered);
      continue;
    }

    break;
  }

  return next;
}

/**
 * insideFade
 *
 * Args:    width: a frame's width on the screen, in CSS pixels
 * Returns: how much of its inside shows, from 0 (its summary alone) to 1 (its inside whole),
 *          eased between INSIDE_OPEN_LO and INSIDE_OPEN_HI
 */
export function insideFade(width: number): number {
  const t = Math.min(1, Math.max(0, (width - INSIDE_OPEN_LO) / (INSIDE_OPEN_HI - INSIDE_OPEN_LO)));
  return t * t * (3 - 2 * t);
}

/**
 * pathTo
 *
 * Args:    space: an inside (0, the board); table: the frames with an inside
 * Returns: the frames from the outermost to it, the board left out; empty for the board, and
 *          cut where the page does not hold a frame
 */
export function pathTo(space: number, table: InsideTable): InsideEntry[] {
  const path: InsideEntry[] = [];

  for (let id = space, guard = 0; id !== 0 && guard < 256; guard += 1) {
    const entry = table.get(id);

    if (!entry) {
      break;
    }

    path.unshift(entry);
    id = entry.parent;
  }

  return path;
}

/**
 * fitInside
 *
 * Args:    entry: a frame with an inside; viewport: the screen; margin: pixels kept around
 * Returns: the view, in its inside's units, showing the frame's box whole, centred
 */
export function fitInside(entry: InsideEntry, viewport: Viewport, margin: number): View {
  const rect = insideRect(entry);
  const width = rect.maxX - rect.minX;
  const height = rect.maxY - rect.minY;

  return {
    centerX: (rect.minX + rect.maxX) / 2,
    centerY: (rect.minY + rect.maxY) / 2,
    scale: Math.min(
      Math.max(viewport.width - 2 * margin, 1) / width,
      Math.max(viewport.height - 2 * margin, 1) / height,
    ),
  };
}

/**
 * InsidePass
 *
 * Usage:  one drawing of the board in a frame: the view it is drawn with, the space it shows, the
 *         screen rectangle it is cut to (none for the outermost), and how much of it shows (its
 *         frame's fade; 1 for the view's own space and those around it).
 */
export interface InsidePass {
  view: View;
  space: number;
  clip: ScreenRect | undefined;
  fade: number;
  main: boolean;
}

/**
 * InsideMark
 *
 * Usage:  what is drawn over a frame whose inside does not show whole: a veil of its fill over
 *         its inside (1 - fade) and the count of what it holds; drawn after pass `after`.
 */
export interface InsideMark {
  entry: InsideEntry;
  rect: ScreenRect;
  fade: number;
  after: number;
}

/**
 * ScreenRect
 *
 * Usage:  a rectangle of the screen, in CSS pixels.
 */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * planPasses
 *
 * Args:    view, viewport: the view (in the space it looks at); table: the frames with an inside
 * Returns: the drawings of a frame, in the order they are drawn: the two levels around the view's
 *          space when it is an inside (the outermost first), each followed by the insides of its
 *          other frames large enough to show; the view's own; then the insides of its frames, the
 *          deeper after the shallower, MAX_INSIDES_DRAWN at most, the largest first; and the marks
 *          drawn over the frames whose inside does not show whole
 */
export function planPasses(
  view: View,
  viewport: Viewport,
  table: InsideTable,
): { passes: InsidePass[]; marks: InsideMark[] } {
  const passes: InsidePass[] = [];
  const marks: InsideMark[] = [];
  const screen: ScreenRect = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  // The levels around the view's space, from the view's own up
  const around: { view: View; space: number; through: InsideEntry }[] = [];
  let level = view;
  let space = spaceOf(view);

  while (around.length < 2 && space !== 0) {
    const entry = table.get(space);

    if (!entry) {
      break;
    }

    level = viewOutside(level, entry);
    around.unshift({ view: level, space: entry.parent, through: entry });
    space = entry.parent;
  }

  let clip: ScreenRect | undefined;
  const budget = { left: MAX_INSIDES_DRAWN };

  around.forEach((outer) => {
    passes.push({ view: outer.view, space: outer.space, clip, fade: 1, main: false });
    addInsides(passes, marks, outer.view, outer.space, clip ?? screen, viewport, table, budget, [
      outer.through.id,
    ]);
    const next = cut(screenRectOf(outer.through, outer.view, viewport), clip ?? screen);
    // The level inside is cut to its frame; a frame out of sight leaves nothing to draw
    clip = next ?? { x: 0, y: 0, width: 0, height: 0 };
  });

  passes.push({ view, space: spaceOf(view), clip, fade: 1, main: true });
  addInsides(passes, marks, view, spaceOf(view), clip ?? screen, viewport, table, budget, []);

  return { passes, marks };
}

// The insides of the frames of a space drawn in a pass, breadth first: each frame large enough
// on the screen a pass of its own, cut to its box, after it the insides of its frames; a mark
// over each frame whose inside does not show whole
function addInsides(
  passes: InsidePass[],
  marks: InsideMark[],
  view: View,
  space: number,
  clip: ScreenRect,
  viewport: Viewport,
  table: InsideTable,
  budget: { left: number },
  skip: number[],
): void {
  const queue: { view: View; space: number; clip: ScreenRect; after: number }[] = [
    { view, space, clip, after: passes.length - 1 },
  ];

  while (queue.length > 0) {
    const level = queue.shift();

    if (!level) {
      break;
    }

    const shown = table
      .within(level.space)
      .filter((entry) => !skip.includes(entry.id))
      .map((entry) => ({ entry, rect: screenRectOf(entry, level.view, viewport) }))
      .map(({ entry, rect }) => ({ entry, rect, seen: cut(rect, level.clip) }))
      .filter(({ seen }) => seen !== undefined)
      .sort((a, b) => b.rect.width - a.rect.width);

    for (const { entry, rect, seen } of shown) {
      if (!seen) {
        continue;
      }

      const fade = insideFade(rect.width);
      let after = level.after;

      if (fade > 0 && budget.left > 0) {
        budget.left -= 1;
        const inner = viewInside(level.view, entry);
        passes.push({ view: inner, space: entry.id, clip: seen, fade, main: false });
        after = passes.length - 1;
        queue.push({ view: inner, space: entry.id, clip: seen, after });
      }

      if (fade < 1 || after === level.after) {
        marks.push({ entry, rect: seen, fade: after === level.after ? 0 : fade, after });
      }
    }
  }
}

/**
 * screenRectOf
 *
 * Args:    entry: a frame; view: a view of the space holding it; viewport: the screen
 * Returns: the frame's box on the screen
 */
export function screenRectOf(entry: InsideEntry, view: View, viewport: Viewport): ScreenRect {
  return {
    x: (entry.x - view.centerX) * view.scale + viewport.width / 2,
    y: (entry.y - view.centerY) * view.scale + viewport.height / 2,
    width: entry.width * view.scale,
    height: entry.height * view.scale,
  };
}

// The part of a screen rectangle inside another, undefined when they do not meet
function cut(a: ScreenRect, b: ScreenRect): ScreenRect | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);

  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

/**
 * Extent
 *
 * Usage:  where a brick's corner may lie: from (minX, minY) to (maxX, maxY), board units.
 */
export interface Extent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * extentAt
 *
 * Args:    x, y: a point, a brick's corner
 * Returns: where a brick's corner may lie in the level holding the point: the board within
 *          BOARD_EXTENT, or the region of the inside holding it (docs/specs/insides.md), a brick's
 *          side kept clear of the far side; a move or a paste stays in its level
 */
export function extentAt(x: number, y: number): Extent {
  const id = insideAt(x, y);

  if (id === 0) {
    return {
      minX: -BOARD_EXTENT,
      minY: -BOARD_EXTENT,
      maxX: BOARD_EXTENT - MAX_BRICK_SIDE,
      maxY: BOARD_EXTENT - MAX_BRICK_SIDE,
    };
  }

  const origin = insideOrigin(id);
  const minX = origin.x - INSIDE_PAD;
  const minY = origin.y - INSIDE_PAD;

  return {
    minX,
    minY,
    maxX: minX + INSIDE_SIDE - MAX_BRICK_SIDE,
    maxY: minY + INSIDE_SIDE - MAX_BRICK_SIDE,
  };
}
