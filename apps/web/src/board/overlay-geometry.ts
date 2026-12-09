// The work lines' shapes, in device pixels (docs/specs/overlay-lines.md): the selection's frame
// and handles, the hover's halo, the selection rectangle, the guides and their crosses, as the
// overlay's shader draws them. Pure, so the rules that keep them sharp are tested without a GPU:
// a line is a whole number of device pixels; the edges of a sharp shape lie on the device's
// pixel grid; the frame is square cornered (docs/specs/selection-frame.md); a handle is a disc
// centred on the frame's corner.
import { SHAPE_NOTE, SHAPE_RECTANGLE } from '@applied/contracts/brick';

/** The frame's line, the guides' and the selection rectangle's, in CSS pixels (the design's). */
export const FRAME_LINE_PX = 1.5;
export const THIN_LINE_PX = 1;

/** The frame's distance from the brick, in CSS pixels. */
export const FRAME_GAP_PX = 4;

/** The handles' diameter, in CSS pixels. */
export const HANDLE_PX = 8;

/** The halo's width, in CSS pixels. */
export const HALO_PX = 3;

/** A guide's cross, in CSS pixels. */
export const GUIDE_MARK_PX = 5;

/** A brick's corners, in board units (the bricks' shader's RADIUS), and a note's (NOTE_RADIUS). */
export const BRICK_RADIUS = 8;
export const NOTE_CORNER_RADIUS = 2;

/**
 * DeviceBox
 *
 * Usage:  a rectangle in device pixels, from (x0, y0) to (x1, y1), x0 ≤ x1 and y0 ≤ y1.
 */
export interface DeviceBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * CssRect
 *
 * Usage:  a rectangle on the screen, in CSS pixels.
 */
export interface CssRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Outline
 *
 * Usage:  a rounded rectangle drawn with a line inside its edge. Fields: box, its outer edge;
 *         radius, its outer corners; line, the line's width; all in device pixels.
 */
export interface Outline {
  box: DeviceBox;
  radius: number;
  line: number;
}

/**
 * lineWidth
 *
 * Args:    css: a line's width in CSS pixels; ratio: device pixels per CSS pixel
 * Returns: its width in whole device pixels, one at least (1.5 px: 2 at ratios 1, 1.25 and 1.5,
 * 3 at 2)
 */
export function lineWidth(css: number, ratio: number): number {
  return Math.max(1, Math.round(css * ratio));
}

/**
 * brickRadius
 *
 * Args:    rect: a brick on the screen, in CSS pixels; scale: screen pixels per board unit; shape:
 *          its shape
 * Returns: its corners' radius on the screen, in CSS pixels: 8 units (2 for a note), at most half
 * its smaller side (as the bricks' shader draws them)
 */
export function brickRadius(rect: CssRect, scale: number, shape = SHAPE_RECTANGLE): number {
  const radius = shape === SHAPE_NOTE ? NOTE_CORNER_RADIUS : BRICK_RADIUS;

  return Math.min(radius * scale, rect.width / 2, rect.height / 2);
}

/**
 * frameOutline
 *
 * Args:    rect: the brick (or the rectangle holding several), in CSS pixels; ratio: device
 *          pixels per CSS pixel
 * Returns: its frame: a line of FRAME_LINE_PX whose inner edge lies FRAME_GAP_PX outside it, each
 * edge on the pixel grid, its corners square (as eraser.io's, whatever the brick's own)
 */
export function frameOutline(rect: CssRect, ratio: number): Outline {
  const line = lineWidth(FRAME_LINE_PX, ratio);
  const gap = FRAME_GAP_PX * ratio;
  const inner = {
    x0: Math.round(rect.x * ratio - gap),
    y0: Math.round(rect.y * ratio - gap),
    x1: Math.round((rect.x + rect.width) * ratio + gap),
    y1: Math.round((rect.y + rect.height) * ratio + gap),
  };

  return {
    box: { x0: inner.x0 - line, y0: inner.y0 - line, x1: inner.x1 + line, y1: inner.y1 + line },
    radius: 0,
    line,
  };
}

