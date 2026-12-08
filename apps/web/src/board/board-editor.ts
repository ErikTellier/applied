// The engine's editing API (docs/specs/live-layer.md, Front): the changes the page makes, drawn at
// the next frame in the live layer and saved by the queue; those other pages made, read from the
// board's description; and the bricks that go back into their chunks once baked. The selection
// and the editing steps call it; the tests and the bench call it through `window.__board`.
import { parseFields, type BrickFields } from '@applied/contracts/change';
import type { BoardDescription } from '../api/client.js';
import { ChangeQueue, type Send, type Timers } from './change-queue.js';
import { keyOf, type LiveLayer } from './live-layer.js';

/**
 * EditChange
 *
 * Usage:  a change the page makes: a create names its brick by a reference of the page's own
 * (unique); an update or a delete names a brick by its id, or by that reference while it has no
 * id yet. An update carries the fields it changes only.
 */
export type EditChange =
  | { op: 'create'; ref: string; brick: BrickFields }
  | { op: 'update'; id: number | string; fields: Partial<BrickFields> }
  | { op: 'delete'; id: number | string };

// A change resolved: the brick's key, id, and whole state after it (null once deleted)
interface Resolved {
  key: string;
  id: number | undefined;
  fields: BrickFields | null;
}

// A brick's state before its first change not saved yet: its baked copy (no live brick then),
// nothing (a brick created), or its live state
type Base = { kind: 'baked' } | { kind: 'none' } | { kind: 'live'; fields: BrickFields | null };

/**
 * BoardEditor
 *
 * Usage:  apply() the page's changes; sync() each new description; settle() once the chunks it
 *         names are all on the GPU. `pending` counts the bricks whose change is not saved yet.
 */
export class BoardEditor {
  private readonly queue: ChangeQueue;
  private readonly bases = new Map<string, Base>();
  // The bricks put in the live layer by hold(), with no change of theirs yet
  private readonly held = new Set<string>();
  // The bricks held, whose text is open: they stay in the live layer, even once baked
  private readonly pinned = new Set<string>();
  // The ids the API gave the bricks created here, by their references
  private readonly identified = new Map<string, number>();
  // Called when the live layer changed, for a frame to be drawn
  onChange: () => void = () => undefined;
  /** Called when the saving's state may have changed (docs/specs/interface-shell.md). */
  onSaveState: () => void = () => undefined;
  // Whether changes were given up since the last change saved
  private lost = false;

  constructor(
    private readonly layer: LiveLayer,
    send: Send,
    timers?: Timers,
  ) {
    this.queue = new ChangeQueue(
      send,
      {
        stateOf: (key) => {
          const brick = this.layer.get(key);
          return brick ? { id: brick.id, fields: brick.fields } : undefined;
        },
        saved: (keys, seq, ids) => {
          this.lost = false;
          this.saved(keys, seq, ids);
          this.onSaveState();
        },
        failed: (keys) => {
          this.lost = true;
          this.undo(keys);
          this.onSaveState();
        },
        sending: () => {
          this.onSaveState();
        },
      },
      timers,
    );
  }

  /** Whether a request failed for the network or the API and will be tried again. */
  get retrying(): boolean {
    return this.queue.retrying;
  }

  /** The bricks of the request in flight. */
  get sending(): number {
    return this.queue.sendingCount;
  }

  /** The retry under way, if any (ChangeQueue.retry). */
  get retry(): { attempt: number; of: number; at: number } | undefined {
    return this.queue.retry;
  }

  /** Whether changes were given up (refused, or lost after the last try) since the last saved. */
  get givenUp(): boolean {
    return this.lost;
  }

  /** The bricks whose last change is not saved yet. */
  get pending(): number {
    return this.queue.pending;
  }

  /** The bricks of the live layer. */
  get live(): number {
    return this.layer.size;
  }

  /** Whether the frame drawn last holds every change applied so far. */
  get drawn(): boolean {
    return this.layer.sent;
  }

  /**
   * The live layer's edits so far, and those the frames drawn hold: a change applied is drawn
   * once `drawnEdits` reaches the `edits` read just after it (the bench checks it at the next
   * frame), whatever came after it.
   */
  get edits(): number {
    return this.layer.edits;
  }

  get drawnEdits(): number {
    return this.layer.sentEdits;
  }

  /**
   * fieldsOf
   *
   * Args:    key: a brick's key in the live layer (keyOf(id) for a saved brick)
   * Returns: its state now: its live state, or its baked copy's from its loaded chunk; undefined
   * once deleted, or when the page does not hold it
   */
  fieldsOf(key: string): BrickFields | undefined {
    const brick = this.layer.get(key);

    if (brick) {
      return brick.fields ?? undefined;
    }

    return key.startsWith('#') ? this.layer.bakedFields(Number(key.slice(1))) : undefined;
  }

  /**
   * hold
   *
   * Args:    key: a brick's key in the live layer
   * Returns: whether the page holds the brick
   * Purpose: the brick drawn from the live layer (its baked copy hidden) without a change to
   * save, so its drawn text may be left out while it is edited (docs/specs/text-editing.md); it
   * stays there until released, even once its changes are baked
   */
  hold(key: string): boolean {
    if (this.layer.get(key)) {
      const held = this.fieldsOf(key) !== undefined;

      if (held) {
        this.pinned.add(key);
      }

      return held;
    }

    const fields = this.fieldsOf(key);

    if (!fields) {
      return false;
    }

    this.layer.put(key, Number(key.slice(1)), fields, 0);
    this.held.add(key);
    this.pinned.add(key);
    this.onChange();
    return true;
  }

