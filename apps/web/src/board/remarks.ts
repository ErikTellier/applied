// The remarks of the page shown (docs/specs/variables-and-prefabs.md, step 7): read from the API
// when a page opens and again when the board's description says they changed, written by the
// marks' card and the page's list, and carried with their objects: a copy (Ctrl+D, a paste) gets
// copies of them, an undo that re-creates a deleted object brings them back on it. Where each mark
// stands on the board is worked out here, from its object as the page holds it now, so that a mark
// follows its object as it moves; the marks layer (ui/remarks.tsx) turns those points into screen
// pixels for those in view alone. Kept apart from PixiJS and React, so it is unit tested; a page
// without remarks costs one request when it opens and nothing per frame.
import {
  carryRemarks,
  deleteRemark,
  fetchRemarks,
  patchRemark,
  postRemark,
  type Remark,
  type RemarkTarget,
} from '../api/remarks.js';
import { isArrowKey } from './arrows.js';
import type { Point } from './camera.js';
import type { Rect } from './rect.js';

/**
 * RemarkWorld
 *
 * Usage:  what the remarks read of the page: the id of the page shown, a brick's box and an arrow's
 *         middle by key (undefined when the page does not hold it), the id a key was given once
 *         saved, and how a key is known now (through the history's re-creations).
 */
export interface RemarkWorld {
  page: () => number;
  boxOf: (key: string) => Rect | undefined;
  arrowMiddle: (key: string) => Point | undefined;
  idOf: (key: string) => number | undefined;
  resolve: (key: string) => string;
}

/**
 * RemarkDraft
 *
 * Usage:  a remark being written: what it will be on (a brick's or an arrow's key, or a place of
 *         the board).
 */
export type RemarkDraft = { key: string } | { x: number; y: number };

/**
 * RemarksState
 *
 * Usage:  what the marks and the list show: the page's remarks (answers included), whether the
 *         marks are shown, the remark whose card is open, and the remark being written.
 */
export interface RemarksState {
  page: number;
  remarks: readonly Remark[];
  shown: boolean;
  open: number | undefined;
  draft: RemarkDraft | undefined;
}

/**
 * Mark
 *
 * Usage:  a mark to draw: its remark, its point on the board, and its rank among the marks of the
 *         same object (the second is drawn beside the first).
 */
export interface Mark {
  remark: Remark;
  at: Point;
  rank: number;
}

// How long a copy waits for its objects' ids, and how often it looks
const ID_WAIT_MS = 15_000;
const ID_LOOK_MS = 100;

/**
 * keyOfRemark
 *
 * Args:    remark: one remark
 * Returns: the key of the object it is on, as the page names objects (`#id`, `a#id`); undefined
 *          for one on a place
 */
export function keyOfRemark(remark: Remark): string | undefined {
  if (remark.brick !== null) {
    return `#${String(remark.brick)}`;
  }

  return remark.arrow !== null ? `a#${String(remark.arrow)}` : undefined;
}

/**
 * anchorOf
 *
 * Args:    key: an object's key, or undefined for a place; box: a brick's box; middle: an arrow's
 * Returns: where its marks start: a brick's top right corner, an arrow's middle
 */
export function anchorOf(box: Rect | undefined, middle: Point | undefined): Point | undefined {
  if (box) {
    return { x: box.maxX, y: box.minY };
  }

  return middle;
}

/**
 * marksOf
 *
 * Args:    remarks: the page's; world: the page's objects
 * Returns: a mark for each open remark of its own (not an answer, not done) whose object the page
 *          holds, at its object's anchor; those on one object ranked in the order written
 */
export function marksOf(remarks: readonly Remark[], world: RemarkWorld): Mark[] {
  const marks: Mark[] = [];
  const ranks = new Map<string, number>();

  for (const remark of remarks) {
    if (remark.answers !== null || remark.done) {
      continue;
    }

    const key = keyOfRemark(remark);
    let at: Point | undefined;

    if (key === undefined) {
      at = remark.x !== null && remark.y !== null ? { x: remark.x, y: remark.y } : undefined;
    } else {
      const now = world.resolve(key);
      at = anchorOf(
        remark.brick !== null ? world.boxOf(now) : undefined,
        remark.arrow !== null ? world.arrowMiddle(now) : undefined,
      );
    }

    if (!at) {
      continue;
    }

    const place = key ?? `${String(at.x)},${String(at.y)}`;
    const rank = ranks.get(place) ?? 0;
    ranks.set(place, rank + 1);
    marks.push({ remark, at, rank });
  }

  return marks;
}

