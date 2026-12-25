// The page's changes sent, and what is not saved yet sent as it goes: reloaded, closed, left for another project
// (docs/specs/live-layer.md, "The page goes"). A page that goes gets no more answers and only one small request, which
// the browser ends without it (keepalive). That request holds the batch in flight again, then what waits behind it: each
// batch has a name, so the server writes it once whichever request comes first. Nothing is kept on this PC to be sent
// later: it could go over newer work. What such a request cannot take, the browser asks about before the page goes.
import { MAX_BATCH, type BoardChange } from '@applied/contracts/change';
import {
  ChangesRefused,
  postChanges,
  sendLeaving,
  type ChangesBody,
  type LeavingBody,
} from '../api/client.js';
import { KEEPALIVE_MAX } from '../api/typed-numbers.js';
import type { Leaving, Send } from './change-queue.js';

/**
 * Saver
 *
 * Usage:  `send` is what the page's queue sends with; `asks` whether to ask before the page goes; `leave` sends what
 *         `leaving` gives (ChangeQueue.leaving), once.
 */
export class Saver {
  // The batches of this page, named by it and by their number
  private readonly page = Array.from(crypto.getRandomValues(new Uint32Array(3)), (part) =>
    part.toString(36),
  ).join('');
  private count = 0;
  // The last batch sent, while nothing says whether it was written
  private unanswered: ChangesBody | undefined;

  constructor(
    // The board's version now
    private readonly version: () => number,
  ) {}

  readonly send: Send = async (changes: BoardChange[], parts, links, arrows) => {
    // The same changes tried again: the same batch, by the same name
    const body: ChangesBody =
      this.unanswered?.changes === changes
        ? this.unanswered
        : {
            batch: this.named(),
            changes,
            ...(parts && { parts }),
            ...(links && { links }),
            ...(arrows && { arrows }),
          };
    this.unanswered = body;

    try {
      const answer = await postChanges(this.version(), body);
      this.unanswered = undefined;
      return answer;
    } catch (error) {
      if (error instanceof ChangesRefused) {
        this.unanswered = undefined;
      }

      throw error;
    }
  };

  /**
   * asks
   *
   * Args:    leaving: what is not saved yet; retrying: whether the last request failed
   * Returns: whether the page's last request may not save it all: too large for one, waiting for the server to write
   *          its brick, or the server out of reach
   */
  asks(leaving: Leaving | undefined, retrying: boolean): boolean {
    if (!leaving) {
      return false;
    }

    return (
      retrying ||
      leaving.held ||
      leaving.changes.length > MAX_BATCH ||
      new TextEncoder().encode(JSON.stringify(this.bodyOf(leaving))).length > KEEPALIVE_MAX
    );
  }

  /**
   * leave
   *
   * Args:    leaving: what is not saved yet
   * Returns: once it is given to the browser to send, nothing known of the answer
   */
  leave(leaving: Leaving): void {
    const body = this.bodyOf(leaving);

    if (body) {
      sendLeaving(this.version(), body);
    }
  }

  private bodyOf({ unanswered, changes, parts, links, arrows }: Leaving): LeavingBody | undefined {
    const before = unanswered ? this.unanswered : undefined;

    // Nothing behind the batch in flight: that one again, in case the first request never got there
    return changes.length === 0
      ? before
      : { batch: this.named(), ...(before && { before }), changes, parts, links, arrows };
  }

  private named(): string {
    this.count += 1;
    return `${this.page}-${String(this.count)}`;
  }
}
