// What the interface's shell shows of the board (docs/specs/interface-shell.md, Front): the active
// tool, the zoom in percent, the saving's state, whether the board is empty, its title. A small
// store the components read with useSyncExternalStore: it notifies only when a value changed, so
// a zoom at 60 frames a second re-renders the percent when its rounded value changes, never the
// board.

/**
 * Tool
 *
 * Usage:  the tool the left button uses on the board.
 */
export type Tool = 'select' | 'hand' | 'rectangle';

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
 * the board holds no brick; title: the board's.
 */
export interface ShellState {
  tool: Tool;
  zoom: number;
  save: SaveState;
  empty: boolean;
  title: string;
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
