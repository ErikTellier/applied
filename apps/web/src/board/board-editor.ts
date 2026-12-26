// The engine's editing API (docs/specs/live-layer.md, Front): the changes the page makes, drawn at
// the next frame in the live layer and saved by the queue; those other pages made, read from the
// board's description; and the bricks that go back into their chunks once baked. The arrows
// (docs/specs/arrows.md) go the same way, held in their own store: their changes are applied,
// saved and undone with the bricks', in the same batches; a brick deleted frees the ends anchored
// to it, where they are. A brick created without an order (ORDER_TOP) is given the board's top and a
// step, here, so the history and the queue hold its order as it is (docs/specs/stacking-order.md).
// The selection and the editing steps call it; the tests and the bench call it through
// `window.__board`.
import type { ArrowColumns } from '@applied/contracts/arrow';
import { MAX_ORDER, ORDER_START, ORDER_STEP, ORDER_TOP } from '@applied/contracts/brick';
import {
  parseArrowFields,
  brickRule,
  parseFields,
  type ArrowChange,
  type BrickFields,
  type ChangedArrow,
} from '@applied/contracts/change';
import type { BoardDescription } from '../api/client.js';
import {
  ArrowStore,
  arrowKeyOf,
  isArrowKey,
  pageArrowOf,
  PLAIN_ARROW,
  type ArrowRoute,
  type BrickBox,
  type Label,
  type PageArrow,
} from './arrows.js';
import { Obstacles } from './arrow-obstacles.js';
import { ChangeQueue, type Keeping, type Leaving, type Send, type Timers } from './change-queue.js';
import {
  dropFrame,
  isFrame,
  isTableGroup,
  settled,
  type ContainerWorld,
  type StepEntry,
} from './containers.js';
import { parentAtIndex } from './chunk-load.js';
import { MAX_DEPTH } from './clips.js';
import { bricksMeeting, framesMeeting, topRankAt, type Met } from './hit-test.js';
import type { LayoutBox } from '@applied/contracts/layout';
import { type LayoutParent, Layouts, type LayoutWorld } from './layouts.js';
import { boardArrows } from './lines.js';
import { keyOf, type LiveLayer } from './live-layer.js';
import { followed, PrefabParts, touchedMask } from './prefab-parts.js';
import type { Measure } from './text-layout.js';
import type { Rect } from './rect.js';
import { LAYOUT, START, probe } from '../session/probe.js';

// Containers laid out as a change is made, timed for the session recorder: the frame's work, outside its draw
function laidOut<T>(work: () => T): T {
  probe.lap?.(START);
  const done = work();
  probe.lap?.(LAYOUT);

  return done;
}

/**
 * EditChange
 *
 * Usage:  a change the page makes: a create names its brick by a reference of the page's own
 * (unique); an update or a delete names a brick by its id, or by that reference while it has no
 * id yet. An update carries the fields it changes only.
 */
export type BrickEdit =
  | { op: 'create'; ref: string; brick: BrickFields }
  | { op: 'update'; id: number | string; fields: Partial<BrickFields> }
  | { op: 'delete'; id: number | string };

/**
 * ArrowEdit
 *
 * Usage:  a change of an arrow the page makes (docs/specs/arrows.md): a create names it by a
 * reference of the page's own, `a:…`; an update or a delete by its id, or that reference. Its
 * ends name their bricks by their keys on the page.
 */
export type ArrowEdit =
  | { op: 'create'; kind: 'arrow'; ref: string; arrow: PageArrow }
  | { op: 'update'; kind: 'arrow'; id: number | string; fields: Partial<PageArrow> }
  | { op: 'delete'; kind: 'arrow'; id: number | string };

export type EditChange = BrickEdit | ArrowEdit;

/**
 * isArrowEdit
 *
 * Args:    change: a change of the page
 * Returns: whether it changes an arrow
 */
export function isArrowEdit(change: EditChange): change is ArrowEdit {
  return 'kind' in change;
}

// A change resolved: the brick's key, id, and whole state after it (null once deleted)
interface Resolved {
  kind: 'brick';
  key: string;
  id: number | undefined;
  fields: BrickFields | null;
}

// An arrow's change resolved, the same way
interface ResolvedArrow {
  kind: 'arrow';
  key: string;
  id: number | undefined;
  fields: PageArrow | null;
}

// How long the bricks a graph layout moves glide to their places, in ms
// (docs/specs/auto-layout.md, item 10)
const GLIDE_MS = 200;

// A glide: its start (set at its first frame), the bricks' saved states and where they were
interface Glide {
  start: number | undefined;
  items: Map<string, BrickFields>;
  from: Map<string, { x: number; y: number }>;
}

// A brick's state before its first change not saved yet: its baked copy (no live brick then),
// nothing (a brick created), or its live state
type Base = { kind: 'baked' } | { kind: 'none' } | { kind: 'live'; fields: BrickFields | null };

// A brick's state under what Play lays over it: its live state, or its baked copy alone, or nothing
type Under = { kind: 'live'; fields: BrickFields | null } | { kind: 'baked' } | { kind: 'none' };

/**
 * HiddenIds
 *
 * Usage:  what is hidden on a page (docs/specs/layers-and-modes.md, item 27), as the server lists it:
 *         the bricks and the arrows hidden on their own, and the arrows hidden by what they are on.
 */
export interface HiddenIds {
  bricks: readonly number[];
  arrows: readonly number[];
  ends: readonly number[];
}

