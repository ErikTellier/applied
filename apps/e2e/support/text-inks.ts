// The same text drawn by the browser and by the GPU, compared at one zoom between the two thresholds
// of the switch, where either draws it (docs/specs/typography.md, criterion 2; inspector-looks.md):
// its edges, its height and its ink, read from screenshots of white cards without a border.
import type { BrickFields } from '@applied/contracts/change';
import { expect, type Page } from '@playwright/test';
import { pixelsOf, zoomTo } from './board-view.js';
import { readStats } from './stats.js';
import { brick, onScreen } from './test-bricks.js';

// Between 7 and 8 px for size S (htmlMode): the mode there is the one the zoom comes from
const SWITCH_PERCENT = 62;

export const WIDTH = 240;
export const HEIGHT = 72;

// A white card without a border: its ink is its text's alone
export const card = (
  x: number,
  y: number,
  text: string,
  fields: Partial<BrickFields>,
): BrickFields => ({
  ...brick(x, y, WIDTH, HEIGHT, text),
  fill: 0,
  border: 0,
  ...fields,
});

export interface Ink {
  // How dark it is in all, the first and last columns it marks, and the middle of its rows
  total: number;
  left: number;
  right: number;
  middle: number;
}

// The cards' texts on the screen, between the switch's two thresholds, read from one screenshot
export async function inksAt(page: Page, cards: BrickFields[], mode: string): Promise<Ink[]> {
  const { view, size } = await zoomTo(page, SWITCH_PERCENT);
  await expect.poll(async () => (await readStats(page)).textsMode).toBe(mode);
  const corner = onScreen(
    { view, size },
    Math.min(...cards.map(({ x }) => x)),
    Math.min(...cards.map(({ y }) => y)),
  );
  const end = onScreen(
    { view, size },
    Math.max(...cards.map(({ x, width }) => x + width)),
    Math.max(...cards.map(({ y, height }) => y + height)),
  );
  const clip = {
    x: Math.round(corner.x),
    y: Math.round(corner.y),
    width: Math.round(end.x - corner.x),
    height: Math.round(end.y - corner.y),
  };
  const pixel = await pixelsOf(page, clip);

  return cards.map((brickAt) => {
    const at = onScreen({ view, size }, brickAt.x, brickAt.y);
    const ink: Ink = { total: 0, left: Infinity, right: -Infinity, middle: 0 };
    const [fromX, fromY] = [Math.round(at.x - clip.x) + 4, Math.round(at.y - clip.y) + 4];

    for (let y = 0; y < Math.floor(brickAt.height * view.scale) - 8; y += 1) {
      for (let x = 0; x < Math.floor(brickAt.width * view.scale) - 8; x += 1) {
        const [red = 0, green = 0, blue = 0] = pixel(fromX + x, fromY + y);
        const dark = (765 - red - green - blue) / 765;
        ink.total += dark;
        ink.middle += dark * y;

        if (dark > 0.25) {
          ink.left = Math.min(ink.left, x);
          ink.right = Math.max(ink.right, x);
        }
      }
    }

    ink.middle /= Math.max(ink.total, 1e-6);
    return ink;
  });
}

// How much darker the GPU may draw a family at the switch: it keeps thin stems seen when small
// (board-glyphs.ts). Measured from 7 to 24 px: up to 21 % for Inter and the mono, as before the other
// families; up to 17 % for the serif and 21 % for the hand, whose fields are thinned (thinningOf)
const DARKER = [0.24, 0.2, 0.24, 0.24];

// The same text in both: its edges within 2 px, its height within 1, its ink within its family's
export function expectSame(cards: BrickFields[], html: Ink[], gpu: Ink[], darker = DARKER): void {
  for (const [i, { text, font = 0 }] of cards.entries()) {
    const [browser, drawn] = [html[i], gpu[i]];

    if (!browser || !drawn) {
      throw new Error('No ink');
    }

    expect(browser.total, `${text}: shown`).toBeGreaterThan(20);
    expect(Math.abs(drawn.left - browser.left), `${text}: left`).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn.right - browser.right), `${text}: right`).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn.middle - browser.middle), `${text}: down`).toBeLessThan(1);
    expect(drawn.total / browser.total, `${text}: ink`).toBeGreaterThan(0.95);
    expect(drawn.total / browser.total, `${text}: ink`).toBeLessThan(1 + (darker[font & 3] ?? 0));
  }
}
