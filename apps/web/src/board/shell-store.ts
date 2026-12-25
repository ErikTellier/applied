// What the interface's shell shows of the board (docs/specs/interface-shell.md, Front): the active
// tool, the zoom in percent, the saving's state, whether the board is empty, its title. A small
// store the components read with useSyncExternalStore: it notifies only when a value changed, so
// a zoom at 60 frames a second re-renders the percent when its rounded value changes, never the
// board.
import type { Notebook } from '../api/notebook.js';
import type { DatabaseDesk } from '../database/editing/desk.js';

/**
 * Tool
 *
 * Usage:  the tool the left button uses on the board; the last five on a database page alone
 *         (docs/specs/database-diagram.md, item 4).
 */
export type Tool =
  | 'select'
  | 'hand'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'note'
  | 'text'
  | 'frame'
  | 'arrow'
  | 'line'
  | 'pencil'
  | 'remark'
  | 'eraser'
  | 'table'
  | 'relation'
  | 'enum'
  | 'type'
  | 'group';

/**
 * SaveState
 *
 * Usage:  the saving's state: every change saved; some waiting or sent; the API not answering
 * (a request to be tried again, or the poll failing); changes given up.
 */
export type SaveState = 'saved' | 'saving' | 'offline' | 'failed';

/**
 * ShellState
 *
 * Usage:  what the shell shows. Fields: tool; zoom: the view's scale × 100, rounded; save; empty:
 * the board holds no brick; title: the board's; uiHidden: the title, the tools and the inspector
 * hidden (docs/specs/zoom-menu.md); hasSelection: some bricks selected; unreadable: part of the
 * board came in a form this front cannot read (an app older than its server, or the reverse);
 * library: the icon library's card, closed or open to add icons or to replace the one selected
 * (docs/specs/icon-library.md); notebook: the project's sections and pages, page: the id of
 * the page shown, canBack: whether Back leads to a page visited in this window, canForward:
 * whether Forward leads to one left by Back (docs/specs/notebook.md, docs/specs/ribbon-tools.md).
 */
export interface ShellState {
  tool: Tool;
  zoom: number;
  save: SaveState;
  empty: boolean;
  title: string;
  uiHidden: boolean;
  hasSelection: boolean;
  unreadable: boolean;
  library: 'closed' | 'add' | 'replace';
  notebook: Notebook;
  page: number;
  canBack: boolean;
  canForward: boolean;
  /** How many objects of the page are hidden on their own (docs/specs/layers-and-modes.md). */
  hidden: number;
  /** Grows with each change saved or read from another page: the layers are read again. */
  saves: number;
  /** The context menu open (docs/specs/whiteboard-shell.md, item 6); undefined when closed. */
  contextMenu?: ContextMenuAt | undefined;
  /** Whether the rulers and the page's guides are shown (docs/specs/variables-and-prefabs.md,
   * item 8); off, or absent, at first. */
  rulers?: boolean | undefined;
  /** The hand on a database page (docs/specs/database-diagram.md), once its code has come. */
  desk?: DatabaseDesk | undefined;
}

/**
 * ContextMenuAt
 *
 * Usage:  where the context menu opens, in CSS pixels of the window (a right-click's clientX and
 *         clientY, or under the selection bar's "More"), and what it acts on: the selection, or
 *         the empty board (Paste, Select all, Zoom to fit).
 */
export interface ContextMenuAt {
  x: number;
  y: number;
  on: 'selection' | 'board';
  /** The menu of a row of the layers: its Rename (docs/specs/layers-and-modes.md, item 30). */
  onRename?: () => void;
  /** What lay under the right-click, the front first, for "Select layer"
   * (docs/specs/variables-and-prefabs.md, item 4): each object's key, kind and label. */
  layers?: readonly MenuLayer[];
}

/**
 * MenuLayer
 *
 * Usage:  an object of the context menu's "Select layer": its key, its kind (a brick's shape, or
 *         'arrow') and its label ('' for its kind's name).
 */
interface MenuLayer {
  key: string;
  kind: number | 'arrow';
  label: string;
}

/**
 * ShellStore
 *
 * Usage:  `get()` the state (the same object while nothing changed), `subscribe(listener)` to be
 *         told of a change, `set(values)` to change some; `subscribe` and `get` fit
 *         useSyncExternalStore.
 */
export class ShellStore {
  private state: ShellState;
  private readonly listeners = new Set<() => void>();

  constructor(initial: ShellState) {
    this.state = initial;
  }

  readonly get = (): ShellState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * set
   *
   * Args:    values: the values that may have changed
   * Purpose: a new state, and the listeners told, only when one of them differs
   */
  set(values: Partial<ShellState>): void {
    const changed = (Object.keys(values) as (keyof ShellState)[]).some(
      (name) => values[name] !== this.state[name],
    );

    if (!changed) {
      return;
    }

    this.state = { ...this.state, ...values };

    for (const listener of this.listeners) {
      listener();
    }
  }
}

/**
 * zoomPercent
 *
 * Args:    scale: screen pixels per board unit
 * Returns: the zoom shown, in percent, rounded
 */
export function zoomPercent(scale: number): number {
  return Math.round(scale * 100);
}

/**
 * parseZoomPercent
 *
 * Args:    text: what the zoom menu's field holds
 * Returns: the scale it asks for ("250", "250 %", "62,5%" give 2.5 and 0.625), undefined when it
 * holds no positive number (docs/specs/zoom-menu.md, functionality 2)
 */
export function parseZoomPercent(text: string): number | undefined {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(text);

  const digits = match?.[1];

  if (digits === undefined) {
    return undefined;
  }

  const percent = Number(digits.replace(',', '.'));

  return percent > 0 ? percent / 100 : undefined;
}

/**
 * saveStateOf
 *
 * Args:
 *   - pending:  the bricks whose change is not saved yet
 *   - retrying: whether a request failed and will be tried again
 *   - pollFailing: whether the last poll of the description failed
 *   - givenUp:  whether changes were given up since the last change saved
 *
 * Returns: the saving's state: given up first, then the API not answering, then sending
 */
export function saveStateOf(
  pending: number,
  retrying: boolean,
  pollFailing: boolean,
  givenUp: boolean,
): SaveState {
  if (givenUp) {
    return 'failed';
  }

  if (retrying || pollFailing) {
    return 'offline';
  }

  return pending > 0 ? 'saving' : 'saved';
}
