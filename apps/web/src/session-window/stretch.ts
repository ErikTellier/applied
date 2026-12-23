// What of the session the timeline shows (docs/specs/session-recorder.md, item 10), shared by the timeline and by the
// strip of the whole session above it. Not in React's state: it changes at the screen's rate while it is dragged, and
// only the two canvases follow.
import { held, zoomed, type Stretch } from './lanes.js';

export class StretchShown {
  private shown: Stretch;
  private readonly told = new Set<() => void>();

  constructor(readonly whole: Stretch) {
    this.shown = whole;
  }

  get value(): Stretch {
    return this.shown;
  }

  /** Shows a stretch, kept inside the session. */
  show(asked: Stretch): void {
    const next = held(asked, this.whole);

    if (next.from !== this.shown.from || next.to !== this.shown.to) {
      this.shown = next;
      this.told.forEach((tell) => {
        tell();
      });
    }
  }

  /** Shows a moment in the middle, `length` ms round it. */
  around(at: number, length: number): void {
    this.show({ from: at - length / 2, to: at + length / 2 });
  }

  zoom(by: number, at?: number): void {
    this.show(zoomed(this.shown, by, at));
  }

  /** Moves by a share of what is shown. */
  pan(share: number): void {
    const { from, to } = this.shown;
    // Its length kept at the session's ends, rather than cut there
    this.show({ from: from + (to - from) * share, to: to + (to - from) * share });
  }

  follow(tell: () => void): () => void {
    this.told.add(tell);

    return () => {
      this.told.delete(tell);
    };
  }
}
