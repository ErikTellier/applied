// Quick connect (docs/specs/quick-connect.md): the four handles off the sides of the brick hovered
// or selected alone, where a click puts the brick's copy (stacked beside the copies already there,
// never over a brick), where a drag dropped on the empty board puts it, and the batch that creates
// the copy and the arrow to it. Pure: no PixiJS, no page; the selection, the overlay and the engine
// call it, and it is unit tested alone. Nothing here runs per frame: the handles are read on a
// pointer's move, the places once per click or when the handle under the pointer changes.
import {
  ARROW_TEXT_SIZE,
  ARROW_THIN,
  HEAD_ARROW,
  HEAD_NONE,
  LABEL_MIDDLE,
  ROUTE_ELBOW,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import {
  COLOR_INK,
  isDatabaseBlock,
  ORDER_TOP,
  SHAPE_FRAME,
  SHAPE_STROKE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { anchorEnd, routeEnd } from './arrow-route.js';
import type { PageArrow } from './arrows.js';
import type { EditChange } from './board-editor.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import type { Rect } from './rect.js';

/** How far a handle's centre is outside its side's middle, in CSS pixels. */
export const HANDLE_OFFSET_PX = 24;

/** A handle's disc across, in CSS pixels. */
export const HANDLE_SIZE_PX = 16;

/** How near a handle's centre a press or the pointer meets it, in CSS pixels. */
const HANDLE_HIT_PX = 10;

/** How far from its brick the pointer keeps a hovered brick's handles, in CSS pixels. */
const HANDLE_KEEP_PX = 40;

/** A brick smaller than this on the screen (its smaller side, CSS pixels) shows no handles. */
const HANDLE_MIN_SIDE_PX = 24;

/** The gap between a brick and its copy along the side, in board units. */
export const GAP = 80;

/** The gap between copies stacked across the side, in board units. */
export const STACK_GAP = 40;

/** The places tried each way across the side: 0, +1, -1, … ±STACK_STEPS. */
const STACK_STEPS = 6;

/** The columns tried along the side before the first place is taken anyway. */
const STACK_COLUMNS = 3;

/** The four sides, in the order their handles are drawn and met. */
export const SIDES: readonly number[] = [SIDE_N, SIDE_E, SIDE_S, SIDE_W];

/**
 * ConnectBox
 *
 * Usage:  a brick as quick connect reads it: its rectangle in board units, and its shape.
 */
export interface ConnectBox {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
  /** Its angle, in turns (docs/specs/rotation.md): a turned brick shows no handles. */
  angle?: number;
}

/**
 * Place
 *
 * Usage:  where a copy goes: its top-left corner in board units, and the side of the copy the
 * arrow ends on.
 */
export interface Place {
  x: number;
  y: number;
  side: number;
}

// Each side's direction out of the brick
const OUT_X = [0, 1, 0, -1];
const OUT_Y = [-1, 0, 1, 0];

/**
 * opposite
 *
 * Args:    side: SIDE_N, SIDE_E, SIDE_S or SIDE_W
 * Returns: the side facing it
 */
function opposite(side: number): number {
  return (side + 2) % 4;
}

/**
 * showsHandles
 *
 * Args:    box: a brick; scale: the view's
 * Returns: whether it may show its handles at that scale: not a frame, a database table (it has its
 *          own) nor a stroke (arrows do not
 * anchor to it, docs/specs/pencil.md), at the bricks' level, and
 * its smaller side at least HANDLE_MIN_SIDE_PX on the screen
 */
export function showsHandles(box: ConnectBox, scale: number): boolean {
  return (
    box.shape !== SHAPE_FRAME &&
    box.shape !== SHAPE_STROKE &&
    !isDatabaseBlock(box.shape) &&
    (box.angle ?? 0) === 0 &&
    scale >= SQUARES_MIN_SCALE &&
    Math.min(box.width, box.height) * scale >= HANDLE_MIN_SIDE_PX
  );
}

/**
 * handleCentre
 *
 * Args:    box: a brick; side: one of its sides; scale: the view's; out: written
 * Returns: `out`, the centre of that side's handle in board units, HANDLE_OFFSET_PX outside the
 * middle of the side (of the bounding box, for an ellipse and a diamond)
 */
export function handleCentre(
  box: ConnectBox,
  side: number,
  scale: number,
  out: { x: number; y: number },
): { x: number; y: number } {
  const offset = HANDLE_OFFSET_PX / scale;
  const dx = OUT_X[side] ?? 0;
  const dy = OUT_Y[side] ?? 0;
  out.x = box.x + (box.width * (1 + dx)) / 2 + dx * offset;
  out.y = box.y + (box.height * (1 + dy)) / 2 + dy * offset;
  return out;
}

// A centre read without allocating
const centre = { x: 0, y: 0 };

/**
 * handleAt
 *
 * Args:    box: a brick showing its handles; x, y: a board point; scale: the view's
 * Returns: the side whose handle is within HANDLE_HIT_PX of the point, or -1
 */
export function handleAt(box: ConnectBox, x: number, y: number, scale: number): number {
  const reach = HANDLE_HIT_PX / scale;

  for (const side of SIDES) {
    handleCentre(box, side, scale, centre);

    if (Math.hypot(x - centre.x, y - centre.y) <= reach) {
      return side;
    }
  }

  return -1;
}

/**
 * keepsHandles
 *
 * Args:    box: a brick showing its handles; x, y: a board point; scale: the view's
 * Returns: whether the point is within HANDLE_KEEP_PX of the brick's box: the pointer on its way
 * from the brick to one of its handles
 */
export function keepsHandles(box: ConnectBox, x: number, y: number, scale: number): boolean {
  const reach = HANDLE_KEEP_PX / scale;

  return (
    x >= box.x - reach &&
    x <= box.x + box.width + reach &&
    y >= box.y - reach &&
    y <= box.y + box.height + reach
  );
}

/**
 * searchArea
 *
 * Args:    box: a brick; side: the side a copy goes on
 * Returns: the board rectangle every place quickPlace() may try lies within, grown by the gap a
 * place keeps: the bricks to read once for a search
 */
export function searchArea(box: ConnectBox, side: number): Rect {
  const vertical = side === SIDE_N || side === SIDE_S;
  const along = vertical ? box.height : box.width;
  const across = vertical ? box.width : box.height;
  const reachAlong = STACK_COLUMNS * (GAP + along) + STACK_GAP;
  const reachAcross = STACK_STEPS * (across + STACK_GAP) + STACK_GAP;
  const dx = OUT_X[side] ?? 0;
  const dy = OUT_Y[side] ?? 0;

  if (vertical) {
    return {
      minX: box.x - reachAcross,
      maxX: box.x + box.width + reachAcross,
      minY: dy < 0 ? box.y - reachAlong : box.y + box.height,
      maxY: dy < 0 ? box.y : box.y + box.height + reachAlong,
    };
  }

  return {
    minX: dx < 0 ? box.x - reachAlong : box.x + box.width,
    maxX: dx < 0 ? box.x : box.x + box.width + reachAlong,
    minY: box.y - reachAcross,
    maxY: box.y + box.height + reachAcross,
  };
}

/**
 * quickPlace
 *
 * Args:
 *   - box:       the brick quick-connected
 *   - side:      the side of its handle
 *   - obstacles: the bricks in the way (frames left out), as rectangles; those of searchArea()
 *   - out:       written
 * Returns: `out`: the copy's top-left corner (the copy is as large as the brick) and the side of
 * the copy facing the brick. The first place is GAP beyond the side, centred on the brick's axis;
 * a place taken (the copy grown by STACK_GAP / 2 meets an obstacle) gives way to the next across
 * the side, alternating (0, +1, -1, … ±STACK_STEPS, below or right first), then to the next
 * column, STACK_COLUMNS of them; all taken, the first place
 */
export function quickPlace(
  box: ConnectBox,
  side: number,
  obstacles: readonly Rect[],
  out: Place,
): Place {
  const dx = OUT_X[side] ?? 0;
  const dy = OUT_Y[side] ?? 0;
  const vertical = dx === 0;
  const stepAlong = (vertical ? box.height : box.width) + GAP;
  const stepAcross = (vertical ? box.width : box.height) + STACK_GAP;
  // The first place: GAP beyond the side, centred across it
  const firstX = box.x + dx * stepAlong;
  const firstY = box.y + dy * stepAlong;
  const margin = STACK_GAP / 2;
  out.side = opposite(side);

  for (let column = 0; column < STACK_COLUMNS; column += 1) {
    for (let step = 0; step <= 2 * STACK_STEPS; step += 1) {
      // 0, +1, -1, +2, -2, …
      const k = step === 0 ? 0 : step % 2 === 1 ? (step + 1) / 2 : -step / 2;
      const x = firstX + dx * column * stepAlong + (vertical ? k * stepAcross : 0);
      const y = firstY + dy * column * stepAlong + (vertical ? 0 : k * stepAcross);

      if (isFree(x - margin, y - margin, x + box.width + margin, y + box.height + margin)) {
        out.x = x;
        out.y = y;
        return out;
      }
    }
  }

  out.x = firstX;
  out.y = firstY;
  return out;

  function isFree(minX: number, minY: number, maxX: number, maxY: number): boolean {
    for (const o of obstacles) {
      if (o.minX < maxX && o.maxX > minX && o.minY < maxY && o.maxY > minY) {
        return false;
      }
    }

    return true;
  }
}

/**
 * droppedPlace
 *
 * Args:
 *   - box:    the brick quick-connected (its copy has its size)
 *   - from:   the handle the drag started from, in board units
 *   - x, y:   where the drag is, in board units
 *   - out:    written
 * Returns: `out`: the copy dropped there, the middle of its side facing back centred on the
 * point; that side is the one opposite the drag's main direction from the handle
 */
export function droppedPlace(
  box: ConnectBox,
  from: { x: number; y: number },
  x: number,
  y: number,
  out: Place,
): Place {
  const dx = x - from.x;
  const dy = y - from.y;
  const side =
    Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? SIDE_W : SIDE_E) : dy >= 0 ? SIDE_N : SIDE_S;
  out.side = side;
  out.x = side === SIDE_W ? x : side === SIDE_E ? x - box.width : x - box.width / 2;
  out.y = side === SIDE_N ? y : side === SIDE_S ? y - box.height : y - box.height / 2;
  return out;
}

/**
 * copyOf
 *
 * Args:    fields: the brick quick-connected; x, y: its copy's top-left corner
 * Returns: the copy: the same shape, size and style, no text
 */
export function copyOf(fields: BrickFields, x: number, y: number): BrickFields {
  // On top of the board, as a brick drawn is (docs/specs/stacking-order.md), in the frame it lands
  // in (docs/specs/layouts-without-limits.md, item 7)
  const copy = { ...fields, x, y, text: '', order: ORDER_TOP };
  delete copy.parent;
  delete copy.absolute;
  return copy;
}

/**
 * connectArrow
 *
 * Args:
 *   - from, fromBox, fromSide: the brick's key, box and side the arrow leaves from
 *   - to, toBox, toSide:       the copy's key (its reference), box and side it ends on
 *   - route:                   the route the A tool draws on this page
 * Returns: the arrow between the two sides' middles, as the A tool draws it: thin, solid, ink, a
 * head at its end
 */
export function connectArrow(
  from: string,
  fromBox: ConnectBox,
  fromSide: number,
  to: string,
  toBox: ConnectBox,
  toSide: number,
  route = ROUTE_ELBOW,
): PageArrow {
  const end = routeEnd();
  anchorEnd(end, fromBox.x, fromBox.y, fromBox.width, fromBox.height, fromSide, 0.5, fromBox.shape);
  const start = { brick: from, side: fromSide, at: 0.5, x: end.x, y: end.y };
  anchorEnd(end, toBox.x, toBox.y, toBox.width, toBox.height, toSide, 0.5, toBox.shape);

  return {
    locked: false,
    start,
    end: { brick: to, side: toSide, at: 0.5, x: end.x, y: end.y },
    width: ARROW_THIN,
    dashed: false,
    startHead: HEAD_NONE,
    endHead: HEAD_ARROW,
    route,
    bends: [],
    text: '',
    textSize: ARROW_TEXT_SIZE,
    labelAt: LABEL_MIDDLE,
    color: COLOR_INK,
    groups: [],
  };
}

/**
 * quickConnectChanges
 *
 * Args:
 *   - key, fields: the brick quick-connected
 *   - fromSide:    the side of its handle
 *   - place:       the copy's place and the side the arrow ends on
 *   - nextRef:     the page's references
 *   - route:       the route the A tool draws on this page
 *   - sides:       the copy's, the brick's own when left out
 * Returns: the batch: the copy created, then the arrow naming it by its reference; and the copy's
 * and the arrow's keys
 */
export function quickConnectChanges(
  key: string,
  fields: BrickFields,
  fromSide: number,
  place: Place,
  nextRef: () => string,
  route = ROUTE_ELBOW,
  sides: { width: number; height: number } = fields,
): { changes: EditChange[]; brick: string; arrow: string } {
  const brick = nextRef();
  const arrow = `a:${nextRef()}`;
  const { width, height } = sides;
  const copy = { ...copyOf(fields, place.x, place.y), width, height };

  return {
    changes: [
      { op: 'create', ref: brick, brick: copy },
      {
        op: 'create',
        kind: 'arrow',
        ref: arrow,
        arrow: connectArrow(key, fields, fromSide, brick, copy, place.side, route),
      },
    ],
    brick,
    arrow,
  };
}
