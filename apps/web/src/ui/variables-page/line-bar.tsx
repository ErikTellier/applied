// The bar beside the line chosen on a variables page (docs/specs/one-simple-app.md, item 5), the one of the boards'
// objects: at the right of its row where the page has room, else under the end of it.
import type { ReactElement, RefObject } from 'react';
import { Bar, type BarItem } from '../object-bar/bar.js';

const GAP_PX = 8;

/**
 * LineBar
 *
 * Args:    grid: the page's rows, those chosen marked as such; items: what the bar does; onSettings: opens the
 *          panel
 * Returns: the bar, out of sight while the keyboard is in a field or elsewhere, or the row scrolled away
 */
export function LineBar({
  grid,
  items,
  onSettings,
}: {
  grid: RefObject<HTMLElement | null>;
  items: readonly BarItem[];
  onSettings: () => void;
}): ReactElement {
  return (
    <Bar
      items={items}
      place={(bar) => {
        placeBeside(grid.current, bar);
      }}
      onSettings={onSettings}
    />
  );
}

// At its row in the page, or out of sight
function placeBeside(page: HTMLElement | null, bar: HTMLElement): void {
  const rows = page?.querySelectorAll<HTMLElement>('tr[aria-selected="true"]');
  const row = rows?.[rows.length - 1];
  const at = document.activeElement;
  let [left, top] = ['-999px', '0'];

  if (page && row && (at === page || bar.contains(at))) {
    const all = page.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const beside = box.right + GAP_PX + bar.offsetWidth <= all.right - GAP_PX;
    const down = beside ? box.top + (box.height - bar.offsetHeight) / 2 : box.bottom + 2;

    if (box.bottom > all.top && box.top < all.bottom) {
      left = `${String(Math.round((beside ? box.right + GAP_PX : box.right - bar.offsetWidth) - all.left))}px`;
      top = `${String(Math.round(Math.min(down, all.bottom - bar.offsetHeight - GAP_PX) - all.top))}px`;
    }
  }

  if (bar.style.left !== left || bar.style.top !== top) {
    bar.style.left = left;
    bar.style.top = top;
  }
}
