// A brick's look (docs/specs/shape-settings.md): a rectangle's corners, slant and points, and the
// fill's opacity of the shapes that have a fill. A pill, a parallelogram, a hexagon, a dot and a
// see-through circle come out of the bricks that exist, drawn by the same shader. The look is a small
// number on the brick (0 for today's look); its outline is a pure function of the brick's box and that
// number, written once here and once in Rust (crates/applied-contracts/src/look.rs), so the page that
// draws, hits and reaches a shape and the server that paints its pictures agree. The shared fixtures
// (fixtures/looks.json) hold the cases both test suites check.
//
// The outline is a convex polygon of 4 vertices (a rectangle, slanted or not) or 6 (with points),
// or a figure's (docs/specs/more-shapes.md: 3 for a triangle), its corners rounded: the shape is
// every point within the corner radius of the polygon shrunk by that radius. The radius is held to
// the distance from the box's centre to the nearest edge, so the shrunk polygon is never empty.
//
// Free values (docs/specs/free-values.md): a look whose bit 31 is set holds its values themselves
// rather than indexes: the corners' radius (bits 0–6: 0 to 63 units, 64 a pill), the slant (bits
// 7–13: −40 to 40 % of the height, stored plus 40), the points (bits 14–19: 0 to 50 % of the
// height) and the fill's transparency (bits 20–26: 0 to 100 %, so that 0 is opaque). Bits 27–30
// hold a figure (docs/specs/more-shapes.md), 0 for none: a figure's look is always free. A look of 9
// bits or less is read as before, so no brick is rewritten.

import {
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
} from './board.brick.js';

/** The look of every brick before shape settings: default corners, no slant, no points, opaque. */
export const NO_LOOK = 0;

/** The corners of a rectangle: as today (8 units), square, large (16), a pill (half its height). */
export const CORNERS_DEFAULT = 0;
export const CORNERS_SQUARE = 1;
export const CORNERS_LARGE = 2;
export const CORNERS_PILL = 3;

/** The corner radius of each corners setting but the pill's, in board units. */
export const CORNER_RADII = [8, 0, 16] as const;

/**
 * The slants by index, as a share of the height: the top edge slides right by that much and the
 * bottom edge left (left and right for a negative slant), the brick's box kept.
 */
export const SLANTS = [0, 0.15, 0.3, -0.15, -0.3] as const;

/** The points by index, as a share of the height: how deep the left and right ends point. */
export const POINTS = [0, 0.15, 0.25, 0.5] as const;

/** The fill's opacities by index; the border and the text stay opaque. */
export const OPACITIES = [1, 0.75, 0.5, 0.25] as const;

/** The least side of a rectangle or an ellipse (docs/specs/shape-settings.md, item 5). */
export const MIN_SHAPE_SIDE = 8;

/**
 * Look
 *
 * Usage:  a look's fields, each an index: corners (CORNERS_*), slant (into SLANTS), points (into
 *         POINTS) and opacity (into OPACITIES).
 */
export interface Look {
  corners: number;
  slant: number;
  points: number;
  opacity: number;
}

/** The look of every brick before: all four settings at 0. */
export const DEFAULT_LOOK: Look = { corners: 0, slant: 0, points: 0, opacity: 0 };

const CORNERS_BITS = 3;
const SLANT_SHIFT = 2;
const SLANT_BITS = 7;
const POINTS_SHIFT = 5;
const POINTS_BITS = 3;
const OPACITY_SHIFT = 7;
const OPACITY_BITS = 3;

/** The largest packed look: 9 bits. */
export const MAX_LOOK = (1 << 9) - 1;

/**
 * packLook
 *
 * Args:    look: its fields, each in its range
 * Returns: the look packed: corners at bits 0–1, slant at 2–4, points at 5–6, opacity at 7–8
 */
export function packLook(look: Look): number {
  return (
    look.corners |
    (look.slant << SLANT_SHIFT) |
    (look.points << POINTS_SHIFT) |
    (look.opacity << OPACITY_SHIFT)
  );
}

/**
 * unpackLook
 *
 * Args:    value: a packed look, as isLook accepts it
 * Returns: its fields
 */
export function unpackLook(value: number): Look {
  return {
    corners: value & CORNERS_BITS,
    slant: (value >>> SLANT_SHIFT) & SLANT_BITS,
    points: (value >>> POINTS_SHIFT) & POINTS_BITS,
    opacity: (value >>> OPACITY_SHIFT) & OPACITY_BITS,
  };
}

