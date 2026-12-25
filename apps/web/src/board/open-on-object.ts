// A page opened on one of its objects: the address a screen's "Copy the link" gives
// (docs/specs/one-simple-app.md, item 19). Fetched only for such an address.
import type { ScreensHost } from './screen-list.js';

// How long an address's object is waited for, and how often it is looked for, in ms
const OBJECT_MS = 15_000;
const OBJECT_EVERY_MS = 60;

/**
 * openOnObject
 *
 * Args:    id: the object the page's address names; board: what the page holds; show: flies to it
 * Purpose: the board opens on it as soon as its bricks are loaded; on the whole page when it is on no
 *          page any more, or when the person went to another page meanwhile
 */
export function openOnObject(
  id: number,
  board: Pick<ScreensHost, 'fieldsOf' | 'page'>,
  show: (box: { x: number; y: number; width: number; height: number }, key: string) => void,
): void {
  const key = `#${String(id)}`;
  const page = board.page().id;
  const until = performance.now() + OBJECT_MS;
  const look = (): void => {
    const fields = board.fieldsOf(key);

    if (fields && board.page().id === page) {
      show(fields, key);
    } else if (performance.now() < until && board.page().id === page) {
      window.setTimeout(look, OBJECT_EVERY_MS);
    }
  };
  look();
}