const NONE_HIDDEN: HiddenIds = { bricks: [], arrows: [], ends: [] };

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
  // The bricks Play draws otherwise than the board has them (lay), with what is under
  private readonly laid = new Map<string, Under>();
  // The ids the API gave the bricks created here, by their references
  private readonly identified = new Map<string, number>();
  // The arrows' by the reference each was created by, kept once the live layer dropped it
  private readonly arrowIds = new Map<string, number>();
  // And the references they were created by, by their ids
  private readonly references = new Map<number, string>();
  // The arrows' states before their first change not saved yet (none: created here)
  private readonly arrowBases = new Map<string, PageArrow | null | 'none'>();
  /** The arrows the page holds, routed (docs/specs/arrows.md). */
  readonly arrows: ArrowStore;
  /** The frames' layouts (docs/specs/container-layout.md): every batch laid out as it is applied. */
  readonly layouts = new Layouts();
  /** The page's copies of prefabs and their originals (docs/specs/variables-and-prefabs.md). */
  readonly prefabs = new PrefabParts();
  // The bricks gliding to the places a graph layout gave them, while it lasts
  private glide: Glide | undefined;
  // The page as the layouts read it
  private readonly layoutWorld: LayoutWorld = {
    fieldsOf: (key) => this.fieldsOf(key),
    childrenOf: (frame) => this.childrenOf(frame),
    frameKeyOf: (parent) => this.frameKeyOf(parent),
    nameOf: (frame) => this.idOf(frame) ?? frame,
    // A locked frame takes nothing in (docs/specs/lock.md, As built)
    framesMeeting: (rect) => framesMeeting(this.layer, rect).filter(({ key }) => !this.locks(key)),
    anyLayoutFrame: () => this.layer.chunkLayouts > 0 || this.layer.layoutKeys.size > 0,
    anyPinned: () => this.layer.anyPinned,
    // A graph's links (docs/specs/auto-layout.md)
    arrowsOf: (brick) => this.brickKeys(brick).flatMap((one) => this.arrows.anchoredTo(one)),
    keysOf: (brick) => this.brickKeys(brick),
    arrowOf: (key) => this.arrowOf(key),
    measure: () => this.measure(),
  };
  /** The font's widths, once loaded: the engine's, for the bricks that hug their text in a layout
   * (docs/specs/frame-sizing.md). */
  measure: () => Measure | undefined = () => undefined;
  /** The last change of the board known here: saved by this page, or read from another. */
  seq = 0;
  /**
   * The pictures' average colours known, 0xRRGGBB by hash (docs/specs/images.md): the chunks',
   * the live bricks', the uploads'; drawn while a picture loads.
   */
  readonly imageAverages = new Map<string, number>();
  // What the arrows were last clipped by (clipArrows)
  private clippedAt = -1;
  private arrowsClipped = false;
  // What the server last said is hidden (docs/specs/layers-and-modes.md): the bricks and arrows
  // hidden on their own, and the arrows an end of theirs hides
  private hiddenRead: HiddenIds = NONE_HIDDEN;
  // Called when the live layer changed, for a frame to be drawn
  onChange: () => void = () => undefined;
  /** Called when the saving's state may have changed (docs/specs/interface-shell.md). */
  onSaveState: () => void = () => undefined;
  // Whether changes were given up since the last change saved
  private lost = false;
  // The highest and lowest orders the page knows: the description's, and every brick's since
  // (-1 for none known yet)
  private top = -1;
  private bottom = -1;

  constructor(
    private readonly layer: LiveLayer,
    send: Send,
    timers?: Timers,
  ) {
    this.arrows = new ArrowStore(
      (brick) => this.liveBoxOf(brick),
      (id) => this.layer.bakedFields(id),
      // The bricks the elbow arrows go around (docs/specs/routing-around-bricks.md)
      new Obstacles(layer),
    );
    this.arrows.reclip(new Map(), layer.clips);
    this.queue = new ChangeQueue(
      send,
      {
        stateOf: (key) => {
          const brick = this.layer.get(key);
          const under = this.laid.get(key);

          // What Play lays over a brick is never sent
          if (brick && under?.kind === 'live') {
            return { id: brick.id, fields: this.sentFields(under.fields) };
          }

          // A brick gliding is saved at its place, not where it is drawn
          const final = this.glide?.items.get(key);
          return brick
            ? { id: brick.id, fields: this.sentFields(final ?? brick.fields) }
            : undefined;
        },
        arrowChangeOf: (key) => this.arrowChangeOf(key),
        partOf: (key) => this.prefabs.pendingOf(key),
        linksOf: (key) => this.prefabs.linksOf(key),
        arrowFrom: (key) => this.arrowsFrom.get(key),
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

    if (!key.startsWith('#')) {
      return undefined;
    }

    // A brick created here keeps its reference in the live layer until it is baked: its id finds
    // it there too
    const id = Number(key.slice(1));
    const live = this.layer.byIdOf(id);
    return live ? (live.fields ?? undefined) : this.layer.bakedFields(id);
  }

  /** Whether a brick of the page was deleted since its chunk was baked. */
  isDeleted(key: string): boolean {
    return (this.layer.get(key) ?? this.layer.byIdOf(Number(key.slice(1))))?.fields === null;
  }

  /**
   * groupsOf
   *
   * Args:    key: a brick's or an arrow's (docs/specs/groups.md)
   * Returns: its groups now, from the outermost; none when the page does not hold it
   */
  groupsOf(key: string): readonly number[] {
    return (isArrowKey(key) ? this.arrowOf(key) : this.fieldsOf(key))?.groups ?? [];
  }

  /**
   * inGroup
   *
   * Args:    group: a group's id
   * Returns: the keys of its members the page holds, bricks then arrows, at any depth (those of
   *          chunks not loaded are left out)
   */
  inGroup(group: number): string[] {
    return [...this.layer.inGroup(group), ...this.arrows.inGroup(group)];
  }

  /**
   * arrowOf
   *
   * Args:    key: an arrow's key
   * Returns: its fields now; undefined once deleted, or when the page does not hold it
   */
  arrowOf(key: string): PageArrow | undefined {
    const entry =
      this.arrows.get(key) ??
      (key.startsWith('a#') ? this.arrows.byIdOf(Number(key.slice(2))) : undefined);
    return entry?.fields ?? undefined;
  }

  /**
   * arrowRoute
   *
   * Args:    key: an arrow's
   * Returns: its route now (`count` points, x then y) and its fields; undefined once deleted
   */
  arrowRoute(key: string): ArrowRoute | undefined {
    const entry = this.arrows.get(key);
    return entry?.fields
      ? { route: entry.route, count: entry.count, insets: entry.insets, fields: entry.fields }
      : undefined;
  }

  /**
   * slideOn
   *
   * Args:    host: an arrow's key; at: a place along it, 0 to 1; dx, dy: a move, in board units
   * Returns: the place along the host nearest its point at `at` moved by (dx, dy), and that
   *          point (docs/specs/free-anchors.md, item 4); undefined when the host is not drawn
   */
  slideOn(
    host: string,
    at: number,
    dx: number,
    dy: number,
  ): { at: number; x: number; y: number } | undefined {
    const point = this.arrows.routePoint(host, at);
    return point ? this.arrows.nearestAlong(host, point.x + dx, point.y + dy) : undefined;
  }

  /** Grows whenever an arrow is drawn again. */
  get arrowEdits(): number {
    return this.arrows.edits;
  }

  /**
   * arrowAt, arrowsWithin
   *
   * Args:    x, y, reach: a board point and how far from a line it may be; rect: a rectangle
   * Returns: the arrow whose line is nearest within reach; the arrows the rectangle holds whole
   */
  arrowAt(x: number, y: number, reach: number): string | undefined {
    this.arrows.update();
    return this.arrows.arrowAt(x, y, reach, () => topRankAt(this.layer, x, y));
  }

  arrowsWithin(rect: Rect): string[] {
    this.arrows.update();
    return this.arrows.arrowsWithin(rect);
  }

  /**
   * labelOf, labelPlace
   *
   * Args:    key: an arrow's; x, y: a board point
   * Returns: its label as drawn now (docs/specs/arrow-text.md); the place along its route nearest
   * the point, kept clear of its heads
   */
  labelOf(key: string): Label | undefined {
    this.arrows.update();
    return this.arrows.labelOf(key);
  }

  /** The point of an arrow's route at a place along it, 0 to 1, where its label goes. */
  routePoint(key: string, at: number): { x: number; y: number } | undefined {
    this.arrows.update();
    return this.arrows.routePoint(key, at);
  }

  labelPlace(key: string, x: number, y: number): number | undefined {
    this.arrows.update();
    return this.arrows.labelPlace(key, x, y);
  }

  /**
   * arrowsAnchoredTo
   *
   * Args:    key: a brick's key
   * Returns: the keys of the arrows with an end anchored to it, by any of its keys
   */
  arrowsAnchoredTo(key: string): string[] {
    return [...new Set(this.brickKeys(key).flatMap((one) => this.arrows.anchoredTo(one)))];
  }

  /**
   * expand
   *
   * Args:    changes: the page's
   * Returns: the same, after the relations of the tables they delete, deleted too
   * (docs/specs/database-diagram.md), followed by the arrows' ends anchored to a brick they delete freed where
   * they are (docs/specs/arrows.md, Key functionality 8), a locked arrow unlocked around it, then
   * by the moves the layout frames it touches call for (docs/specs/container-layout.md); apply()
   * expands its changes itself, the history reads this to record them in the same step
   */
  expand(changes: EditChange[]): EditChange[] {
    return this.expandAnchors(changes);
  }

  // The freed ends, then the layouts' moves
  private expandAnchors(asked: EditChange[]): EditChange[] {
    // A change during a glide ends it: the batch reads the bricks where they are saved
    this.endGlide();

    const deleted = new Set<string>();
    const deletedArrows = new Set<string>();
    const touched = new Set<string>();

    for (const change of asked) {
      if (isArrowEdit(change)) {
        const key =
          change.op === 'create'
            ? change.ref
            : typeof change.id === 'number'
              ? arrowKeyOf(change.id)
              : change.id;
        touched.add(key);

        if (change.op === 'delete') {
          for (const own of this.arrowKeys(key)) {
            deletedArrows.add(own);
          }
        }
      } else if (change.op === 'delete') {
        for (const key of this.brickKeys(
          typeof change.id === 'number' ? keyOf(change.id) : change.id,
        )) {
          deleted.add(key);
        }
      }
    }

    // A relation holds two columns or is nothing: it goes with the table it is on
    // (docs/specs/database-diagram.md), before it
    const gone: EditChange[] = [];

    for (const brick of deleted) {
      for (const key of this.arrows.anchoredTo(brick)) {
        const fields = touched.has(key) ? undefined : this.arrowOf(key);

        if ((fields?.definition ?? '') !== '') {
          touched.add(key);
          // Its lock is its table's to keep, and that one goes
          if (fields?.locked === true) {
            gone.push({ op: 'update', kind: 'arrow', id: key, fields: { locked: false } });
          }

          gone.push({ op: 'delete', kind: 'arrow', id: key });

          for (const own of this.arrowKeys(key)) {
            deletedArrows.add(own);
          }
        }
      }
    }

    const changes = gone.length > 0 ? [...gone, ...asked] : asked;

    if (deleted.size === 0 && deletedArrows.size === 0) {
      return laidOut(() => this.layouts.expand(changes, this.layoutWorld));
    }

    // The arrows with an end on a brick deleted, or on an arrow deleted (docs/specs/free-anchors.md,
    // item 6)
    const anchored = new Set<string>();

    for (const brick of deleted) {
      for (const key of this.arrows.anchoredTo(brick)) {
        anchored.add(key);
      }
    }

    for (const host of deletedArrows) {
      for (const key of this.arrows.guestsOf(host)) {
        anchored.add(key);
      }
    }

    const freed: EditChange[] = [];

    for (const key of anchored) {
      const fields = this.arrowOf(key);

      if (!fields || touched.has(key)) {
        continue;
      }

      touched.add(key);
      const drawn = this.drawnEnds(key);
      const lost = (end: PageArrow['start']): boolean =>
        (end.brick !== null && deleted.has(end.brick)) ||
        (end.arrow !== undefined && end.arrow !== null && deletedArrows.has(end.arrow));
      const loose = (which: 'start' | 'end'): PageArrow['start'] => {
        const place = drawn?.[which] ?? this.arrows.endPlace(fields, which);
        return { brick: null, side: fields[which].side, at: fields[which].at, ...place };
      };
      let start = lost(fields.start) ? loose('start') : fields.start;
      let end = lost(fields.end) ? loose('end') : fields.end;
      const holds = (e: PageArrow['start']): boolean =>
        e.brick !== null || (e.arrow !== undefined && e.arrow !== null);

      // A carried end whose other end goes free is free where it is drawn
      if (start.carried === true && !holds(end)) {
        start = loose('start');
      }

      if (end.carried === true && !holds(start)) {
        end = loose('end');
      }

      // By its key, as the selection and the history know it; a locked arrow is unlocked for
      // it and locked again, the server taking no other change to it (docs/specs/lock.md)
      const ends: EditChange = {
        op: 'update',
        kind: 'arrow',
        id: key,
        fields: { start, end },
      };
      freed.push(
        ...(fields.locked
          ? [
              { op: 'update', kind: 'arrow', id: key, fields: { locked: false } } as const,
              ends,
              { op: 'update', kind: 'arrow', id: key, fields: { locked: true } } as const,
            ]
          : [ends]),
      );
    }

    // The ends freed before their host goes: the server never holds an end on an arrow deleted
    return laidOut(() =>
      this.layouts.expand(
        freed.length > 0
          ? deletedArrows.size > 0
            ? [...freed, ...changes]
            : [...changes, ...freed]
          : changes,
        this.layoutWorld,
      ),
    );
  }

  // An arrow's ends as drawn now, undefined when it is not drawn
  private drawnEnds(
    key: string,
  ): { start: { x: number; y: number }; end: { x: number; y: number } } | undefined {
    const entry = this.arrows.get(key);

    if (!entry || entry.count < 2) {
      return undefined;
    }

    const last = (entry.count - 1) * 2;
    return {
      start: { x: entry.route[0] ?? 0, y: entry.route[1] ?? 0 },
      end: { x: entry.route[last] ?? 0, y: entry.route[last + 1] ?? 0 },
    };
  }

  // The keys an arrow may go by: the one given, and `a#id` once it has one
  private arrowKeys(key: string): string[] {
    const id = this.arrows.get(key)?.id;
    return id === undefined ? [key] : [...new Set([key, arrowKeyOf(id)])];
  }

  /**
   * float / land
   *
   * Args:    keys: the bricks a drag carries; x, y: the pointer, in board units
   * Returns: (land) the moves that drop them into the slot open under the pointer, none when no
   *          slot is open; the drag stops floating either way
   * Purpose: a drag's bricks out of their layouts while it lasts, a slot opened for them in the
   *          layout under the pointer at its next move (docs/specs/container-layout.md, item 6)
   */
  float(keys: ReadonlySet<string>, x: number, y: number): void {
    const floating = this.layouts.floating;

    if (floating?.keys === keys) {
      floating.x = x;
      floating.y = y;
    } else {
      this.layouts.floating = { keys, x, y };
    }
  }

  land(): EditChange[] {
    return laidOut(() => this.layouts.land(this.layoutWorld));
  }

  /**
   * begin / end
   *
   * Purpose: a step's changes between them, so that a frame resized back and forth in a drag gives
   *          its pinned children back as they were (pins.ts)
   */
  begin(): void {
    this.layouts.begin();
  }

  end(): void {
    this.layouts.end();
  }

  /** The slot a drag would land in, as the last batch found it (the overlay's line). */
  layoutTarget(): { box: LayoutBox; mode: number } | undefined {
    return this.layouts.target;
  }

  /**
   * layoutParentOf
   *
   * Args:    key: a brick's
   * Returns: the layout frame that places the brick and its mode, if any
   */
  layoutParentOf(key: string): LayoutParent | undefined {
    return this.layouts.parentOf(key, this.layoutWorld);
  }

  /**
   * frameOf
   *
   * Args:    key: a brick's
   * Returns: the key of the frame it is in (docs/specs/layouts-without-limits.md, step 2); none
   *          when it is in none, or in one the page does not hold
   */
  frameOf(key: string): string | undefined {
    const frame = this.frameKeyOf(this.fieldsOf(key)?.parent);
    return frame !== undefined && isFrame(this.fieldsOf(frame)) ? frame : undefined;
  }

  /**
   * frameOfMet
   *
   * Args:    met: a brick a search met
   * Returns: frameOf for it, read from where it was met rather than searched for again
   */
  frameOfMet(met: Met): string | undefined {
    const parents = met.chunk?.parents;
    const baked = parents?.id[parentAtIndex(parents, met.index)] ?? 0;
    const frame = this.frameKeyOf(
      // 0: a frame listed because it clips, in none itself
      met.chunk ? (baked === 0 ? undefined : baked) : met.fields?.parent,
    );
    return frame !== undefined && isFrame(this.fieldsOf(frame)) ? frame : undefined;
  }

  /**
   * childrenOf
   *
   * Args:    frame: a frame's key
   * Returns: the keys of the bricks the page holds that are in it, not those of its own frames
   */
  childrenOf(frame: string): string[] {
    const id = this.layer.get(frame)?.id ?? this.idOf(frame);
    const reference = id === undefined ? undefined : this.references.get(id);
    const keys = new Set([frame]);

    if (id !== undefined) {
      keys.add(keyOf(id));
    }

    if (reference !== undefined) {
      keys.add(reference);
    }

    return this.layer.childrenOf([...keys], id);
  }

  // The key the page knows a frame by, from a brick's parent: its key in the live layer while it is
  // there, `#id` once it is saved and baked
  private frameKeyOf(parent: BrickFields['parent']): string | undefined {
    if (parent === undefined || parent === null) {
      return undefined;
    }

    const id = typeof parent === 'number' ? parent : this.identified.get(parent);
    return id === undefined ? String(parent) : (this.layer.byIdOf(id)?.key ?? keyOf(id));
  }

  // A brick's fields as they are saved: its frame by its id, once it has one
  private sentFields(fields: BrickFields | null): BrickFields | null {
    const id = typeof fields?.parent === 'string' ? this.identified.get(fields.parent) : undefined;
    return fields && id !== undefined ? { ...fields, parent: id } : fields;
  }

  /**
   * joins
   *
   * Args:    entries: the bricks a person changed in a step, which is applied
   * Returns: the changes that give each the frame it now lies in (containers.ts)
   */
  joins(entries: readonly StepEntry[]): EditChange[] {
    const released = this.layouts.released;
    this.layouts.released = new Set();

    return settled(entries, released, this.containerWorld());
  }

  /**
   * dropFrame
   *
   * Args:    keys: the bricks a drag moves, where they now are
   * Returns: the key of the frame it would put them in, if that is another than theirs
   */
  dropFrame(keys: ReadonlySet<string>): string | undefined {
    return this.layouts.target?.frame ?? dropFrame(keys, this.containerWorld());
  }

  private containerWorld(): ContainerWorld {
    return {
      ...this.layoutWorld,
      meeting: (rect) => bricksMeeting(this.layer, rect),
      top: () => this.orders().top,
    };
  }

  /**
   * loadArrows
   *
   * Args:    snapshot: the arrows baked; rev: the last change it holds
   * Purpose: the arrows held as the snapshot has them, the page's changes not saved yet and
   * those read since kept
   */
  loadArrows(snapshot: ArrowColumns, rev: number): void {
    this.arrows.loadSnapshot(
      snapshot,
      rev,
      (key) => this.queue.has(key) || this.arrowBases.has(key),
    );
    // Its bricks read from the chunks already loaded, in one pass
    this.layer.forEachChunk((chunk) => {
      this.arrows.bricksArrived(chunk.cx, chunk.cy, chunk.ids, chunk.instances);
    });
    this.onChange();
  }

  /**
   * hold
   *
   * Args:    name: a brick's key, its reference or keyOf(its id)
   * Returns: whether the page holds the brick
   * Purpose: the brick drawn from the live layer (its baked copy hidden) without a change to
   * save, so its drawn text may be left out while it is edited (docs/specs/text-editing.md); it
   * stays there until released, even once its changes are baked
   */
  hold(name: string): boolean {
    const key = this.keyNow(name);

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
   * heldAs
   *
   * Args:    key: a brick's, `#id`
   * Returns: the key the live layer holds it by, deleted or not: one drawn here keeps its reference until it is
   *          baked; the same key else
   */
  heldAs(key: string): string {
    return (key.startsWith('#') ? this.layer.byIdOf(Number(key.slice(1)))?.key : undefined) ?? key;
  }

  /**
   * show
   *
   * Args:    name: a brick's key; patch: fields shown otherwise; seq: the change that saved them, 0
   *          when they are only tried
   * Purpose: what the server wrote in a block that calculates, or would (docs/specs/formulas.md),
   *          drawn at once: nothing is sent
   */
  show(name: string, patch: Partial<BrickFields>, seq = 0): void {
    const key = this.keyNow(name);
    const fields = this.fieldsOf(key);

    if (!fields) {
      return;
    }

    const at = this.heldAs(key);
    const next = { ...fields, ...patch };
    const told = seq > 0 ? this.queue.toldOf(at) : undefined;

    // Resized or aligned by hand while the server wrote it: the person's stays, saved after
    if (told) {
      for (const field of ['width', 'height', 'align'] as const) {
        if (fields[field] !== told[field]) {
          next[field] = fields[field];
        }
      }
    }

    const base = seq > 0 ? this.bases.get(at) : undefined;

    // A change made meanwhile and refused goes back to what the server wrote, not to what was there before
    if (base && base.kind !== 'none') {
      const id = this.idOf(at);
      const was =
        base.kind === 'live'
          ? base.fields
          : id === undefined
            ? undefined
            : this.layer.bakedFields(id);

      if (was) {
        this.bases.set(at, { kind: 'live', fields: { ...was, ...patch } });
      }
    }

    this.layer.put(at, this.idOf(at), next, seq);
    this.touch(key);
    this.onChange();
  }

  /**
   * showArrow
   *
   * Args:    key: an arrow's; patch: fields shown otherwise
   * Purpose: a colour tried on it, drawn at once: nothing is sent
   */
  showArrow(key: string, patch: Partial<PageArrow>): void {
    const held = this.arrows.get(key)
      ? key
      : key.startsWith('a#')
        ? this.arrows.byIdOf(Number(key.slice(2)))?.key
        : undefined;
    const entry = held === undefined ? undefined : this.arrows.get(held);

    if (held !== undefined && entry?.fields) {
      this.arrows.put(held, entry.id, { ...entry.fields, ...patch }, 0);
      this.touch(held);
      this.onChange();
    }
  }

  /**
   * keep
   *
   * Args:    name: a brick's key, or an arrow's, that the server is about to write
   * Returns: when its changes so far are saved, and how to let those made since go (ChangeQueue.keep)
   */
  keep(name: string): Keeping {
    const key = this.keyNow(name);
    return this.queue.keep(key, () => (isArrowKey(key) ? undefined : this.fieldsOf(key)));
  }

  /**
   * release
   *
   * Args:    name: a brick held, as it was given to hold()
   * Purpose: a brick held and never changed leaves the live layer, its baked copy shown again; a
   * changed one stays until its change is baked, as any
   */
  release(name: string): void {
    const key = this.keyNow(name);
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
   * reference used twice. The frames of the bricks changed are worked out from their places then
   * (joins), unless `settled`: the history does it itself at the end of its step, and an undo
   * puts the frames back as they were
   */
  apply(changes: EditChange[], settled = false): void {
    if (settled) {
      this.applyAll(changes);
      return;
    }

    const before = new Map<string, BrickFields | null>();

    for (const change of changes) {
      if (!isArrowEdit(change) && change.op !== 'delete') {
        const key =
          change.op === 'create'
            ? change.ref
            : typeof change.id === 'number'
              ? keyOf(change.id)
              : change.id;

        if (!before.has(key)) {
          before.set(key, change.op === 'create' ? null : (this.fieldsOf(key) ?? null));
        }
      }
    }

    this.applyAll(changes);
    const joins = this.joins([...before].map(([key, was]) => ({ key, before: was })));

    if (joins.length > 0) {
      this.applyAll(joins);
    }
  }

  // The changes drawn at the next frame and queued to be saved, with what they call for
  private applyAll(changes: EditChange[]): void {
    // Resolved in order, each seeing those before it, before any is applied
    const staged = new Map<string, Resolved>();
    const stagedArrows = new Map<string, ResolvedArrow>();
    const next = this.expand(changes).map((change, i): Resolved | ResolvedArrow => {
      if (isArrowEdit(change)) {
        const resolved = this.resolveArrow(change, String(i), stagedArrows, staged);
        stagedArrows.set(resolved.key, resolved);
        return resolved;
      }

      const resolved = this.resolve(change, String(i), staged);
      staged.set(resolved.key, resolved);
      return resolved;
    });

    for (const resolved of next) {
      if (resolved.kind === 'arrow') {
        this.applyArrow(resolved);
        continue;
      }

      const { key, id, fields } = resolved;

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

      const was = this.fieldsOf(key);
      this.layer.put(key, id, fields, 0);
      this.noteOrder(fields?.order);
      this.touch(key);
      this.passed(key, was, fields);
      this.queue.mark(key);

      if (id !== undefined && was && fields && this.prefabs.size > 0) {
        this.prefabs.mark(id, this.copyTouched(id, was, fields));
        this.follow(id);
      }
    }

    this.startGlide();
    this.onChange();
  }

  // The fields a change of the page touched in a brick of a copy (none for any other brick)
  private copyTouched(id: number, was: BrickFields, now: BrickFields): number {
    const link = this.prefabs.linkOf(id);

    if (!link) {
      return 0;
    }

    const root = link.root === id ? now : this.fieldsOf(keyOf(link.root));
    return root ? touchedMask(was, now, link.root === id, root, root) : 0;
  }

  // The arrows created from one that carried a value, by their reference
  private readonly arrowsFrom = new Map<string, number>();

  /** An arrow created from another: what that one carried of its own is taken with it. */
  carryArrow(from: number | undefined, to: string): void {
    if (from !== undefined && boardArrows.knew(from)) {
      this.arrowsFrom.set(to, from);
    }
  }

  /**
   * label
   *
   * Args:    key: an arrow's; text: the label the server wrote, or tries; seq: the change's number
   * Purpose: shown at once, before the page's next reading of the board
   */
  label(key: string, text: string, seq = 0): void {
    const entry = this.arrows.get(key);

    if (entry?.fields && entry.fields.text !== text) {
      this.arrows.put(key, entry.id, { ...entry.fields, text }, seq);
      this.touch(key);
      this.onChange();
    }
  }

  /**
   * carryPart
   *
   * Args:    from: the key of a brick deleted; to: the reference it is made again under
   * Purpose: a brick of a copy made again by an undo is a brick of that copy again, and any brick has
   *          its links again
   */
  carryPart(from: string, to: string): void {
    if (isArrowKey(from)) {
      this.carryArrow(this.arrowIdOf(from), to);
      return;
    }

    const id = this.idOf(from);

    const source =
      this.prefabs.sourceOf(from, id) ??
      (id === undefined ? undefined : this.prefabs.formerLinkOf(id)?.source);

    if (source !== undefined) {
      this.prefabs.expect(to, source);
    }

    if (id !== undefined) {
      this.prefabs.expectLinks(to, id);
    }
  }

  /**
   * lay
   *
   * Args:    bricks: what Play shows otherwise than the board has it (docs/specs/variables-and-prefabs.md,
   *          item 35), by key: `#id`, or a key of Play's own for a brick the board has not; null for one
   *          not shown
   * Purpose: drawn at the next frame, and nothing queued, recorded nor sent; what an earlier call laid
   *          and this one does not is as the board has it again, so an empty map takes all of it away
   */
  lay(bricks: ReadonlyMap<string, BrickFields | null>): void {
    const next = new Map<string, BrickFields | null>();

    for (const [key, fields] of bricks) {
      const live = key.startsWith('#') ? this.layer.byIdOf(Number(key.slice(1))) : undefined;
      next.set(live?.key ?? key, fields);
    }

    for (const [key, under] of this.laid) {
      if (next.has(key)) {
        continue;
      }

      const was = this.fieldsOf(key);
      this.laid.delete(key);

      if (under.kind === 'live') {
        this.layer.put(key, this.layer.get(key)?.id, under.fields, 0);
      } else {
        this.layer.remove(key);
      }

      this.touch(key);
      this.passed(key, was, this.fieldsOf(key) ?? null);
    }

    for (const [key, fields] of next) {
      const brick = this.layer.get(key);
      const id = brick ? brick.id : key.startsWith('#') ? Number(key.slice(1)) : undefined;

      if (!this.laid.has(key)) {
        this.laid.set(
          key,
          brick
            ? { kind: 'live', fields: brick.fields }
            : { kind: id === undefined ? 'none' : 'baked' },
        );
      }

      const was = this.fieldsOf(key);
      this.layer.put(key, id, fields, 0);
      this.touch(key);
      this.passed(key, was, fields);
    }

    this.onChange();
  }

  /** Whether a brick is a group of a database page. */
  isTableGroup(key: string): boolean {
    return isTableGroup(this.fieldsOf(key));
  }

  /**
   * isPrefab
   *
   * Args:    key: a frame's key
   * Returns: whether it is a prefab's on the board, taken whole by a click
   *          (docs/specs/variables-and-prefabs.md, Objective): the frame of a copy, one just made
   *          here included, or of an original
   */
  isPrefab(key: string): boolean {
    const id = this.idOf(key);

    if (id !== undefined) {
      if (this.prefabs.isCopyRoot(id) || this.prefabs.prefabOf(id) !== undefined) {
        return true;
      }

      if (this.prefabs.linkOf(id)) {
        return false;
      }
    }

    if (this.prefabs.sourceOf(key, id) === undefined) {
      return false;
    }

    // A part the server has not listed yet: the copy's frame is the one no other part holds
    const frame = this.frameOf(key);
    return frame === undefined || this.prefabs.sourceOf(frame, this.idOf(frame)) === undefined;
  }

  /**
   * prefabMark
   *
   * Args:    key: a brick's key
   * Returns: what it is of a prefab: its original's frame, a copy's frame, or a part of a copy;
   *          undefined for any other brick
   * Purpose: the overlay's violet and its label, which tell a copy from an original
   */
  prefabMark(key: string): 'original' | 'copy' | 'part' | undefined {
    const id = this.idOf(key);

    if (id !== undefined && this.prefabs.prefabOf(id) !== undefined) {
      return 'original';
    }

    if (this.isPrefab(key)) {
      return 'copy';
    }

    return this.prefabs.sourceOf(key, id) === undefined ? undefined : 'part';
  }

  /** The name of the prefab a copy's or an original's frame is of, undefined before it is known. */
  prefabName(key: string): string | undefined {
    const id = this.idOf(key);
    const original =
      id !== undefined && this.prefabs.prefabOf(id) !== undefined
        ? id
        : this.prefabs.sourceOf(key, id);
    return original === undefined ? undefined : this.prefabs.nameOf(original);
  }

  // An original's brick changed by the page: the copies the page holds drawn following it at once,
  // as the server will make them (prefab-parts.ts); not sent, the server carries it itself
  private follow(source: number): void {
    const copies = this.prefabs.copiesOf(source);

    if (copies.length === 0) {
      return;
    }

    const original = this.fieldsOf(keyOf(source));

    if (!original) {
      return;
    }

    for (const copy of copies) {
      const link = this.prefabs.linkOf(copy);
      // A copy made here and not baked yet is in the live layer under its reference
      const key = this.keyNow(keyOf(copy));
      const now = this.fieldsOf(key);

      if (!link || !now || this.queue.has(key)) {
        continue;
      }

      const rootLink = this.prefabs.linkOf(link.root);
      const copyRoot = link.root === copy ? now : this.fieldsOf(keyOf(link.root));
      const sourceRoot = rootLink === undefined ? undefined : this.fieldsOf(keyOf(rootLink.source));

      if (!copyRoot || !sourceRoot) {
        continue;
      }

      const want = followed(now, original, link.changed, link.root === copy, copyRoot, sourceRoot);
      this.layer.put(key, copy, want, 0);
      this.noteOrder(want.order);
      this.touch(key);
      this.passed(key, now, want);
    }
  }

  /**
   * glideTo
   *
   * Args:    now: the frame's time, in ms
   * Returns: whether a glide goes on, so another frame is wanted
   * Purpose: the bricks a graph layout moved drawn eased from their old places to their new ones
   *          over GLIDE_MS (docs/specs/auto-layout.md, item 10), on screen only: the change was
   *          saved with the new places, the queue reads those
   */
  glideTo(now: number): boolean {
    const glide = this.glide;

    if (!glide) {
      return false;
    }

    glide.start ??= now;
    const t = Math.min(1, (now - glide.start) / GLIDE_MS);

    if (t >= 1) {
      this.endGlide();
      return false;
    }

    // Ease out: fast at first, settling on the place
    const eased = 1 - (1 - t) * (1 - t) * (1 - t);

    for (const [key, final] of glide.items) {
      const from = glide.from.get(key);
      const brick = this.layer.get(key);

      if (!from || !brick?.fields) {
        continue;
      }

      this.layer.put(
        key,
        brick.id,
        {
          ...final,
          x: from.x + (final.x - from.x) * eased,
          y: from.y + (final.y - from.y) * eased,
        },
        0,
      );
      this.touch(key);
    }

    return true;
  }

  // The glide the last batch's graph layouts call for started: each brick drawn where it was
  private startGlide(): void {
    const moved = this.layouts.takeGlides();

    if (moved.size === 0) {
      return;
    }

    const items = new Map<string, BrickFields>();
    const from = new Map<string, { x: number; y: number }>();

    for (const [key, was] of moved) {
      const brick = this.layer.get(key);

      if (brick?.fields) {
        items.set(key, brick.fields);
        from.set(key, was);
        this.layer.put(key, brick.id, { ...brick.fields, x: was.x, y: was.y }, 0);
        this.touch(key);
      }
    }

    this.glide = items.size > 0 ? { start: undefined, items, from } : undefined;
  }

  // The glide ended: every brick drawn at its place
  private endGlide(): void {
    const glide = this.glide;

    if (!glide) {
      return;
    }

    this.glide = undefined;

    for (const [key, final] of glide.items) {
      const brick = this.layer.get(key);

      // A brick changed meanwhile (deleted, or by another page) keeps that change
      if (brick?.fields) {
        this.layer.put(key, brick.id, final, 0);
        this.touch(key);
      }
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
    this.noteOrder(board.orders.top);
    this.noteOrder(board.orders.bottom);
    this.seq = Math.max(this.seq, board.seq);

    for (const change of board.live) {
      const brick = this.layer.byIdOf(change.id);

      if (change.brick?.image && change.imageAverage !== undefined) {
        this.imageAverages.set(change.brick.image, change.imageAverage);
      }

      if (brick && (this.queue.has(brick.key) || brick.seq >= change.seq)) {
        continue;
      }

      const key = brick?.key ?? keyOf(change.id);

      // Under what Play lays over it: seen once Play closes
      if (brick && this.laid.has(key)) {
        this.laid.set(key, { kind: 'live', fields: change.brick });
        this.layer.put(key, change.id, brick.fields, change.seq);
        continue;
      }

      const was = this.fieldsOf(key);
      this.layer.put(key, change.id, change.brick, change.seq);
      this.noteOrder(change.brick?.order);
      this.touch(keyOf(change.id));
      this.passed(key, was, change.brick);
    }

    for (const change of board.liveArrows) {
      const entry = this.arrows.byIdOf(change.id);

      if (entry && (this.queue.has(entry.key) || entry.seq >= change.seq)) {
        continue;
      }

      this.arrows.put(
        entry?.key ?? arrowKeyOf(change.id),
        change.id,
        change.arrow ? pageArrowOf(change.arrow) : null,
        change.seq,
      );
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
        !this.queue.keeps(brick.key) &&
        !this.pinned.has(brick.key) &&
        !this.laid.has(brick.key)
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

  /**
   * keyNow
   *
   * Args:    key: an object's key: the reference it was created by, or `#id` (`a#id` for an arrow)
   * Returns: the key the page holds it by now, the one a hit test gives: its key in the live layer
   *          while it is there, `#id` once baked; the key given when the page has no other
   */
  keyNow(key: string): string {
    if (key.startsWith('a#')) {
      return this.arrows.byIdOf(Number(key.slice(2)))?.key ?? key;
    }

    return key.startsWith('#')
      ? (this.layer.byIdOf(Number(key.slice(1)))?.key ?? key)
      : (this.renamed(key) ?? key);
  }

  /**
   * idOf
   *
   * Args:    key: a brick's key (`#id`, or the reference it was created by)
   * Returns: its saved id, kept after the live layer dropped it; undefined before it is saved
   */
  idOf(key: string): number | undefined {
    return key.startsWith('#') ? Number(key.slice(1)) : this.identified.get(key);
  }

  /** An arrow's saved id, by any of its keys; undefined before it is saved, or for a brick's key. */
  arrowIdOf(key: string): number | undefined {
    if (!isArrowKey(key)) {
      return undefined;
    }

    return key.startsWith('a#')
      ? Number(key.slice(2))
      : (this.arrows.get(key)?.id ?? this.arrowIds.get(key));
  }

  /** What is not saved yet, for the page's last request; undefined when all is (ChangeQueue.leaving). */
  leaving(): Leaving | undefined {
    return this.queue.leaving();
  }

  /** Sends nothing more (the page goes). */
  stop(): void {
    this.queue.stop();
  }

  // A brick's rectangle from the live layer, by id or by any of its keys: null once deleted,
  // undefined when the layer has none (the arrows' store reads its chunk then)
  private liveBoxOf(brick: number | string): BrickBox | null | undefined {
    // Nothing changed since the bake, as at most openings: no key written for each end of each arrow
    if (this.layer.size === 0) {
      return undefined;
    }

    const key = typeof brick === 'number' ? keyOf(brick) : brick;
    const id =
      typeof brick === 'number'
        ? brick
        : brick.startsWith('#')
          ? Number(brick.slice(1))
          : this.identified.get(brick);
    const live = (id === undefined ? undefined : this.layer.byIdOf(id)) ?? this.layer.get(key);
    return live?.fields;
  }

  // A brick's rectangle now, by any of its keys: null once deleted, undefined when the page does
  // not hold it
  private boxOf(key: string): BrickBox | null | undefined {
    const id = key.startsWith('#') ? Number(key.slice(1)) : this.identified.get(key);
    const brick = (id === undefined ? undefined : this.layer.byIdOf(id)) ?? this.layer.get(key);

    if (brick) {
      return brick.fields;
    }

    // A saved brick as its chunk holds it: kept by the arrows' store for the bricks they are
    // anchored to; for another (an arrow's first end on it), searched in the chunks once, the
    // store keeping it from then on
    return id === undefined ? undefined : (this.arrows.bakedBox(id) ?? this.layer.bakedFields(id));
  }

  // The keys a brick may go by: the one given, its key in the live layer, `#id` once it has one
  /**
   * keysOf
   *
   * Args:    key: a brick's key, its reference or keyOf(its id)
   * Returns: every key the page knows it by: a brick created here keeps its reference in the live
   *          layer while arrows saved since name it by its id
   */
  keysOf(key: string): string[] {
    return this.brickKeys(key);
  }

  /**
   * clipArrows
   *
   * Purpose: the arrows told which bricks lie in a frame that clips, when that changed since the
   *          last call (docs/specs/layouts-without-limits.md, step 3): before the arrows are updated
   *          for a frame
   */
  clipArrows(): void {
    const { clips, holding } = this.layer;

    if (holding === this.clippedAt) {
      return;
    }

    this.clippedAt = holding;

    if (
      clips.clipping + clips.fading === 0 &&
      !this.arrowsClipped &&
      this.hiddenRead.ends.length === 0
    ) {
      return;
    }

    const within = new Map<string, number>();

    // A hidden brick hides the arrows at it, whatever holds it (docs/specs/layers-and-modes.md)
    for (const hidden of this.layer.hiddenBricks()) {
      for (const key of this.brickKeys(hidden)) {
        within.set(key, clips.hiddenSlot);
      }
    }

    const frames = [...clips.clippingFrames()];

    for (let frame = frames.pop(); frame !== undefined; frame = frames.pop()) {
      for (const child of this.childrenOf(frame)) {
        if (within.has(child)) {
          continue;
        }

        const slot = clips.slotFor(child, { parent: frame });

        for (const key of this.brickKeys(child)) {
          within.set(key, slot);
        }

        // A frame that holds nothing costs one look
        frames.push(child);
      }
    }

    const away = this.hiddenRead.ends.filter((id) => !this.endsHeld(id));
    this.arrowsClipped = within.size > 0 || away.length > 0;
    this.arrows.reclip(within, clips, new Set(away));
  }

  // Whether the page holds the bricks at an arrow's ends, and so knows by itself whether it is hidden
  private endsHeld(arrow: number): boolean {
    const fields = this.arrows.byIdOf(arrow)?.fields;

    return (
      fields !== undefined &&
      fields !== null &&
      [fields.start, fields.end].every(
        ({ brick, arrow: host }) =>
          (host ?? null) === null && (brick === null || this.fieldsOf(brick) !== undefined),
      )
    );
  }

  /**
   * locks
   *
   * Args:    key: a brick's or an arrow's
   * Returns: whether it is locked (docs/specs/lock.md), on its own or by a frame that holds it; an arrow
   *          also when both its ends are on bricks locked so
   */
  locks(key: string): boolean {
    if (isArrowKey(key)) {
      return this.lockHolders(key).length > 0;
    }

    let fields = this.fieldsOf(key);

    // Asked of every object selected: a brick in no frame costs one read
    for (let depth = 0; fields !== undefined && depth < MAX_DEPTH; depth += 1) {
      if (fields.locked) {
        return true;
      }

      const frame = this.frameKeyOf(fields.parent);
      fields = frame === undefined ? undefined : this.fieldsOf(frame);
    }

    return false;
  }

  /**
   * lockHolders
   *
   * Args:    key: a brick's or an arrow's
   * Returns: what keeps it locked: itself, the frames around it, or those around both ends of an arrow;
   *          what Unlock frees
   */
  lockHolders(key: string): string[] {
    if (isArrowKey(key)) {
      const arrow = this.arrowOf(key);

      if (!arrow || arrow.locked) {
        return arrow ? [key] : [];
      }

      // A brick locked alone leaves its arrows free
      const around = (brick: string | null): string[] =>
        brick === null ? [] : this.lockHolders(brick).filter((holder) => holder !== brick);
      const start = around(arrow.start.brick);
      const end = start.length > 0 ? around(arrow.end.brick) : [];
      return end.length > 0 ? [...new Set([...start, ...end])] : [];
    }

    const found: string[] = [];
    let at: string | undefined = key;

    for (let depth = 0; at !== undefined && depth < MAX_DEPTH; depth += 1) {
      if (this.fieldsOf(at)?.locked === true) {
        found.push(at);
      }

      at = this.frameOf(at);
    }

    return found;
  }

  /**
   * hides
   *
   * Args:    key: a brick's or an arrow's
   * Returns: whether it is hidden (docs/specs/layers-and-modes.md), on its own or by what holds it
   */
  hides(key: string): boolean {
    if (isArrowKey(key)) {
      return this.arrows.hidden(key);
    }

    const fields = this.fieldsOf(key);

    for (
      let at: string | undefined = key;
      fields !== undefined && at !== undefined;
      at = this.frameOf(at)
    ) {
      if (this.fieldsOf(at)?.hidden === true) {
        return true;
      }
    }

    return false;
  }

  /**
   * noteHidden
   *
   * Args:    hidden: what the server says is hidden on the page
   * Purpose: the arrows hidden by a brick whose chunk is not loaded no longer drawn, and the count
   *          of what is hidden kept (hiddenKeys)
   */
  noteHidden(hidden: HiddenIds): void {
    this.hiddenRead = hidden;
    this.clippedAt = -1;
    this.onChange();
  }

  /**
   * hiddenKeys
   *
   * Returns: the keys of the bricks and arrows hidden on their own, on the whole page: as the server
   *          last said, and as the page changed them since
   */
  hiddenKeys(): { bricks: string[]; arrows: string[] } {
    const bricks = new Set(
      this.hiddenRead.bricks
        .map((id) => this.layer.byIdOf(id)?.key ?? keyOf(id))
        .filter((key) => {
          const live = this.layer.get(key);
          return !live || live.fields?.hidden === true;
        }),
    );
    const arrows = new Set(
      this.hiddenRead.arrows
        .map((id) => this.arrows.byIdOf(id))
        .flatMap((entry) => (entry?.fields?.hidden === true ? [entry.key] : [])),
    );

    for (const key of this.layer.hiddenBricks()) {
      bricks.add(key);
    }

    for (const key of this.arrows.hiddenKeys()) {
      arrows.add(key);
    }

    return { bricks: [...bricks], arrows: [...arrows] };
  }

  // A brick hidden or shown: the elbow arrows near it go around it or no longer do, and near all
  // that a frame holds
  private passed(key: string, was: BrickFields | null | undefined, is: BrickFields | null): void {
    if ((was?.hidden === true) === (is?.hidden === true) || !isFrame(is ?? undefined)) {
      return;
    }

    const frames = [key];

    for (let frame = frames.pop(); frame !== undefined; frame = frames.pop()) {
      for (const child of this.childrenOf(frame)) {
        this.arrows.passBrick(child);
        frames.push(child);
      }
    }
  }

  private brickKeys(key: string): string[] {
    const brick = key.startsWith('#')
      ? this.layer.byIdOf(Number(key.slice(1)))
      : this.layer.get(key);
    const keys = new Set([key]);

    if (brick) {
      keys.add(brick.key);

      if (brick.id !== undefined) {
        keys.add(keyOf(brick.id));
      }
    }

    return [...keys];
  }

  // The arrows anchored to a brick routed again at the next frame
  private touch(key: string): void {
    for (const one of this.brickKeys(key)) {
      this.arrows.touchBrick(one);
    }
  }

  // An arrow's change as the store takes it: its key, id and whole state after it, the changes
  // before it in its batch seen; an end naming a brick the page does not hold left free
  private resolveArrow(
    change: ArrowEdit,
    path: string,
    staged: Map<string, ResolvedArrow>,
    bricks: Map<string, Resolved>,
  ): ResolvedArrow {
    if (change.op === 'create') {
      if (this.arrows.get(change.ref) || staged.has(change.ref)) {
        throw new Error(`${path}: the reference ${change.ref} is taken.`);
      }

      return {
        kind: 'arrow',
        key: change.ref,
        id: undefined,
        fields: this.heldArrow(parseArrowFields(change.arrow, path, true), bricks),
      };
    }

    const entry =
      typeof change.id === 'number' ? this.arrows.byIdOf(change.id) : this.arrows.get(change.id);
    const key = entry?.key ?? (typeof change.id === 'number' ? arrowKeyOf(change.id) : change.id);
    const id = typeof change.id === 'number' ? change.id : entry?.id;

    if (change.op === 'delete') {
      return { kind: 'arrow', key, id, fields: null };
    }

    const before = staged.get(key);
    const current = before ? before.fields : (entry?.fields ?? null);

    if (!current) {
      throw new Error(`${path}: no arrow ${String(change.id)} on the page.`);
    }

    return {
      kind: 'arrow',
      key,
      id: id ?? before?.id,
      fields: this.heldArrow(
        { ...current, ...parseArrowFields(change.fields, path, false) },
        bricks,
      ),
    };
  }

  // An arrow's fields as the page holds them: its ends' bricks by key, an end whose brick the
  // page does not hold (nor creates in the batch) free at its place
  private heldArrow(fields: ChangedArrow, bricks: Map<string, Resolved>): PageArrow {
    const end = (which: 'start' | 'end'): PageArrow['start'] => {
      const value = fields[which];
      const brick = typeof value.brick === 'number' ? keyOf(value.brick) : value.brick;
      const box =
        brick === null ? null : bricks.has(brick) ? bricks.get(brick)?.fields : this.boxOf(brick);
      const known = box !== null && box !== undefined;
      const { arrow, ...rest } = value;
      const held: PageArrow['start'] = { ...rest, brick: known ? brick : null };

      // Its host by key (docs/specs/free-anchors.md): `a#id`, or the reference it was made by
      if (arrow !== undefined && arrow !== null) {
        held.arrow = typeof arrow === 'number' ? arrowKeyOf(arrow) : arrow;
      }

      return held;
    };

    return { ...fields, start: end('start'), end: end('end'), bends: [...fields.bends] };
  }

  // An arrow's change resolved, held and queued to be saved
  private applyArrow({ key, id, fields }: ResolvedArrow): void {
    // Created and deleted before it was ever sent: nothing to save
    if (id === undefined && fields === null && !this.queue.sends(key)) {
      this.arrows.remove(key);
      this.arrowBases.delete(key);
      return;
    }

    if (!this.arrowBases.has(key)) {
      const entry = this.arrows.get(key);
      this.arrowBases.set(key, entry ? entry.fields : 'none');
    }

    this.arrows.put(key, id, fields, 0);
    this.queue.mark(key);
  }

  // The change to save for an arrow now: its ends' bricks by id (or by the reference of a brick
  // created in the same batch), their places where they are; null when there is nothing to save
  private arrowChangeOf(key: string): ArrowChange | null {
    const entry = this.arrows.get(key);

    if (!entry) {
      return null;
    }

    const { id, fields } = entry;

    if (!fields) {
      return id === undefined ? null : { op: 'delete', kind: 'arrow', id };
    }

    const end = (which: 'start' | 'end'): ChangedArrow['start'] => {
      const brick = fields[which].brick;
      const place = this.arrows.endPlace(fields, which);
      const saved =
        brick === null
          ? null
          : brick.startsWith('#')
            ? Number(brick.slice(1))
            : (this.identified.get(brick) ?? this.layer.get(brick)?.id ?? brick);

      const { arrow: host, ...rest } = fields[which];
      const sent: ChangedArrow['start'] = { ...rest, brick: saved, x: place.x, y: place.y };

      // Its host by id once saved, else by the reference it is created by in the same batch
      if (host !== undefined && host !== null) {
        sent.arrow = host.startsWith('a#')
          ? Number(host.slice(2))
          : (this.arrows.get(host)?.id ?? host);
      }

      return sent;
    };
    const arrow: ChangedArrow = { ...fields, start: end('start'), end: end('end') };

    return id === undefined
      ? { op: 'create', kind: 'arrow', ref: key, arrow }
      : { op: 'update', kind: 'arrow', id, fields: { ...PLAIN_ARROW, ...arrow } };
  }

  // A change as the live layer takes it: the brick's key, id and whole state after it, the
  // changes before it in its batch (staged) seen
  private resolve(change: BrickEdit, path: string, staged: Map<string, Resolved>): Resolved {
    if (change.op === 'create') {
      if (this.layer.get(change.ref) || staged.has(change.ref)) {
        throw new Error(`${path}: the reference ${change.ref} is taken.`);
      }

      // ORDER_TOP is the page's own mark, never sent: read as no order, which it stands for
      const { order, ...rest } = change.brick;
      const fields = parseFields(order === ORDER_TOP ? rest : change.brick, path, true);

      // On top: over every brick the page knows, and those created before it in the batch
      if (fields.order === ORDER_TOP) {
        fields.order = this.top < 0 ? ORDER_START : Math.min(this.top + ORDER_STEP, MAX_ORDER);
        this.noteOrder(fields.order);
      }

      return { kind: 'brick', key: change.ref, id: undefined, fields };
    }

    const brick =
      typeof change.id === 'number' ? this.layer.byIdOf(change.id) : this.layer.get(change.id);
    const id = typeof change.id === 'number' ? change.id : brick?.id;
    const key = brick?.key ?? (typeof change.id === 'number' ? keyOf(change.id) : change.id);

    if (change.op === 'delete') {
      return { kind: 'brick', key, id, fields: null };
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

    const fields = { ...current, ...parseFields(change.fields, path, false) };
    // The brick as it would be, held to its rules (a side under 16 is a stroke's alone, a stroke
    // keeps its shape: docs/specs/pencil.md)
    const broken = brickRule(fields, current.shape);

    if (broken) {
      throw new Error(`${path}: ${broken}.`);
    }

    return { kind: 'brick', key, id: id ?? before?.id, fields };
  }

  /**
   * orders
   *
   * Returns: the highest and lowest orders the page knows (the board's, as described, and every
   * brick's it changed or read since): where a brick brought to the front or sent to the back goes
   */
  orders(): { top: number; bottom: number } {
    return this.top < 0
      ? { top: ORDER_START, bottom: ORDER_START }
      : { top: this.top, bottom: this.bottom };
  }

  // An order the page knows of, which may move the board's top or bottom
  private noteOrder(order: number | undefined): void {
    if (order === undefined || order === ORDER_TOP) {
      return;
    }

    this.top = Math.max(this.top, order);
    this.bottom = this.bottom < 0 ? order : Math.min(this.bottom, order);
  }

  // Saved: each brick's change number, the created bricks' ids; their base forgotten once
  // nothing of theirs is left to save
  private saved(keys: string[], seq: number, ids: Record<string, number>): void {
    this.seq = Math.max(this.seq, seq);
    for (const key of keys) {
      const created = ids[key];
      const arrow = this.arrows.get(key);

      if (arrow) {
        if (created !== undefined) {
          this.arrows.identify(key, created);
          this.arrowIds.set(key, created);
        }

        arrow.seq = Math.max(arrow.seq, seq);

        if (!this.queue.has(key)) {
          this.arrowBases.delete(key);
        }

        continue;
      }

      if (created !== undefined) {
        this.prefabs.sent(key, created);
        this.layer.identify(key, created);
        this.identified.set(key, created);
        this.references.set(created, key);
        // The arrows anchored to it name it by its id from now on
        this.arrows.renameBrick(key, keyOf(created));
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
      const arrowBase = this.arrowBases.get(key);

      if (arrowBase !== undefined) {
        this.arrowBases.delete(key);
        const entry = this.arrows.get(key);

        if (arrowBase === 'none') {
          this.arrows.remove(key);
        } else if (entry) {
          this.arrows.put(key, entry.id, arrowBase, 0);
        }

        continue;
      }

      const base = this.bases.get(key);
      const brick = this.layer.get(key);
      this.bases.delete(key);
      this.touch(key);

      if (!base || !brick) {
        continue;
      }

      if (this.laid.has(key)) {
        this.laid.set(key, base);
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
