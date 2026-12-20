// The bench's window (docs/specs/notebook.md): 1 280 × 800, the same as before the notebook's
// shell, so the frame figures stay comparable with the baseline. The board is what the shell
// leaves of it: the lists take the left, the title bar and ribbon the top. A larger window that
// kept the board at 1 280 × 800 was tried: composing its extra pixels at 180 Hz doubled the frame
// intervals of the busiest scenarios, a cost of the window and not of the board.
// It opens on another screen than the main one, and leaves the keyboard to the app in use.
import { execFileSync } from 'node:child_process';
import type { Browser, BrowserContext, Page } from '@playwright/test';

// The window measured
export const VIEWPORT = { width: 1280, height: 800 };

// Where the board starts in the window: after the notebook's lists, under the title bar and ribbon
const BOARD_ORIGIN = { x: 412, y: 128 };

// The board's centre in the window, where the wheel zooms
export const BOARD_CENTRE = {
  x: BOARD_ORIGIN.x + (VIEWPORT.width - BOARD_ORIGIN.x) / 2,
  y: BOARD_ORIGIN.y + (VIEWPORT.height - BOARD_ORIGIN.y) / 2,
};

// How much narrower the board is than the window it filled before the shell: a fitted view is as
// much smaller
export const BOARD_SHRINK = VIEWPORT.width / (VIEWPORT.width - BOARD_ORIGIN.x);

// A work area's corner, and how far from it the window opens
const WINDOW_MARGIN = 40;
// The screens beside the main one, each "x,y" of its work area, the widest first
const OTHER_SCREENS =
  'Add-Type -AssemblyName System.Windows.Forms; ' +
  '[System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | ' +
  'Sort-Object { $_.WorkingArea.Width * $_.WorkingArea.Height } -Descending | ' +
  'ForEach-Object { "$($_.WorkingArea.X),$($_.WorkingArea.Y)" }';

/**
 * windowPosition
 *
 * Returns: where the bench's windows open, "x,y" in the desktop's pixels: BENCH_WINDOW when it is set,
 *          else another screen than the main one; '' for the main one, when there is no other
 * Purpose: the PC stays in use while the bench runs, a game on its main screen. Asked once: the workers
 *          and the desktop app read it in the environment.
 */
export function windowPosition(): string {
  if (process.env['BENCH_WINDOW'] === undefined) {
    let position = '';

    if (process.platform === 'win32') {
      try {
        const [first] = execFileSync(
          'powershell',
          ['-NoProfile', '-NonInteractive', '-Command', OTHER_SCREENS],
          { encoding: 'utf8', windowsHide: true },
        )
          .trim()
          .split(/\r?\n/u);
        const at = first?.split(',').map((part) => Number(part) + WINDOW_MARGIN) ?? [];
        position = at.length === 2 && at.every(Number.isInteger) ? at.join(',') : '';
      } catch {
        // The main screen, as before
      }
    }

    process.env['BENCH_WINDOW'] = position;
  }

  return process.env['BENCH_WINDOW'];
}

/**
 * quietPage
 *
 * Args:    browser; context: the one the page is opened in, the last made
 * Returns: a page in a window that did not take the keyboard from the app in use, as
 *          `context.newPage()` does each time
 */
export async function quietPage(browser: Browser, context: BrowserContext): Promise<Page> {
  const session = await browser.newBrowserCDPSession();

  try {
    const { browserContextIds } = await session.send('Target.getBrowserContexts');
    const browserContextId = browserContextIds.at(-1);

    if (browserContextId === undefined) {
      throw new Error('The browser names no context to open a window in.');
    }

    const opened = context.waitForEvent('page');
    await session.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
      newWindow: true,
      background: true,
    });

    return await opened;
  } finally {
    await session.detach();
  }
}
