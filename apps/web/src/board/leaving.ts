// The page's changes sent, and what is not saved yet sent as it goes: reloaded, closed, left for another project
// (docs/specs/live-layer.md, "The page goes"). A page that goes gets no more answers and only one small request, which
// the browser ends without it (keepalive). That request holds the batch in flight again, then what waits behind it: each
// batch has a name, so the server writes it once whichever request comes first. Nothing is kept on this PC to be sent
// later: it could go over newer work. What such a request cannot take, the browser asks about before the page goes.
// The formulas not sent yet go last in it (docs/specs/formulas.md, step 3): their boxes may have no number yet, which only
// the server can give them. Too long for it all, the formulas give way, the last ones typed kept first: never the changes.
import { MAX_BATCH, type BoardChange } from '@applied/contracts/change';
import {
  ChangesRefused,
  postChanges,
  sendLeaving,
  type ChangesBody,
  type LeavingBlock,
  type LeavingBody,
} from '../api/client.js';
import { KEEPALIVE_MAX } from '../api/typed-numbers.js';
import type { Leaving, Send } from './change-queue.js';

const NOTHING: Pick<Leaving, 'changes' | 'parts' | 'links' | 'arrows'> = {
  changes: [],
  parts: {},
  links: {},
  arrows: {},
};

const fits = (body: LeavingBody | undefined): boolean =>
  body === undefined || new TextEncoder().encode(JSON.stringify(body)).length <= KEEPALIVE_MAX;

// The desktop app keeps the page while it sends (main.rs, TELL_LEAVING), so no request is too large there
const staysWhileSending = (): boolean => 'appliedSent' in globalThis;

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
   * Args:    leaving: what is not saved yet; retrying: whether the last request failed; blocks: the formulas not sent
   * Returns: whether the page's last request may not save it all: too large for one, waiting for the server to write
   *          its brick, or the server out of reach
   */
  asks(
    leaving: Leaving | undefined,
    retrying: boolean,
    blocks: readonly LeavingBlock[] = [],
  ): boolean {
    const behind = leaving && (retrying || leaving.held || leaving.changes.length > MAX_BATCH);
    return behind === true || !fits(this.bodyOf(leaving, blocks));
  }

  /**
   * leave
   *
   * Args:    leaving: what is not saved yet; blocks: the formulas not sent yet, in the order typed
   * Returns: once it is given to the browser to send, nothing known of the answer
   */
  leave(leaving: Leaving | undefined, blocks: readonly LeavingBlock[] = []): void {
    let body = this.bodyOf(leaving, blocks);

    if (!staysWhileSending() && !fits(body)) {
      const kept: LeavingBlock[] = [];

      for (const block of blocks.toReversed()) {
        if (fits(this.bodyOf(leaving, [block, ...kept]))) {
          kept.unshift(block);
        }
      }

      body = this.bodyOf(leaving, kept);
    }

    if (body) {
      sendLeaving(this.version(), body);
    }
  }

  private bodyOf(
    leaving: Leaving | undefined,
    blocks: readonly LeavingBlock[],
  ): LeavingBody | undefined {
    const before = leaving?.unanswered ? this.unanswered : undefined;
    const { changes, parts, links, arrows } = leaving ?? NOTHING;

    // Nothing behind the batch in flight: that one again, in case the first request never got there
    return changes.length === 0 && blocks.length === 0
      ? before
      : {
          batch: this.named(),
          ...(before && { before }),
          changes,
          parts,
          links,
          arrows,
          ...(blocks.length > 0 && { blocks: [...blocks] }),
        };
  }

  private named(): string {
    this.count += 1;
    return `${this.page}-${String(this.count)}`;
  }
}
