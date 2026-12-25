// Saving the page's changes (docs/specs/live-layer.md, Front): each changed brick's last state,
// gathered for SEND_EVERY_MS then sent, one request every SEND_EVERY_MS at most, one in flight at a time, MAX_BATCH changes a request
// at most: a brick moved every frame sends ten states a second, not sixty. A batch the API
// refuses is undone; one that cannot reach it is tried again as it was after 1, 2 then 4 s, then undone.
// A change carries its brick whole, so one saved after the server wrote the brick itself (a formula's block, fitted to
// its result) would write over it: whoever asks the server for that keeps the brick meanwhile (keep), and its
// changes go before or after, never across.
// A page that goes cannot wait: what is not saved yet is given whole (leaving), for one last request (leaving.ts).
import {
  MAX_BATCH,
  type ArrowChange,
  type BoardChange,
  type BrickFields,
} from '@applied/contracts/change';
import { ChangesRefused } from '../api/client.js';
import { probe } from '../session/probe.js';
import { isArrowKey, PLAIN_ARROW } from './arrows.js';

/** The time between two requests at least, in ms. */
export const SEND_EVERY_MS = 100;

/** The waits before each new try of a batch that could not be sent, in ms. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 4_000];

/**
 * QueueHost
 *
 * Usage:  what the queue reads and tells: a brick's state now by key (its id, undefined while
 * created and not saved; its fields, null once deleted; undefined when the brick is no longer
 * changed), the bricks saved with the number of their batch's last change and the ids of those
 * created, and the bricks whose changes were refused or lost, to undo; and that what it sends
 * changed (a request out, answered, to be tried again), for the saving's state. An arrow's key
 * (arrows.ts) is asked for its change whole: null when there is nothing to send.
 */
export interface QueueHost {
  stateOf(key: string): { id: number | undefined; fields: BrickFields | null } | undefined;
  arrowChangeOf?(key: string): ArrowChange | null;
  saved(keys: string[], seq: number, ids: Record<string, number>): void;
  failed(keys: string[]): void;
  sending?(): void;
  /** The original's brick a brick created follows, when it is a part of a prefab's copy
   * (docs/specs/variables-and-prefabs.md, step 3); undefined for any other. */
  partOf?(key: string): number | undefined;
  /** The brick whose links a brick created takes: the one it was copied from, or the one deleted that
   * it is again (docs/specs/variables-and-prefabs.md, item 36); undefined for none. */
  linksOf?(key: string): number | undefined;
  /** The arrow an arrow created is made from, when that one carried a value: its formula and its own
   * inputs are taken with it (docs/specs/formulas.md, step 4); undefined for any other. */
  arrowFrom?(key: string): number | undefined;
}

/**
 * Send
 *
 * Usage:  sends a batch: the number of its last change and the created bricks' ids; throws a
 * ChangesRefused when the API refuses it.
 */
export type Send = (
  changes: BoardChange[],
  parts?: Record<string, number>,
  links?: Record<string, number>,
  arrows?: Record<string, number>,
) => Promise<{ seq: number; ids: Record<string, number> }>;

/**
 * LeavingChange
 *
 * Usage:  a change of the last request: as any other, or of a brick or an arrow the batch before it creates, whose id
 *         the page does not know yet, named by its reference.
 */
export type LeavingChange =
  | BoardChange
  | { op: 'update'; ref: string; kind?: 'arrow'; fields: object }
  | { op: 'delete'; ref: string; kind?: 'arrow' };

/**
 * Leaving
 *
 * Usage:  what is not saved as the page goes: `unanswered`, whether the last request has no answer, or none that says
 *         if it was written; the changes waiting behind it, with what is said of the bricks they create; `held`,
 *         whether others wait for the server to write their brick (keep), which are not among them.
 */
export interface Leaving {
  unanswered: boolean;
  changes: LeavingChange[];
  parts: Record<string, number>;
  links: Record<string, number>;
  arrows: Record<string, number>;
  held: boolean;
}

/**
 * Timers
 *
 * Usage:  the clock and timers the queue uses, fakes in the tests.
 */
