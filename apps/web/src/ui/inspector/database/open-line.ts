// Which line of a database page's panels is open (docs/specs/database-behaviour.md, items 5 to 8): a trigger, a
// rule on the rows or a role's rights in the panel of a table, a role or a function in the page's. One at a time,
// so that a page of 41 functions stays short and the board lights one thing. Asked for from elsewhere, by the
// search, by a trigger that says its function, by a function that says its triggers, a line waits here
// until the panel it is in is drawn. No component: the search asks without loading the panels.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Pick } from '../../found-text.js';

/** A line: what it says, by its number; a schema has none, its name then, nor have the extensions together, 0. */
export interface Line {
  kind: 'trigger' | 'policy' | 'right' | 'column' | 'role' | 'function' | 'schema' | 'extension';
  id: number | string;
}

/** Whose panel it is in: a page's, by its id, or a block's, by any key it had. */
export type Place = { page: number } | { block: string };

/** One asked for. */
interface Asked {
  line: Line;
  place: Place;
}

let asked: Asked | undefined;
const listeners = new Set<() => void>();

const tell = (next: Asked | undefined): void => {
  asked = next;
  listeners.forEach((listener) => {
    listener();
  });
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * askLine
 *
 * Args:    line; place: whose panel it is in, shown by who asks
 * Purpose: it is open once the panel is there, whatever is open there now; the last asked for alone waits
 */
export const askLine = (line: Line, place: Place): void => {
  tell({ line, place });
};

/** A result of a search picked: its line asked for when it is one, its page being opened by who picked it. */
export const askPicked = ({ page, object, line }: Pick): void => {
  if (line) {
    askLine(
      line.kind === 'extension' ? EXTENSIONS : line,
      object === undefined ? { page } : { block: object },
    );
  }
};

/** The line of the page's extensions, which are one. */
export const EXTENSIONS: Line = { kind: 'extension', id: 0 };

/**
 * usePageAsked
 *
 * Args:    desk: a database page's, undefined on another; selected: whether something is, whose panel is shown
 * Purpose: a line of the page's panel asked for while something is selected: nothing is any more, so that
 *          the page's panel is there to show it
 */
export function usePageAsked(
  desk: { pageId: number; showPage: () => void } | undefined,
  selected: boolean,
): void {
  const waiting = useSyncExternalStore(subscribe, () => asked);

  useEffect(() => {
    if (
      desk &&
      selected &&
      waiting &&
      'page' in waiting.place &&
      waiting.place.page === desk.pageId
    ) {
      desk.showPage();
    }
  }, [desk, selected, waiting]);
}

/** Whether two are the same line. */
export const sameLine = (a: Line | undefined, b: Line | undefined): boolean =>
  a?.kind === b?.kind && a?.id === b?.id;

/**
 * useOpenLine
 *
 * Args:    isHere: whether a place is that of the panel that asks
 * Returns: the line open in it, and what opens one, or closes it when it is open already
 */
export function useOpenLine(
  isHere: (place: Place) => boolean,
): [Line | undefined, (line: Line) => void] {
  const waiting = useSyncExternalStore(subscribe, () => asked);
  const [taken, setTaken] = useState<Asked | undefined>(undefined);
  const [open, setOpen] = useState<Line | undefined>(undefined);

  // Drawn open at once, without a frame closed
  if (waiting && waiting !== taken && isHere(waiting.place)) {
    setTaken(waiting);
    setOpen(waiting.line);
  }

  // Taken, it waits no more: the panel closed and drawn again later has nothing open
  useEffect(() => {
    if (taken && asked === taken) {
      tell(undefined);
    }
  }, [taken]);

  return [
    open,
    (line) => {
      setOpen((was) => (sameLine(was, line) ? undefined : line));
    },
  ];
}
