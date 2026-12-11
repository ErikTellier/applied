// The notebook's lists widened or narrowed by their right edge (docs/specs/notebook.md, after step
// 4): each list's edge is a separator dragged with the mouse, moved by the arrows, put back by a
// double click; the widths are kept in the browser between sessions. Each width is snapped so
// that the lists and their border take a multiple of 4 px, as the chrome above the board does:
// the board then starts on a whole device pixel at 125, 150 and 175 % (styles.css, .notebook-lists).
import { useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';

/** The lists' widths, in CSS pixels: the sections' and the pages'. */
export interface ListWidths {
  sections: number;
  pages: number;
}

/** The widths the lists open at, as styles.css drew them before they could be resized. */
export const DEFAULT_LIST_WIDTHS: ListWidths = { sections: 200, pages: 211 };

// Where the widths are kept, and how far each list may go
const KEPT_KEY = 'applied.listWidths';
const LIMITS = { sections: [140, 400], pages: [151, 499] } as const;
// An arrow's step, in pixels
const KEY_STEP = 16;

/**
 * snapWidth
 *
 * Args:    list: which one; width: as the pointer asks it
 * Returns: the width kept within the list's limits and snapped: the sections' to a multiple of 4,
 *          the pages' to one less (the lists' 1 px border makes it up), so the two and the
 *          border still take a multiple of 4
 */
export function snapWidth(list: keyof ListWidths, width: number): number {
  const [least, most] = LIMITS[list];
  const within = Math.min(Math.max(width, least), most);
  const four = Math.round(within / 4) * 4;

  return list === 'sections' ? four : four - 1;
}

// The widths kept, or the default ones when none are, or they cannot be read
function keptWidths(): ListWidths {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null') as Partial<ListWidths> | null;

    return {
      sections: snapWidth('sections', kept?.sections ?? DEFAULT_LIST_WIDTHS.sections),
      pages: snapWidth('pages', kept?.pages ?? DEFAULT_LIST_WIDTHS.pages),
    };
  } catch {
    return DEFAULT_LIST_WIDTHS;
  }
}

/**
 * useListWidths
 *
 * Returns: the lists' widths and a setter that snaps one and keeps both in the browser
 */
export function useListWidths(): [ListWidths, (list: keyof ListWidths, width: number) => void] {
  const [widths, setWidths] = useState(keptWidths);

  const resize = (list: keyof ListWidths, width: number): void => {
    setWidths((before) => {
      const next = { ...before, [list]: snapWidth(list, width) };

      try {
        localStorage.setItem(KEPT_KEY, JSON.stringify(next));
      } catch {
        // A browser that keeps nothing still resizes, for this session
      }

      return next;
    });
  };

  return [widths, resize];
}

/**
 * ColumnEdge
 *
 * Args:    list: the list it resizes; label: what a screen reader says; width: the list's;
 *          onResize: a width asked for, snapped by the caller
 * Returns: the separator at the list's right edge: dragged, moved by the arrows, double-clicked
 *          back to the default width
 */
export function ColumnEdge({
  list,
  label,
  width,
  onResize,
}: {
  list: keyof ListWidths;
  label: string;
  width: number;
  onResize: (list: keyof ListWidths, width: number) => void;
}): ReactElement {
  const [least, most] = LIMITS[list];

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    const edge = event.currentTarget;
    const from = event.clientX;
    edge.setPointerCapture(event.pointerId);

    const onMove = (move: globalThis.PointerEvent): void => {
      onResize(list, width + move.clientX - from);
    };
    const onUp = (): void => {
      edge.removeEventListener('pointermove', onMove);
      edge.removeEventListener('pointerup', onUp);
      edge.removeEventListener('pointercancel', onUp);
    };
    edge.addEventListener('pointermove', onMove);
    edge.addEventListener('pointerup', onUp);
    edge.addEventListener('pointercancel', onUp);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      onResize(list, width + (event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP));
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={least}
      aria-valuemax={most}
      tabIndex={0}
      className="column-edge"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        onResize(list, DEFAULT_LIST_WIDTHS[list]);
      }}
    />
  );
}
