// Which frames of a page are screens, and where the bar above each stands (docs/specs/one-simple-app.md,
// items 14 and 18), apart from PixiJS and the DOM so it is unit tested without a GPU: the devices'
// sizes, the bar's place at a view, what it has room for, the screens in sight, what a screen leads to
// and the name of its files.
import type { View, Viewport } from './camera.js';
import type { PlayLink } from './play.js';
import type { Rect } from './rect.js';

/** The bar's height, and the room between it and its frame, in CSS pixels at any zoom. */
export const BAR_HEIGHT = 32;
export const BAR_GAP = 4;

/** The most bars shown at once: the nearest to the view's middle. */
export const MOST_BARS = 30;

// The widths under which the bar has Play alone, its name alone, and nothing that could be read
const PLAY_ALONE_PX = 190;
const NAME_ALONE_PX = 90;
const NOTHING_PX = 24;

// The devices' screens, upright or wide, in CSS pixels: phones, tablets, then computers and slides
const DEVICES: ReadonlySet<string> = new Set(
  [
    '360x640 360x780 360x800 375x667 375x812 384x832 390x844 393x852 393x873 402x874 412x892',
    '412x915 412x917 414x736 414x896 428x926 430x932 440x956',
    '600x960 744x1133 768x1024 800x1280 810x1080 820x1180 834x1112 834x1194 1024x1366',
    '1280x720 1280x800 1280x832 1366x768 1440x900 1440x960 1440x1024 1512x982 1536x864 1600x900',
    '1728x1117 1920x1080 2560x1440',
  ]
    .join(' ')
    .split(' '),
);

/**
 * isDeviceSize
 *
 * Args:    width, height: a frame's, in board units
 * Returns: whether a device's screen has that size, upright or turned
 */
export function isDeviceSize(width: number, height: number): boolean {
  const [w, h] = [Math.round(width), Math.round(height)];
  return DEVICES.has(`${String(w)}x${String(h)}`) || DEVICES.has(`${String(h)}x${String(w)}`);
}

/**
 * leadsOn
 *
 * Args:    link: a link of an object of a frame
 * Returns: whether it makes a screen of that frame: it leads to another one
 */
export function leadsOn(link: PlayLink | undefined): boolean {
  return (
    link !== undefined &&
    link.broken !== true &&
    (link.action === 'screen' || link.action === 'overlay' || link.action === 'back')
  );
}

/** What a bar has room for: its whole, Play beside its name, or its name. */
export type BarRoom = 'all' | 'play' | 'name';

/**
 * BarPlace
 *
 * Usage:  where a bar stands over the board, in CSS pixels, and what it has room for.
 */
export interface BarPlace {
  left: number;
  top: number;
  width: number;
  room: BarRoom;
}

/**
 * barPlace
 *
 * Args:    box: a screen's frame; view, viewport: what the board shows
 * Returns: its bar's place, undefined when neither the frame nor its bar is in sight, or when the
 *          frame is too small there to be named
 */
export function barPlace(box: Rect, view: View, viewport: Viewport): BarPlace | undefined {
  const left = (box.minX - view.centerX) * view.scale + viewport.width / 2;
  const frameTop = (box.minY - view.centerY) * view.scale + viewport.height / 2;
  const width = (box.maxX - box.minX) * view.scale;
  const bottom = frameTop + (box.maxY - box.minY) * view.scale;
  const top = frameTop - BAR_GAP - BAR_HEIGHT;

  if (
    width < NOTHING_PX ||
    left >= viewport.width ||
    left + width <= 0 ||
    top >= viewport.height ||
    bottom <= 0
  ) {
    return undefined;
  }

  return {
    left,
    top,
    width,
    room: width < NAME_ALONE_PX ? 'name' : width < PLAY_ALONE_PX ? 'play' : 'all',
  };
}

/** The frames of the screens whose bar is shown, in board units, for what is drawn beside them. */
export const barred: { frames: readonly Rect[] } = { frames: [] };

/**
 * clearOfBars
 *
 * Args:    box: a label drawn over the board, in CSS pixels; view, viewport: what the board shows
 * Returns: its top once off the screens' bars: above the bar it would cover, or under it where the board
 *          ends
 */
export function clearOfBars(
  box: { x: number; y: number; width: number; height: number },
  view: View,
  viewport: Viewport,
): number {
  for (const frame of barred.frames) {
    const bar = barPlace(frame, view, viewport);

    if (
      bar &&
      box.x < bar.left + bar.width &&
      box.x + box.width > bar.left &&
      box.y < bar.top + BAR_HEIGHT &&
      box.y + box.height > bar.top
    ) {
      const above = bar.top - BAR_GAP - box.height;
      return above >= 0 ? above : bar.top + BAR_HEIGHT + 2 * BAR_GAP;
    }
  }

  return box.y;
}

/**
 * nearest
 *
 * Args:    screens: those in sight, with their frames; view: what the board shows; most: how many
 * Returns: at most that many, the nearest to the view's middle, in the order given
 */
export function nearest<T extends { box: Rect }>(
  screens: readonly T[],
  view: View,
  most = MOST_BARS,
): readonly T[] {
  if (screens.length <= most) {
    return screens;
  }

  const far = ({ box }: T): number =>
    Math.hypot((box.minX + box.maxX) / 2 - view.centerX, (box.minY + box.maxY) / 2 - view.centerY);
  const kept = new Set([...screens].sort((a, b) => far(a) - far(b)).slice(0, most));

  return screens.filter((screen) => kept.has(screen));
}

/**
 * screenUnder
 *
 * Args:    places: the bars shown, each with its frame's height on the screen; x, y: a point of the
 *          board's element, in CSS pixels
 * Returns: the one whose frame or bar holds the point, the last of them; undefined for none
 */
export function screenUnder<T extends { place: BarPlace; height: number }>(
  places: readonly T[],
  x: number,
  y: number,
): T | undefined {
  return places.findLast(
    ({ place, height }) =>
      x >= place.left &&
      x <= place.left + place.width &&
      y >= place.top &&
      y <= place.top + BAR_HEIGHT + BAR_GAP + height,
  );
}

/**
 * fileName
 *
 * Args:    name: a screen's; taken: the names already given, to which this one is added
 * Returns: a file's name without its ending: in lower case, its words joined by "-", with nothing a
 *          system refuses, and a number after one already taken
 */
export function fileName(name: string, taken = new Set<string>()): string {
  const words = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const base = words === '' ? 'screen' : words;
  let given = base;

  for (let n = 2; taken.has(given); n += 1) {
    given = `${base}-${String(n)}`;
  }

  taken.add(given);
  return given;
}
