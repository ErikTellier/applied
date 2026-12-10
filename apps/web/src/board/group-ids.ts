// The group ids this page hands out (docs/specs/groups.md): reserved from the server a block at
// a time, so that Ctrl+G, a paste and a pencil line make their groups at once, with ids no other
// page gives. The block is asked for again once it runs low, before it is used up.

/** The ids asked for at a time. */
export const GROUP_BLOCK = 64;

// Asked for again when fewer ids than this are left
const LOW = 16;

/**
 * GroupIds
 *
 * Usage:  take() for an id at once (undefined while none is reserved yet), ready() to wait for
 *         some; the block is reserved through the function given (the API's, a fake in tests).
 */
export class GroupIds {
  private next = 0;
  private end = 0;
  private asking: Promise<void> | undefined;

  constructor(
    private readonly reserve: (count: number) => Promise<{ first: number; count: number }>,
  ) {}

  /** How many ids are reserved and not handed out yet. */
  get left(): number {
    return this.end - this.next;
  }

  /**
   * take
   *
   * Returns: an id no group has, undefined while none is reserved (ready() waits for some)
   * Purpose: a block asked for again once few are left
   */
  take(): number | undefined {
    if (this.left <= LOW) {
      void this.ready().catch(() => undefined);
    }

    if (this.left === 0) {
      return undefined;
    }

    const id = this.next;
    this.next += 1;
    return id;
  }

  /**
   * ready
   *
   * Returns: once some ids are reserved: at once when some are, after the block asked for
   * otherwise; rejects when the server could not give any
   */
  ready(): Promise<void> {
    if (this.left > LOW) {
      return Promise.resolve();
    }

    this.asking ??= this.reserve(GROUP_BLOCK)
      .then(({ first, count }) => {
        // The ids left before are lost: few, and the counter has room for billions
        this.next = first;
        this.end = first + count;
      })
      .finally(() => {
        this.asking = undefined;
      });

    return this.left > 0 ? Promise.resolve() : this.asking;
  }
}