  /**
   * release
   *
   * Args:    key: a brick held
   * Purpose: a brick held and never changed leaves the live layer, its baked copy shown again; a
   * changed one stays until its change is baked, as any
   */
  release(key: string): void {
    this.pinned.delete(key);

    if (!this.held.delete(key)) {
      return;
    }

    const brick = this.layer.get(key);

    if (brick?.seq === 0 && !this.bases.has(key) && !this.queue.has(key)) {
      this.layer.remove(key);
      this.onChange();
    }
  }

  /** Whether a request is in flight: a description read meanwhile may miss its changes. */
  get busy(): boolean {
    return this.queue.busy;
  }

  /**
   * apply
   *
   * Args:    changes: the page's, in order
   * Purpose: each drawn at the next frame and queued to be saved; throws, applying none, for a
   * field out of the brick's limits, a brick the page does not know (its chunk not loaded), or a
   * reference used twice
   */
  apply(changes: EditChange[]): void {
    // Resolved in order, each seeing those before it, before any is applied
    const staged = new Map<string, Resolved>();
    const next = changes.map((change, i) => {
      const resolved = this.resolve(change, String(i), staged);
      staged.set(resolved.key, resolved);
      return resolved;
    });

    for (const { key, id, fields } of next) {
      // Created and deleted before it was ever sent: nothing to save
      if (id === undefined && fields === null && !this.queue.sends(key)) {
        this.layer.remove(key);
        this.bases.delete(key);
        continue;
      }

      if (!this.bases.has(key)) {
        const brick = this.layer.get(key);
        this.bases.set(
          key,
          brick
            ? { kind: 'live', fields: brick.fields }
            : { kind: id === undefined ? 'none' : 'baked' },
        );
      }

      this.layer.put(key, id, fields, 0);
      this.queue.mark(key);
    }

    this.onChange();
  }

  /**
   * sync
   *
   * Args:    board: a description just read
   * Purpose: the changes other pages saved drawn live; the page's own, and those it already
   * has, left as they are
   */
  sync(board: BoardDescription): void {
    for (const change of board.live) {
      const brick = this.layer.byIdOf(change.id);

      if (brick && (this.queue.has(brick.key) || brick.seq >= change.seq)) {
        continue;
      }

      this.layer.put(brick?.key ?? keyOf(change.id), change.id, change.brick, change.seq);
    }

    this.onChange();
  }

  /**
   * settle
   *
   * Args:    baked: the last change in the chunks; swapped: whether every chunk the description
   *          names is on the GPU at its revision
   * Purpose: the live bricks whose last change is baked, saved and on the GPU leave the live
   * layer, their baked copies shown; none while a chunk is still to swap
   */
  settle(baked: number, swapped: boolean): void {
    if (!swapped) {
      return;
    }

    let left = false;

    for (const brick of [...this.layer.all]) {
      if (
        brick.seq > 0 &&
        brick.seq <= baked &&
        !this.queue.has(brick.key) &&
        !this.pinned.has(brick.key)
      ) {
        this.layer.remove(brick.key);
        this.bases.delete(brick.key);
        left = true;
      }
    }

    if (left) {
      this.onChange();
    }
  }

  /**
   * renamed
   *
   * Args:    key: a brick's key
   * Returns: for a brick created here and gone from the live layer (baked), the key it is known
   * by now, `#id`; undefined otherwise
   */
  renamed(key: string): string | undefined {
    const id = this.identified.get(key);

    return id === undefined || this.layer.get(key) ? undefined : keyOf(id);
  }

  /** Sends nothing more (the page goes). */
  stop(): void {
    this.queue.stop();
  }

  // A change as the live layer takes it: the brick's key, id and whole state after it, the
  // changes before it in its batch (staged) seen
  private resolve(change: EditChange, path: string, staged: Map<string, Resolved>): Resolved {
    if (change.op === 'create') {
      if (this.layer.get(change.ref) || staged.has(change.ref)) {
        throw new Error(`${path}: the reference ${change.ref} is taken.`);
      }

      return { key: change.ref, id: undefined, fields: parseFields(change.brick, path, true) };
    }

    const brick =
      typeof change.id === 'number' ? this.layer.byIdOf(change.id) : this.layer.get(change.id);
    const id = typeof change.id === 'number' ? change.id : brick?.id;
    const key = brick?.key ?? (typeof change.id === 'number' ? keyOf(change.id) : change.id);

    if (change.op === 'delete') {
      return { key, id, fields: null };
    }

    const before = staged.get(key);
    const current = before
      ? before.fields
      : brick
        ? brick.fields
        : id === undefined
          ? null
          : this.layer.bakedFields(id);

    if (!current) {
      throw new Error(`${path}: no brick ${String(change.id)} on the page.`);
    }

    return {
      key,
      id: id ?? before?.id,
      fields: { ...current, ...parseFields(change.fields, path, false) },
    };
  }

  // Saved: each brick's change number, the created bricks' ids; their base forgotten once
  // nothing of theirs is left to save
  private saved(keys: string[], seq: number, ids: Record<string, number>): void {
    for (const key of keys) {
      const created = ids[key];

      if (created !== undefined) {
        this.layer.identify(key, created);
        this.identified.set(key, created);
      }

      const brick = this.layer.get(key);

      if (brick) {
        this.layer.put(key, brick.id, brick.fields, seq);
      }

      if (!this.queue.has(key)) {
        this.bases.delete(key);
      }
    }

    this.onChange();
  }

  // Refused or lost: each brick back to its state before its changes
  private undo(keys: string[]): void {
    for (const key of keys) {
      const base = this.bases.get(key);
      const brick = this.layer.get(key);
      this.bases.delete(key);

      if (!base || !brick) {
        continue;
      }

      if (base.kind === 'live') {
        this.layer.put(key, brick.id, base.fields, 0);
      } else {
        this.layer.remove(key);
      }
    }

    this.onChange();
  }
}