/** The bit marking a look of free values, and the ranges of its values. */
export const FREE_LOOK = 0x8000_0000;
export const MAX_RADIUS = 63;
export const PILL_RADIUS = 64;
export const MAX_SLANT = 40;
export const MAX_POINTS = 50;

/**
 * A rectangle's figures (docs/specs/more-shapes.md), in a free look's bits 27–30: none (its
 * outline of corners, slant and points), then each figure built so far, 1 to MAX_FIGURE.
 */
export const FIGURE_SHIFT = 27;
export const FIGURE_NONE = 0;
export const FIGURE_TRIANGLE = 1;
export const FIGURE_STAR = 2;
export const FIGURE_CROSS = 3;
export const FIGURE_ARROW = 4;
export const FIGURE_CALLOUT = 5;
export const FIGURE_DOCUMENT = 6;
export const FIGURE_CYLINDER = 7;
export const FIGURE_CLOUD = 8;
export const MAX_FIGURE = FIGURE_CLOUD;

/**
 * figureRounds
 *
 * Args:    figure: a figure, FIGURE_NONE for none
 * Returns: whether the corners' radius rounds it: today's outline and the polygon figures, not
 *          the curved ones (the document, the cylinder, the cloud), which have no corner to round
 */
export function figureRounds(figure: number): boolean {
  return figure < FIGURE_DOCUMENT;
}

// The figures drawn by one polygon each (docs/specs/more-shapes.md): their curves sampled, so the
// page, the server and the GPU share one outline. A document's bottom is a wave of this depth (a
// share of its height) in so many steps; a cylinder's ends are half ellipses in so many steps; a
// cloud is so many bumps, its outline sampled in so many steps, its valleys at this share of its
// box's half sides
const WAVE_DEPTH = 0.08;
const WAVE_STEPS = 24;
const CAP_STEPS = 16;
const CLOUD_BUMPS = 8;
const CLOUD_STEPS = 48;
const CLOUD_VALLEY = 0.82;

/**
 * cylinderCap
 *
 * Args:    width, height: a cylinder's box
 * Returns: its ends' half height: a sixth of its height, a quarter of its width at most
 */
export function cylinderCap(width: number, height: number): number {
  return Math.min(height / 6, width / 4);
}

// How far an arrow's head reaches into its box: 45 % of its width, 60 % of its height at most
function arrowHead(width: number, height: number): number {
  return Math.min(0.45 * width, 0.6 * height);
}

// A figure's polygon fitted to a box, clockwise on the screen (y down): an arrow pointing right,
// a callout's box with its tail down at the left, a document with its wavy bottom, a cylinder
// with its two ends, a cloud of CLOUD_BUMPS bumps
function shapePoints(figure: number, box: LookBox): LookPoint[] {
  const { x, y, width: w, height: h } = box;
  const point = (px: number, py: number): LookPoint => ({ x: px, y: py });

  if (figure === FIGURE_ARROW) {
    const base = x + w - arrowHead(w, h);
    return [
      point(x, y + h / 4),
      point(base, y + h / 4),
      point(base, y),
      point(x + w, y + h / 2),
      point(base, y + h),
      point(base, y + (3 * h) / 4),
      point(x, y + (3 * h) / 4),
    ];
  }

  if (figure === FIGURE_CALLOUT) {
    const bottom = y + 0.8 * h;
    return [
      point(x, y),
      point(x + w, y),
      point(x + w, bottom),
      point(x + 0.4 * w, bottom),
      point(x + 0.15 * w, y + h),
      point(x + 0.2 * w, bottom),
      point(x, bottom),
    ];
  }

  if (figure === FIGURE_DOCUMENT) {
    const wave = Array.from({ length: WAVE_STEPS + 1 }, (_, i) => {
      const u = 1 - i / WAVE_STEPS;
      const v = 1 - WAVE_DEPTH + WAVE_DEPTH * Math.sin(2 * Math.PI * u);
      return point(x + u * w, y + v * h);
    });
    return [point(x, y), point(x + w, y), ...wave];
  }

  if (figure === FIGURE_CYLINDER) {
    const cap = cylinderCap(w, h);
    const end = (centreY: number, from: number): LookPoint[] =>
      Array.from({ length: CAP_STEPS + 1 }, (_, i) => {
        const angle = from + (Math.PI * i) / CAP_STEPS;
        return point(x + w / 2 + (w / 2) * Math.cos(angle), centreY + cap * Math.sin(angle));
      });
    return [...end(y + cap, Math.PI), ...end(y + h - cap, 0)];
  }

  // A cloud: a bump every CLOUD_STEPS / CLOUD_BUMPS steps, from its top, so it reaches its box's
  // four sides
  return Array.from({ length: CLOUD_STEPS }, (_, i) => {
    const turn = (2 * Math.PI * i) / CLOUD_STEPS;
    const angle = turn - Math.PI / 2;
    const reach = CLOUD_VALLEY + (1 - CLOUD_VALLEY) * Math.abs(Math.cos((CLOUD_BUMPS / 2) * turn));
    return point(
      x + w / 2 + (w / 2) * reach * Math.cos(angle),
      y + h / 2 + (h / 2) * reach * Math.sin(angle),
    );
  });
}

