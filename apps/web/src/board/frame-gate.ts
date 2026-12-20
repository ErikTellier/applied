// The board's frames asked for, and the engine's sleep (docs/specs/variables-pages.md, "No engine on
// this page"): one frame at the next animation frame whatever the number of asks before it, none
// while the engine sleeps under a variables page. A frame asked for while asleep is not lost: the
// wake always draws one, so what changed meanwhile is on the screen at the first frame. Kept apart
// from the renderer so that it is tested without a GPU.

// The window's own, called on the window: kept as methods of the gate, they would throw
const animationFrame = (callback: () => void): number => requestAnimationFrame(callback);
const cancelFrame = (frame: number): void => {
  cancelAnimationFrame(frame);
};

/**
 * FrameGate
 *
 * Usage:  `new FrameGate(draw)`; request() wherever the screen should change, sleep() when the
 * board is out of sight, wake() when it is shown again (one frame drawn at once), stop() when the
 * renderer goes. The animation frame's functions may be given, for the tests.
 */
export class FrameGate {
  /** Whether the engine sleeps: no animation frame asked for, none running. */
  asleep = false;
  /** The frames drawn since the start, for the stats and the tests. */
  drawn = 0;
  // The animation frame asked for, if any
  private frame: number | undefined;
  // Whether a frame was asked for while asleep (drawn at the wake all the same)
  private wanted = false;
  // The frame's callback, made once rather than at every ask
  private readonly run = (): void => {
    this.frame = undefined;
    this.drawn += 1;
    this.draw();
  };

  constructor(
    private readonly draw: () => void,
    private readonly schedule: (callback: () => void) => number = animationFrame,
    private readonly cancel: (frame: number) => void = cancelFrame,
  ) {}

  /**
   * request
   *
   * Purpose: one frame at the next animation frame, unless one is already asked for; while
   * asleep, noted only
   */
  request(): void {
    if (this.asleep) {
      this.wanted = true;
      return;
    }

    this.frame ??= this.schedule(this.run);
  }

  /**
   * sleep
   *
   * Purpose: the frame asked for, if any, cancelled and kept for the wake; no other asked for
   * until then
   */
  sleep(): void {
    if (this.asleep) {
      return;
    }

    this.asleep = true;

    if (this.frame !== undefined) {
      this.cancel(this.frame);
      this.frame = undefined;
      this.wanted = true;
    }
  }

  /**
   * wake
   *
   * Returns: whether the engine slept
   * Purpose: frames asked for again, the first at once: what changed while asleep is drawn
   */
  wake(): boolean {
    if (!this.asleep) {
      return false;
    }

    this.asleep = false;
    this.wanted = false;
    this.request();
    return true;
  }

  /** Whether a frame was asked for while asleep. */
  get waiting(): boolean {
    return this.wanted;
  }

  /**
   * stop
   *
   * Purpose: the frame asked for cancelled, none asked for again
   */
  stop(): void {
    if (this.frame !== undefined) {
      this.cancel(this.frame);
      this.frame = undefined;
    }

    this.asleep = true;
    this.wanted = false;
  }
}
