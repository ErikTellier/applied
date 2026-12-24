// The frame each brick is in, worked out at a gesture's end (docs/specs/layouts-without-limits.md,
// step 2, item 7): a brick says which frame it is in, and nothing but a gesture changes it. A brick
// made, moved or dropped goes in the innermost frame holding it wholly; else it stays in its own
// while it touches it; else it is in none. A frame drawn, or made larger by hand, takes the bricks
// it now covers. A child is always over its frame: a frame drawn around bricks goes just under the
// lowest of them, and a brick put in a frame that lies over it is raised to the top with what it
// holds. The server does the same with what an agent changes (agents/tree.rs). Pure, so it is unit
// tested without a page: the history asks for it as a step closes, and applies what it gives.
import { MAX_ORDER, ORDER_STEP, SHAPE_FRAME, SHAPE_STROKE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { EditChange } from './board-editor.js';
import type { LayoutWorld } from './layouts.js';
import type { Rect } from './rect.js';

// How far a value may differ and still be the same, in board units: under the chunks' 1/32 step
const SAME = 1 / 64;

/**
 * ContainerWorld
 *
 * Usage:  the page as the frames' rules read it, the step applied: a brick's state, the bricks a
 *         frame holds, the frames and the bricks meeting a rectangle, and the highest order.
 */
export interface ContainerWorld extends Pick<
  LayoutWorld,
  'fieldsOf' | 'childrenOf' | 'frameKeyOf' | 'nameOf' | 'framesMeeting'
> {
  meeting: (rect: Rect) => readonly { key: string }[];
  top: () => number;
}

/**
 * StepEntry
 *
 * Usage:  a brick a person changed in a step: its key now, and its state before the step, null for
 *         one the step made.
 */
export interface StepEntry {
  key: string;
  before: BrickFields | null;
}

/**
 * isFrame
 *
 * Args:    fields: a brick's
 * Returns: whether it is a frame that holds bricks: not one standing for a page
 */
export function isFrame(fields: BrickFields | undefined): fields is BrickFields {
  return fields?.shape === SHAPE_FRAME && (fields.inside ?? 0) === 0;
}

/**
 * contentsIn
 *
 * Args:    frames: bricks' keys; world: the page
 * Returns: every brick the frames among them hold, at any depth, those given left out
 */
export function contentsIn(
  frames: Iterable<string>,
  world: Pick<LayoutWorld, 'fieldsOf' | 'childrenOf'>,
): string[] {
  const given = new Set(frames);
  const seen = new Set(given);
  const left = [...given];
  const found: string[] = [];

  for (let key = left.pop(); key !== undefined; key = left.pop()) {
    if (!isFrame(world.fieldsOf(key))) {
      continue;
    }

    for (const child of world.childrenOf(key)) {
      if (!seen.has(child) && world.fieldsOf(child)) {
        seen.add(child);
        found.push(child);
        left.push(child);
      }
    }
  }

  return found;
}

/**
 * settled
 *
 * Args:
 *   - entries:  the bricks changed by hand in a step, those a layout moved left out
 *   - released: the bricks a drag took out of a layout and dropped in none: touching it is not
 *               enough for them to stay in it
 *   - world:    the page, the step applied
 *
 * Returns: the changes that give each its frame, and keep every child over its own
 */
export function settled(
  entries: readonly StepEntry[],
  released: ReadonlySet<string>,
  world: ContainerWorld,
): EditChange[] {
  const tree = new Tree(world);
  const hand = new Set(entries.map((entry) => entry.key));
  const placed: string[] = [];
  const said: string[] = [];
  const made = new Set<string>();
  const grown: string[] = [];

  for (const { key, before } of entries) {
    const now = tree.fieldsOf(key);

    if (!now) {
      continue;
    }

    const sized =
      before !== null &&
      (Math.abs(now.width - before.width) >= SAME || Math.abs(now.height - before.height) >= SAME);
    const moved =
      before !== null && (Math.abs(now.x - before.x) >= SAME || Math.abs(now.y - before.y) >= SAME);

    if (isFrame(now)) {
      if (!isFrame(before ?? undefined)) {
        made.add(key);
        grown.push(key);
      } else if (
        before !== null &&
        (now.width - before.width >= SAME || now.height - before.height >= SAME)
      ) {
        grown.push(key);
      }
    }

    if (before !== null && !moved && !sized && !released.has(key) && now.parent === before.parent) {
      // Neither its place nor its frame changed (a colour, an order): the most common step
      continue;
    }

    if (before === null) {
      (world.frameKeyOf(now.parent) === undefined ? placed : said).push(key);
    } else if (world.frameKeyOf(now.parent) !== world.frameKeyOf(before.parent)) {
      // Put in a frame, or out of one, by what changed it
      said.push(key);
    } else if (tree.ancestors(key).some((frame) => hand.has(frame))) {
      // Moved with the frame holding it
      continue;
    } else if (tree.flows(key) && !released.has(key)) {
      // Moved, but placed again by its layout
      said.push(key);
    } else if (released.has(key) || (moved && !sized)) {
      placed.push(key);
    } else if (sized && tree.parentOf(key) === undefined) {
      // Made to fit in a frame; one in a frame already may grow past its edge
      placed.push(key);
    }
  }

  if (placed.length + said.length + grown.length === 0) {
    return [];
  }

  const frames = placed.length === 0 ? [] : tree.framesAround(placed);

  for (const key of placed) {
    tree.putIn(key, tree.frameAt(key, frames, !released.has(key)));

    // Dropped back in its layout: placed by it again, though nothing of it changed
    if (released.has(key)) {
      tree.placeAgain(key);
    }
  }

  // The largest first, so that of two drawn at once the innermost has the last word
  const taken: string[] = [];
  const told = new Set(said);

  for (const key of tree.byArea(grown).reverse()) {
    taken.push(...tree.takeCovered(key, told, made.has(key)));
  }

  for (const key of tree.byArea(made)) {
    tree.underItsContents(key);
  }

  // From the outermost in: one raised raises what it holds
  const moved = [...new Set([...placed, ...said, ...taken])]
    .map((key) => ({ key, depth: tree.ancestors(key).length }))
    .sort((a, b) => a.depth - b.depth);

  for (const { key } of moved) {
    tree.overItsFrame(key);
  }

  return tree.changes();
}

/**
 * isTableGroup
 *
 * Args:    fields: a brick's
 * Returns: whether it is a group of a database page (docs/specs/database-diagram.md, item 10): a frame with
 *          a definition. A table is in it when its middle is: one that hangs over the edge is still of it,
 *          and one pulled mostly out is not, where a frame keeps what it touches
 */
export function isTableGroup(fields: BrickFields | undefined): boolean {
  return fields !== undefined && isFrame(fields) && (fields.definition ?? '') !== '';
}

/**
 * dropFrame
 *
 * Args:
 *   - keys:  the bricks being dragged, where they now are
 *   - world: the page
 *
 * Returns: the frame a drop would put them in, the same for each, when it is not the one they are
 *          in already; undefined otherwise
 * Purpose: the frame lit before the drop (docs/specs/layouts-without-limits.md, item 7)
 */
export function dropFrame(keys: ReadonlySet<string>, world: ContainerWorld): string | undefined {
  const tree = new Tree(world);
  const roots: string[] = [];

  for (const key of keys) {
    const frame = tree.parentOf(key);

    if (world.fieldsOf(key) && (frame === undefined || !keys.has(frame))) {
      roots.push(key);

      // Each a search at every move: many dragged at once light none
      if (roots.length > MOST_LIT) {
        return undefined;
      }
    }
  }

  if (roots.length === 0) {
    return undefined;
  }

  const frames = tree.framesAround(roots).filter((frame) => !keys.has(frame));
  const found = new Set(roots.map((key) => tree.frameAt(key, frames, !tree.flows(key))));
  const [frame] = found;
  return found.size === 1 && roots.some((key) => tree.parentOf(key) !== frame) ? frame : undefined;
}

// How many bricks dragged together light the frame they would be dropped in
const MOST_LIT = 50;

/**
 * strays
 *
 * Args:    fields: a brick's; frame: the frame it is in
 * Returns: whether it does not show where it belongs: absolute, or out of its frame's box
 */
export function strays(fields: BrickFields, frame: BrickFields): boolean {
  return fields.absolute === true || !covers(frame, fields);
}

// The frames a step changed and what they hold, as the changes given so far leave them
class Tree {
  private readonly changed = new Map<string, Partial<BrickFields>>();
  // The bricks put in each frame here
  private readonly joined = new Map<string, Set<string>>();
  private top: number | undefined;

  constructor(private readonly world: ContainerWorld) {}

  fieldsOf(key: string): BrickFields | undefined {
    const fields = this.world.fieldsOf(key);
    const changed = this.changed.get(key);
    return fields && changed ? { ...fields, ...changed } : fields;
  }

  parentOf(key: string): string | undefined {
    const frame = this.world.frameKeyOf(this.fieldsOf(key)?.parent);
    return frame !== undefined && isFrame(this.fieldsOf(frame)) ? frame : undefined;
  }

  // The frames holding a brick, from its own out
  ancestors(key: string): string[] {
    const found: string[] = [];

    for (
      let frame = this.parentOf(key);
      frame !== undefined && !found.includes(frame);
      frame = this.parentOf(frame)
    ) {
      found.push(frame);
    }

    return found;
  }

  // Whether its frame's layout places a brick (Layouts.parentOf)
  flows(key: string): boolean {
    const fields = this.fieldsOf(key);
    const frame = this.parentOf(key);

    return (
      fields !== undefined &&
      frame !== undefined &&
      (this.fieldsOf(frame)?.layout ?? 0) !== 0 &&
      fields.absolute !== true &&
      fields.shape !== SHAPE_STROKE &&
      !fields.locked
    );
  }

  childrenOf(frame: string): string[] {
    const here = this.world
      .childrenOf(frame)
      .filter((key) => this.world.frameKeyOf(this.fieldsOf(key)?.parent) === frame);
    return [...new Set([...here, ...(this.joined.get(frame) ?? [])])];
  }

  private contents(key: string): string[] {
    return contentsIn([key], {
      fieldsOf: (one) => this.fieldsOf(one),
      childrenOf: (frame) => this.childrenOf(frame),
    });
  }

  private change(key: string, fields: Partial<BrickFields>): void {
    this.changed.set(key, { ...this.changed.get(key), ...fields });
  }

  // A brick in a frame, undefined for none; in another than its own, one that frame's layout places
  putIn(key: string, frame: string | undefined): void {
    const fields = this.fieldsOf(key);
    const named = this.world.frameKeyOf(fields?.parent);

    if (!fields || named === frame) {
      return;
    }

    if (named !== undefined) {
      this.joined.get(named)?.delete(key);
    }

    if (frame !== undefined) {
      const keys = this.joined.get(frame);

      if (keys) {
        keys.add(key);
      } else {
        this.joined.set(frame, new Set([key]));
      }
    }

    this.change(key, {
      parent: frame === undefined ? null : this.world.nameOf(frame),
      ...(fields.absolute === true ? { absolute: false } : {}),
    });
  }

  // A brick's frame given again, which lays it out
  placeAgain(key: string): void {
    const frame = this.parentOf(key);

    if (frame !== undefined) {
      this.change(key, { parent: this.world.nameOf(frame) });
    }
  }

  // The frames meeting the bricks given
  framesAround(keys: readonly string[]): string[] {
    const rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

    for (const key of keys) {
      const fields = this.fieldsOf(key);

      if (fields) {
        rect.minX = Math.min(rect.minX, fields.x);
        rect.minY = Math.min(rect.minY, fields.y);
        rect.maxX = Math.max(rect.maxX, fields.x + fields.width);
        rect.maxY = Math.max(rect.maxY, fields.y + fields.height);
      }
    }

    return this.byArea(this.world.framesMeeting(rect).map((frame) => frame.key));
  }

  // Frames by area, the smallest first, two of one area the later first
  byArea(keys: Iterable<string>): string[] {
    return [...new Set(keys)]
      .flatMap((key) => {
        const fields = this.fieldsOf(key);
        return isFrame(fields) ? [{ key, area: fields.width * fields.height }] : [];
      })
      .sort((a, b) => a.area - b.area || idOf(b.key) - idOf(a.key))
      .map(({ key }) => key);
  }

  // The frame a brick lies in, of those given by area: the innermost holding it wholly, else its
  // own while it touches it, unless it was taken out of it. Of two frames of one box, the later is
  // in the other. An absolute child floats over what its frame holds: it stays in it as long as it
  // lies in it
  frameAt(key: string, frames: readonly string[], keeps: boolean): string | undefined {
    const fields = this.fieldsOf(key);

    if (!fields) {
      return undefined;
    }

    const own = fields.absolute === true ? this.parentOf(key) : undefined;
    const around = own === undefined ? undefined : this.fieldsOf(own);

    if (around && covers(around, fields)) {
      return own;
    }

    const area = fields.width * fields.height;

    for (const other of frames) {
      const frame = other === key ? undefined : this.fieldsOf(other);

      if (!frame || !holds(frame, fields)) {
        continue;
      }

      const frameArea = frame.width * frame.height;

      if (
        isFrame(fields) &&
        (frameArea < area || (frameArea === area && idOf(other) > idOf(key)))
      ) {
        continue;
      }

      if (!this.ancestors(other).includes(key)) {
        return other;
      }
    }

    const parent = keeps ? this.parentOf(key) : undefined;
    const frame = parent === undefined ? undefined : this.fieldsOf(parent);
    return frame && !isTableGroup(frame) && touches(frame, fields) ? parent : undefined;
  }

  // The bricks a frame now covers put in it: the free ones, and those of the frames around it, but
  // the ones a layout places there, which only a frame drawn around them takes. An absolute frame,
  // laid over the rest of its own, takes none of it
  takeCovered(key: string, told: ReadonlySet<string>, made: boolean): string[] {
    const frame = this.fieldsOf(key);

    if (!frame) {
      return [];
    }

    const around = this.ancestors(key);
    const taken: string[] = [];
    const rect = {
      minX: frame.x,
      minY: frame.y,
      maxX: frame.x + frame.width,
      maxY: frame.y + frame.height,
    };

    for (const { key: other } of this.world.meeting(rect)) {
      const fields = this.fieldsOf(other);

      if (
        !fields ||
        other === key ||
        told.has(other) ||
        around.includes(other) ||
        (isFrame(fields) && fields.width * fields.height >= frame.width * frame.height) ||
        !covers(frame, fields)
      ) {
        continue;
      }

      const parent = this.parentOf(other);

      if (parent !== undefined) {
        if (
          parent === key ||
          !around.includes(parent) ||
          frame.absolute === true ||
          (this.flows(other) && !made)
        ) {
          continue;
        }
      }

      this.putIn(other, key);
      taken.push(other);
    }

    return taken;
  }

  // Whether a brick is drawn over another
  private over(key: string, other: string): boolean {
    const a = this.fieldsOf(key)?.order ?? 0;
    const b = this.fieldsOf(other)?.order ?? 0;
    return a > b || (a === b && idOf(key) > idOf(other));
  }

  // The bricks given put over every other, in the order they have
  private raise(keys: string[]): void {
    for (const key of keys.sort((a, b) => (this.over(a, b) ? 1 : -1))) {
      this.top = Math.min((this.top ?? this.world.top()) + ORDER_STEP, MAX_ORDER);
      this.change(key, { order: this.top });
    }
  }

  // A brick raised with what it holds, unless it is over its frame already
  overItsFrame(key: string): void {
    const parent = this.parentOf(key);

    if (parent !== undefined && !this.over(key, parent)) {
      this.raise([key, ...this.contents(key)]);
    }
  }

  // A frame just drawn put under the lowest brick it holds, over its own frame; with no order left
  // between the two, over every other brick, with what it holds
  underItsContents(key: string): void {
    const children = this.childrenOf(key);
    const lowest = children.reduce<string | undefined>(
      (low, child) => (low === undefined || this.over(low, child) ? child : low),
      undefined,
    );

    if (lowest === undefined || this.over(lowest, key)) {
      return;
    }

    const order = this.fieldsOf(lowest)?.order ?? 0;
    const parent = this.parentOf(key);
    const floor = parent === undefined ? -1 : (this.fieldsOf(parent)?.order ?? 0);

    if (order - 1 > floor) {
      this.change(key, { order: order - 1 });
      return;
    }

    const contents = this.contents(key);
    this.raise([key]);
    this.raise(contents);
  }

  changes(): EditChange[] {
    return [...this.changed].map(([key, fields]) => ({
      op: 'update' as const,
      id: key.startsWith('#') ? Number(key.slice(1)) : key,
      fields,
    }));
  }
}

// The id a key names, for two bricks of one order: one not saved yet comes after the others
function idOf(key: string): number {
  return key.startsWith('#') ? Number(key.slice(1)) : Number.MAX_SAFE_INTEGER;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Whether a brick lies in a frame: wholly, or by its middle in a group of tables
function holds(frame: BrickFields, brick: BrickFields): boolean {
  if (brick.shape === SHAPE_FRAME || !isTableGroup(frame)) {
    return covers(frame, brick);
  }

  const x = brick.x + brick.width / 2;
  const y = brick.y + brick.height / 2;
  return x >= frame.x && y >= frame.y && x < frame.x + frame.width && y < frame.y + frame.height;
}

// Whether a frame's box holds a brick's wholly
function covers(frame: Box, brick: Box): boolean {
  return (
    brick.x >= frame.x - SAME &&
    brick.y >= frame.y - SAME &&
    brick.x + brick.width <= frame.x + frame.width + SAME &&
    brick.y + brick.height <= frame.y + frame.height + SAME
  );
}

// Whether two bricks' boxes meet, more than along an edge
function touches(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