// A cross (docs/specs/more-shapes.md):

// A five-point star (docs/specs/more-shapes.md): its valleys at this share of its points' reach
// from the centre (a regular star's, (3 − √5) / 2), and its box's half width and its reach below
// the centre, as shares of that reach: a point up, so the star is less tall than its points' circle
const STAR_VALLEY = (3 - Math.sqrt(5)) / 2;
const STAR_HALF_WIDTH = Math.cos(Math.PI / 10);
const STAR_BELOW = Math.sin((3 * Math.PI) / 10);

// A cross (docs/specs/more-shapes.md): its twelve vertices clockwise on the screen from its top
// arm's left, each arm a third of the box across, moved in by `inset` (its rounded outline's inside
// for an inset of the radius: the arms that much narrower and shorter)
function crossPoints(box: LookBox, inset: number): LookPoint[] {
  const { x, y, width: w, height: h } = box;
  const [left, a, b, right] = [
    x + inset,
    x + w / 3 + inset,
    x + (2 * w) / 3 - inset,
    x + w - inset,
  ];
  const [top, c, d, bottom] = [
    y + inset,
    y + h / 3 + inset,
    y + (2 * h) / 3 - inset,
    y + h - inset,
  ];

  return [
    { x: a, y: top },
    { x: b, y: top },
    { x: b, y: c },
    { x: right, y: c },
    { x: right, y: d },
    { x: b, y: d },
    { x: b, y: bottom },
    { x: a, y: bottom },
    { x: a, y: d },
    { x: left, y: d },
    { x: left, y: c },
    { x: a, y: c },
  ];
}

// A star fitted to a box: its ten vertices clockwise on the screen from its top point, a point
// then a valley, the star's own box stretched to the box
function starPoints(box: LookBox): LookPoint[] {
  return Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const reach = i % 2 === 0 ? 1 : STAR_VALLEY;
    const u = Math.cos(angle) * reach;
    const v = Math.sin(angle) * reach;

    return {
      x: box.x + ((u + STAR_HALF_WIDTH) / (2 * STAR_HALF_WIDTH)) * box.width,
      y: box.y + ((v + 1) / (1 + STAR_BELOW)) * box.height,
    };
  });
}

/**
 * figureOf
 *
 * Args:    look: a packed look
 * Returns: its figure, FIGURE_NONE for a look of indexes or without one
 */
export function figureOf(look: number): number {
  return (look & FREE_LOOK) === 0 ? FIGURE_NONE : (look >>> FIGURE_SHIFT) & 15;
}

/**
 * LookValues
 *
 * Usage:  a look's values: the corners' radius in board units (null for a pill), the slant and
 *         the points as shares of the height, the fill's opacity from 0 to 1.
 */
export interface LookValues {
  radius: number | null;
  slant: number;
  points: number;
  opacity: number;
}

/**
 * FreeLook
 *
 * Usage:  a free look's values as the inspector and the agents give them: the radius in whole
 *         units (PILL_RADIUS for a pill), the slant and the points in whole percents of the
 *         height, the fill's opacity in whole percents; a figure (docs/specs/more-shapes.md),
 *         absent for none, whose slant and points are unused.
 */
export interface FreeLook {
  radius: number;
  slant: number;
  points: number;
  opacity: number;
  figure?: number;
}

/**
 * freeLookOf
 *
 * Args:    look: a packed look, of indexes or of free values
 * Returns: its values in whole numbers, as FreeLook holds them
 * Purpose: the inspector shows any look as numbers, the presets among them
 */
export function freeLookOf(look: number): FreeLook {
  if ((look & FREE_LOOK) !== 0) {
    const figure = figureOf(look);

    return {
      radius: look & 127,
      slant: ((look >>> 7) & 127) - MAX_SLANT,
      points: (look >>> 14) & 63,
      opacity: 100 - ((look >>> 20) & 127),
      ...(figure === FIGURE_NONE ? {} : { figure }),
    };
  }

  const { corners, slant, points, opacity } = unpackLook(look);

  return {
    radius: corners === CORNERS_PILL ? PILL_RADIUS : (CORNER_RADII[corners] ?? 8),
    slant: Math.round((SLANTS[slant] ?? 0) * 100),
    points: Math.round((POINTS[points] ?? 0) * 100),
    opacity: Math.round((OPACITIES[opacity] ?? 1) * 100),
  };
}

