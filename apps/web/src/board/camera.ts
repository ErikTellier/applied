// The view on the board, as pure functions: where it is centred and how much it is zoomed, the
// passage between screen pixels and board units, moving, zooming toward a point within the
// limits, fitting the whole board (docs/specs/whiteboard-engine.md, functionality 2 to 5).
import type { Rect } from './rect.js';

/** The largest zoom: 100 screen pixels per board unit. */
export const MAX_SCALE = 100;

// The smallest zoom, as a share of the zoom that fits the whole board
const MIN_SCALE_OF_FIT = 0.5;

// The zoom of a view when there is nothing to fit
const DEFAULT_SCALE = 1;

/**
 * View
 *
 * Usage:  what the screen shows of the board. A board point (x, y) is drawn at
 * ((x - centerX) * scale + width / 2, (y - centerY) * scale + height / 2) of the viewport.
 * Fields:
 *   - centerX, centerY: the board point at the centre of the screen
 *   - scale:            screen pixels per board unit
 */
export interface View {
  centerX: number;
  centerY: number;
  scale: number;
}

/**
 * Viewport
 *
 * Usage:  the size of the drawing surface, in CSS pixels.
 * Fields: width, height
 */
export interface Viewport {
  width: number;
  height: number;
}

/**
 * Point
 *
 * Usage:  a point, on the screen (CSS pixels from the top-left corner) or on the board.
 * Fields: x, y
 */
export interface Point {
  x: number;
  y: number;
}

/**
 * ZoomLimits
 *
 * Usage:  the range a view's scale is kept in.
 * Fields: minScale, maxScale: screen pixels per board unit
 */
export interface ZoomLimits {
  minScale: number;
  maxScale: number;
}

/**
 * screenToBoard
 *
 * Args:    view, viewport: the view; point: a screen point
 * Returns: the board point drawn there
 */
export function screenToBoard(view: View, viewport: Viewport, point: Point): Point {
  return {
    x: view.centerX + (point.x - viewport.width / 2) / view.scale,
    y: view.centerY + (point.y - viewport.height / 2) / view.scale,
  };
}

/**
 * boardToScreen
 *
 * Args:    view, viewport: the view; point: a board point
 * Returns: the screen point it is drawn at
 */
export function boardToScreen(view: View, viewport: Viewport, point: Point): Point {
  return {
    x: (point.x - view.centerX) * view.scale + viewport.width / 2,
    y: (point.y - view.centerY) * view.scale + viewport.height / 2,
  };
}

/**
 * visibleRect
 *
 * Args:    view, viewport: the view
 * Returns: the board rectangle the screen shows
 */
export function visibleRect(view: View, viewport: Viewport): Rect {
  const topLeft = screenToBoard(view, viewport, { x: 0, y: 0 });
  const bottomRight = screenToBoard(view, viewport, { x: viewport.width, y: viewport.height });

  return { minX: topLeft.x, minY: topLeft.y, maxX: bottomRight.x, maxY: bottomRight.y };
}

/**
 * Insets
 *
 * Usage:  the screen pixels at each side of the viewport that something drawn over the board
 * covers (the page's header, its buttons, the zoom menu): a view fitting a page keeps its contents
 * out of them.
 */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * fitView
 *
 * Args:    bounds: the board's bounds, undefined for an empty board; viewport: the screen;
 *          insets: the screen covered at its sides, none by default
 * Returns: the view showing the whole board, centred in the screen left free, as large as it
 * allows (never beyond MAX_SCALE); for an empty board, the board's origin at DEFAULT_SCALE
 */
export function fitView(
  bounds: Rect | undefined,
  viewport: Viewport,
  insets: Insets = NO_INSETS,
): View {
  if (!bounds) {
    return { centerX: 0, centerY: 0, scale: DEFAULT_SCALE };
  }

  // A window smaller than its insets still shows the board, at a pixel's room
  const room = {
    width: Math.max(viewport.width - insets.left - insets.right, 1),
    height: Math.max(viewport.height - insets.top - insets.bottom, 1),
  };
  const scale = Math.min(fitScale(bounds, room), MAX_SCALE);

  return centredIn(bounds, scale, insets);
}

// The view at `scale` whose free room's middle shows the bounds' middle: the screen's middle is
// the view's centre, the room's middle half the insets' difference away from it
function centredIn(bounds: Rect, scale: number, insets: Insets): View {
  return {
    centerX: (bounds.minX + bounds.maxX) / 2 - (insets.left - insets.right) / 2 / scale,
    centerY: (bounds.minY + bounds.maxY) / 2 - (insets.top - insets.bottom) / 2 / scale,
    scale,
  };
}

