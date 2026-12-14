// The frames' layouts on the page (docs/specs/container-layout.md, Front): every batch of changes
// the page makes goes through `expand`, which finds the layout frames the batch touches (a frame
// changed, or a brick changed that is or was inside one), places their children with the
// contracts' placeChildren, innermost first, and appends the moves to the batch. So a child added,
// removed, resized or grown by its text, a frame resized, a layout set: each is laid out in the same
// change and the same undo step, and the server, the chunks and the renderer see ordinary moves.
//
// A drag inside a layout sets `floating`: the bricks dragged are no frame's children while it
// lasts, so their old frame closes its gap at once, and the layout frame under the pointer opens a
// slot for them, the slot nearest the pointer (`target`). `land()` gives the moves that drop them
// into that slot, in the drag's step.
//
// The graph modes (docs/specs/auto-layout.md) place a frame's children from the arrows between
// them (the contracts' arrangeGraph): an arrow drawn, deleted or reversed between two children
// lays their frame out again, and the links' sides and routes are set in the same batch.
//
// Pure but for what `LayoutWorld` reads, so it is unit tested without a page.
import { borderHalves, MAX_BRICK_SIDE, SHAPE_FRAME, SHAPE_STROKE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { arrangeGraph, graphRoute, type GraphLink } from '@applied/contracts/graph';
import {
  CHILDREN_FILL,
  isGraphMode,
  LAYOUT_COLUMN,
  LAYOUT_NONE,
  LAYOUT_ROW,
  type Layout,
  type LayoutBox,
  type LayoutChild,
  placeChildren,
  readingOrder,
  slotAt,
  unpackLayout,
} from '@applied/contracts/layout';
import { arrowKeyOf, type PageArrow } from './arrows.js';
import type { ArrowEdit, EditChange } from './board-editor.js';
import { keyOf } from './live-layer.js';
import type { Rect } from './rect.js';

/**
 * LayoutWorld
 *
 * Usage:  what the layouts read of the page: a brick's state now (before the batch), the keys and
 *         ranks of the bricks meeting a rectangle now, and the keys of the layout frames the page
 *         holds (few: they are listed from the chunks' short lists and the live bricks).
 */
export interface LayoutWorld {
  fieldsOf: (key: string) => BrickFields | undefined;
  meeting: (rect: Rect) => readonly { key: string }[];
  layoutFrames: () => readonly string[];
  /** Whether the page holds any frame with a layout, asked of every batch: in constant time. */
  anyLayoutFrame: () => boolean;
  /** The arrows anchored to a brick now, by key (docs/specs/auto-layout.md: a graph's links). */
  arrowsOf?: (brick: string) => readonly string[];
  /** An arrow's fields now, undefined for none. */
  arrowOf?: (key: string) => PageArrow | undefined;
  /**
   * The keys a brick is known by: a brick created on the page keeps its reference in the live
   * layer while the arrows and the chunks may name it by its id. None given: its key alone.
   */
  keysOf?: (brick: string) => readonly string[];
}

/**
 * Floating
 *
 * Usage:  the bricks a drag carries (their keys, a frame's contents included) and the pointer, in
 *         board units.
 */
export interface Floating {
  keys: ReadonlySet<string>;
  x: number;
  y: number;
}

/**
 * Target
 *
 * Usage:  where the bricks floating would land: the layout frame under the pointer, the slot
 *         among its children, and the box the layout keeps for them there.
 */
export interface Target {
  frame: string;
  slot: number;
  box: LayoutBox;
  mode: number;
}

/** Thrown when a layout would make its frame longer than a brick may be (the spec's question 5). */
export class LayoutOverflow extends Error {
  constructor() {
    super(`A layout holds ${String(MAX_BRICK_SIDE)} units at most.`);
    this.name = 'LayoutOverflow';
  }
}

// The passes a batch is laid out in at most: a nested frame that grows lays its parent out in the
// next pass; a parent that fills a nested frame lays that one out in the next
const MAX_PASSES = 8;

// How far a value may differ and still be the same, in board units: under the chunks' 1/32 step
const SAME = 1 / 64;

// A state of the batch: a brick's fields after it, null once deleted
type States = Map<string, BrickFields | null>;

// The arrows as the batch leaves them, null once deleted, and the arrows' updates the graph
// layouts add, by key
interface Links {
  states: Map<string, PageArrow | null>;
  updates: Map<string, Partial<PageArrow>>;
}

/**
 * Layouts
 *
 * Usage:  `expand(changes, world)` before a batch is applied; `floating` set and moved by a drag,
 *         `land(world)` at its drop; `target` read to draw the slot.
 */
export class Layouts {
  /** The bricks a drag carries, while it lasts. */
  floating: Floating | undefined;
  /** Where they would land, as the last batch found it. */
  target: Target | undefined;
  // The frame the last batch opened a slot in: laid out again when the pointer leaves it
  private opened: string | undefined;
  // The bricks a sibling added joins, whatever their place: read by the next batch only
  private adopted: Map<string, string> | undefined;
  // The batch the last expand gave
  private last: EditChange[] | undefined;
  // Where the children a graph layout moved were before the batch, for their glide
  // (docs/specs/auto-layout.md, item 10): kept until takeGlides()
  private glides = new Map<string, { x: number; y: number }>();

  /**
   * takeGlides
   *
   * Returns: the bricks the last batch's graph layouts moved, with their places before it; none
   *          after this call
   */
  takeGlides(): Map<string, { x: number; y: number }> {
    const glides = this.glides;

    // None: nothing allocated, as a drag's batches each ask
    if (glides.size > 0) {
      this.glides = new Map();
    }

    return glides;
  }

  /**
   * adopt
   *
   * Args:    key: a brick the next batch creates; frame: the layout frame it joins
   * Purpose: a sibling added by Ctrl+Arrow (the spec's item 7) is that frame's child, though its
   *          copy, put beside the brick it copies, may hang past the frame's side until laid out
   */
  adopt(key: string, frame: string): void {
    (this.adopted ??= new Map()).set(key, frame);
  }

  /**
   * parentOf
   *
   * Args:    key: a brick's; world: the page as it is
   * Returns: the layout frame it is a child of, that layout's mode and whether its children fill
   *          it across; none for a free brick
   */
  parentOf(
    key: string,
    world: LayoutWorld,
  ): { frame: string; mode: number; fill: boolean } | undefined {
    const states: States = new Map();
    const fields = world.fieldsOf(key);

    if (!fields) {
      return undefined;
    }

    const frames = this.framesOf(states, world);
    let best: { key: string; fields: BrickFields } | undefined;

    for (const frame of containing(frames, states, world, key, fields)) {
      const own = world.fieldsOf(frame);

      if (own && (!best || own.width * own.height < best.fields.width * best.fields.height)) {
        best = { key: frame, fields: own };
      }
    }

    return best && childrenOf(best.key, best.fields, states, world, undefined, []).includes(key)
      ? {
          frame: best.key,
          mode: unpackLayout(best.fields.layout ?? 0).mode,
          fill: unpackLayout(best.fields.layout ?? 0).children === CHILDREN_FILL,
        }
      : undefined;
  }

  /**
   * expand
   *
   * Args:    changes: a batch of the page's; world: the page as it is before it
   * Returns: the batch, followed by the moves of the layout frames' children it calls for and the
   *          frames' new sizes; the batch itself when it touches no layout frame. Throws
   *          LayoutOverflow when a frame would be longer than a brick may be (a drag opens no slot
   *          then instead).
   * Purpose: the layouts applied in the batch's own step (the spec's item 5); idempotent, so a
   *          batch expanded twice (by the history, then the editor) gains nothing the second time
   */
  expand(changes: EditChange[], world: LayoutWorld): EditChange[] {
    // The batch this gave last, expanded again by the editor after the history: nothing to add.
    // Let go at once: a batch held past the next one outlives the young garbage collection, and a
    // drag of 1 000 bricks then drops frames
    if (changes === this.last) {
      this.last = undefined;
      return changes;
    }

    this.last = undefined;

    // A page with no layout frame and a batch that sets none: nothing to lay out. A drag of
    // thousands of bricks on a board without layouts pays this test alone
    if (this.opened === undefined && !world.anyLayoutFrame() && !changes.some(setsLayout)) {
      this.target = undefined;
      this.adopted = undefined;
      return changes;
    }

    // Each brick read once a batch: a baked brick's state is searched through the chunks
    const memo = new Map<string, BrickFields | undefined>();
    const read: LayoutWorld = {
      fieldsOf: (key) => {
        if (!memo.has(key)) {
          memo.set(key, world.fieldsOf(key));
        }

        return memo.get(key);
      },
      meeting: (rect) => world.meeting(rect),
      layoutFrames: () => world.layoutFrames(),
      anyLayoutFrame: () => world.anyLayoutFrame(),
      ...(world.arrowsOf ? { arrowsOf: world.arrowsOf } : {}),
      ...(world.arrowOf ? { arrowOf: world.arrowOf } : {}),
      ...(world.keysOf ? { keysOf: world.keysOf } : {}),
    };
    const expanded = this.expandWith(changes, read);
    this.last = expanded;
    return expanded;
  }

  // expand's work, the page read through a memo
  private expandWith(changes: EditChange[], world: LayoutWorld): EditChange[] {
    if (this.glides.size > 0) {
      this.glides = new Map();
    }

    const states: States = new Map();
    const touched: string[] = [];
    const links: Links = { states: new Map(), updates: new Map() };
    // The bricks at the ends of the arrows the batch changes: their graph frames are laid out
    const linked: string[] = [];

    for (const change of changes) {
      // An arrow's change moves no brick ('kind' marks one, as isArrowEdit reads it), but may
      // link two children of a graph
      if ('kind' in change) {
        const key = arrowChangeKey(change);
        const was = links.states.has(key) ? links.states.get(key) : world.arrowOf?.(key);
        const now =
          change.op === 'delete'
            ? null
            : change.op === 'create'
              ? change.arrow
              : was
                ? { ...was, ...change.fields }
                : null;
        links.states.set(key, now);

        for (const arrow of [was, now]) {
          for (const end of arrow ? [arrow.start, arrow.end] : []) {
            if (end.brick !== null) {
              linked.push(end.brick);
            }
          }
        }

        continue;
      }

      const key =
        change.op === 'create'
          ? change.ref
          : typeof change.id === 'number'
            ? keyOf(change.id)
            : change.id;

      if (change.op === 'delete') {
        states.set(key, null);
      } else if (change.op === 'create') {
        states.set(key, change.brick);
      } else {
        const now = stateOf(states, world, key);
        states.set(key, now ? { ...now, ...change.fields } : null);
      }

      touched.push(key);
    }

    const frames = this.framesOf(states, world);
    const adopted = this.adopted;
    this.adopted = undefined;

    if (frames.size === 0 && this.opened === undefined && !this.floating) {
      return changes;
    }

    const before = new Map<string, BrickFields | null>();
    const remember = (key: string): void => {
      if (!before.has(key)) {
        before.set(key, stateOf(states, world, key) ?? null);
      }
    };
    let affected = new Set<string>();

    for (const key of touched) {
      for (const box of [world.fieldsOf(key), states.get(key)]) {
        if (box) {
          containing(frames, states, world, key, box).forEach((frame) => affected.add(frame));
        }
      }

      if (frames.has(key)) {
        affected.add(key);
      }

      const joins = adopted?.get(key);

      if (joins !== undefined && frames.has(joins)) {
        affected.add(joins);
      }
    }

    // An arrow changed between children of a graph frame lays that frame out (item 9)
    for (const key of linked) {
      const box = stateOf(states, world, key);

      if (box) {
        for (const frame of containing(frames, states, world, key, box)) {
          if (isGraphMode(unpackLayout(stateOf(states, world, frame)?.layout ?? 0).mode)) {
            affected.add(frame);
          }
        }
      }
    }

    this.target = undefined;
    const floating = this.floating;
    const under = floating ? this.frameUnder(frames, states, world, floating) : undefined;

    if (under) {
      affected.add(under);
    }

    if (this.opened !== undefined && frames.has(this.opened)) {
      affected.add(this.opened);
    }

    this.opened = under;

    for (let pass = 0; pass < MAX_PASSES && affected.size > 0; pass++) {
      const moved = new Set<string>();
      // Innermost first: a smaller frame lies inside a larger one, never the other way
      const ordered = [...affected]
        .map((key) => ({ key, fields: stateOf(states, world, key) }))
        .filter((frame): frame is { key: string; fields: BrickFields } => Boolean(frame.fields))
        .sort((a, b) => a.fields.width * a.fields.height - b.fields.width * b.fields.height);

      for (const { key } of ordered) {
        const joining = adopted
          ? [...adopted].filter(([, frame]) => frame === key).map(([child]) => child)
          : [];
        this.place(key, states, world, floating, joining, key === under, remember, moved, links);
      }

      affected = new Set();

      for (const key of moved) {
        const now = states.get(key);

        if (now) {
          containing(frames, states, world, key, now).forEach((frame) => affected.add(frame));
        }

        if (frames.has(key)) {
          affected.add(key);
        }
      }
    }

    const extra: EditChange[] = [];

    for (const [key, was] of before) {
      const now = states.get(key);

      if (!was || !now) {
        continue;
      }

      const fields: Partial<BrickFields> = {};

      for (const field of ['x', 'y', 'width', 'height'] as const) {
        if (Math.abs(now[field] - was[field]) >= SAME) {
          fields[field] = now[field];
        }
      }

      if (Object.keys(fields).length > 0) {
        extra.push({ op: 'update', id: key.startsWith('#') ? Number(key.slice(1)) : key, fields });
      }
    }

    // The links' sides and routes the graph layouts set (item 8)
    for (const [key, fields] of links.updates) {
      extra.push({ op: 'update', kind: 'arrow', id: key, fields });
    }

    return extra.length > 0 ? [...changes, ...extra] : changes;
  }

  /**
   * land
   *
   * Args:    world: the page as it is
   * Returns: the moves that put the bricks floating where their slot is (their box's corner at the
   *          slot's, each kept at its place within the group), none when no slot is open
   * Purpose: the drop of a drag inside or onto a layout (the spec's item 6); the drag stops
   *          floating, so the batch these moves make lays them out as children
   */
  land(world: LayoutWorld): EditChange[] {
    const floating = this.floating;
    const target = this.target;
    this.floating = undefined;
    this.target = undefined;

    if (!floating || !target) {
      return [];
    }

    const box = unionOf([...floating.keys].map((key) => world.fieldsOf(key)));

    if (!box) {
      return [];
    }

    const changes: EditChange[] = [];

    for (const key of floating.keys) {
      const fields = world.fieldsOf(key);

      if (fields) {
        changes.push({
          op: 'update',
          id: key.startsWith('#') ? Number(key.slice(1)) : key,
          fields: { x: target.box.x + fields.x - box.x, y: target.box.y + fields.y - box.y },
        });
      }
    }

    return changes;
  }

  // The layout frames of the page and of the batch, by key: not deleted, not a portal (what a
  // portal holds lies in its inside), not carried by a drag
  private framesOf(states: States, world: LayoutWorld): Set<string> {
    const frames = new Set<string>();
    const floating = this.floating?.keys;

    for (const key of [...world.layoutFrames(), ...states.keys()]) {
      const fields = stateOf(states, world, key);

      if (
        fields?.shape === SHAPE_FRAME &&
        (fields.layout ?? 0) !== 0 &&
        (fields.inside ?? 0) === 0 &&
        !floating?.has(key)
      ) {
        frames.add(key);
      }
    }

    return frames;
  }

  // The innermost layout frame under the pointer of a drag
  private frameUnder(
    frames: Set<string>,
    states: States,
    world: LayoutWorld,
    floating: Floating,
  ): string | undefined {
    let best: { key: string; area: number } | undefined;

    for (const key of frames) {
      const frame = stateOf(states, world, key);

      if (
        frame &&
        // A graph has no slot: a child dropped in it is placed back (docs/specs/auto-layout.md,
        // item 12)
        !isGraphMode(unpackLayout(frame.layout ?? 0).mode) &&
        floating.x >= frame.x &&
        floating.x <= frame.x + frame.width &&
        floating.y >= frame.y &&
        floating.y <= frame.y + frame.height
      ) {
        const area = frame.width * frame.height;

        if (!best || area < best.area) {
          best = { key, area };
        }
      }
    }

    return best?.key;
  }

  // A layout frame's children placed, and the frame fitted: their new states written in `states`,
  // the keys that moved or changed size added to `moved`; the drag's slot opened when the pointer
  // is over it
  private place(
    key: string,
    states: States,
    world: LayoutWorld,
    floating: Floating | undefined,
    joining: readonly string[],
    open: boolean,
    remember: (key: string) => void,
    moved: Set<string>,
    links: Links = { states: new Map(), updates: new Map() },
  ): void {
    const frame = stateOf(states, world, key);

    if (!frame) {
      return;
    }

    const layout = unpackLayout(frame.layout ?? 0);

    if (layout.mode === LAYOUT_NONE) {
      return;
    }

    if (isGraphMode(layout.mode)) {
      this.arrange(key, frame, layout, states, world, floating, joining, remember, moved, links);
      return;
    }

    const keys = childrenOf(key, frame, states, world, floating?.keys, joining);
    const children = keys.flatMap((child) => {
      const fields = stateOf(states, world, child);
      return fields ? [{ key: child, fields, box: childOf(fields) }] : [];
    });
    const ordered = readingOrder(
      layout.mode,
      children.map(({ key: child, fields }) => ({ ...fields, id: idOf(child) })),
    ).flatMap((i) => children.slice(i, i + 1));
    const boxes = ordered.map((child) => child.box);

    // The drag's slot: found among the children laid out without it, so it never flickers
    let slot = -1;
    let gap: LayoutChild | undefined;

    if (open && floating) {
      const size = unionOf([...floating.keys].map((one) => world.fieldsOf(one)));

      if (size) {
        const closed = placeChildren(frame, layout, boxes).children;
        slot = slotAt(layout.mode, closed, floating.x, floating.y);
        gap = { x: 0, y: 0, width: size.width, height: size.height, border: 0 };
        boxes.splice(slot, 0, gap);
      }
    }

    const placed = placeChildren(frame, layout, boxes);
    const long = layout.mode === LAYOUT_ROW ? placed.frame.width : placed.frame.height;

    if (long > MAX_BRICK_SIDE) {
      if (gap) {
        // No slot opens past the bound: the drag goes on as over the board
        return;
      }

      throw new LayoutOverflow();
    }

    if (gap && slot >= 0) {
      const [box] = placed.children.splice(slot, 1);

      if (box) {
        this.target = { frame: key, slot, box, mode: layout.mode };
      }
    }

    ordered.forEach((child, i) => {
      const box = placed.children[i] ?? child.box;
      const kept = keepAcross(box, child.fields, layout);
      this.write(child.key, child.fields, kept, states, world, remember, moved);
    });

    this.write(key, frame, placed.frame, states, world, remember, moved, false);
  }

  // A graph frame's children placed from the links between them (docs/specs/auto-layout.md), the
  // frame fitted both ways, the links' sides and routes set
  private arrange(
    key: string,
    frame: BrickFields,
    layout: Layout,
    states: States,
    world: LayoutWorld,
    floating: Floating | undefined,
    joining: readonly string[],
    remember: (key: string) => void,
    moved: Set<string>,
    links: Links,
  ): void {
    const keys = childrenOf(key, frame, states, world, floating?.keys, joining);
    const children = keys.flatMap((child) => {
      const fields = stateOf(states, world, child);
      return fields ? [{ key: child, fields }] : [];
    });
    const ordered = readingOrder(
      layout.mode,
      children.map(({ key: child, fields }) => ({ ...fields, id: idOf(child) })),
    ).flatMap((i) => children.slice(i, i + 1));
    // Each child under every key it is known by: an arrow may name it by its reference or its id
    const index = new Map<string, number>();

    ordered.forEach(({ key: child }, i) => {
      for (const one of world.keysOf?.(child) ?? [child]) {
        index.set(one, i);
      }
    });
    // The arrows from a child to a child, each once, in the order of their keys
    const found = new Set<string>();

    for (const { key: child } of ordered) {
      for (const arrow of world.arrowsOf?.(child) ?? []) {
        found.add(arrow);
      }
    }

    for (const arrow of links.states.keys()) {
      found.add(arrow);
    }

    const graphLinks: { key: string; fields: PageArrow; link: GraphLink }[] = [];

    for (const arrow of [...found].sort()) {
      const fields = links.states.has(arrow) ? links.states.get(arrow) : world.arrowOf?.(arrow);
      const from = fields?.start.brick === null ? undefined : index.get(fields?.start.brick ?? '');
      const to = fields?.end.brick === null ? undefined : index.get(fields?.end.brick ?? '');

      if (fields && from !== undefined && to !== undefined && from !== to) {
        graphLinks.push({ key: arrow, fields, link: { from, to } });
      }
    }

    const placed = arrangeGraph(
      frame,
      layout,
      ordered.map(({ fields }) => fields),
      graphLinks.map(({ link }) => link),
    );

    if (placed.frame.width > MAX_BRICK_SIDE || placed.frame.height > MAX_BRICK_SIDE) {
      throw new LayoutOverflow();
    }

    ordered.forEach((child, i) => {
      const box = placed.children[i] ?? child.fields;
      const was = world.fieldsOf(child.key);

      // A brick that was on the page glides from where it was; a new one shows at its place
      if (was && (Math.abs(was.x - box.x) >= SAME || Math.abs(was.y - box.y) >= SAME)) {
        this.glides.set(child.key, { x: was.x, y: was.y });
      }

      this.write(child.key, child.fields, box, states, world, remember, moved);
    });
    this.write(key, frame, placed.frame, states, world, remember, moved, false);

    // The links' sides and routes, where they differ; a locked arrow is left as it is
    const route = graphRoute(layout.mode);

    graphLinks.forEach(({ key: arrow, fields }, i) => {
      const [start, end] = placed.sides[i] ?? [fields.start.side, fields.end.side];
      // A link that skips layers runs through its lane (docs/specs/layers-long-edges.md)
      const bends = placed.bends[i] ?? [];

      if (
        fields.locked ||
        (fields.start.side === start &&
          fields.end.side === end &&
          fields.start.at === 0.5 &&
          fields.end.at === 0.5 &&
          fields.route === route &&
          sameBends(fields.bends, bends))
      ) {
        return;
      }

      const update: Partial<PageArrow> = {
        start: { ...fields.start, side: start, at: 0.5 },
        end: { ...fields.end, side: end, at: 0.5 },
        route,
        bends,
      };
      links.updates.set(arrow, update);
      links.states.set(arrow, { ...fields, ...update });
    });
  }

  // A brick given a new box, if it differs: a frame moved carries its contents along
  private write(
    key: string,
    fields: BrickFields,
    box: LayoutBox,
    states: States,
    world: LayoutWorld,
    remember: (key: string) => void,
    moved: Set<string>,
    carry = true,
  ): void {
    const dx = box.x - fields.x;
    const dy = box.y - fields.y;

    if (
      Math.abs(dx) < SAME &&
      Math.abs(dy) < SAME &&
      Math.abs(box.width - fields.width) < SAME &&
      Math.abs(box.height - fields.height) < SAME
    ) {
      return;
    }

    if (carry && fields.shape === SHAPE_FRAME && (Math.abs(dx) >= SAME || Math.abs(dy) >= SAME)) {
      for (const inner of contentsOf(key, fields, states, world)) {
        const now = stateOf(states, world, inner);

        if (!now) {
          continue;
        }

        remember(inner);
        states.set(inner, { ...now, x: now.x + dx, y: now.y + dy });
        moved.add(inner);
      }
    }

    // A frame resized lays its own children out in the next pass, being in `moved`
    remember(key);
    states.set(key, { ...fields, ...box });
    moved.add(key);
  }
}

// The key of the arrow an arrow's change names
function arrowChangeKey(change: ArrowEdit): string {
  if (change.op === 'create') {
    return change.ref;
  }

  return typeof change.id === 'number' ? arrowKeyOf(change.id) : change.id;
}

// Whether a change gives a brick a layout
function setsLayout(change: EditChange): boolean {
  if ('kind' in change || change.op === 'delete') {
    return false;
  }

  return ((change.op === 'create' ? change.brick.layout : change.fields.layout) ?? 0) !== 0;
}

// A brick's state for the batch: as the batch leaves it, else as the page has it
function stateOf(states: States, world: LayoutWorld, key: string): BrickFields | undefined {
  return states.has(key) ? (states.get(key) ?? undefined) : world.fieldsOf(key);
}

// The id a key names, for the reading order's ties: a brick not saved yet comes after the others
function idOf(key: string): number {
  return key.startsWith('#') ? Number(key.slice(1)) : Number.MAX_SAFE_INTEGER;
}

// A child as the layout reads it: its box and its border's width
function childOf(fields: BrickFields): LayoutChild {
  return {
    x: fields.x,
    y: fields.y,
    width: fields.width,
    height: fields.height,
    // Its own width, or its preset's (docs/specs/free-values.md)
    border: borderHalves(fields.border, fields.borderWidth) / 2,
  };
}

// The axis a layout frame fits itself along: its height in a column (and a grid), its width in a row
function alongIsWidth(fields: BrickFields): boolean | undefined {
  if (fields.shape !== SHAPE_FRAME) {
    return undefined;
  }

  const mode = unpackLayout(fields.layout ?? 0).mode;
  return mode === LAYOUT_NONE ? undefined : mode === LAYOUT_ROW;
}

// A child that is a layout frame keeps its own length along its own axis when its parent fills it
// across: a Column frame in a Row (a kanban's column) keeps its height, a Row in a Column its
// width, so the two layouts never fight over one side
function keepAcross(box: LayoutBox, fields: BrickFields, layout: Layout): LayoutBox {
  if (layout.children !== CHILDREN_FILL) {
    return box;
  }

  // A graph frame fits itself both ways: its parent never sizes it
  if (fields.shape === SHAPE_FRAME && isGraphMode(unpackLayout(fields.layout ?? 0).mode)) {
    return { ...box, width: fields.width, height: fields.height };
  }

  const along = alongIsWidth(fields);

  if (along === undefined) {
    return box;
  }

  // A row fills its children's heights: a column frame inside keeps its own
  if (layout.mode === LAYOUT_ROW && !along) {
    return { ...box, height: fields.height };
  }

  // A column fills its children's widths: a row frame inside keeps its own
  if (layout.mode === LAYOUT_COLUMN && along) {
    return { ...box, width: fields.width };
  }

  return box;
}

// Whether a brick lies wholly within a frame's box and is drawn over it
function within(frame: BrickFields, fields: BrickFields): boolean {
  return (
    (fields.shape !== SHAPE_FRAME || fields.order > frame.order) &&
    fields.x >= frame.x - SAME &&
    fields.y >= frame.y - SAME &&
    fields.x + fields.width <= frame.x + frame.width + SAME &&
    fields.y + fields.height <= frame.y + frame.height + SAME
  );
}

// The layout frames holding a brick at a box (its state now or after the batch)
function containing(
  frames: Set<string>,
  states: States,
  world: LayoutWorld,
  key: string,
  box: BrickFields,
): string[] {
  const found: string[] = [];

  for (const frame of frames) {
    const fields = frame === key ? undefined : stateOf(states, world, frame);

    if (fields && within(fields, box)) {
      found.push(frame);
    }
  }

  return found;
}

// What lies inside a frame for the batch: the bricks meeting its box now and those the batch
// changes, kept when wholly within it and drawn over it
function contentsOf(key: string, frame: BrickFields, states: States, world: LayoutWorld): string[] {
  const rect = {
    minX: frame.x,
    minY: frame.y,
    maxX: frame.x + frame.width,
    maxY: frame.y + frame.height,
  };
  const keys = new Set([...world.meeting(rect).map((met) => met.key), ...states.keys()]);
  const inside: string[] = [];

  for (const other of keys) {
    const fields = other === key ? undefined : stateOf(states, world, other);

    if (fields && within(frame, fields)) {
      inside.push(other);
    }
  }

  return inside;
}

// A layout frame's children: what lies inside it and the bricks joining it, not inside a smaller
// frame among those, nor a stroke (a line drawn over a table is not one of its rows), nor locked,
// nor carried by a drag
function childrenOf(
  key: string,
  frame: BrickFields,
  states: States,
  world: LayoutWorld,
  floating: ReadonlySet<string> | undefined,
  joining: readonly string[],
): string[] {
  const found = contentsOf(key, frame, states, world);
  const inside = [
    ...found,
    ...joining.filter((one) => !found.includes(one) && stateOf(states, world, one)),
  ].filter((one) => !floating?.has(one));
  const fields = new Map<string, BrickFields>();

  for (const one of inside) {
    const own = stateOf(states, world, one);

    if (own) {
      fields.set(one, own);
    }
  }

  const frames = inside.filter((one) => fields.get(one)?.shape === SHAPE_FRAME);

  return inside.filter((one) => {
    const own = fields.get(one);

    if (!own || own.shape === SHAPE_STROKE || own.locked) {
      return false;
    }

    return !frames.some((other) => {
      const frame = fields.get(other);
      return other !== one && frame !== undefined && within(frame, own);
    });
  });
}

// The box holding every state given, none for none
function unionOf(boxes: readonly (BrickFields | undefined)[]): LayoutBox | undefined {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const box of boxes) {
    if (box) {
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
  }

  return minX === Infinity
    ? undefined
    : { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// Whether an arrow's stored bends are the ones a layout gives, within what a float32 keeps
function sameBends(stored: readonly number[], wanted: readonly number[]): boolean {
  return (
    stored.length === wanted.length &&
    stored.every((place, k) => Math.abs(place - (wanted[k] ?? 0)) < SAME)
  );
}