/**
 * packFreeLook
 *
 * Args:    look: its values, each held to its range and rounded
 * Returns: the look packed: of indexes when every value is one of the presets and there is no
 *          figure (0 for today's look), so a look set from the presets is stored as it was before;
 *          else a free look
 */
export function packFreeLook(look: FreeLook): number {
  const hold = (value: number, low: number, high: number): number =>
    Math.min(high, Math.max(low, Math.round(Number.isFinite(value) ? value : low)));
  const radius = hold(look.radius, 0, PILL_RADIUS);
  const slant = hold(look.slant, -MAX_SLANT, MAX_SLANT);
  const points = hold(look.points, 0, MAX_POINTS);
  const opacity = hold(look.opacity, 0, 100);
  const figure = hold(look.figure ?? FIGURE_NONE, FIGURE_NONE, MAX_FIGURE);

  const corners = radius === PILL_RADIUS ? CORNERS_PILL : CORNER_RADII.indexOf(radius as 8);
  const slantAt = SLANTS.findIndex((share) => Math.round(share * 100) === slant);
  const pointsAt = POINTS.findIndex((share) => Math.round(share * 100) === points);
  const opacityAt = OPACITIES.findIndex((share) => Math.round(share * 100) === opacity);

  if (figure === FIGURE_NONE && corners >= 0 && slantAt >= 0 && pointsAt >= 0 && opacityAt >= 0) {
    return packLook({ corners, slant: slantAt, points: pointsAt, opacity: opacityAt });
  }

  return (
    (FREE_LOOK |
      radius |
      ((slant + MAX_SLANT) << 7) |
      (points << 14) |
      ((100 - opacity) << 20) |
      (figure << FIGURE_SHIFT)) >>>
    0
  );
}

/**
 * lookValues
 *
 * Args:    look: a packed look, of indexes or of free values
 * Returns: its values, as the outline and the opacity use them
 */
export function lookValues(look: number): LookValues {
  const free = freeLookOf(look);

  return {
    radius: free.radius === PILL_RADIUS ? null : free.radius,
    slant: free.slant / 100,
    points: free.points / 100,
    opacity: free.opacity / 100,
  };
}

/**
 * isLook
 *
 * Args:    value: anything
 * Returns: whether it is a packed look: an integer from 0 to MAX_LOOK whose slant is one of SLANTS,
 *          or a free look whose values are in their ranges and whose figure is one built
 */
export function isLook(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return false;
  }

  if (value <= MAX_LOOK) {
    return unpackLook(value).slant < SLANTS.length;
  }

  if (value > 0xffff_ffff || value < FREE_LOOK || figureOf(value) > MAX_FIGURE) {
    return false;
  }

  const free = freeLookOf(value);

  return (
    free.radius <= PILL_RADIUS &&
    Math.abs(free.slant) <= MAX_SLANT &&
    free.points <= MAX_POINTS &&
    free.opacity >= 0
  );
}

/**
 * lookRule
 *
 * Args:    shape: a brick's shape; look: its packed look, as isLook accepts it
 * Returns: why the shape cannot have that look, or undefined when it can: corners, slant and points
 *          only on a rectangle, corners alone on a frame (frameRadius); an opacity only on a rectangle, an ellipse, a diamond, a note or a
 *          frame
 */
export function lookRule(shape: number, look: number): string | undefined {
  if (shape === SHAPE_FRAME) {
    const { slant, points, figure } = freeLookOf(look);
    return slant !== 0 || points !== 0 || figure !== undefined
      ? 'a frame has corners, but no slant nor points'
      : undefined;
  }

  if (hasOutline(look) && shape !== SHAPE_RECTANGLE) {
    return 'only a rectangle has corners, a slant or points';
  }

  if (opacityOf(look) !== 1 && !FILLED.has(shape)) {
    return 'this shape has no fill opacity';
  }

  return undefined;
}

// The shapes whose fill may be seen through
const FILLED = new Set([SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_DIAMOND, SHAPE_NOTE, SHAPE_FRAME]);

/**
 * minSideOf
 *
 * Args:    shape: a brick's shape
 * Returns: its least side: MIN_SHAPE_SIDE for a rectangle or an ellipse, undefined for the others,
 *          which keep the brick's (MIN_BRICK_SIDE, or none for a free text, a stroke or an icon)
 */