export interface Timers {
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
}

const browserTimers: Timers = {
  now: () => performance.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
};

/**
 * Keeping
 *
 * Usage:  a brick kept while the server writes it: `ready` once its changes so far are saved (or given up), those
 *         made since waiting until `free()`.
 */
export interface Keeping {
  ready: Promise<void>;
  free: () => void;
}

// A request: the bricks it holds by key, their changes, and what is said of those it creates
interface Request extends Pick<Leaving, 'parts' | 'links' | 'arrows'> {
  keys: string[];
  changes: BoardChange[];
}

// A brick kept: whether its changes so far are still to send, its fields as they were last sent, and what is told
// once they are saved
interface Kept {
  due: boolean;
  told: BrickFields | undefined;
  ready: () => void;
  // Those that ask to keep it too, each in its turn once the one before is freed
  next: { ready: () => void; fields: () => BrickFields | undefined }[];
}

/**
 * ChangeQueue
 *
 * Usage:  `mark(key)` whenever a brick changes; the queue sends on its own. `pending` counts the
 *         bricks whose last change is not saved yet; `busy` whether a request is in flight.
 */
export class ChangeQueue {
  // The bricks changed since their last request, in the order they changed
  private readonly waiting = new Set<string>();
  // The bricks of the request in flight
  private sending: string[] = [];
  // Those of the last request while nothing says whether it was written: in flight, or to be tried again
  private unanswered = new Set<string>();
  // The last request, when it is to be tried again
  private again: Request | undefined;
  private lastSent = -Infinity;
  private scheduled = false;
  private attempt = 0;
  private stopped = false;
  private nextTry: number | undefined;
  private readonly kept = new Map<string, Kept>();

  constructor(
    private readonly send: Send,
    private readonly host: QueueHost,
    private readonly timers: Timers = browserTimers,
  ) {}

  /** The bricks whose last change is not saved yet. */
  get pending(): number {
    return new Set([...this.waiting, ...this.unanswered]).size;
  }

  /** Whether a request is in flight. */
  get busy(): boolean {
    return this.sending.length > 0;
  }

  /** Whether a request failed for the network or the API and will be tried again. */
  get retrying(): boolean {
    return this.attempt > 0;
  }

  /** The bricks of the request in flight. */
  get sendingCount(): number {
    return this.sending.length;
  }

  /** The retry under way: its attempt (1 to RETRY_DELAYS_MS.length) and when it sends. */
  get retry(): { attempt: number; of: number; at: number } | undefined {
    return this.attempt > 0 && this.nextTry !== undefined
      ? { attempt: this.attempt, of: RETRY_DELAYS_MS.length, at: this.nextTry }
      : undefined;
  }

  /** Whether this brick is in the request in flight. */
  sends(key: string): boolean {
    return this.sending.includes(key);
  }

  /** Whether this brick has a change not saved yet. */
  has(key: string): boolean {
    return this.waiting.has(key) || this.unanswered.has(key);
  }

  /** A brick changed: its state now is sent with the next request, SEND_EVERY_MS from now at
   * most, the changes of that time gathered in it. */
  mark(key: string): void {
    probe.queued?.();
    this.waiting.add(key);
    this.schedule(SEND_EVERY_MS);
  }

  /**
   * keep
   *
   * Args:    key: a brick or an arrow the server is about to write; fields: reads a brick's as they are
   * Returns: when its changes so far are saved, at once when they are, and how to let those made since go. Kept
   *          already, it waits for that one to be freed first
   */
  keep(key: string, fields: () => BrickFields | undefined = () => undefined): Keeping {
    let ready: () => void = () => undefined;
    const answer = new Promise<void>((done) => {
      ready = done;
    });
    const before = this.kept.get(key);

    if (before) {
      before.next.push({ ready, fields });
    } else {
      this.start(key, { ready, fields }, []);
    }

    return {
      ready: answer,
      free: () => {
        const kept = this.kept.get(key);

        if (kept?.ready !== ready) {
          // Given up before its turn
          const at = kept?.next.findIndex((one) => one.ready === ready) ?? -1;

          if (at >= 0) {
            kept?.next.splice(at, 1);
          }

          return;
        }

        this.kept.delete(key);
        const [next, ...others] = kept.next;

        if (next) {
          this.start(key, next, others);
        }

        this.schedule(0);
      },
    };
  }

