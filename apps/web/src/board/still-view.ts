// Whether the view has been still long enough to show the page's title over the board. The
// title sits at the board's top left, where it covers what is drawn there: it hides as soon as
// the view moves (a pan, a zoom, an object dragged, a stroke drawn) and comes back once the view
// has been still for STILL_MS. Movement only writes a time; one timer, armed while hidden, checks
// it when it fires and waits again for what is left, so a gesture of a thousand pointer moves
// costs no timer each and the listeners (React, through useSyncExternalStore) are told only when
// the title is shown or hidden, never per frame.

/** How long the view stays still before the page's title shows again, in milliseconds. */
export const STILL_MS = 2000;

/**
 * StillViewStore
 *
 * Usage:  `moved()` whenever the view or what is under the pointer moves; `show()` when a page
 *         opens, to show the title at once; `shown()` and `subscribe(listener)` for
 *         useSyncExternalStore; `stop()` when the board closes. `now` reads the time in
 *         milliseconds (performance.now by default; the tests' fake timers move it).
 */
export class StillViewStore {
  private visible = true;
  private last = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly delay = STILL_MS,
    private readonly now: () => number = () => performance.now(),
  ) {}

  readonly shown = (): boolean => this.visible;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * moved
   *
   * Purpose: the title hidden at once, shown again once the view has been still for the delay
   *          from now
   */
  readonly moved = (): void => {
    this.last = this.now();

    this.timer ??= setTimeout(this.check, this.delay);

    this.set(false);
  };

  /**
   * show
   *
   * Purpose: the title shown now (a page opened), whatever moved before
   */
  readonly show = (): void => {
    this.cancel();
    this.set(true);
  };

  /**
   * stop
   *
   * Purpose: the timer cleared and the listeners forgotten: the board closed
   */
  stop(): void {
    this.cancel();
    this.listeners.clear();
  }

  // The timer fired: shown if nothing moved since it was armed, else armed again for what is left
  private readonly check = (): void => {
    const left = this.last + this.delay - this.now();

    if (left > 0) {
      this.timer = setTimeout(this.check, left);
      return;
    }

    this.timer = undefined;
    this.set(true);
  };

  private cancel(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private set(visible: boolean): void {
    if (this.visible === visible) {
      return;
    }

    this.visible = visible;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