export function minSideOf(shape: number): number | undefined {
  return shape === SHAPE_RECTANGLE || shape === SHAPE_ELLIPSE ? MIN_SHAPE_SIDE : undefined;
}

/**
 * hasOutline
 *
 * Args:    look: a packed look
 * Returns: whether a rectangle with it is drawn other than today: its corners, slant or points set,
 *          or a figure
 */
export function hasOutline(look: number): boolean {
  if ((look & FREE_LOOK) === 0) {
    return (look & ((1 << OPACITY_SHIFT) - 1)) !== 0;
  }

  const { radius, slant, points, figure } = freeLookOf(look);
  return radius !== 8 || slant !== 0 || points !== 0 || figure !== undefined;
}

/**
 * frameRadius
 *
 * Args:    radius: a frame's look's radius, or the one its corners are drawn with
 * Returns: the other one: 0 and 8 exchanged, the rest as they are
 * Purpose: a look without corners means 8 units, a rectangle's, but a frame without any is square
 *          (docs/specs/mcp-visual-settings.md): so the frames already drawn stay as they are, and a
 *          frame may still have corners of 8
 */
export function frameRadius(radius: number): number {
  return radius === 8 ? 0 : radius === 0 ? 8 : radius;
}

/**
 * drawnLook
 *
 * Args:    shape: a brick's; look: its packed look
 * Returns: the look outline() and anchorOn() draw it by, or undefined when it is drawn as a brick
 *          without one: a rectangle's is its own, a frame's has the radius its corners are drawn with
 */
export function drawnLook(shape: number, look: number): number | undefined {
  if ((shape !== SHAPE_RECTANGLE && shape !== SHAPE_FRAME) || !hasOutline(look)) {
    return undefined;
  }

  if (shape === SHAPE_RECTANGLE) {
    return look;
  }

  const free = freeLookOf(look);
  return packFreeLook({ ...free, radius: frameRadius(free.radius) });
}

/**
 * figureTextBox
 *
 * Args:    box: a rectangle's box; look: its packed look
 * Returns: the box its text lies in (docs/specs/more-shapes.md): a triangle's the largest
 *          rectangle it holds of the box's proportions, half its width and height on its base; a
 *          star's from the line of its upper valleys to its lower valley, as wide as its side
 *          valleys; a cross's its bar across; the whole box for a rectangle without a figure
 */
export function figureTextBox(box: LookBox, look: number): LookBox {
  const { x, y, width: w, height: h } = box;
  const figure = figureOf(look);

  // An arrow's: its shaft. A callout's: its box above its tail. A document's: above its wave. A
  // cylinder's: under its top's rim, above its bottom. A cloud's: the rectangle its valleys hold
  if (figure === FIGURE_ARROW) {
    return { x, y: y + h / 4, width: w - arrowHead(w, h), height: h / 2 };
  }

  if (figure === FIGURE_CALLOUT) {
    return { x, y, width: w, height: 0.8 * h };
  }

  if (figure === FIGURE_DOCUMENT) {
    return { x, y, width: w, height: (1 - 2 * WAVE_DEPTH) * h };
  }

  if (figure === FIGURE_CYLINDER) {
    const cap = cylinderCap(w, h);
    return { x, y: y + 2 * cap, width: w, height: h - 3 * cap };
  }

  if (figure === FIGURE_CLOUD) {
    const share = CLOUD_VALLEY / Math.SQRT2;
    return {
      x: x + (w * (1 - share)) / 2,
      y: y + (h * (1 - share)) / 2,
      width: w * share,
      height: h * share,
    };
  }

  // A cross's: its bar across, the whole width and its middle third
  if (figureOf(look) === FIGURE_CROSS) {
    return { x: box.x, y: box.y + box.height / 3, width: box.width, height: box.height / 3 };
  }

  if (figureOf(look) === FIGURE_STAR) {
    // From the line of its upper valleys down to its lower valley, as wide as its side valleys:
    // the largest rectangle it holds, a share STAR_VALLEY of its box each way
    const half = STAR_VALLEY * Math.cos(Math.PI / 10);
    const top = -Math.sin(Math.PI / 10);
    const across = box.width / (2 * STAR_HALF_WIDTH);
    const down = box.height / (1 + STAR_BELOW);

    return {
      x: box.x + (STAR_HALF_WIDTH - half) * across,
      y: box.y + (top + 1) * down,
      width: 2 * half * across,
      height: (STAR_VALLEY - top) * down,
    };
  }

  if (figureOf(look) === FIGURE_TRIANGLE) {
    return {
      x: box.x + box.width / 4,
      y: box.y + box.height / 2,
      width: box.width / 2,
      height: box.height / 2,
    };
  }

  return { ...box };
}

