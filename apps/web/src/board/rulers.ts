// Rulers and guides (docs/specs/variables-and-prefabs.md, item 8): rulers along the top and the left
// of the board, numbered in the page's units from its origin (as the inspector's X and Y are), and
// the page's guides, lines dragged out of a ruler that moves and resizes snap to. A guide from the
// top ruler lies across (a y), one from the left ruler down (an x); dragged back onto its ruler, it
// is taken away. Pure: the ruler layer (ruler-layer.ts) draws and drags them, the selection snaps
// to their lines (snap.ts).
import type { PageGuide } from '../api/notebook.js';
import type { Point, View, Viewport } from './camera.js';

/** The rulers' breadth, in CSS pixels. */
export const RULER_SIZE = 20;

/** The least room between two numbers of a ruler, in CSS pixels. */
export const LABEL_GAP = 64;

/** How near a guide, in CSS pixels, the pointer takes it. */
export const GUIDE_REACH = 3;

/**
 * rulerStep
 *
 * Args:    scale: the view's, screen pixels per board unit
 * Returns: the board units between two numbers of a ruler: 1, 2 or 5 times a power of ten, the
 *          least that leaves LABEL_GAP pixels between them
 */
export function rulerStep(scale: number): number {
  const least = LABEL_GAP / scale;
  const power = 10 ** Math.floor(Math.log10(least));

  for (const times of [1, 2, 5, 10]) {
    if (times * power >= least) {
      return times * power;
    }
  }

  return 10 * power;
}

/**
 * rulerMarks
 *
 * Args:    from, to: the page's units at a ruler's two ends; step: rulerStep's
 * Returns: the numbered places between them, each a multiple of the step, and the minor ones (a
 *          tenth of a step, or a fifth for a step of 2 or 20…)
 */
export function rulerMarks(
  from: number,
  to: number,
  step: number,
): { major: number[]; minor: number[] } {
  const leading = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
  const parts = Math.round(leading) === 2 ? 4 : Math.round(leading) === 5 ? 5 : 10;
  const minorStep = step / parts;
  const major: number[] = [];
  const minor: number[] = [];
  const first = Math.ceil(from / minorStep);
  const last = Math.floor(to / minorStep);

  for (let i = first; i <= last; i++) {
    const at = i * minorStep;
    (i % parts === 0 ? major : minor).push(Math.abs(at) < 1e-9 ? 0 : at);
  }

  return { major, minor };
}

/**
 * rulerLabel
 *
 * Args:    at: a place in the page's units
 * Returns: its number as a ruler shows it, without the float's noise
 */
export const rulerLabel = (at: number): string => String(Math.round(at * 1000) / 1000);

/**
 * guideScreen
 *
 * Args:    guide: a page's; view, viewport: the view; origin: the page's, on the board's plane
 * Returns: where it is drawn across the screen: its x for a guide down, its y for one across
 */
export function guideScreen(
  guide: PageGuide,
  view: View,
  viewport: Viewport,
  origin: Point,
): number {
  return guide.axis === 'x'
    ? (origin.x + guide.at - view.centerX) * view.scale + viewport.width / 2
    : (origin.y + guide.at - view.centerY) * view.scale + viewport.height / 2;
}

/**
 * guideAt
 *
 * Args:    axis: the guide's; screen: the pointer, in CSS pixels of the board; view, viewport: the
 *          view; origin: the page's
 * Returns: the place in the page's units a guide dragged there takes, rounded to the unit
 */
export function guideAt(
  axis: 'x' | 'y',
  screen: Point,
  view: View,
  viewport: Viewport,
  origin: Point,
): number {
  const board =
    axis === 'x'
      ? view.centerX + (screen.x - viewport.width / 2) / view.scale - origin.x
      : view.centerY + (screen.y - viewport.height / 2) / view.scale - origin.y;
  return Math.round(board);
}

/**
 * onRuler
 *
 * Args:    axis: a guide's; screen: the pointer, in CSS pixels of the board
 * Returns: whether it lies on the ruler the guide came out of, where letting it go takes it away: the
 *          top one for a guide across, the left one for a guide down
 */
export const onRuler = (axis: 'x' | 'y', screen: Point): boolean =>
  axis === 'y' ? screen.y < RULER_SIZE : screen.x < RULER_SIZE;

/**
 * guideLines
 *
 * Args:    guides: a page's; origin: the page's
 * Returns: their places on the board's plane, the guides down (x) apart from those across (y),
 *          as snap.ts's withGuides takes them
 */
export function guideLines(
  guides: readonly PageGuide[],
  origin: Point,
): { x: number[]; y: number[] } {
  return {
    x: guides.filter((guide) => guide.axis === 'x').map((guide) => origin.x + guide.at),
    y: guides.filter((guide) => guide.axis === 'y').map((guide) => origin.y + guide.at),
  };
}
