// What the page's stats overlay (?stats) says, read from its data attributes: the level of detail,
// the squares drawn and on the board, the chunks loaded, and the view.
import type { Page } from '@playwright/test';

/**
 * BoardStats
 *
 * Usage:  the overlay's figures at one moment.
 * Fields:
 *   - mode:                    'tiles' (the preview) or 'squares'
 *   - drawn, total:            the bricks drawn, and on the board
 *   - texts:                   the texts drawn by the GPU
 *   - textsMode, htmlTexts:    who draws the texts, and those the browser draws
 *                              (docs/specs/html-texts.md)
 *   - loadedChunks, chunks:    the chunks on the GPU, and of the board
 *   - centerX, centerY, scale: the view (board point at the screen's centre, px per unit)
 */
export interface BoardStats {
  mode: string;
  drawn: number;
  total: number;
  texts: number;
  textsMode: string;
  htmlTexts: number;
  loadedChunks: number;
  chunks: number;
  centerX: number;
  centerY: number;
  scale: number;
}

/**
 * readStats
 *
 * Args:    page: a page opened with ?stats, its board shown
 * Returns: the overlay's figures now (it refreshes every 250 ms)
 */
export async function readStats(page: Page): Promise<BoardStats> {
  const attribute = async (stat: string, name: string): Promise<number> =>
    Number(await page.locator(`[data-stat="${stat}"]`).getAttribute(name));

  return {
    mode: (await page.locator('[data-stat="mode"]').getAttribute('data-value')) ?? '',
    drawn: await attribute('drawn', 'data-value'),
    total: await attribute('total', 'data-value'),
    texts: await attribute('texts', 'data-value'),
    textsMode: (await page.locator('[data-stat="htmlTexts"]').getAttribute('data-mode')) ?? '',
    htmlTexts: await attribute('htmlTexts', 'data-value'),
    loadedChunks: await attribute('chunks', 'data-value'),
    chunks: await attribute('chunks', 'data-total'),
    centerX: await attribute('center', 'data-x'),
    centerY: await attribute('center', 'data-y'),
    scale: await attribute('scale', 'data-scale'),
  };
}

/**
 * hideStats
 *
 * Args:    page: a page opened with ?stats
 * Returns: once the overlay is out of the mouse's way and unseen, its figures still read
 * Purpose: the overlay lies over the layers and the pickers. A constructed style sheet, as the
 *          page's content policy refuses a <style> added to it (crates/applied-server/src/site.rs)
 */
export async function hideStats(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.stats { pointer-events: none; opacity: 0; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
}