/**
 * opacityOf
 *
 * Args:    look: a packed look
 * Returns: the fill's opacity, from 0 to 1
 */
export function opacityOf(look: number): number {
  return (look & FREE_LOOK) === 0
    ? (OPACITIES[(look >>> OPACITY_SHIFT) & OPACITY_BITS] ?? 1)
    : lookValues(look).opacity;
}

/** A point, in board units. */
export interface LookPoint {
  x: number;
  y: number;
}

/** A brick's box, in board units. */
export interface LookBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Outline
 *
 * Usage:  a rectangle's outline: its polygon's vertices clockwise on the screen (y down) from the
 *         top left (a triangle's from its apex), 3, 4 or 6, and the corner radius; the shape is every point within `radius` of
 *         `inner`, the polygon shrunk by `radius` (as many vertices, some of them equal when an
 *         edge vanishes).
 */
export interface Outline {
  points: LookPoint[];
  inner: LookPoint[];
  radius: number;
}

/**
 * outline
 *
 * Args:    box: a rectangle's box; look: its packed look
 * Returns: its outline. The slant takes |slant| × height off the width and shears the rest, the
 *          points are at most half the remaining width deep, the radius is held to the polygon's
 *          inradius (a pill's is half its shorter side). A triangle (docs/specs/more-shapes.md) is
 *          its apex at the top's middle and the bottom's two corners, its slant and points unused.
 */
export function outline(box: LookBox, look: number): Outline {
  const values = lookValues(look);
  const { x, y, width: w, height: h } = box;
  const figure = figureOf(look);

  // An arrow, a callout, a document, a cylinder, a cloud: the polygon of its box, its inside the
  // polygon of its box shrunk by the radius on every side. The radius rounds an arrow's and a
  // callout's corners, at most a sixth of the shorter side; the curved ones have none
  if (figure >= FIGURE_ARROW) {
    const wanted = values.radius ?? Math.min(w, h) / 2;
    const most = figureRounds(figure) ? Math.min(w, h) / 6 : 0;
    const radius = Math.max(0, Math.min(wanted, most));
    const inner = shapePoints(figure, {
      x: x + radius,
      y: y + radius,
      width: w - 2 * radius,
      height: h - 2 * radius,
    });
    return { points: shapePoints(figure, box), inner, radius };
  }

  // A cross: its outer corners rounded by the radius, held to a sixth of the shorter side so its
  // arms keep a width; its inner corners stay sharp
  if (figure === FIGURE_CROSS) {
    const wanted = values.radius ?? Math.min(w, h) / 2;
    const radius = Math.max(0, Math.min(wanted, Math.min(w, h) / 6));
    return { points: crossPoints(box, 0), inner: crossPoints(box, radius), radius };
  }

  // A star: its points rounded by the radius, held to a quarter of the shorter side; the star
  // drawn round them is its box's, shrunk by the radius on every side
  if (figure === FIGURE_STAR) {
    const wanted = values.radius ?? Math.min(w, h) / 2;
    const radius = Math.max(0, Math.min(wanted, Math.min(w, h) / 4));
    const inner = starPoints({
      x: x + radius,
      y: y + radius,
      width: w - 2 * radius,
      height: h - 2 * radius,
    });
    return { points: starPoints(box), inner, radius };
  }

  const share = figure === FIGURE_NONE ? values.slant : 0;
  const lean = Math.min(Math.abs(share) * h, w / 2);
  const wide = w - lean;
  const deep = figure === FIGURE_NONE ? Math.min(values.points * h, wide / 2) : 0;
  // The polygon before the shear, in the brick's own units
  const local: [number, number][] =
    figure === FIGURE_TRIANGLE
      ? [
          [w / 2, 0],
          [w, h],
          [0, h],
        ]
      : deep > 0
        ? [
            [deep, 0],
            [wide - deep, 0],
            [wide, h / 2],
            [wide - deep, h],
            [deep, h],
            [0, h / 2],
          ]
        : [
            [0, 0],
            [wide, 0],
            [wide, h],
            [0, h],
          ];
  // A positive slant moves the top right, a negative one the bottom
  const shear = (v: number): number =>
    share > 0 ? lean * (1 - v / h) : share < 0 ? lean * (v / h) : 0;
  const vertices = local.map(([u, v]) => ({ x: x + u + shear(v), y: y + v }));
  const centre = { x: x + w / 2, y: y + h / 2 };
  const inradius = Math.min(
    ...vertices.map((a, i) => distanceToLine(centre, a, at(vertices, (i + 1) % vertices.length))),
  );
  const wanted = values.radius ?? Math.min(wide, h) / 2;
  const radius = Math.max(0, Math.min(wanted, inradius));

  return { points: vertices, inner: shrunk(vertices, centre, radius), radius };
}

/**
 * lookDistance
 *
 * Args:    box: a rectangle's box; look: its packed look; point: a point on the board
 * Returns: the signed distance from the point to the rectangle's outline: negative inside, in board
 *          units
 */
export function lookDistance(box: LookBox, look: number, point: LookPoint): number {
  const { inner, radius } = outline(box, look);
  return polygonDistance(inner, point) - radius;
}

/**
 * holdsLook
 *
 * Args:    box: a rectangle's box; look: its packed look; point: a point on the board
 * Returns: whether the point is on the rectangle's shape, its outline included
 */
export function holdsLook(box: LookBox, look: number, point: LookPoint): boolean {
  return lookDistance(box, look, point) <= 0;
}

// How many steps anchorOn walks before it bisects, and how many times it halves
const ANCHOR_STEPS = 64;
const ANCHOR_HALVINGS = 32;

/**
 * anchorOn
 *
 * Args:    box: a rectangle's box; look: its packed look; side: SIDE_N, SIDE_E, SIDE_S or SIDE_W
 *          (0 to 3); at: where along the side, 0 to 1 (left to right, top to bottom)
 * Returns: the side's anchor moved onto the outline: the point where a line from the box's side,
 *          going straight in, first meets the shape (a hexagon's left anchor at 0.5 is its point);
 *          the line's nearest point to the shape when it misses it
 */
export function anchorOn(box: LookBox, look: number, side: number, at: number): LookPoint {
  const { x, y, width: w, height: h } = box;
  const start =
    side === 0
      ? { x: x + w * at, y }
      : side === 1
        ? { x: x + w, y: y + h * at }
        : side === 2
          ? { x: x + w * at, y: y + h }
          : { x, y: y + h * at };
  const step = side === 0 ? [0, 1] : side === 1 ? [-1, 0] : side === 2 ? [0, -1] : [1, 0];
  const reach = side === 0 || side === 2 ? h : w;
  const { inner, radius } = outline(box, look);
  const pointAt = (t: number): LookPoint => ({
    x: start.x + (step[0] ?? 0) * t,
    y: start.y + (step[1] ?? 0) * t,
  });
  const distance = (t: number): number => polygonDistance(inner, pointAt(t)) - radius;

  if (distance(0) <= 0) {
    return start;
  }

  let before = 0;
  let nearest = 0;
  let least = distance(0);

  for (let i = 1; i <= ANCHOR_STEPS; i += 1) {
    const t = (reach * i) / ANCHOR_STEPS;
    const d = distance(t);

    if (d <= 0) {
      // Between the last step outside and this one, halved down to the crossing
      let outside = before;
      let inside = t;

      for (let k = 0; k < ANCHOR_HALVINGS; k += 1) {
        const middle = (outside + inside) / 2;

        if (distance(middle) <= 0) {
          inside = middle;
        } else {
          outside = middle;
        }
      }

      return pointAt(inside);
    }

    if (d < least) {
      least = d;
      nearest = t;
    }

    before = t;
  }

  return pointAt(nearest);
}

// The polygon shrunk by `by`: each edge moved in by that much, the convex region they bound cut
// out of the polygon itself, one half-plane at a time. The vertex count is kept for the shader:
// the clipped polygon's distinct vertices, the last repeated when an edge vanished. A radius at the
// inradius (a pill's) leaves a region of no width, a segment whose points lie on the next lines
// to the last bit: a point within ON_LINE_SHARE of the polygon's extent of a line is kept as it
// is, and points that close to the one before are one, so rounding never drops or doubles an end.
function shrunk(vertices: readonly LookPoint[], centre: LookPoint, by: number): LookPoint[] {
  if (by <= 0) {
    return vertices.map((v) => ({ ...v }));
  }

  const near = ON_LINE_SHARE * extent(vertices);
  let region = vertices.map((v) => ({ ...v }));

  vertices.forEach((a, i) => {
    const b = at(vertices, (i + 1) % vertices.length);

    // An edge of no length (a hexagon whose top is all point) bounds nothing
    if (a.x === b.x && a.y === b.y) {
      return;
    }

    const normal = inwardNormal(a, b, centre);
    const offset = normal.x * a.x + normal.y * a.y + by;
    region = clip(region, normal, offset, near);
  });

  region = distinct(region, near);

  // Held to a point at the centre when nothing is left
  if (region.length === 0) {
    region = [{ ...centre }];
  }

  while (region.length < vertices.length) {
    region.push({ ...at(region, region.length - 1) });
  }

  return region.slice(0, vertices.length);
}

// How close to a line, as a share of the polygon's extent, a point is taken to be on it
const ON_LINE_SHARE = 1e-9;

// The part of a convex polygon where normal · p >= offset - near (Sutherland–Hodgman, one plane):
// a point that near the line is kept as it is rather than cut
function clip(
  polygon: readonly LookPoint[],
  normal: LookPoint,
  offset: number,
  near: number,
): LookPoint[] {
  const kept: LookPoint[] = [];
  const side = (p: LookPoint): number => normal.x * p.x + normal.y * p.y - offset;

  polygon.forEach((a, i) => {
    const b = at(polygon, (i + 1) % polygon.length);
    const da = side(a);
    const db = side(b);

    if (da >= -near) {
      kept.push(a);
    }

    // Cut where the edge crosses the line itself, between a point kept and one left out
    if (da >= -near !== db >= -near) {
      const t = Math.min(1, Math.max(0, da / (da - db)));
      kept.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  });

  return kept;
}

// The polygon without the points within `near` of the one before (the last against the first too)
function distinct(polygon: readonly LookPoint[], near: number): LookPoint[] {
  const kept: LookPoint[] = [];

  for (const p of polygon) {
    const last = kept[kept.length - 1];

    if (last === undefined || Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y)) > near) {
      kept.push(p);
    }
  }

  while (kept.length > 1) {
    const first = at(kept, 0);
    const last = at(kept, kept.length - 1);

    if (Math.max(Math.abs(first.x - last.x), Math.abs(first.y - last.y)) > near) {
      break;
    }

    kept.pop();
  }

  return kept;
}

