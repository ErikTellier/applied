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
 * Returns: the overlay's figures now (it refreshes every 250 ms), once the overlay shows
 * Purpose: every figure read in one call to the page, so all are of the same refresh. One call an
 *          attribute, eleven in turn, each waited behind the page's busy thread under a full run's
 *          load: a single read could outlast a poll's 5 s, and mixed two refreshes
 */
export async function readStats(page: Page): Promise<BoardStats> {
  const read = await page.waitForFunction(
    () => {
      const stat = (name: string): Element | null =>
        document.querySelector(`[data-stat="${name}"]`);
      const number = (name: string, attribute: string): number =>
        Number(stat(name)?.getAttribute(attribute));

      if (!stat('mode') || !stat('scale')) {
        return undefined;
      }

      return {
        mode: stat('mode')?.getAttribute('data-value') ?? '',
        drawn: number('drawn', 'data-value'),
        total: number('total', 'data-value'),
        texts: number('texts', 'data-value'),
        textsMode: stat('htmlTexts')?.getAttribute('data-mode') ?? '',
        htmlTexts: number('htmlTexts', 'data-value'),
        loadedChunks: number('chunks', 'data-value'),
        chunks: number('chunks', 'data-total'),
        centerX: number('center', 'data-x'),
        centerY: number('center', 'data-y'),
        scale: number('scale', 'data-scale'),
      };
    },
    undefined,
    { polling: 100 },
  );

  return (await read.jsonValue()) as BoardStats;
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