/**
 * handleBoxes
 *
 * Args:    frame: a brick's frame (frameOutline); ratio: device pixels per CSS pixel
 * Returns: its four handles' boxes, in the order nw, ne, se, sw: discs HANDLE_PX across on whole
 * device pixels, centred on the frame's line at its corners (the sides have none: they are
 * grabbed along their length). Their diameter has the line's parity, so a disc is centred
 * exactly on the corner
 */
export function handleBoxes(frame: Outline, ratio: number): DeviceBox[] {
  let side = Math.round(HANDLE_PX * ratio);

  if ((side - frame.line) % 2 !== 0) {
    side += 1;
  }

  // The line's centre on each side
  const half = frame.line / 2;
  const left = frame.box.x0 + half;
  const right = frame.box.x1 - half;
  const top = frame.box.y0 + half;
  const bottom = frame.box.y1 - half;
  const at = (x: number, y: number): DeviceBox => {
    const x0 = Math.round(x - side / 2);
    const y0 = Math.round(y - side / 2);
    return { x0, y0, x1: x0 + side, y1: y0 + side };
  };

  return [at(left, top), at(right, top), at(right, bottom), at(left, bottom)];
}

/**
 * haloOutline
 *
 * Args:    rect: the hovered brick, in CSS pixels; radius: its corners; ratio
 * Returns: its halo: HALO_PX around its edge, following it exactly (not on the pixel grid, as the
 * brick's own edge is not), its corners the brick's grown by the halo
 */
export function haloOutline(rect: CssRect, radius: number, ratio: number): Outline {
  const halo = HALO_PX * ratio;

  return {
    box: {
      x0: rect.x * ratio - halo,
      y0: rect.y * ratio - halo,
      x1: (rect.x + rect.width) * ratio + halo,
      y1: (rect.y + rect.height) * ratio + halo,
    },
    radius: radius * ratio + halo,
    line: halo,
  };
}

/**
 * snappedBox
 *
 * Args:    rect: a rectangle in CSS pixels; ratio
 * Returns: it in device pixels, each edge on the pixel grid
 */
export function snappedBox(rect: CssRect, ratio: number): DeviceBox {
  return {
    x0: Math.round(rect.x * ratio),
    y0: Math.round(rect.y * ratio),
    x1: Math.round((rect.x + rect.width) * ratio),
    y1: Math.round((rect.y + rect.height) * ratio),
  };
}

/**
 * exactBox
 *
 * Args:    rect: a rectangle in CSS pixels; ratio
 * Returns: it in device pixels, where it is (a brick's own edge, which its shader smooths)
 */
export function exactBox(rect: CssRect, ratio: number): DeviceBox {
  return {
    x0: rect.x * ratio,
    y0: rect.y * ratio,
    x1: (rect.x + rect.width) * ratio,
    y1: (rect.y + rect.height) * ratio,
  };
}

/**
 * guideBox
 *
 * Args:
 *   - axis:     'x' for a vertical guide (a shared x), 'y' for a horizontal one
 *   - at:       where it lies across, in CSS pixels
 *   - from, to: its ends along, in CSS pixels
 *   - ratio
 *
 * Returns: the guide's line, THIN_LINE_PX on whole device pixels, centred on `at` as nearly as
 * the pixel grid allows
 */
export function guideBox(
  axis: 'x' | 'y',
  at: number,
  from: number,
  to: number,
  ratio: number,
): DeviceBox {
  const line = lineWidth(THIN_LINE_PX, ratio);
  const across0 = Math.round(at * ratio - line / 2);
  const along0 = Math.round(Math.min(from, to) * ratio);
  const along1 = Math.round(Math.max(from, to) * ratio);

  return axis === 'x'
    ? { x0: across0, y0: along0, x1: across0 + line, y1: along1 }
    : { x0: along0, y0: across0, x1: along1, y1: across0 + line };
}

/**
 * crossSegments
 *
 * Args:    x, y: the cross's centre, in device pixels; ratio
 * Returns: its two strokes, GUIDE_MARK_PX across, as segments [x0, y0, x1, y1] in device pixels
 */
export function crossSegments(x: number, y: number, ratio: number): [number[], number[]] {
  const half = (GUIDE_MARK_PX * ratio) / 2;

  return [
    [x - half, y - half, x + half, y + half],
    [x - half, y + half, x + half, y - half],
  ];
}
