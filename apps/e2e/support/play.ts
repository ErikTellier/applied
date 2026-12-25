// What the tests that play screens share (docs/specs/one-simple-app.md, item 15): the canvas a Play is
// drawn on says the screen on top, whether it is at rest and where it is, so a test presses and reads a
// point of the plane where Play draws it, wherever the board's own view is.
import { BRICK_FILLS } from '@applied/contracts/brick';
import type { Page } from '@playwright/test';
import { distance, rgb, TOLERANCE } from './board-view.js';
import { colourAt, type Hooks, type Place } from './test-bricks.js';

/** What the canvas says: the key of the frame on top, whether it is at rest, and its place. */
export interface PlayShown {
  screen: string;
  rest: boolean;
  /** The frame's corner in the window, and its CSS pixels a board unit. */
  left: number;
  top: number;
  scale: number;
  /** The frame's corner on the plane, undefined while the page has not loaded it. */
  origin: Place | undefined;
}

/**
 * playShown
 *
 * Args:    page
 * Returns: what Play shows now, undefined when nothing plays
 */
export function playShown(page: Page): Promise<PlayShown | undefined> {
  return page.evaluate(() => {
    const layer = document.querySelector<HTMLCanvasElement>('canvas.play-layer');
    const { screen, rest, place } = layer?.dataset ?? {};

    if (!layer || screen === undefined || place === undefined) {
      return undefined;
    }

    const [left = 0, top = 0, scale = 1] = place.split(' ').map(Number);
    const bounds = layer.getBoundingClientRect();
    const fields = (window as unknown as Hooks).__board?.fieldsOf(screen);
    return {
      screen,
      rest: rest === 'true',
      left: bounds.left + left,
      top: bounds.top + top,
      scale,
      origin: fields && { x: fields.x, y: fields.y },
    };
  });
}

/**
 * playShows
 *
 * Args:    page; id: a frame's id
 * Returns: whether it is on top in Play, at rest, all it holds drawn
 */
export async function playShows(page: Page, id: number | undefined): Promise<boolean> {
  const shown = await playShown(page);
  return shown?.screen === `#${String(id)}` && shown.rest;
}

/**
 * playPoint
 *
 * Args:    page; x, y: a point of the plane, on the frame on top
 * Returns: the window's point where Play draws it
 */
export async function playPoint(page: Page, x: number, y: number): Promise<Place> {
  const shown = await playShown(page);

  if (!shown?.origin) {
    throw new Error('Nothing plays, or its screen is not loaded');
  }

  return {
    x: shown.left + (x - shown.origin.x) * shown.scale,
    y: shown.top + (y - shown.origin.y) * shown.scale,
  };
}

/** A click where Play draws a point of the plane. */
export async function playPress(page: Page, x: number, y: number): Promise<void> {
  const point = await playPoint(page, x, y);
  await page.mouse.click(point.x, point.y);
}

/** Whether Play draws this fill at a point of the plane; false while its screen is not loaded. */
export async function playFilled(page: Page, x: number, y: number, fill: number): Promise<boolean> {
  if (!(await playShown(page))?.origin) {
    return false;
  }

  const colour = await colourAt(page, await playPoint(page, x, y));
  return distance(colour, rgb(BRICK_FILLS[fill] ?? 0)) <= TOLERANCE;
}
