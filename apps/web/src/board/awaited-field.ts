// A field of the board asked for before its code is there: the writing line, a cell of a small table. The page is shown
// before either is fetched (docs/specs/one-simple-app.md), and a person may press at once: what they asked for is done as
// the code comes, and what they type meanwhile is kept for the field rather than taken by the board (kept-keys.ts).
import { keepKeys } from './kept-keys.js';

/**
 * AwaitedField
 *
 * Usage:  one a code. ask() with what opens the field, once the code is there; come() as it is; forget() when the page
 *         changes or the code cannot be fetched. Escape forgets it too, and any press.
 */
export class AwaitedField<T> {
  private open: ((code: T) => void) | undefined;
  private giveKeys: (() => void) | undefined;

  /** `into`: what matches the field. */
  constructor(private readonly into: string) {}

  /** What opens the field, done as the code comes; the keys are the field's from now on. */
  ask(open: (code: T) => void): void {
    this.forget();
    this.open = open;
    this.giveKeys = keepKeys(this.into, this.forget);
    window.addEventListener('pointerdown', this.forget, { capture: true, once: true });
  }

  /** The code is there: the field asked for is opened, and the keys given back when it did not open after all. */
  come(code: T): void {
    const { open } = this;

    if (!open) {
      return;
    }

    this.open = undefined;
    open(code);

    if (document.activeElement?.matches(this.into) !== true) {
      this.forget();
    }
  }

  /** Nothing is asked for any more, and the board has its keys. */
  readonly forget = (): void => {
    window.removeEventListener('pointerdown', this.forget, { capture: true });
    this.open = undefined;
    this.giveKeys?.();
    this.giveKeys = undefined;
  };
}