/**
 * routeMiddle
 *
 * Args:    route: an arrow's points, x then y; count: how many
 * Returns: the point halfway along it; undefined for an empty route
 */
export function routeMiddle(route: ArrayLike<number>, count: number): Point | undefined {
  if (count === 0) {
    return undefined;
  }

  const at = (i: number): number => route[i] ?? 0;
  const step = (i: number): number =>
    Math.hypot(at(2 * i) - at(2 * i - 2), at(2 * i + 1) - at(2 * i - 1));
  let length = 0;

  for (let i = 1; i < count; i += 1) {
    length += step(i);
  }

  let left = length / 2;

  for (let i = 1; i < count; i += 1) {
    const span = step(i);

    if (span >= left && span > 0) {
      const t = left / span;
      return {
        x: at(2 * i - 2) + (at(2 * i) - at(2 * i - 2)) * t,
        y: at(2 * i - 1) + (at(2 * i + 1) - at(2 * i - 1)) * t,
      };
    }

    left -= span;
  }

  return { x: at(0), y: at(1) };
}

/**
 * RemarkStore
 *
 * Usage:  the remarks of the page shown. `get()` and `subscribe()` fit useSyncExternalStore;
 *         `load(page)` reads a page's, `changed(rev)` again when the description's revision grows;
 *         the writes go to the API and the list is read again once they are done.
 */
export class RemarkStore {
  private state: RemarksState = {
    page: 0,
    remarks: [],
    shown: true,
    open: undefined,
    draft: undefined,
  };
  private readonly listeners = new Set<() => void>();
  private rev: number | undefined;
  private reading = 0;
  // The ids of the objects seen with remarks: an undo re-creating one brings its remarks back
  // The last carry asked for, the next one after it
  private carrying: Promise<void> = Promise.resolve();
  private readonly bricksSeen = new Set<number>();
  private readonly arrowsSeen = new Set<number>();

  constructor(
    private readonly world: RemarkWorld,
    private readonly timers: Pick<typeof globalThis, 'setTimeout'> = globalThis,
  ) {}

