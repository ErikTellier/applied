// Play and the links on the board (board-play.ts), fetched as the board starts rather than with its first script:
// nothing of them is needed to draw a page. Until they are there it is at rest, and a start asked for waits for them.
import type { BoardPlay, PlayHost, PlayState } from './board-play.js';
import { untilLoaded } from './plot-code.js';

const AT_REST: PlayState = { playing: false, moved: false, canBack: false };

/**
 * LatePlay
 *
 * Usage:  made once by the engine; `now` is the Play itself, undefined until its code is there; get() and
 *         subscribe() are its state, told of its coming too; start(), drawn() and prefabsMoved() are passed on to it;
 *         dispose() with the engine.
 */
export class LatePlay {
  private made: BoardPlay | undefined;
  private readonly listeners = new Set<() => void>();
  private prefabRev: number | undefined;
  private wanted = false;
  private gone = false;

  constructor(host: PlayHost) {
    void untilLoaded(() => import('./board-play.js')).then((code) => {
      if (this.gone) {
        return;
      }

      const play = new code.BoardPlay(host);
      this.made = play;
      play.subscribe(this.tell);
      // Read with the object already selected, whose links it shows
      play.prefabsMoved(this.prefabRev ?? -1);
      this.tell();

      if (this.wanted) {
        play.start();
      }
    });
  }

  private readonly tell = (): void => {
    for (const listener of this.listeners) {
      listener();
    }
  };

  readonly now = (): BoardPlay | undefined => this.made;

  readonly get = (): PlayState => this.made?.get() ?? AT_REST;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  start(): void {
    this.wanted = true;
    this.made?.start();
  }

  drawn(): void {
    this.made?.drawn();
  }

  prefabsMoved(rev: number | undefined): void {
    this.prefabRev = rev;
    this.made?.prefabsMoved(rev);
  }

  dispose(): void {
    this.gone = true;
    this.made?.dispose();
  }
}
