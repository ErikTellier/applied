// The bar beside the line chosen on a variables page (docs/specs/one-simple-app.md, item 5), the one of the boards'
// objects: at the end of its row, over nothing that is written.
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

// Where the words of a row end, measured again only when it is another, or reads or is laid out otherwise
const measured: { row?: HTMLElement; words?: string | null; width?: number; end: number } = {
  end: 0,
};

function endOf(row: HTMLElement, width: number): number {
  const words = row.textContent;

  if (measured.row === row && measured.words === words && measured.width === width) {
    return measured.end;
  }

  let end = 0;
  const range = document.createRange();
  const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);

  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode);
    end = Math.max(end, range.getBoundingClientRect().right);
  }

  for (const drawn of row.querySelectorAll('input, button, svg')) {
    end = Math.max(end, drawn.getBoundingClientRect().right);
  }

  Object.assign(measured, { row, words, width, end });
  return end;
}

// At the end of its row, where nothing is written; a row written to its end has it on its section's title
// line, and under it once that is scrolled away; else out of sight
function placeBeside(page: HTMLElement | null, bar: HTMLElement): void {
  const rows = page?.querySelectorAll<HTMLElement>('tr[aria-selected="true"]');
  const row = rows?.[rows.length - 1];
  const at = document.activeElement;
  let [left, top] = ['-999px', '0'];

  if (page && row && (at === page || bar.contains(at))) {
    const all = page.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = bar;
    let x = box.right - GAP_PX - width;
    let y = box.top + (box.height - height) / 2;

    if (endOf(row, box.width) + GAP_PX > x) {
      const head = row.closest('section')?.querySelector('.vp-section-head');
      const title = head?.getBoundingClientRect();
      const free = title && title.top >= all.top;

      // Before the title line's own buttons
      for (const button of free ? (head?.querySelectorAll('.vp-icon') ?? []) : []) {
        x = Math.min(x, button.getBoundingClientRect().left - GAP_PX - width);
      }

      y = free ? title.top + (title.height - height) / 2 : box.bottom + 2;
    }

    if (box.bottom > all.top && box.top < all.bottom) {
      left = `${String(Math.round(x - all.left))}px`;
      top = `${String(Math.round(Math.max(0, Math.min(y - all.top, all.height - height - GAP_PX))))}px`;
    }
  }

  if (bar.style.left !== left || bar.style.top !== top) {
    bar.style.left = left;
    bar.style.top = top;
  }
}
