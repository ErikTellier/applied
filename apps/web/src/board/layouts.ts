// The frames' layouts on the page (docs/specs/container-layout.md, Front): every batch of changes
// the page makes goes through `expand`, which finds the layout frames the batch touches (a frame
// changed, or a brick changed that is or was in one), places their children with the contracts'
// placeChildren, innermost first, and appends the moves to the batch. So a child added, removed,
// resized or grown by its text, a frame resized, a layout set: each is laid out in the same change
// and the same undo step, and the server, the chunks and the renderer see ordinary moves.
//
// A brick says which frame it is in (docs/specs/layouts-without-limits.md, step 2), wherever it
// lies: containers.ts sets it at a gesture's end. An absolute child is left where it is, its place
// kept from its frame's corner. Each frame is placed once its own frames are, the deepest first,
// then the frame holding it when it grew, as the server does (agents/layout.rs).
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
// A frame and its children may be sized per axis (docs/specs/frame-sizing.md): a box or a text that
// hugs is measured here, then placed by the contracts; a frame that hugs fits itself in its own
// pass. A frame stops at the largest side a brick may have, its children going on past its edge.
//
// What a layout says past its packed number (paddings by side, wrapping, where the children are
// packed, a grid's columns) and what a child asks of it (its alignment, its bounds, the cells it
// takes) is read from `layoutMore` (docs/specs/layouts-without-limits.md, step 4). A frame's children
// are read in order once a batch, from where the last placement had left them: in lines, a child made
// taller would else be read in the next one.
//
// A child no layout places follows its frame's sides by its pins (pins.ts, docs/specs/
// inspector-looks.md, item 18) whenever the frame's size changes, by hand or by a layout, at any
// depth. A frame stretched so lays its own children out again.
//
// Pure but for what `LayoutWorld` reads, so it is unit tested without a page.
import {
  borderHalves,
  MAX_BRICK_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
  textSizeCode,
  MIN_SIDE,
  SHAPE_GRID,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { arrangeGraph, graphRoute, type GraphLink } from '@applied/contracts/graph';
import { minSideOf } from '@applied/contracts/look';
import {
  CHILDREN_FILL,
  columnsOf,
  flowOf,
  gapOf,
  hiddenPlaces,
  hiddenSlots,
  isGraphMode,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_NONE,
  LAYOUT_ROW,
  type Layout,
  type LayoutBox,
  type LayoutChild,
  paddingsOf,
  placeChildren,
  readingOrder,
  type Sizes,
  sizesOf,
  slotAt,
  unpackLayout,
} from '@applied/contracts/layout';
import { bounded, parseMore } from '@applied/contracts/layout-more';
import { parseStyle } from '@applied/contracts/style-more';
import { arrowKeyOf, type PageArrow } from './arrows.js';
import type { ArrowEdit, EditChange } from './board-editor.js';
import { keyOf } from './live-layer.js';
import { pinnedBox, type PinOrigin, type PinOrigins } from './pins.js';
import type { Rect } from './rect.js';
import { fitBox, type Measure, textHeight } from './text-layout.js';

/**
 * LayoutWorld
 *
 * Usage:  what the layouts read of the page: a brick's state now (before the batch), the bricks a
 *         frame holds, and the frames around a place.
 */
export interface LayoutWorld {
  fieldsOf: (key: string) => BrickFields | undefined;
  /** The bricks that say they are in a frame, by its key. */
  childrenOf: (frame: string) => readonly string[];
  /** The key the page knows a frame by, from a brick's parent; undefined for none. */
  frameKeyOf: (parent: BrickFields['parent']) => string | undefined;
  /** How a change names a frame: its id once saved, its reference until then. */
  nameOf: (frame: string) => number | string;
  /** The frames, with a layout or not, meeting a rectangle. */
  framesMeeting: (rect: Rect) => readonly { key: string }[];
  /** Whether the page holds any frame with a layout, asked of every batch: in constant time. */
  anyLayoutFrame: () => boolean;
  /** Whether the page holds any brick with pins, asked of every batch: in constant time. */
  anyPinned?: () => boolean;
  /** The arrows anchored to a brick now, by key (docs/specs/auto-layout.md: a graph's links). */
  arrowsOf?: (brick: string) => readonly string[];
  /** An arrow's fields now, undefined for none. */
  arrowOf?: (key: string) => PageArrow | undefined;
  /**
   * The keys a brick is known by: a brick created on the page keeps its reference in the live
   * layer while the arrows and the chunks may name it by its id. None given: its key alone.
   */
  keysOf?: (brick: string) => readonly string[];
  /** The font's widths, once loaded (docs/specs/frame-sizing.md: a child that hugs its text). */
  measure?: () => Measure | undefined;
}

/**
 * LayoutParent
 *
 * Usage:  the layout frame a brick is a child of: its key, its layout's mode, whether its children
 *         fill it across (its Children setting), and its fields.
 */
export interface LayoutParent {
  frame: string;
  mode: number;
  fill: boolean;
  fields: BrickFields;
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

// How many frames one batch may lay out, nested frames placed again included: far more than a batch
// needs, a bound against two frames that would never agree
const MAX_PLACEMENTS = 2_000;

// How far a value may differ and still be the same, in board units: under the chunks' 1/32 step
const SAME = 1 / 64;

// What a brick's box is made of
const BOX_FIELDS = ['x', 'y', 'width', 'height'] as const;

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
  /**
   * The bricks the last drag took out of a layout and dropped in none: they are in it no more,
   * unless they still lie wholly within it (containers.ts).
   */
  released: ReadonlySet<string> = new Set();
  // The batch the last expand gave
  private last: EditChange[] | undefined;
  // Where the pinned children were before the gesture under way, while one is (pins.ts)
  private origins: PinOrigins | undefined;
  // Where the children a graph layout moved were before the batch, for their glide
  // (docs/specs/auto-layout.md, item 10): kept until takeGlides()
  private glides = new Map<string, { x: number; y: number }>();

  /**
   * begin / end
   *
   * Purpose: a gesture's batches between them place the pinned children from where they were at its
   *          start, so a frame made small then large again gives them back as they were
   */
  begin(): void {
    this.origins ??= new Map();
  }

  end(): void {
    this.origins = undefined;
  }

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
   * parentOf
   *
   * Args:    key: a brick's; world: the page as it is
   * Returns: the layout frame that places it, that layout's mode and whether its children fill it
   *          across; none for a free brick, and for one its layout leaves where it is (absolute, a
   *          pencil stroke, a locked one)
   */
  parentOf(key: string, world: LayoutWorld): LayoutParent | undefined {
    const fields = world.fieldsOf(key);

    if (!fields || !flows(fields)) {
      return undefined;
    }

    const frame = world.frameKeyOf(fields.parent);
    const own = frame === undefined ? undefined : world.fieldsOf(frame);

    if (frame === undefined || !own || modeOf(own) === LAYOUT_NONE) {
      return undefined;
    }

    const layout = unpackLayout(own.layout ?? 0);

    return {
      frame,
      mode: layout.mode,
      fill: layout.children === CHILDREN_FILL,
      fields: own,
    };
  }

  /**
   * expand
   *
   * Args:    changes: a batch of the page's; world: the page as it is before it
   * Returns: the batch, followed by the moves of the layout frames' children it calls for and the
   *          frames' new sizes; the batch itself when it touches no layout frame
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
    if (
      this.opened === undefined &&
      !world.anyLayoutFrame() &&
      world.anyPinned?.() !== true &&
      !changes.some(setsLayout)
    ) {
      this.target = undefined;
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
      childrenOf: (frame) => world.childrenOf(frame),
      frameKeyOf: (parent) => world.frameKeyOf(parent),
      nameOf: (frame) => world.nameOf(frame),
      framesMeeting: (rect) => world.framesMeeting(rect),
      anyLayoutFrame: () => world.anyLayoutFrame(),
      ...(world.arrowsOf ? { arrowsOf: world.arrowsOf } : {}),
      ...(world.arrowOf ? { arrowOf: world.arrowOf } : {}),
      ...(world.keysOf ? { keysOf: world.keysOf } : {}),
      ...(world.measure ? { measure: world.measure } : {}),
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

    const batch = new Batch(
      world,
      this.floating?.keys,
      this.origins ?? new Map<string, PinOrigin>(),
    );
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
        batch.set(key, null);
      } else if (change.op === 'create') {
        batch.set(key, change.brick);
        batch.placedByHand(key);
      } else {
        const now = batch.stateOf(key);
        batch.set(key, now ? { ...now, ...change.fields } : null);

        if (BOX_FIELDS.some((field) => change.fields[field] !== undefined)) {
          batch.placedByHand(key);
        }
      }

      touched.push(key);
    }

    batch.join(touched);
    const affected = new Set<string>();

    for (const key of touched) {
      for (const fields of [world.fieldsOf(key), batch.stateOf(key)]) {
        const frame = fields && flows(fields) ? world.frameKeyOf(fields.parent) : undefined;

        if (frame !== undefined && batch.lays(frame)) {
          affected.add(frame);
        }
      }

      if (batch.lays(key)) {
        affected.add(key);
        batch.keepAbsolutes(key);
      }

      batch.pinFrom(key);
    }

    // An arrow changed between children of a graph frame lays that frame out (item 9)
    for (const key of linked) {
      const frame = batch.parentOf(key);

      if (
        frame !== undefined &&
        batch.lays(frame) &&
        isGraphMode(modeOf(batch.stateOf(frame) ?? NO_FRAME))
      ) {
        affected.add(frame);
      }
    }

    this.target = undefined;
    const floating = this.floating;
    const under = floating ? this.frameUnder(batch, floating) : undefined;

    for (const frame of [under, this.opened]) {
      if (frame !== undefined && batch.lays(frame)) {
        affected.add(frame);
      }
    }

    this.opened = under;
    batch.takeStretched(affected);
    const depths = new Map<string, number>();

    for (let placed = 0; placed < MAX_PLACEMENTS && affected.size > 0; placed += 1) {
      // The deepest first: its size is what the frames holding it place
      let next: string | undefined;
      let deepest = -1;

      for (const key of affected) {
        let depth = depths.get(key);

        if (depth === undefined) {
          depth = batch.depthOf(key);
          depths.set(key, depth);
        }

        if (depth > deepest) {
          deepest = depth;
          next = key;
        }
      }

      if (next === undefined) {
        break;
      }

      affected.delete(next);
      const { fitted, resized } = this.place(next, batch, floating, next === under, links);
      const holder = fitted ? batch.parentOf(next) : undefined;
      const own = batch.stateOf(next);

      // It grew: the frame holding it places it again, unless it leaves it where it is
      if (holder !== undefined && batch.lays(holder) && own && flows(own)) {
        affected.add(holder);
      }

      // A layout frame in it given another size places its own children in it
      for (const key of resized) {
        affected.add(key);
      }

      batch.takeStretched(affected);
    }

    const { before } = batch;
    const extra: EditChange[] = [];

    for (const [key, was] of before) {
      const now = batch.stateOf(key);

      if (!now) {
        continue;
      }

      const fields: Partial<BrickFields> = {};

      for (const field of BOX_FIELDS) {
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
   *          slot's, each kept at its place within the group) and in that frame, none when no
   *          slot is open
   * Purpose: the drop of a drag inside or onto a layout (the spec's item 6); the drag stops
   *          floating, so the batch these moves make lays them out as children
   */
  land(world: LayoutWorld): EditChange[] {
    const floating = this.floating;
    const target = this.target;
    this.floating = undefined;
    this.target = undefined;

    if (!floating) {
      return [];
    }

    const roots = rootsOf(floating.keys, world);

    if (!target) {
      this.released = new Set(
        roots.filter((key) => {
          // Out of a layout: one dragged in a frame without any stays in it while it touches it
          const fields = world.fieldsOf(key);
          const frame = world.frameKeyOf(fields?.parent);
          const own = frame === undefined ? undefined : world.fieldsOf(frame);
          return fields !== undefined && (own?.layout ?? 0) !== 0 && flows(fields);
        }),
      );
      return [];
    }

    const box = unionOf([...floating.keys].map((key) => world.fieldsOf(key)));
    const dropped = new Set(roots);

    if (!box) {
      return [];
    }

    const changes: EditChange[] = [];

    for (const key of floating.keys) {
      const fields = world.fieldsOf(key);

      if (fields) {
        const joins = dropped.has(key) && world.frameKeyOf(fields.parent) !== target.frame;
        const absolute = dropped.has(key) && fields.absolute === true;
        changes.push({
          op: 'update',
          id: key.startsWith('#') ? Number(key.slice(1)) : key,
          fields: {
            x: target.box.x + fields.x - box.x,
            y: target.box.y + fields.y - box.y,
            ...(joins ? { parent: world.nameOf(target.frame) } : {}),
            ...(absolute ? { absolute: false } : {}),
          },
        });
      }
    }

    return changes;
  }

  // The layout frame a drag would drop its bricks in: the innermost under the pointer. None over a
  // frame without a layout inside it that would hold them, nor for absolute children over their own
  // frame, which move in it freely
  private frameUnder(batch: Batch, floating: Floating): string | undefined {
    const { x, y } = floating;
    let best: { key: string; area: number } | undefined;
    const others: BrickFields[] = [];

    for (const { key } of batch.world.framesMeeting({ minX: x, minY: y, maxX: x, maxY: y })) {
      const frame = floating.keys.has(key) ? undefined : batch.stateOf(key);

      if (frame?.shape !== SHAPE_FRAME || (frame.inside ?? 0) !== 0) {
        continue;
      }

      const area = frame.width * frame.height;
      const mode = modeOf(frame);

      // A graph has no slot: a child dropped in it is placed back (docs/specs/auto-layout.md,
      // item 12)
      if (mode === LAYOUT_NONE || isGraphMode(mode)) {
        others.push(frame);
      } else if (!best || area < best.area) {
        best = { key, area };
      }
    }

    if (!best) {
      return undefined;
    }

    const { key: target, area } = best;
    const box = unionOf([...floating.keys].map((key) => batch.world.fieldsOf(key)));

    if (box && others.some((frame) => frame.width * frame.height < area && covers(frame, box))) {
      return undefined;
    }

    // An absolute child stays in its frame as long as it lies in it, over what that holds
    const free = rootsOf(floating.keys, batch.world).every((key) => {
      const fields = batch.world.fieldsOf(key);
      const frame = fields?.absolute === true ? batch.world.frameKeyOf(fields.parent) : undefined;
      const own = frame === undefined ? undefined : batch.stateOf(frame);
      return frame !== undefined && (frame === target || (own && box && covers(own, box)) === true);
    });

    return free ? undefined : target;
  }

  // A layout frame's children placed, and the frame fitted: their new states written in the batch;
  // the drag's slot opened when the pointer is over it. Whether the frame's own box changed, and
  // the layout frames in it given another size
  private place(
    key: string,
    batch: Batch,
    floating: Floating | undefined,
    open: boolean,
    links: Links,
  ): Placing {
    const frame = batch.stateOf(key);

    if (!frame || modeOf(frame) === LAYOUT_NONE) {
      return { fitted: false, resized: [] };
    }

    const layout = unpackLayout(frame.layout ?? 0);
    const more = parseMore(frame.layoutMore);
    const sizes = sizesOf(frame.sizing, frame.handSized);

    if (isGraphMode(layout.mode)) {
      return this.arrange(key, frame, layout, batch, links);
    }

    const ordered = orderedChildren(key, batch);
    const boxes = ordered.map((child) => child.box);
    const room = roomyFrame(frame, layout, sizes);

    // The drag's slot: found among the children laid out without it, so it never flickers
    let slot = -1;
    let gap: LayoutChild | undefined;

    if (open && floating) {
      const size = unionOf([...floating.keys].map((one) => batch.world.fieldsOf(one)));

      if (size) {
        const closed = placeChildren(room, layout, boxes, sizes, more).children;
        slot = slotAt(layout.mode, closed, floating.x, floating.y, more.wrap === true);
        gap = { x: 0, y: 0, width: size.width, height: size.height, border: 0 };
        boxes.splice(slot, 0, gap);
      }
    }

    let placed = placeChildren(room, layout, boxes, sizes, more);

    // A text that hugs its height is as tall as its lines wrapped in the width it was just given:
    // placed again with it
    if (fitHeights(ordered, placed.children, gap ? slot : -1, batch)) {
      const fitted = ordered.map((child) => child.box);

      if (gap) {
        fitted.splice(slot, 0, gap);
      }

      placed = placeChildren(room, layout, fitted, sizes, more);
    }

    if (gap && slot >= 0) {
      const [box] = placed.children.splice(slot, 1);

      if (box) {
        this.target = { frame: key, slot, box, mode: layout.mode };
      }
    }

    const resized: string[] = [];
    batch.keepHidden(key, layout.mode, placed.children, placed.frame);

    ordered.forEach((child, i) => {
      const box = placed.children[i] ?? child.box;
      const kept = child.box.sizes ? box : keepAcross(box, child.fields, layout);

      if (batch.write(child.key, child.fields, kept) && batch.lays(child.key)) {
        resized.push(child.key);
      }
    });

    return { fitted: batch.fit(key, frame, placed.frame), resized };
  }

  // A graph frame's children placed from the links between them (docs/specs/auto-layout.md), the
  // frame fitted both ways, the links' sides and routes set
  private arrange(
    key: string,
    frame: BrickFields,
    layout: Layout,
    batch: Batch,
    links: Links,
  ): Placing {
    const { world } = batch;
    const keys = batch.placedIn(key).filter((child) => batch.stateOf(child)?.hidden !== true);
    // A child that hugs its text takes its size first; the graph then places every box as it is
    const children = keys.flatMap((child) => {
      const own = batch.stateOf(child);

      if (!own) {
        return [];
      }

      const { width, height } = huggedBox(own, childSizes(own), world.measure?.());
      return [{ key: child, fields: own, box: { x: own.x, y: own.y, width, height } }];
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
      ordered.map(({ box }) => box),
      graphLinks.map(({ link }) => link),
      parseMore(frame.layoutMore),
    );

    ordered.forEach((child, i) => {
      const box = placed.children[i] ?? child.box;
      const was = world.fieldsOf(child.key);

      // A brick that was on the page glides from where it was; a new one shows at its place
      if (was && (Math.abs(was.x - box.x) >= SAME || Math.abs(was.y - box.y) >= SAME)) {
        this.glides.set(child.key, { x: was.x, y: was.y });
      }

      batch.write(child.key, child.fields, box);
    });
    batch.keepHidden(key, layout.mode, placed.children, placed.frame);
    const fitted = batch.fit(key, frame, placed.frame);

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

    return { fitted, resized: [] };
  }
}

// What placing a frame did: whether its own box changed, and the layout frames in it given another
// size
interface Placing {
  fitted: boolean;
  resized: string[];
}

// A frame with no layout, for one that is gone
const NO_FRAME = { shape: SHAPE_FRAME, layout: 0 };

// The page as a batch leaves it while its layouts are placed: the bricks it changes, over those the
// page holds, and who is in which frame after it
class Batch {
  /** The bricks the layouts changed, as they were before them, the batch applied. */
  readonly before = new Map<string, BrickFields>();
  // A brick's fields after the batch, null once deleted
  private readonly states = new Map<string, BrickFields | null>();
  // Each frame's children in order, read once (orderOf)
  private readonly orders = new Map<string, string[]>();
  // The bricks the batch puts in each frame, which the page does not say are in it
  private readonly joined = new Map<string, string[]>();
  // The bricks whose place or size the batch gives: their pins leave them there
  private readonly byHand = new Set<string>();
  // The layout frames their pins gave another size: their children to place again
  private readonly stretched = new Set<string>();

  constructor(
    readonly world: LayoutWorld,
    private readonly floating: ReadonlySet<string> | undefined,
    private readonly origins: PinOrigins,
  ) {}

  // A brick whose box the batch gives: placed there, and followed from there by its pins next
  placedByHand(key: string): void {
    this.byHand.add(key);
    this.origins.delete(key);
  }

  // The layout frames stretched by their pins since the last call, added to those to place
  takeStretched(affected: Set<string>): void {
    for (const key of this.stretched) {
      affected.add(key);
    }

    this.stretched.clear();
  }

  // The pinned children of a frame the batch itself gives another size. Those of a frame with a
  // layout were moved with its corner already (keepAbsolutes); the others were not
  pinFrom(frame: string): void {
    const was = this.world.fieldsOf(frame);
    const now = this.stateOf(frame);

    if (was?.shape === SHAPE_FRAME && now) {
      this.pin(frame, was, modeOf(now) === LAYOUT_NONE ? was : now);
    }
  }

  // The pinned children of a frame given another size placed by what they follow of it, and theirs
  // in turn: `was` is its size before, `corner` the one they now lie from
  private pin(
    frame: string,
    was: { width: number; height: number },
    corner: { x: number; y: number },
  ): void {
    const room = this.stateOf(frame);

    if (!room || !sized(was, room)) {
      return;
    }

    const laid = modeOf(room) !== LAYOUT_NONE;

    for (const key of this.childrenOf(frame)) {
      const fields = this.stateOf(key);
      const more = parseMore(fields?.layoutMore);

      if (
        !fields ||
        !more.pins ||
        fields.locked ||
        (laid && fields.absolute !== true) ||
        this.byHand.has(key) ||
        this.floating?.has(key) === true
      ) {
        continue;
      }

      let origin = this.origins.get(key);

      if (origin?.frame !== frame) {
        const { x, y, width, height } = fields;
        origin = {
          frame,
          room: { width: was.width, height: was.height },
          box: { x: x - corner.x, y: y - corner.y, width, height },
        };
        this.origins.set(key, origin);
      }

      const sizes = shownSizes(fields, undefined);
      const measure = this.world.measure?.();
      const box = pinnedBox(fields, more, origin, room, sizes, (width) =>
        sizes.height === SIZING_HUG && measure && HUGS_TEXT.has(fields.shape)
          ? bounded(
              huggedBox(fields, { width: SIZING_FIXED, height: SIZING_HUG }, measure, width).height,
              more,
              'height',
            )
          : undefined,
      );

      if (this.write(key, fields, box) && this.lays(key)) {
        this.stretched.add(key);
      }
    }
  }

  set(key: string, fields: BrickFields | null): void {
    this.states.set(key, fields);
  }

  changes(key: string): boolean {
    return this.states.has(key);
  }

  // A brick's state for the batch: as the batch leaves it, else as the page has it
  stateOf(key: string): BrickFields | undefined {
    return this.states.has(key) ? (this.states.get(key) ?? undefined) : this.world.fieldsOf(key);
  }

  // The bricks of the batch that are in another frame than before it, listed by their new one
  join(touched: readonly string[]): void {
    for (const key of new Set(touched)) {
      const frame = this.world.frameKeyOf(this.states.get(key)?.parent);

      if (
        frame !== undefined &&
        this.world.frameKeyOf(this.world.fieldsOf(key)?.parent) !== frame
      ) {
        const keys = this.joined.get(frame);

        if (keys) {
          keys.push(key);
        } else {
          this.joined.set(frame, [key]);
        }
      }
    }
  }

  // The frame a brick is in after the batch: none when it is gone, or no frame any more
  parentOf(key: string): string | undefined {
    const frame = this.world.frameKeyOf(this.stateOf(key)?.parent);
    return frame !== undefined && this.stateOf(frame)?.shape === SHAPE_FRAME ? frame : undefined;
  }

  // How many frames hold a brick
  depthOf(key: string): number {
    let depth = 0;
    let at = this.parentOf(key);

    while (at !== undefined && depth < MAX_PLACEMENTS) {
      depth += 1;
      at = this.parentOf(at);
    }

    return depth;
  }

  // Whether a key is a frame's whose layout places its children: not one a drag carries
  lays(key: string): boolean {
    const fields = this.stateOf(key);
    return fields !== undefined && modeOf(fields) !== LAYOUT_NONE && !this.floating?.has(key);
  }

  // The bricks in a frame after the batch
  childrenOf(frame: string): string[] {
    const kept = this.world.childrenOf(frame).filter((key) => {
      if (!this.states.has(key)) {
        return true;
      }

      const now = this.states.get(key);
      return now ? this.world.frameKeyOf(now.parent) === frame : false;
    });

    return [...kept, ...(this.joined.get(frame) ?? [])];
  }

  // The children a frame's layout places: not a stroke (a line drawn over a table is not one of its
  // rows), nor a locked brick, nor one left where it is (absolute), nor one carried by a drag
  placedIn(frame: string): string[] {
    return this.childrenOf(frame).filter((key) => {
      const fields = this.floating?.has(key) ? undefined : this.stateOf(key);
      return fields !== undefined && flows(fields);
    });
  }

  // The hidden children of a frame kept beside the child that follows them, as the server does
  // (agents/layout.rs, keep_hidden), so that each takes its slot back when it is shown
  // (docs/specs/layers-and-modes.md, item 27): `shown` is where the layout puts the others. Asked
  // before those are written, as the order is read from where they were
  keepHidden(frame: string, mode: number, shown: readonly LayoutBox[], box: LayoutBox): void {
    const hidden: { key: string; fields: BrickFields }[] = [];
    const slots: number[] = [];
    let before = 0;

    if (!this.placedIn(frame).some((key) => this.stateOf(key)?.hidden === true)) {
      return;
    }

    for (const key of this.orderOf(frame)) {
      const fields = this.stateOf(key);

      if (fields?.hidden === true) {
        hidden.push({ key, fields });
        slots.push(before);
      } else if (fields) {
        before += 1;
      }
    }

    const places = hiddenPlaces(mode, slots, shown, box);

    hidden.forEach(({ key, fields }, i) => {
      const { width, height } = fields;
      this.write(key, fields, { ...(places[i] ?? fields), width, height });
    });
  }

  // A brick as the batch leaves it, before any layout placed it
  private given(key: string): BrickFields | undefined {
    return this.before.get(key) ?? this.stateOf(key);
  }

  // A frame's children in their reading order, read once a batch from where they were before any
  // layout placed them, as the server does (agents/layout.rs, order_of). Those that were in it are
  // read as its layout had left them, by the layout and the sizes of then, so that one made taller
  // does not join the next line, nor a layout changed shuffle them; unless the batch moved one, which
  // is then read where it was put. The hidden ones are among them, each in its slot
  orderOf(frame: string): string[] {
    let order = this.orders.get(frame);

    if (!order) {
      order = this.readOrder(frame);
      this.orders.set(frame, order);
    }

    return order;
  }

  private readOrder(frame: string): string[] {
    const now = this.given(frame);

    if (!now) {
      return [];
    }

    const was = this.world.fieldsOf(frame);
    const dx = was ? now.x - was.x : 0;
    const dy = was ? now.y - was.y : 0;
    let moved = false;
    const children: { key: string; fields: BrickFields; old: BrickFields | undefined }[] = [];

    for (const key of this.placedIn(frame)) {
      const fields = this.given(key);

      if (!fields) {
        continue;
      }

      const before = was && this.world.fieldsOf(key);
      const old =
        before && flows(before) && this.world.frameKeyOf(before.parent) === frame
          ? before
          : undefined;
      moved ||=
        old !== undefined &&
        (Math.abs(fields.x - old.x - dx) >= SAME || Math.abs(fields.y - old.y - dy) >= SAME) &&
        Math.abs(fields.width - old.width) < SAME &&
        Math.abs(fields.height - old.height) < SAME;
      children.push({ key, fields, old });
    }

    const earlier =
      was &&
      !moved &&
      modeOf(was) !== LAYOUT_NONE &&
      !isGraphMode(modeOf(was)) &&
      !isGraphMode(modeOf(now))
        ? was
        : undefined;
    const at = children.map(({ key, fields, old }) => {
      const { x, y, width, height } = earlier && old ? old : fields;
      const by = earlier && old ? { x: x + dx, y: y + dy } : { x, y };
      return { ...by, width, height, id: idOf(key) };
    });
    // One that was hidden is read by the child it was kept beside (keepHidden)
    const hides = children.map(({ fields, old }) => (old ?? fields).hidden === true);
    const seen = children.flatMap((_, i) => (hides[i] ? [] : [i]));
    const kept = children.flatMap((_, i) => (hides[i] ? [i] : []));
    const read = seen.flatMap((i) =>
      children.slice(i, i + 1).map(({ fields, old }) => (earlier && old ? old : fields)),
    );
    const layout = unpackLayout((earlier ?? now).layout ?? 0);
    const flow = flowOf(
      layout,
      parseMore((earlier ?? now).layoutMore),
      read.map((fields) => ({ border: borderOf(fields), more: parseMore(fields.layoutMore) })),
    );

    const boxes = seen.flatMap((i) => at.slice(i, i + 1));
    const order = readingOrder(layout.mode, boxes, flow);
    const keyAt = (i: number | undefined): string[] =>
      i === undefined ? [] : children.slice(i, i + 1).map(({ key }) => key);

    if (kept.length === 0) {
      return order.flatMap((i) => keyAt(seen[i]));
    }

    // In lines, a place is found as in a grid's
    const slots = hiddenSlots(
      flow.wraps && layout.mode === LAYOUT_ROW ? LAYOUT_GRID : layout.mode,
      order.flatMap((i) => boxes.slice(i, i + 1)),
      kept.flatMap((i) => at.slice(i, i + 1)),
    );
    const found: string[] = [];

    for (let i = 0; i <= order.length; i += 1) {
      for (const { index, slot } of slots) {
        if (slot === i) {
          found.push(...keyAt(kept[index]));
        }
      }

      found.push(...keyAt(i < order.length ? seen[order[i] ?? 0] : undefined));
    }

    return found;
  }

  // What a frame holds, at any depth, moved with it, but the locked bricks, which stay, as does
  // what a locked frame holds (docs/specs/lock.md)
  private carry(frame: string, dx: number, dy: number): void {
    const left = this.childrenOf(frame);
    const seen = new Set<string>([frame]);

    for (let key = left.pop(); key !== undefined; key = left.pop()) {
      const now = seen.has(key) ? undefined : this.stateOf(key);
      seen.add(key);

      if (!now || now.locked) {
        continue;
      }

      this.remember(key, now);
      this.states.set(key, { ...now, x: now.x + dx, y: now.y + dy });

      if (now.shape === SHAPE_FRAME) {
        left.push(...this.childrenOf(key));
      }
    }
  }

  // A layout frame the batch moves by its corner (a resize from its left): its absolute children
  // keep their place from it
  keepAbsolutes(frame: string): void {
    const was = this.world.fieldsOf(frame);
    const now = this.stateOf(frame);
    const dx = (now?.x ?? 0) - (was?.x ?? 0);
    const dy = (now?.y ?? 0) - (was?.y ?? 0);

    if (!was || !now || (Math.abs(dx) < SAME && Math.abs(dy) < SAME)) {
      return;
    }

    for (const key of this.childrenOf(frame)) {
      const child = this.states.has(key) ? undefined : this.stateOf(key);

      if (child?.absolute === true && !child.locked) {
        this.write(key, child, { ...child, x: child.x + dx, y: child.y + dy });
      }
    }
  }

  private remember(key: string, fields: BrickFields): void {
    if (!this.before.has(key)) {
      this.before.set(key, fields);
    }
  }

  // A brick given a new box, if it differs: a frame moved carries its contents along. Whether its
  // size changed
  write(key: string, fields: BrickFields, box: LayoutBox): boolean {
    const dx = box.x - fields.x;
    const dy = box.y - fields.y;

    if (fields.shape === SHAPE_FRAME && (Math.abs(dx) >= SAME || Math.abs(dy) >= SAME)) {
      this.carry(key, dx, dy);
    }

    if (!this.put(key, fields, box) || !sized(fields, box)) {
      return false;
    }

    if (fields.shape === SHAPE_FRAME) {
      this.pin(key, fields, box);
    }

    return true;
  }

  // A frame fitted to its children, which are placed already; it stops at the largest side a brick
  // may have, they go on past its edge. Whether its box changed
  fit(key: string, fields: BrickFields, box: LayoutBox): boolean {
    const fitted = this.put(key, fields, {
      ...box,
      width: Math.min(box.width, MAX_BRICK_SIDE),
      height: Math.min(box.height, MAX_BRICK_SIDE),
    });

    if (fitted) {
      this.pin(key, fields, fields);
    }

    return fitted;
  }

  private put(key: string, fields: BrickFields, box: LayoutBox): boolean {
    if (
      Math.abs(box.x - fields.x) < SAME &&
      Math.abs(box.y - fields.y) < SAME &&
      Math.abs(box.width - fields.width) < SAME &&
      Math.abs(box.height - fields.height) < SAME
    ) {
      return false;
    }

    this.remember(key, fields);
    this.states.set(key, {
      ...fields,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    });

    return true;
  }
}

// Whether a brick is of another size than it was
function sized(
  was: { width: number; height: number },
  now: { width: number; height: number },
): boolean {
  return Math.abs(now.width - was.width) >= SAME || Math.abs(now.height - was.height) >= SAME;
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

// Whether a layout places a brick it holds: not a stroke, nor a locked one, nor one left where it is
function flows(fields: BrickFields): boolean {
  return fields.shape !== SHAPE_STROKE && !fields.locked && fields.absolute !== true;
}

// The bricks of a drag that no other of them holds: those that change frame with it
function rootsOf(keys: ReadonlySet<string>, world: LayoutWorld): string[] {
  return [...keys].filter((key) => {
    const frame = world.frameKeyOf(world.fieldsOf(key)?.parent);
    return frame === undefined || !keys.has(frame);
  });
}

// Whether a frame's box holds another wholly
function covers(frame: LayoutBox, box: LayoutBox): boolean {
  return (
    box.x >= frame.x - SAME &&
    box.y >= frame.y - SAME &&
    box.x + box.width <= frame.x + frame.width + SAME &&
    box.y + box.height <= frame.y + frame.height + SAME
  );
}

// The id a key names, for the reading order's ties: a brick not saved yet comes after the others
function idOf(key: string): number {
  return key.startsWith('#') ? Number(key.slice(1)) : Number.MAX_SAFE_INTEGER;
}

// A child of a layout as it is placed
interface Child {
  key: string;
  fields: BrickFields;
  box: LayoutChild;
}

// The shapes that hug a text (docs/specs/frame-sizing.md, item 3)
const HUGS_TEXT: ReadonlySet<number> = new Set([
  SHAPE_RECTANGLE,
  SHAPE_ELLIPSE,
  SHAPE_DIAMOND,
  SHAPE_NOTE,
  SHAPE_TEXT,
]);

// A brick's own layout's mode, LAYOUT_NONE for anything but a frame with one
function modeOf(fields: Pick<BrickFields, 'shape' | 'layout' | 'inside'>): number {
  return fields.shape === SHAPE_FRAME && (fields.inside ?? 0) === 0
    ? unpackLayout(fields.layout ?? 0).mode
    : LAYOUT_NONE;
}

// What is always as tall as what it holds: a free text its lines, a small table its rows
const isLinesHigh = (shape: number): boolean => shape === SHAPE_TEXT || shape === SHAPE_GRID;

/**
 * canHug
 *
 * Args:    fields: a brick's; axis: 'width' or 'height'
 * Returns: whether it has a content to hug along that axis: its text for a box, a note or a free
 *          text, its children for a frame with a layout (not a Grid's width, which its columns
 *          are cut from)
 */
function canHug(fields: BrickFields, axis: 'width' | 'height'): boolean {
  const mode = modeOf(fields);
  return (
    HUGS_TEXT.has(fields.shape) ||
    (fields.shape === SHAPE_GRID && axis === 'height') ||
    (mode !== LAYOUT_NONE && !(mode === LAYOUT_GRID && axis === 'width'))
  );
}

// A child's sizes as set, what it cannot do read as Fixed: an icon is square and a graph fits
// itself, so neither is ever stretched; a picture, a page card or a frame without a layout has
// nothing to hug. A free text's height is always its lines'. Undefined: never set
function childSizes(fields: BrickFields): Sizes | undefined {
  const sizes = sizesOf(fields.sizing, fields.handSized);

  if (fields.shape === SHAPE_ICON || (sizes && isGraphMode(modeOf(fields)))) {
    return { width: SIZING_FIXED, height: SIZING_FIXED };
  }

  if (!sizes) {
    return undefined;
  }

  const held = (axis: 'width' | 'height'): number =>
    sizes[axis] === SIZING_HUG && !canHug(fields, axis) ? SIZING_FIXED : sizes[axis];

  return {
    width: held('width'),
    height: isLinesHigh(fields.shape) ? SIZING_HUG : held('height'),
  };
}

/**
 * shownSizes
 *
 * Args:    fields: a brick's; parent: the layout frame it is a child of, if any
 * Returns: how it is sized along each axis, what was never set read from the layouts' defaults
 *          (docs/specs/frame-sizing.md, items 2 and 3): a frame hugs along its direction and a
 *          graph both ways; a child fills across a frame whose Children are Stretch; a free text
 *          hugs unless its width was set by hand; the rest is Fixed. A Fill with nothing to fill
 *          (no layout around it, or a graph) is Fixed too. A layout that wraps keeps its length and
 *          hugs its lines
 * Purpose: what the inspector's W and H show, and which handles a layout leaves to the hand
 */
export function shownSizes(fields: BrickFields, parent: LayoutParent | undefined): Sizes {
  const mode = modeOf(fields);

  if (isGraphMode(mode)) {
    return { width: SIZING_HUG, height: SIZING_HUG };
  }

  const set = childSizes(fields);

  if (set) {
    const fills = parent !== undefined && !isGraphMode(parent.mode);
    const held = (sizing: number): number =>
      sizing === SIZING_FILL && !fills ? SIZING_FIXED : sizing;
    return { width: held(set.width), height: held(set.height) };
  }

  const stretched =
    parent?.fill === true && !isGraphMode(parent.mode)
      ? parent.mode === LAYOUT_ROW
        ? 'height'
        : 'width'
      : undefined;
  const wraps =
    (mode === LAYOUT_COLUMN || mode === LAYOUT_ROW) && parseMore(fields.layoutMore).wrap === true;
  const of = (axis: 'width' | 'height'): number => {
    if (mode !== LAYOUT_NONE && ((axis === 'width') === (mode === LAYOUT_ROW)) !== wraps) {
      return SIZING_HUG;
    }

    if (isLinesHigh(fields.shape) && axis === 'height') {
      return SIZING_HUG;
    }

    if (stretched === axis) {
      return SIZING_FILL;
    }

    return fields.shape === SHAPE_TEXT && !fields.handSized ? SIZING_HUG : SIZING_FIXED;
  };

  return { width: of('width'), height: of('height') };
}

/** The axis a layout's children follow each other on: a Row's width, the others' height. */
export const alongOf = (mode: number): 'width' | 'height' =>
  mode === LAYOUT_ROW ? 'width' : 'height';

/**
 * inLayout
 *
 * Args:    fields: a brick's; parent: the layout frame it is a child of, if any
 * Returns: whether it is sized per axis: a layout's child, or a frame with a layout
 */
export function inLayout(fields: BrickFields, parent: LayoutParent | undefined): boolean {
  return parent !== undefined || modeOf(fields) !== LAYOUT_NONE;
}

/**
 * offersSize
 *
 * Args:    fields: a brick's; parent: its layout frame, if any; axis, sizing: one of its sides,
 *          SIZING_FIXED to SIZING_FILL
 * Returns: whether it may be sized so: Hug with a content to hug, Fill in a layout that is not a
 *          graph; a graph frame hugs both ways and nothing else, a free text's height is its lines',
 *          an icon is square, so always Fixed
 */
export function offersSize(
  fields: BrickFields,
  parent: LayoutParent | undefined,
  axis: 'width' | 'height',
  sizing: number,
): boolean {
  if (isGraphMode(modeOf(fields)) || (isLinesHigh(fields.shape) && axis === 'height')) {
    return sizing === SIZING_HUG;
  }

  if (sizing === SIZING_HUG) {
    return canHug(fields, axis);
  }

  return (
    sizing === SIZING_FIXED ||
    (parent !== undefined && !isGraphMode(parent.mode) && fields.shape !== SHAPE_ICON)
  );
}

// The least sides a layout gives a brick that fills: those its shape may have
function leastOf(fields: BrickFields): { width: number; height: number } {
  const least = minSideOf(fields.shape);
  return { width: least, height: least };
}

// A brick's size, along the axes it hugs its text's (docs/specs/frame-sizing.md, item 3): as wide
// as its longest line (up to the width a box typed in grows to), as tall as its lines wrapped in
// `width`. Its own size along the others, for a frame (its own pass fits it) and before the font
// is loaded
function huggedBox(
  fields: BrickFields,
  sizes: Sizes | undefined,
  measure: Measure | undefined,
  width?: number,
): { width: number; height: number } {
  const own = { width: width ?? fields.width, height: fields.height };
  const more = parseMore(fields.layoutMore);

  if (!sizes || !measure || !(HUGS_TEXT.has(fields.shape) || isLinesHigh(fields.shape))) {
    return own;
  }

  const { text, shape, look = 0, font = 0, lineHeight = 0 } = fields;
  const style = parseStyle(fields.styleMore);
  const size = textSizeCode(fields.textSize, fields.textPx);
  const rich = fields.rich === true;

  if (sizes.width === SIZING_HUG && width === undefined) {
    // Within its bounds, its text then wrapped in them
    own.width = bounded(
      Math.max(
        fitBox(text, size, 0, 0, measure, shape, rich, look, font, lineHeight, style).width,
        leastOf(fields).width,
      ),
      more,
      'width',
    );
  }

  if (sizes.height === SIZING_HUG) {
    own.height = textHeight(
      text,
      size,
      own.width,
      measure,
      shape,
      rich,
      look,
      font,
      lineHeight,
      style,
    );
  }

  return own;
}

// A child as the layout reads it: its box, its content's size along the axes it hugs, its border's
// width, its sizes and the least side a Fill gives it
function childOf(key: string, fields: BrickFields, batch: Batch): LayoutChild {
  const sizes = childSizes(fields);

  return {
    x: fields.x,
    y: fields.y,
    ...huggedBox(fields, sizes, batch.world.measure?.()),
    border: borderOf(fields),
    sizes,
    least: sizes ? leastFilled(key, fields, sizes, batch) : leastOf(fields),
    more: parseMore(fields.layoutMore),
  };
}

// A brick's border's width: its own, or its preset's (docs/specs/free-values.md)
function borderOf(fields: BrickFields): number {
  return borderHalves(fields.border, fields.borderWidth) / 2;
}

// The least sides of a child whose sizes are set: a frame that fills along its own layout is never
// shorter than what it holds, or its frame and it would each undo the other's size
function leastFilled(
  key: string,
  fields: BrickFields,
  sizes: Sizes,
  batch: Batch,
): { width: number; height: number } {
  const least = leastOf(fields);
  const mode = modeOf(fields);

  if (mode === LAYOUT_NONE) {
    return least;
  }

  const along = mode === LAYOUT_ROW ? 'width' : 'height';

  if (sizes[along] !== SIZING_FILL) {
    return least;
  }

  const layout = unpackLayout(fields.layout ?? 0);
  const children = orderedChildren(key, batch);
  const needed = placeChildren(
    { x: fields.x, y: fields.y, width: fields.width, height: fields.height, [along]: 0 },
    layout,
    children.map((child) => child.box),
    sizes,
    parseMore(fields.layoutMore),
  ).frame[along];

  return { ...least, [along]: Math.max(least[along], needed) };
}

// A layout frame's children in their reading order, as they are placed
function orderedChildren(key: string, batch: Batch): Child[] {
  return batch.orderOf(key).flatMap((child) => {
    const fields = batch.stateOf(child);
    return fields && fields.hidden !== true
      ? [{ key: child, fields, box: childOf(child, fields, batch) }]
      : [];
  });
}

// The heights of the children's texts in the widths a placement gave them: those that hug theirs,
// and a box still following its text whose text the batch changed, taller when it needs it (its
// width is its frame's). `slot` is where a drag's slot stands among the boxes, -1 for none. Whether
// any changed
function fitHeights(
  ordered: Child[],
  boxes: readonly LayoutBox[],
  slot: number,
  batch: Batch,
): boolean {
  const measure = batch.world.measure?.();
  let changed = false;

  if (!measure) {
    return false;
  }

  ordered.forEach((child, i) => {
    const { fields, box } = child;
    const width = boxes[slot >= 0 && i >= slot ? i + 1 : i]?.width ?? box.width;
    let height = box.height;

    if (box.sizes) {
      if (box.sizes.height === SIZING_HUG) {
        height = huggedBox(fields, box.sizes, measure, width).height;
      }
    } else if (
      width < fields.width &&
      !fields.handSized &&
      HUGS_TEXT.has(fields.shape) &&
      batch.changes(child.key) &&
      batch.world.fieldsOf(child.key)?.text !== fields.text
    ) {
      const hugs = { width: SIZING_FIXED, height: SIZING_HUG };
      height = Math.max(height, huggedBox(fields, hugs, measure, width).height);
    }

    if (Math.abs(height - box.height) >= SAME) {
      child.box = { ...box, height };
      changed = true;
    }
  });

  return changed;
}

// The frame a layout places in: never so narrow that its padding puts its children outside it,
// which free paddings can; a frame of before is left as it is
function roomyFrame(frame: BrickFields, layout: Layout, sizes: Sizes | undefined): LayoutBox {
  const { x, y, width, height } = frame;
  const more = parseMore(frame.layoutMore);

  if (layout.free !== true && !sizes && (frame.layoutMore ?? '') === '') {
    return { x, y, width, height };
  }

  const pads = paddingsOf(layout, more);
  const cells = layout.mode === LAYOUT_GRID ? columnsOf(layout, more) : 1;
  const padding = layout.mode === LAYOUT_ROW ? pads.top + pads.bottom : pads.left + pads.right;
  const least = padding + (cells - 1) * gapOf(layout, more) + cells * MIN_SIDE;

  return layout.mode === LAYOUT_ROW
    ? { x, y, width, height: Math.max(height, least) }
    : { x, y, width: Math.max(width, least), height };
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