  // A brick kept from now on, by the one whose turn it is
  private start(key: string, { ready, fields }: Kept['next'][number], next: Kept['next']): void {
    const due = this.waiting.has(key);
    this.kept.set(key, { due, told: due ? undefined : fields(), ready, next });

    if (this.stopped || !this.has(key)) {
      ready();
    }
  }

  /** Whether this brick is kept. */
  keeps(key: string): boolean {
    return this.kept.has(key);
  }

  /** A brick kept that changed since: its fields as the server was last told them; undefined for any other. */
  toldOf(key: string): BrickFields | undefined {
    return this.waiting.has(key) ? this.kept.get(key)?.told : undefined;
  }

  /** Sends nothing more (the page goes). */
  stop(): void {
    this.stopped = true;

    for (const { ready, next } of this.kept.values()) {
      ready();
      next.forEach((one) => {
        one.ready();
      });
    }
  }

  /**
   * leaving
   *
   * Returns: what is not saved yet, for the page's last request; undefined when all is, or once stopped. Nothing is
   *          changed here: the page may stay
   */
  leaving(): Leaving | undefined {
    if (this.stopped || (this.waiting.size === 0 && this.unanswered.size === 0)) {
      return undefined;
    }

    const changes: LeavingChange[] = [];
    let held = false;

    for (const key of this.ordered()) {
      if (!this.goes(key)) {
        held = true;
        continue;
      }

      const change = this.unanswered.has(key) ? this.renamed(key) : this.changeOf(key);

      if (change) {
        changes.push(change);
      }
    }

    return { unanswered: this.unanswered.size > 0, changes, ...this.saidOf(changes), held };
  }

  // The change of a brick the unanswered request holds too: one it creates is there, or will be, once this one is read
  private renamed(key: string): LeavingChange | null {
    const change = this.changeOf(key);

    if (change?.op === 'create') {
      return 'kind' in change
        ? { op: 'update', kind: 'arrow', ref: key, fields: { ...PLAIN_ARROW, ...change.arrow } }
        : { op: 'update', ref: key, fields: change.brick };
    }

    // Created by that request, and deleted since
    if (!change && isArrowKey(key)) {
      return { op: 'delete', kind: 'arrow', ref: key };
    }

    return change ?? (this.host.stateOf(key)?.fields === null ? { op: 'delete', ref: key } : null);
  }

  // Whether a brick waiting may be sent: one kept is, for its changes made before
  private goes(key: string): boolean {
    return this.kept.get(key)?.due !== false;
  }

  // The bricks a request saved, or gave up: those kept are told
  private tellKept(keys: readonly string[]): void {
    for (const key of keys) {
      const kept = this.kept.get(key);

      if (kept && !kept.due) {
        kept.ready();
      }
    }
  }

  // The next request, no sooner than SEND_EVERY_MS after the last, and `delay` from now
  private schedule(delay: number): void {
    if (this.scheduled || this.busy || this.stopped || (this.waiting.size === 0 && !this.again)) {
      return;
    }

    this.scheduled = true;
    const wait = Math.max(delay, this.lastSent + SEND_EVERY_MS - this.timers.now());
    this.timers.setTimeout(() => {
      this.scheduled = false;
      void this.flush();
    }, wait);
  }

  // The next request: the last one again as it was, if nothing said whether it was written, so that the server knows it
  // and writes it once; else the waiting bricks' states now
  private async flush(): Promise<void> {
    if (this.busy || this.stopped) {
      return;
    }

    const request = this.again ?? this.gathered();
    this.again = undefined;

    if (request) {
      await this.sendOne(request);
    }
  }