/**
 * fitRect
 *
 * Args:
 *   - rect:     the board rectangle to show
 *   - viewport: the screen
 *   - margin:   the screen pixels kept free around it on every side
 *   - maxScale: the largest scale it may be shown at
 *
 * Returns: the view centring the rectangle, as large as it fits within the margin, at most
 * maxScale (docs/specs/zoom-menu.md, "Zoom sur la sélection")
 */
export function fitRect(rect: Rect, viewport: Viewport, margin: number, maxScale: number): View {
  const room = {
    // A window narrower than its margins still shows the rectangle, at a pixel's room
    width: Math.max(viewport.width - 2 * margin, 1),
    height: Math.max(viewport.height - 2 * margin, 1),
  };

  return {
    centerX: (rect.minX + rect.maxX) / 2,
    centerY: (rect.minY + rect.maxY) / 2,
    scale: Math.min(fitScale(rect, room), maxScale),
  };
}

/**
 * openingView
 *
 * Args:    bounds: the board's bounds, undefined for an empty board; viewport: the screen;
 *          insets: the screen covered at its sides, none by default
 * Returns: the view a page opens on: the whole board, centred in the screen left free, but never
 * zoomed beyond 100 %.
 * Purpose: a board of a few bricks would otherwise open blown up to fill the window (up to
 * 10 000 %), its texts and borders huge; fitted at 100 % it opens as it was drawn. A board
 * larger than the window is still fitted whole.
 */
export function openingView(
  bounds: Rect | undefined,
  viewport: Viewport,
  insets: Insets = NO_INSETS,
): View {
  const view = fitView(bounds, viewport, insets);

  if (!bounds || view.scale <= DEFAULT_SCALE) {
    return view;
  }

  return centredIn(bounds, DEFAULT_SCALE, insets);
}

/**
 * zoomLimits
 *
 * Args:    bounds: the board's bounds, undefined for an empty board; viewport: the screen
 * Returns: from half the opening zoom (the zoom that fits the whole board, 100 % at most), to
 * MAX_SCALE
 * Purpose: the floor follows the opening view, not the fit alone: on a board of a few bricks the
 * fit is far above 100 %, and half of it would forbid the opening 100 % (and clamp the view back
 * up to it at the first resize).
 */
export function zoomLimits(bounds: Rect | undefined, viewport: Viewport): ZoomLimits {
  const fit = bounds ? fitScale(bounds, viewport) : DEFAULT_SCALE;

  return { minScale: Math.min(fit, DEFAULT_SCALE) * MIN_SCALE_OF_FIT, maxScale: MAX_SCALE };
}

/**
 * zoomAt
 *
 * Args:
 *   - view, viewport: the view
 *   - point:          the screen point to zoom toward (the pointer)
 *   - factor:         how much to multiply the scale by (above 1 zooms in)
 *   - limits:         the range the scale is kept in
 *
 * Returns: the zoomed view, the board point under `point` still under it
 */
export function zoomAt(
  view: View,
  viewport: Viewport,
  point: Point,
  factor: number,
  limits: ZoomLimits,
): View {
  const scale = Math.min(Math.max(view.scale * factor, limits.minScale), limits.maxScale);
  const anchor = screenToBoard(view, viewport, point);

  return {
    centerX: anchor.x - (point.x - viewport.width / 2) / scale,
    centerY: anchor.y - (point.y - viewport.height / 2) / scale,
    scale,
  };
}

/**
 * pan
 *
 * Args:    view: the view; dx, dy: how far the pointer moved, in screen pixels
 * Returns: the view moved so the board follows the pointer exactly
 */
export function pan(view: View, dx: number, dy: number): View {
  return {
    centerX: view.centerX - dx / view.scale,
    centerY: view.centerY - dy / view.scale,
    scale: view.scale,
  };
}

/**
 * fitScale
 *
 * Args:    bounds: a board rectangle; viewport: the screen
 * Returns: the scale at which the rectangle just fits the screen
 */
function fitScale(bounds: Rect, viewport: Viewport): number {
  // A board of one point (a single square has a size, but guard a zero side all the same)
  const width = Math.max(bounds.maxX - bounds.minX, Number.EPSILON);
  const height = Math.max(bounds.maxY - bounds.minY, Number.EPSILON);

  return Math.min(viewport.width / width, viewport.height / height);
}