  readonly get = (): RemarksState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(values: Partial<RemarksState>): void {
    this.state = { ...this.state, ...values };

    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * load
   *
   * Args:    page: the page shown now
   * Purpose: its remarks read; those of the page before forgotten at once, a card closed
   */
  load(page: number): void {
    if (page !== this.state.page) {
      this.set({ page, remarks: [], open: undefined, draft: undefined });
    }

    void this.read();
  }

  /**
   * changed
   *
   * Args:    rev: the remarks' revision the description gives, undefined from an older API
   * Purpose: the remarks read again when it differs from the last one seen
   */
  changed(rev: number | undefined): void {
    if (rev === undefined || rev === this.rev) {
      return;
    }

    const first = this.rev === undefined;
    this.rev = rev;

    if (!first) {
      void this.read();
    }
  }

  private async read(): Promise<void> {
    const page = this.state.page;
    const asked = ++this.reading;
    const remarks = await fetchRemarks(page);

    // A later read, or another page opened meanwhile, wins
    if (!remarks || asked !== this.reading || page !== this.state.page) {
      return;
    }

    for (const remark of remarks) {
      if (remark.brick !== null) {
        this.bricksSeen.add(remark.brick);
      }

      if (remark.arrow !== null) {
        this.arrowsSeen.add(remark.arrow);
      }
    }

    const open = remarks.some((remark) => remark.id === this.state.open)
      ? this.state.open
      : undefined;
    this.set({ remarks, open });
  }

  /**
   * marks
   *
   * Returns: the marks to draw now, none while they are hidden
   */
  marks(): Mark[] {
    return this.state.shown ? marksOf(this.state.remarks, this.world) : [];
  }

  /**
   * pointOf
   *
   * Args:    remark: one of the page's (an answer stands for its remark)
   * Returns: where its mark stands, done or not, and its rank among its object's marks; undefined
   *          when the page does not hold its object
   */
  pointOf(remark: Remark): (Point & { rank: number }) | undefined {
    const first =
      remark.answers === null
        ? remark
        : this.state.remarks.find((one) => one.id === remark.answers);
    const shown = first && marksOf([{ ...first, done: false }], this.world)[0];

    if (!first || !shown) {
      return undefined;
    }

    // Beside the marks before it on the same object
    const key = keyOfRemark(first);
    const rank =
      key === undefined
        ? 0
        : this.state.remarks.filter(
            (one) =>
              one.answers === null && !one.done && one.id < first.id && keyOfRemark(one) === key,
          ).length;
    return { ...shown.at, rank };
  }

  /** The marks shown or hidden, all at once. */
  toggleShown(): void {
    this.set({ shown: !this.state.shown });
  }

  /**
   * openCard
   *
   * Args:    id: a remark's, undefined to close the card open
   * Purpose: its text and its answers shown by its mark
   */
  openCard(id: number | undefined): void {
    this.set({ open: id, draft: undefined, shown: id === undefined ? this.state.shown : true });
  }

  /**
   * startDraft
   *
   * Args:    draft: what the remark will be on
   * Purpose: its card opened to write it; the marks shown
   */
  startDraft(draft: RemarkDraft): void {
    this.set({ draft, open: undefined, shown: true });
  }

  /** The remark being written given up. */
  cancelDraft(): void {
    if (this.state.draft) {
      this.set({ draft: undefined });
    }
  }

  /**
   * draftPoint
   *
   * Returns: where the remark being written will stand on the board, undefined when none is
   */
  draftPoint(): Point | undefined {
    const draft = this.state.draft;

    if (!draft) {
      return undefined;
    }

    if (!('key' in draft)) {
      return draft;
    }

    const key = this.world.resolve(draft.key);
    return anchorOf(
      isArrowKey(draft.key) ? undefined : this.world.boxOf(key),
      isArrowKey(draft.key) ? this.world.arrowMiddle(key) : undefined,
    );
  }

  /**
   * write
   *
   * Args:    text: the remark being written's
   * Returns: once it is written (its card opened on it) or refused (the draft kept)
   */
  async write(text: string): Promise<Remark | undefined> {
    const draft = this.state.draft;

    if (!draft || text.trim() === '') {
      return undefined;
    }

    const target = await this.targetOf(draft);

    if (!target) {
      return undefined;
    }

    const written = await postRemark(this.state.page, target, text);

    if (written) {
      this.set({
        remarks: [...this.state.remarks.filter((one) => one.id !== written.id), written],
        draft: undefined,
        open: written.id,
      });
      this.noteSeen(written);
    }

    return written;
  }

  // A draft's object by id: a key the page created waits for its id
  private async targetOf(draft: RemarkDraft): Promise<RemarkTarget | undefined> {
    if (!('key' in draft)) {
      return { x: draft.x, y: draft.y };
    }

    const id = await this.idWhenSaved(draft.key);

    if (id === undefined) {
      return undefined;
    }

    return isArrowKey(draft.key) ? { arrow: id } : { brick: id };
  }

  private noteSeen(remark: Remark): void {
    if (remark.brick !== null) {
      this.bricksSeen.add(remark.brick);
    }

    if (remark.arrow !== null) {
      this.arrowsSeen.add(remark.arrow);
    }
  }

  /**
   * answer
   *
   * Args:    id: the remark answered; text: the answer's
   * Returns: once the answer is written, or refused
   */
  async answer(id: number, text: string): Promise<Remark | undefined> {
    if (text.trim() === '') {
      return undefined;
    }

    const written = await postRemark(this.state.page, { answers: id }, text);

    if (written) {
      this.set({ remarks: [...this.state.remarks, written] });
    }

    return written;
  }

  /**
   * finish
   *
   * Args:    id: a remark's; done: put away (its card closed) or back
   * Returns: once the API answered
   */
  async finish(id: number, done = true): Promise<void> {
    const remark = await patchRemark(id, { done });

    if (remark) {
      this.set({
        remarks: this.state.remarks.map((one) => (one.id === remark.id ? remark : one)),
        open: done && this.state.open === id ? undefined : this.state.open,
      });
    }
  }

  /**
   * remove
   *
   * Args:    id: a remark's
   * Returns: once it is deleted, with its answers
   */
  async remove(id: number): Promise<void> {
    if (await deleteRemark(id)) {
      this.set({
        remarks: this.state.remarks.filter((one) => one.id !== id && one.answers !== id),
        open: this.state.open === id ? undefined : this.state.open,
      });
    }
  }

  /**
   * copied
   *
   * Args:    pairs: each an object copied and its copy, by their keys on the page (the copy's a
   *          reference until it is saved)
   * Purpose: the remarks of the originals copied onto the copies once those have their ids; no
   *          request when none of the originals has a remark
   */
  copied(pairs: readonly (readonly [string, string])[]): void {
    const carried = pairs.filter(([from]) => this.hasRemarks(from));

    if (carried.length > 0) {
      void this.carry(carried, true);
    }
  }

  /**
   * withRemarks
   *
   * Args:    keys: objects of the page shown
   * Returns: those that have a remark now (what a copy remembers, for a paste on another page)
   */
  withRemarks(keys: readonly string[]): Set<string> {
    return new Set(keys.filter((key) => this.hasRemarks(key)));
  }

  /**
   * pasted
   *
   * Args:    pairs: each an object copied (known to have remarks) and its copy, by their keys
   * Purpose: the remarks of the originals copied onto the copies once those have their ids, on the
   *          page shown, whatever page the originals are on, and even when they were cut since
   */
  pasted(pairs: readonly (readonly [string, string])[]): void {
    if (pairs.length > 0) {
      void this.carry(pairs, true);
    }
  }

  /**
   * recreated
   *
   * Args:    keys: the objects an undo or a redo created, by their references
   * Purpose: the remarks put aside when an object was deleted brought back on the object
   *          re-created in its place, once that one has its id
   */
  recreated(keys: readonly string[]): void {
    if (keys.length === 0 || this.bricksSeen.size + this.arrowsSeen.size === 0) {
      return;
    }

    const made = new Set(keys);
    const pairs: [string, string][] = [];

    for (const id of this.bricksSeen) {
      const now = this.world.resolve(`#${String(id)}`);

      if (made.has(now)) {
        pairs.push([`#${String(id)}`, now]);
      }
    }

    for (const id of this.arrowsSeen) {
      const now = this.world.resolve(`a#${String(id)}`);

      if (made.has(now)) {
        pairs.push([`a#${String(id)}`, now]);
      }
    }

    if (pairs.length > 0) {
      void this.carry(pairs, false);
    }
  }

  // Whether an object of the page shown has a remark now, as its mark tells: one an undo just re-created
  // is named by the id it had until its remarks are carried
  private hasRemarks(key: string): boolean {
    const id = this.world.idOf(key);
    const arrow = isArrowKey(key);
    const now = this.world.resolve(key);

    return this.state.remarks.some((remark) => {
      const on = arrow ? remark.arrow : remark.brick;

      return (
        on !== null &&
        (on === id || this.world.resolve(`${arrow ? 'a#' : '#'}${String(on)}`) === now)
      );
    });
  }

  // One at a time, in order: an object re-created has its remarks back before they are copied from it
  private carry(pairs: readonly (readonly [string, string])[], copy: boolean): Promise<void> {
    const page = this.state.page;
    const carried = this.carrying.then(() => this.carryNow(page, pairs, copy));
    this.carrying = carried.catch(() => undefined);
    return carried;
  }

  private async carryNow(
    page: number,
    pairs: readonly (readonly [string, string])[],
    copy: boolean,
  ): Promise<void> {
    const bricks: [number, number][] = [];
    const arrows: [number, number][] = [];

    for (const [from, to] of pairs) {
      const fromId = copy ? this.world.idOf(from) : Number(from.replace(/^a?#/, ''));
      const toId = await this.idWhenSaved(to);

      if (fromId === undefined || toId === undefined) {
        continue;
      }

      (isArrowKey(to) ? arrows : bricks).push([fromId, toId]);
    }

    if (bricks.length + arrows.length > 0 && (await carryRemarks(page, bricks, arrows, copy)) > 0) {
      await this.read();
    }
  }

  // A key's id once the page has saved it: undefined if it does not come within ID_WAIT_MS
  private async idWhenSaved(key: string): Promise<number | undefined> {
    const started = Date.now();

    for (;;) {
      const id = this.world.idOf(this.world.resolve(key));

      if (id !== undefined || Date.now() - started > ID_WAIT_MS) {
        return id;
      }

      await new Promise((done) => this.timers.setTimeout(done, ID_LOOK_MS));
    }
  }
}
