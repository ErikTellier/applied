// The work lines' shapes, in device pixels (docs/specs/overlay-lines.md): the selection's frame
// and handles, the hover's halo, the selection rectangle, the guides and their crosses, as the
// overlay's shader draws them. Pure, so the rules that keep them sharp are tested without a GPU:
// a line is a whole number of device pixels; the edges of a sharp shape lie on the device's
// pixel grid; the frame is square cornered (docs/specs/selection-frame.md); a handle is a disc
// centred on the frame's corner.
import { FLIP_ACROSS, FLIP_DOWN } from '@applied/contracts/style-more';
import { SHAPE_NOTE, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import { outline, type LookBox } from '@applied/contracts/look';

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

// How many segments a figure's rounded corner is drawn in, around its halo
const ARC_STEPS = 6;

/**
 * figureHalo
 *
 * Args:    box: a figure's brick's box, in board units; look: its packed look (a figure,
 *          docs/specs/more-shapes.md); rect: the same box on the screen, in CSS pixels; ratio: device
 *          pixels per CSS pixel; angle: how far it is turned, in turns; flip: its FLIP_ bits
 *          (docs/specs/inspector-looks.md, item 6), flipped in its box before it is turned
 * Returns: the halo's segments, [x0, y0, x1, y1] in device pixels, turned: the line HALO_PX wide
 *          around the figure's own outline, its centre HALO_PX / 2 outside it, its corners
 *          rounded about the figure's (the outline's shrunk polygon grown by its radius and that),
 *          a star's valleys where its edges moved out meet
 * Purpose: a triangle's halo follows the triangle rather than its box
 */
export function figureHalo(
  box: LookBox,
  look: number,
  rect: CssRect,
  ratio: number,
  angle = 0,
  flip = 0,
): number[][] {
  const scale = box.width > 0 ? (rect.width * ratio) / box.width : ratio;
  const { inner, radius } = outline(box, look);
  const grow = radius * scale + (HALO_PX * ratio) / 2;
  const centre = {
    x: (rect.x + rect.width / 2) * ratio,
    y: (rect.y + rect.height / 2) * ratio,
  };
  const turn = angle * Math.PI * 2;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // The shrunk polygon in device pixels, its repeated vertices (a vanished edge) dropped
  const points: { x: number; y: number }[] = [];

  for (const v of inner) {
    const p = {
      x: (v.x - box.x) * scale + rect.x * ratio,
      y: (v.y - box.y) * scale + rect.y * ratio,
    };
    const last = points[points.length - 1];

    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) {
      points.push(p);
    }
  }

  while (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];

    if (!first || !last || Math.hypot(first.x - last.x, first.y - last.y) > 1e-6) {
      break;
    }

    points.pop();
  }

  const turned = (x: number, y: number): [number, number] => {
    const dx = (x - centre.x) * ((flip & FLIP_ACROSS) === 0 ? 1 : -1);
    const dy = (y - centre.y) * ((flip & FLIP_DOWN) === 0 ? 1 : -1);
    return [centre.x + dx * c - dy * s, centre.y + dx * s + dy * c];
  };
  // The polygon's outward normal of the edge from a to b: clockwise on the screen (y down)
  const normal = (a: { x: number; y: number }, b: { x: number; y: number }): [number, number] => {
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    return [(b.y - a.y) / l, -(b.x - a.x) / l];
  };
  const out: number[][] = [];
  const n = points.length;

  if (n < 2) {
    // Shrunk to a point: a circle of segments about it
    const p = points[0] ?? centre;

    for (let k = 0; k < ARC_STEPS * 4; k += 1) {
      const t0 = (k / (ARC_STEPS * 4)) * Math.PI * 2;
      const t1 = ((k + 1) / (ARC_STEPS * 4)) * Math.PI * 2;
      out.push([
        ...turned(p.x + Math.cos(t0) * grow, p.y + Math.sin(t0) * grow),
        ...turned(p.x + Math.cos(t1) * grow, p.y + Math.sin(t1) * grow),
      ]);
    }

    return out;
  }

  // A vertex turned inward (a star's valley, docs/specs/more-shapes.md) is where its two edges'
  // lines moved out meet: no arc there, the edges ending at that point
  const corner = (k: number): { inward: boolean; join: [number, number] } => {
    const a = points[(k + n - 1) % n] ?? centre;
    const b = points[k] ?? centre;
    const c = points[(k + 1) % n] ?? centre;
    const inward = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 0;
    const [nx, ny] = normal(a, b);
    const [mx, my] = normal(b, c);
    const scale = grow / (1 + nx * mx + ny * my);
    return { inward, join: [b.x + (nx + mx) * scale, b.y + (ny + my) * scale] };
  };

  for (let i = 0; i < n; i += 1) {
    const a = points[i] ?? centre;
    const b = points[(i + 1) % n] ?? centre;
    const after = points[(i + 2) % n] ?? centre;
    const [nx, ny] = normal(a, b);
    const start = corner(i);
    const end = corner((i + 1) % n);
    // The edge moved out, then the corner at b rounded from this edge's normal to the next's
    out.push([
      ...(start.inward ? turned(...start.join) : turned(a.x + nx * grow, a.y + ny * grow)),
      ...(end.inward ? turned(...end.join) : turned(b.x + nx * grow, b.y + ny * grow)),
    ]);

    if (end.inward) {
      continue;
    }

    const [mx, my] = normal(b, after);
    const from = Math.atan2(ny, nx);
    let sweep = Math.atan2(my, mx) - from;

    while (sweep < 0) {
      sweep += Math.PI * 2;
    }

    for (let k = 0; k < ARC_STEPS; k += 1) {
      const t0 = from + (sweep * k) / ARC_STEPS;
      const t1 = from + (sweep * (k + 1)) / ARC_STEPS;
      out.push([
        ...turned(b.x + Math.cos(t0) * grow, b.y + Math.sin(t0) * grow),
        ...turned(b.x + Math.cos(t1) * grow, b.y + Math.sin(t1) * grow),
      ]);
    }
  }

  return out;
}