  // The waiting bricks' states now, MAX_BATCH at most; undefined when there is nothing to send
  private gathered(): Request | undefined {
    const changes: BoardChange[] = [];
    const keys: string[] = [];

    for (const key of this.ordered().filter((waiting) => this.goes(waiting))) {
      if (changes.length >= MAX_BATCH) {
        break;
      }

      const change = this.changeOf(key);
      const kept = this.kept.get(key);
      this.waiting.delete(key);

      if (kept) {
        kept.due = false;
        kept.told = isArrowKey(key) ? undefined : (this.host.stateOf(key)?.fields ?? undefined);
      }

      if (change) {
        changes.push(change);
        keys.push(key);
      } else {
        // Nothing to save after all
        kept?.ready();
      }
    }

    return changes.length === 0 ? undefined : { keys, changes, ...this.saidOf(changes) };
  }

  private async sendOne(request: Request): Promise<void> {
    const { keys, changes, parts, links, arrows } = request;
    this.sending = keys;
    this.unanswered = new Set(keys);
    this.lastSent = this.timers.now();
    this.host.sending?.();

    try {
      const { seq, ids } = await (Object.keys(arrows).length > 0
        ? this.send(changes, parts, links, arrows)
        : Object.keys(links).length > 0
          ? this.send(changes, parts, links)
          : Object.keys(parts).length > 0
            ? this.send(changes, parts)
            : this.send(changes));
      this.attempt = 0;
      this.unanswered.clear();
      this.done();
      this.host.saved(keys, seq, ids);
      this.tellKept(keys);
    } catch (error) {
      this.done();

      if (!(error instanceof ChangesRefused) && this.attempt < RETRY_DELAYS_MS.length) {
        const delay = RETRY_DELAYS_MS[this.attempt] ?? 0;
        this.attempt += 1;
        this.nextTry = this.timers.now() + delay;
        this.again = request;
        this.host.sending?.();
        this.schedule(delay);
        return;
      }

      this.attempt = 0;
      this.unanswered.clear();
      this.host.failed(keys.filter((key) => !this.waiting.has(key)));
      this.tellKept(keys);
    }

    this.schedule(0);
  }

  // The bricks waiting, in the order a request holds them. The bricks first: an arrow's end may name a brick created
  // in the same batch; and of them those created: a brick may be put in a frame created after it
  private ordered(): string[] {
    const rank = (key: string): number =>
      isArrowKey(key) ? 2 : this.host.stateOf(key)?.id === undefined ? 0 : 1;
    return [...this.waiting]
      .map((key) => ({ key, rank: rank(key) }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ key }) => key);
  }

  // What a request says of the bricks and the arrows it creates, beside them
  private saidOf(changes: readonly LeavingChange[]): Pick<Leaving, 'parts' | 'links' | 'arrows'> {
    // The bricks created as parts of a prefab's copies, by their reference: the server links them
    const parts: Record<string, number> = {};
    // And those that take another brick's links
    const links: Record<string, number> = {};

    // And the arrows made from one that carried a value
    const arrows: Record<string, number> = {};

    for (const change of changes) {
      if (change.op === 'create' && 'kind' in change) {
        const from = this.host.arrowFrom?.(change.ref);

        if (from !== undefined) {
          arrows[change.ref] = from;
        }
      } else if (change.op === 'create') {
        const source = this.host.partOf?.(change.ref);

        if (source !== undefined) {
          parts[change.ref] = source;
        }

        const from = this.host.linksOf?.(change.ref);

        if (from !== undefined) {
          links[change.ref] = from;
        }
      }
    }

    return { parts, links, arrows };
  }

  // The request over: its bricks no longer in flight
  private done(): void {
    this.sending = [];
  }

  // The change to send for a brick now (a created brick's id is known once its request is over:
  // one request at a time); null when there is nothing to send (created and deleted before it
  // was saved)
  private changeOf(key: string): BoardChange | null {
    if (isArrowKey(key)) {
      return this.host.arrowChangeOf?.(key) ?? null;
    }

    const state = this.host.stateOf(key);

    if (!state) {
      return null;
    }

    const { id, fields } = state;

    if (id === undefined) {
      return fields ? { op: 'create', ref: key, brick: fields } : null;
    }

    return fields ? { op: 'update', id, fields } : { op: 'delete', id };
  }
}
