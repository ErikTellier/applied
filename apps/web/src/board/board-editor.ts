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
  type ArrowRoute,
  type BrickBox,
  type Label,
  type PageArrow,
} from './arrows.js';
import { Obstacles } from './arrow-obstacles.js';
import { ChangeQueue, type Send, type Timers } from './change-queue.js';
import { bricksMeeting } from './hit-test.js';
import type { LayoutBox } from '@applied/contracts/layout';
import { Layouts, type LayoutWorld } from './layouts.js';
import { keyOf, type LiveLayer } from './live-layer.js';
import { followRelations, type RelationWorld } from '../diagrams/database-relations.js';
import { followViews } from '../diagrams/database-view-links.js';
import type { ViewDef } from '../diagrams/database-views.js';
import { BLOCK_FONTS, viewSize } from '../diagrams/database-layout.js';
import type { Rect } from './rect.js';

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
  // The arrows' states before their first change not saved yet (none: created here)
  private readonly arrowBases = new Map<string, PageArrow | null | 'none'>();
  /** The arrows the page holds, routed (docs/specs/arrows.md). */
  readonly arrows: ArrowStore;
  /** The frames' layouts (docs/specs/container-layout.md): every batch laid out as it is applied. */
  readonly layouts = new Layouts();
  // The bricks gliding to the places a graph layout gave them, while it lasts
  private glide: Glide | undefined;
  // The frames with a layout the loaded chunks hold, and the chunks' version they were read at
  private chunkFrames: string[] = [];
  private chunkFramesAt = -1;
  // The page as the layouts read it
  private readonly layoutWorld: LayoutWorld = {
    fieldsOf: (key) => this.fieldsOf(key),
    meeting: (rect) => bricksMeeting(this.layer, rect),
    layoutFrames: () => this.layoutFrames(),
    anyLayoutFrame: () => this.layer.chunkLayouts > 0 || this.layer.layoutKeys.size > 0,
    // A graph's links (docs/specs/auto-layout.md)
    arrowsOf: (brick) => this.brickKeys(brick).flatMap((one) => this.arrows.anchoredTo(one)),
    keysOf: (brick) => this.brickKeys(brick),
    arrowOf: (key) => this.arrowOf(key),
  };
  /**
   * The pictures' average colours known, 0xRRGGBB by hash (docs/specs/images.md): the chunks',
   * the live bricks', the uploads'; drawn while a picture loads.
   */
  readonly imageAverages = new Map<string, number>();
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
    this.queue = new ChangeQueue(
      send,
      {
        stateOf: (key) => {
          const brick = this.layer.get(key);
          // A brick gliding is saved at its place, not where it is drawn
          const final = this.glide?.items.get(key);
          return brick ? { id: brick.id, fields: final ?? brick.fields } : undefined;
        },
        arrowChangeOf: (key) => this.arrowChangeOf(key),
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

  /** Whether the page is a Database page (docs/specs/database-tables.md): its relations are
   * hovered, and their rows lit, as its bricks are. */
  get database(): boolean {
    return this.arrows.database;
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
    return this.arrows.arrowAt(x, y, reach);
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
   * Returns: the same, followed by the arrows' ends anchored to a brick they delete freed where
   * they are (docs/specs/arrows.md, Key functionality 8), a locked arrow unlocked around it, then
   * by the moves the layout frames it touches call for (docs/specs/container-layout.md), then on
   * a Database page by the relations' ends kept on their columns (database-relations.ts); apply()
   * expands its changes itself, the history reads this to record them in the same step
   */
  expand(changes: EditChange[]): EditChange[] {
    const all = this.expandAnchors(changes);

    // Database editor (docs/specs/database-editor.md, item 3): relations follow their columns
    if (!this.arrows.database) {
      return all;
    }

    const follow = followRelations(all, this.relationWorld);
    const related = follow.length > 0 ? [...all, ...follow] : all;
    // Views follow what they read (docs/specs/database-schemas-views.md, items 9 and 12)
    const views = followViews(related, this.relationWorld, this.viewSize);
    return views.length > 0 ? [...related, ...views] : related;
  }

  /** A view's block size (database-layout.ts's viewSize with the board's font), set by the
   * engine once the font is known; an estimate until then. */
  viewSize: (view: ViewDef) => { width: number; height: number } = (view) =>
    viewSize(view, (text, font) => Array.from(text).length * BLOCK_FONTS[font].size * 0.56);

  // The page as followRelations() reads it
  private readonly relationWorld: RelationWorld = {
    fieldsOf: (key) => this.fieldsOf(key),
    keysOf: (key) => this.brickKeys(key),
    arrowOf: (key) => this.arrowOf(key),
    arrowsOf: (brick) => this.arrows.anchoredTo(brick),
    brickKey: (id) => (typeof id === 'number' ? keyOf(id) : id),
    arrowKey: (id) => (typeof id === 'number' ? arrowKeyOf(id) : id),
  };

  // expand() but the relations: the freed ends, then the layouts' moves
  private expandAnchors(changes: EditChange[]): EditChange[] {
    // A change during a glide ends it: the batch reads the bricks where they are saved
    this.endGlide();

    const deleted = new Set<string>();
    const deletedArrows = new Set<string>();
    const touched = new Set<string>();

    for (const change of changes) {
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

    if (deleted.size === 0 && deletedArrows.size === 0) {
      return this.layouts.expand(changes, this.layoutWorld);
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
      const gone = (end: PageArrow['start']): boolean =>
        (end.brick !== null && deleted.has(end.brick)) ||
        (end.arrow !== undefined && end.arrow !== null && deletedArrows.has(end.arrow));
      const loose = (which: 'start' | 'end'): PageArrow['start'] => {
        const place = drawn?.[which] ?? this.arrows.endPlace(fields, which);
        return { brick: null, side: fields[which].side, at: fields[which].at, ...place };
      };
      let start = gone(fields.start) ? loose('start') : fields.start;
      let end = gone(fields.end) ? loose('end') : fields.end;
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
    return this.layouts.expand(
      freed.length > 0
        ? deletedArrows.size > 0
          ? [...freed, ...changes]
          : [...changes, ...freed]
        : changes,
      this.layoutWorld,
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
    return this.layouts.land(this.layoutWorld);
  }

  /** The slot a drag would land in, as the last batch found it (the overlay's line). */
  layoutTarget(): { box: LayoutBox; mode: number } | undefined {
    return this.layouts.target;
  }

  /**
   * layoutParentOf / adoptInLayout
   *
   * Args:    key: a brick's; frame: a layout frame's
   * Returns: (layoutParentOf) the layout frame the brick is a child of and its mode, if any
   * Purpose: (adoptInLayout) the brick the next batch creates joins that frame wherever it is put,
   *          a sibling added by Ctrl+Arrow (docs/specs/container-layout.md, item 7)
   */
  layoutParentOf(key: string): { frame: string; mode: number; fill: boolean } | undefined {
    return this.layouts.parentOf(key, this.layoutWorld);
  }

  adoptInLayout(key: string, frame: string): void {
    this.layouts.adopt(key, frame);
  }

  // The keys of the frames with a layout the page holds: the chunks' short lists, and the live
  // bricks (a frame changed here has its state there)
  private layoutFrames(): string[] {
    // The chunks' frames, read again only when the chunks changed: a drag asks at every move
    if (this.chunkFramesAt !== this.layer.chunkVersion) {
      this.chunkFramesAt = this.layer.chunkVersion;
      this.chunkFrames = this.chunkLayoutFrames();
    }

    return [...this.chunkFrames, ...this.layer.layoutKeys];
  }

  // The frames with a layout the loaded chunks hold
  private chunkLayoutFrames(): string[] {
    const keys: string[] = [];

    this.layer.forEachChunk((chunk) => {
      const layouts = chunk.layouts;

      if (layouts) {
        for (const index of layouts.index) {
          keys.push(keyOf(chunk.ids[index] ?? 0));
        }
      }
    });

    return keys;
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

      this.layer.put(key, id, fields, 0);
      this.noteOrder(fields?.order);
      this.touch(key);
      this.queue.mark(key);
    }

    this.startGlide();
    this.onChange();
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

    for (const change of board.live) {
      const brick = this.layer.byIdOf(change.id);

      if (change.brick?.image && change.imageAverage !== undefined) {
        this.imageAverages.set(change.brick.image, change.imageAverage);
      }

      if (brick && (this.queue.has(brick.key) || brick.seq >= change.seq)) {
        continue;
      }

      this.layer.put(brick?.key ?? keyOf(change.id), change.id, change.brick, change.seq);
      this.noteOrder(change.brick?.order);
      this.touch(keyOf(change.id));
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

  /**
   * idOf
   *
   * Args:    key: a brick's key (`#id`, or the reference it was created by)
   * Returns: its saved id, kept after the live layer dropped it; undefined before it is saved
   */
  idOf(key: string): number | undefined {
    return key.startsWith('#') ? Number(key.slice(1)) : this.identified.get(key);
  }

  /**
   * keyOfId
   *
   * Args:    id: a saved brick's
   * Returns: the key the page knows it by: its live key (a reference, for a brick created here)
   *          while the live layer holds it, else `#id`
   */
  keyOfId(id: number): string {
    return this.layer.byIdOf(id)?.key ?? keyOf(id);
  }

  /** Sends nothing more (the page goes). */
  stop(): void {
    this.queue.stop();
  }

  // A brick's rectangle from the live layer, by id or by any of its keys: null once deleted,
  // undefined when the layer has none (the arrows' store reads its chunk then)
  private liveBoxOf(brick: number | string): BrickBox | null | undefined {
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
      : { op: 'update', kind: 'arrow', id, fields: arrow };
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
    for (const key of keys) {
      const created = ids[key];
      const arrow = this.arrows.get(key);

      if (arrow) {
        if (created !== undefined) {
          this.arrows.identify(key, created);
        }

        arrow.seq = Math.max(arrow.seq, seq);

        if (!this.queue.has(key)) {
          this.arrowBases.delete(key);
        }

        continue;
      }

      if (created !== undefined) {
        this.layer.identify(key, created);
        this.identified.set(key, created);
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

      if (base.kind === 'live') {
        this.layer.put(key, brick.id, base.fields, 0);
      } else {
        this.layer.remove(key);
      }
    }

    this.onChange();
  }
}
