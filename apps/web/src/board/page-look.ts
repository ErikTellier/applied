// A page's look as the board draws it (docs/specs/page-settings.md): its background, its grid and
// the snap to it, read from the notebook's page. A page without settings keeps the board's own:
// dots of 20 on #F8F9FA, on the plane's multiples of 20, as before pages had settings. A page whose
// step was chosen, or that snaps, has its grid on its own origin instead, so that the X and Y the
// inspector shows are multiples of the step on it (a far region's origin is no multiple of 20).
// Pure: no PixiJS.
import { insideOrigin } from '@applied/contracts/brick';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';

/** The gap between two dots or lines by default, in board units. */
export const GRID_STEP = 20;

/** The least and the most a page's step is, in board units. */
export const MIN_GRID_STEP = 4;
export const MAX_GRID_STEP = 128;

/** The grids a page stores: dots, none, lines. */
export const GRID_DOTS = 0;
export const GRID_NONE = 1;
export const GRID_LINES = 2;

/** The dots' colour on the board's own background, the design's (tokens.css's --color-dot). */
export const GRID_DOT_COLOR = 0xd5d9df;

// What a grid's colour is mixed towards: Ink on a light background, white on a dark one, and how far
const INK = 0x1d2128;
const WHITE = 0xffffff;
const ON_LIGHT = 0.16;
const ON_DARK = 0.2;

/**
 * SnapGrid
 *
 * Usage:  the grid a gesture lands on: its step and a point of it, in board units.
 */
export interface SnapGrid {
  step: number;
  x: number;
  y: number;
}

/**
 * PageLook
 *
 * Usage:  what a page's frames draw: its background (0xRRGGBB, undefined for the board's own), its
 *         grid's kind, colour and place, and whether gestures snap to it.
 */
export interface PageLook {
  background: number | undefined;
  kind: number;
  color: number;
  grid: SnapGrid;
  snap: boolean;
}

/** The look of a page without settings. */
export const DEFAULT_LOOK: PageLook = {
  background: undefined,
  kind: GRID_DOTS,
  color: GRID_DOT_COLOR,
  grid: { step: GRID_STEP, x: 0, y: 0 },
  snap: false,
};

/**
 * pageLook
 *
 * Args:    page: its region and its settings, absent ones read as none
 * Returns: its look
 */
export function pageLook(page: {
  region: number;
  background?: number;
  grid?: number;
  gridStep?: number;
  snap?: boolean;
}): PageLook {
  const background = page.background ? page.background >>> 8 : undefined;
  const step = page.gridStep ?? 0;
  const snap = page.snap ?? false;
  const own = step > 0 || snap;
  const origin = own && page.region > 0 ? insideOrigin(page.region) : { x: 0, y: 0 };

  return {
    background,
    kind: page.grid ?? GRID_DOTS,
    color: gridColour(background),
    grid: { step: step || GRID_STEP, x: origin.x, y: origin.y },
    snap,
  };
}

/**
 * isDark
 *
 * Args:    colour: 0xRRGGBB
 * Returns: whether it is dark: what is drawn over it is then light
 */
export function isDark(colour: number): boolean {
  const luma =
    0.299 * ((colour >> 16) & 0xff) + 0.587 * ((colour >> 8) & 0xff) + 0.114 * (colour & 0xff);
  return luma < 128;
}

/**
 * gridColour
 *
 * Args:    background: the page's, undefined for the board's own
 * Returns: its grid's colour: the design's on the board's own, darker than a light one, lighter
 *          than a dark one
 */
export function gridColour(background: number | undefined): number {
  if (background === undefined || background === BOARD_BACKGROUND) {
    return GRID_DOT_COLOR;
  }

  return isDark(background) ? mix(background, WHITE, ON_DARK) : mix(background, INK, ON_LIGHT);
}

/**
 * mix
 *
 * Args:    a, b: two colours, 0xRRGGBB; share: the second's, 0 to 1
 * Returns: the colour between them
 */
export function mix(a: number, b: number, share: number): number {
  const channel = (shift: number): number => {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    return Math.round(from + (to - from) * share) << shift;
  };

  return channel(16) | channel(8) | channel(0);
}
