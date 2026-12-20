// A variables page pointed at while a formula is typed in it, as a sheet is in Excel
// (docs/specs/formulas-for-people.md, items 9 to 12): a press on a line writes it, Ctrl or a drag adds others, a
// section's title stands for all its values in sum( ), and the arrow keys go from line to line.
import { useRef, type RefObject } from 'react';
import type { Variable } from '../../api/variables.js';
import { linkText, writtenName } from '../../board/formula-names.js';
import type { FieldHandle, Way } from './formula-field.js';

/**
 * PagePointing
 *
 * Usage:  handleRef: the field's typed in; onPoint: its arrow keys', from a row of the page (the one it is in,
 *         or the one after the last of its section); press, move, release, hold: the page's own presses and
 *         moves, taken before its cells.
 */
export interface PagePointing {
  handleRef: RefObject<FieldHandle | undefined>;
  onPoint: (row: number) => (way: Way, on: boolean) => string | undefined;
  press: (event: React.PointerEvent) => void;
  move: (event: React.PointerEvent) => void;
  release: () => void;
  hold: (event: React.MouseEvent) => void;
}

// What an element of the page is: a line by its id, or a section's title by its own
const lineAt = (target: EventTarget | null): number | undefined => {
  const row = target instanceof Element ? target.closest<HTMLElement>('tr[data-id]') : null;
  return row ? Number(row.dataset['id']) : undefined;
};

// Whether the keyboard is in a field where a formula is typed
const typing = (): boolean => document.activeElement?.closest('.vp-field') !== null;

/**
 * usePagePointing
 *
 * Args:    rows: the page's lines, in the order shown; names: gives those a formula may read on it;
 *          edited: the line being changed, which no formula of its own reads
 * Returns: what the page gives its fields and its grid
 */
export function usePagePointing(
  rows: readonly { line: Variable }[],
  names: () => ReadonlyMap<string, Variable>,
  edited: number | undefined,
): PagePointing {
  const handleRef = useRef<FieldHandle | undefined>(undefined);
  // The row pointed at last, and the lines of the drag under way
  const last = useRef<number | undefined>(undefined);
  const dragged = useRef<Set<number> | undefined>(undefined);
  // Whether the press under way wrote something: the keyboard then stays in the field
  const taken = useRef(false);

  const put = (id: number, more: boolean): boolean => {
    const row = rows.findIndex(({ line }) => line.id === id);
    const line = rows[row]?.line;
    const link = line && linkText(line, names());

    if (id === edited || link === undefined || handleRef.current?.write(link, more) !== true) {
      return false;
    }

    last.current = row;
    return true;
  };

  return {
    handleRef,
    onPoint: (from) => (way, on) => {
      if (way === 'left' || way === 'right') {
        return undefined;
      }

      const step = way === 'down' ? 1 : -1;

      for (
        let row = (on ? (last.current ?? from) : from) + step;
        row >= 0 && row < rows.length;
        row += step
      ) {
        const line = rows[row]?.line;
        const link = line && line.id !== edited ? linkText(line, names()) : undefined;

        if (link !== undefined) {
          last.current = row;
          return link;
        }
      }

      return undefined;
    },
    press: (event) => {
      taken.current = false;

      const target = event.target as Element;

      if (event.button !== 0 || !typing() || target.closest('input, button, .vp-grip')) {
        return;
      }

      const id = lineAt(target);
      const title = target.closest<HTMLElement>('h2[data-title]')?.dataset['title'];

      if (id !== undefined && put(id, event.ctrlKey || event.metaKey)) {
        dragged.current = new Set([id]);
        taken.current = true;
      } else if (title && handleRef.current?.lists()) {
        taken.current = handleRef.current.write(writtenName(title), event.ctrlKey || event.metaKey);
      }

      if (taken.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    move: (event) => {
      if (!dragged.current || event.buttons === 0) {
        dragged.current = undefined;
        return;
      }

      const id = lineAt(event.target);

      if (id !== undefined && !dragged.current.has(id)) {
        dragged.current.add(id);
        put(id, true);
      }
    },
    release: () => {
      dragged.current = undefined;
    },
    hold: (event) => {
      if (taken.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