// The unit normal of the edge a → b pointing towards the centre
function inwardNormal(a: LookPoint, b: LookPoint, centre: LookPoint): LookPoint {
  const length = Math.hypot(b.x - a.x, b.y - a.y);

  if (length === 0) {
    return { x: 0, y: 0 };
  }

  const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  const towards = normal.x * (centre.x - a.x) + normal.y * (centre.y - a.y);
  return towards >= 0 ? normal : { x: -normal.x, y: -normal.y };
}

// The distance from a point to the line through a and b (to a itself when they are one point)
function distanceToLine(p: LookPoint, a: LookPoint, b: LookPoint): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y);

  if (length === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }

  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / length;
}

// The signed distance from a point to a convex polygon (negative inside), its vertices in order;
// a polygon shrunk to a segment or a point gives the distance to it
function polygonDistance(vertices: readonly LookPoint[], p: LookPoint): number {
  let nearest = Infinity;
  let inside = false;

  for (let i = 0; i < vertices.length; i += 1) {
    const a = at(vertices, i);
    const b = at(vertices, (i + 1) % vertices.length);
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const length2 = ex * ex + ey * ey;
    const t =
      length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * ex + (p.y - a.y) * ey) / length2));
    const dx = p.x - (a.x + ex * t);
    const dy = p.y - (a.y + ey * t);
    nearest = Math.min(nearest, Math.hypot(dx, dy));

    // Inside when a ray to the right crosses the edges an odd number of times: a convex outline's
    // as a star's (docs/specs/more-shapes.md)
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * ex) / ey) {
      inside = !inside;
    }
  }

  // A polygon with no area (a segment or a point) has no inside: rounding may leave a segment's
  // ends a few bits apart, hence an area measured against the polygon's extent
  return inside && area(vertices) > FLAT_SHARE * extent(vertices) ** 2 ? -nearest : nearest;
}

// The share of its extent squared under which a polygon's area is taken for none
const FLAT_SHARE = 1e-9;

// The polygon's extent: the larger side of the box around its vertices
function extent(vertices: readonly LookPoint[]): number {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;

  for (const v of vertices) {
    left = Math.min(left, v.x);
    right = Math.max(right, v.x);
    top = Math.min(top, v.y);
    bottom = Math.max(bottom, v.y);
  }

  return Math.max(right - left, bottom - top);
}

// The polygon's area, its vertices in order
function area(vertices: readonly LookPoint[]): number {
  let sum = 0;

  vertices.forEach((a, i) => {
    const b = at(vertices, (i + 1) % vertices.length);
    sum += a.x * b.y - b.x * a.y;
  });

  return Math.abs(sum) / 2;
}

function at<T>(values: readonly T[], i: number): T {
  const value = values[i];

  if (value === undefined) {
    throw new RangeError(`No value at ${String(i)}.`);
  }

  return value;
}
