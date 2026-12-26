// The frames that clip what they hold (docs/specs/layouts-without-limits.md, step 3), apart from
// PixiJS so it is unit tested without a GPU. What a frame holds names it by its slot in a table, one
// slot a frame, which says where the frame is and the next frame above it that clips: the shaders
// read that table (clips-glsl.ts), so moving, rounding or unclipping a frame writes its slot alone
// and not one of the bricks it holds. The pointer, the marquee and the browser's texts ask the same
// table here. A brick is seen within the outline of every frame above it that clips, the innermost
// MAX_CLIPS alone; a frame's own body and title are cut by the frames above it, never by it.
//
// What is hidden goes the same way (docs/specs/layers-and-modes.md, item 27): a hidden brick is
// drawn within a slot of the table that holds no point, and a hidden frame's slot holds none, nor
// does that of any frame it holds, at any depth. Hiding a frame writes the slots of the frames, not
// one of the bricks in them.
//
// So does an object's whole opacity (docs/specs/inspector-looks.md, item 8): a slot holds the product of
// the opacities of its frame and of those above it, which every shader multiplies by. A brick faded
// on its own, a frame's body among them, is drawn within a slot made for its frame and its opacity,
// shared by all those alike. Fading a frame writes the slots of the frames in it alone.
//
// And so does a frame's scroll in Play (docs/specs/variables-and-prefabs.md, items 37 and 38): a slot
// holds the shift of all that is drawn within it, its frame's scroll added to the shift of where the
// frame itself is drawn, which the vertex stages add to their positions. Scrolling a list of 10 000
// bricks writes the slots of its frame and of the frames it holds, not one brick. A child that stays
// is drawn within a slot of its frame's own that reads none of its frame's scroll (Fixed), or as much
// of it as keeps it within the frame's top and left edges once it meets them (Sticky). Nothing
// scrolls on the board: every shift is 0, and none is worked out, until Play scrolls a frame.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  CHUNK_SIZE,
  PLACING_CLIP,
  PLACING_HIDDEN,
  type ChunkParents,
} from '@applied/contracts/chunk';
import { cornersHold, cornersIn, type Corners } from '@applied/contracts/corners';
import { parseMore } from '@applied/contracts/layout-more';
import { drawnLook, outline } from '@applied/contracts/look';
import { parseStyle } from '@applied/contracts/style-more';
import { INSTANCE_BYTES, lookAt, shapeAt } from './gpu-layout.js';
import type { Rect } from './rect.js';
import { corners, turnedBox, type Box } from './rotation.js';

/** The nested clips a brick is cut by at most, the innermost ones. */
export const MAX_CLIPS = 4;

/** The floats of a slot: four texels. */
export const CLIP_FLOATS = 16;

// Where a slot's shift lies among its floats: the fourth texel's first two
const SHIFT_AT = 12;

// What a slot is drawn within: a frame (or the bricks of one faded alike, or the hidden ones), a
// frame's children that stay in place while it scrolls, or one child that sticks to its edges
const KIND_FRAME = 0;
const KIND_FIXED = 1;
const KIND_STICKY = 2;

/** The cells the frames' corners are told from, in board units: exact in float32, as the place in
 * the cell is, wherever the board is. */
export const CLIP_CELL = 2_048;

/** The slots in a row of the table's texture, and its rows at first; its rows double when full. */
export const CLIP_ROW = 512;

// A slot's columns on the CPU: the frame's x, y, width, height and its corners' four radii
const PLACE = 8;

// The deepest frames nest (the server's MAX_FRAME_DEPTH), past which a chain is not followed
export const MAX_DEPTH = 1_000;

// The sides of a slot that holds no point, in board units: no pixel is near its outline at any zoom
const NO_SIDE = -1e9;

// How far a box's corners are drawn in before they are told from a clip's edge, in board units: a
// brick that fills its frame is not cut by it
const INSET = 0.01;

// The points a rounded corner is drawn with, as a polygon
const CORNER_POINTS = 8;

/**
 * ClipBox
 *
 * Usage:  a clipping frame's outline on the board: its box and its corners' radius, the largest when
 *         they differ, each then in `corners`.
 */
export interface ClipBox extends Rect {
  radius: number;
  corners?: Corners | undefined;
}

/** The outline that holds no point. */
const NOTHING: ClipBox = { minX: 1, minY: 1, maxX: 0, maxY: 0, radius: 0 };
const NOTHING_CLIPS: readonly ClipBox[] = [NOTHING];

/**
 * hiddenBy
 *
 * Args:    clips: a brick's
 * Returns: whether it is hidden, on its own or by a frame: no point of it is seen
 */
export function hiddenBy(clips: readonly ClipBox[]): boolean {
  return clips[0] === NOTHING;
}

/**
 * clipRadius
 *
 * Args:    box: a frame's; look: its packed look
 * Returns: its corners' radius as it is drawn
 */
function clipRadius(
  box: { x: number; y: number; width: number; height: number },
  look: number,
): number {
  const drawn = drawnLook(SHAPE_FRAME, look);

  return drawn === undefined ? 0 : outline(box, drawn).radius;
}

/**
 * frameCorners
 *
 * Args:    frame: a frame
 * Returns: its corners' radii as they are drawn, in board units
 */
export function frameCorners(
  frame: Pick<BrickFields, 'x' | 'y' | 'width' | 'height' | 'look'> & {
    styleMore?: string | undefined;
  },
): Corners {
  const asked = parseStyle(frame.styleMore).corners;
  const one = asked ? 0 : clipRadius(frame, frame.look ?? 0);

  return asked ? cornersIn(frame.width, frame.height, asked) : [one, one, one, one];
}

/**
 * clipHolds
 *
 * Args:    clip: an outline; x, y: a board point
 * Returns: whether the point lies in it, its edge included
 */
export function clipHolds(clip: ClipBox, x: number, y: number): boolean {
  if (x < clip.minX || x > clip.maxX || y < clip.minY || y > clip.maxY) {
    return false;
  }

  if (clip.corners) {
    const { minX, minY, maxX, maxY, corners: radii } = clip;
    return cornersHold(maxX - minX, maxY - minY, radii, x - minX, y - minY);
  }

  // Past the corner's centre both ways, within its circle
  const dx = Math.max(clip.minX + clip.radius - x, x - clip.maxX + clip.radius);
  const dy = Math.max(clip.minY + clip.radius - y, y - clip.maxY + clip.radius);

  return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= clip.radius;
}

/**
 * ClipTable
 *
 * Usage:  addChunk() as chunks arrive, setFrame() as a live frame changes, hold() while bricks are
 *         dragged; slotFor() for what a brick's instance holds; read `data` once refresh() is done.
 */
export class ClipTable {
  /** The slots, CLIP_FLOATS each, CLIP_ROW a row, as the shaders read them: the corner's cell and
   * its place in it; then the size, the opacity of all it holds and one, below zero for a frame that
   * does not clip, and the next frame above that clips, its slot and one (0 for none); then its four
   * corners' radii. */
  data = new Float32Array(CLIP_ROW * CLIP_FLOATS);
  /** The slots written since clean(): from `dirtyFrom` to `dirtyTo`, excluded. */
  dirtyFrom = Infinity;
  dirtyTo = 0;
  /** Grows when a frame moves, is sized or rounded; when which frame holds or clips what does. */
  version = 0;
  structure = 0;
  /** How many frames clip or are hidden, the slot of the hidden bricks among them once it is asked
   * for: 0 when every brick is seen whole. */
  clipping = 0;
  /** How many slots are faded on their own: 0 when every object is at its full opacity. */
  fading = 0;
  /** How many frames are scrolled (scroll): 0 on the board, where every shift is 0. */
  scrolling = 0;
  // The largest shift a slot has, as the last pass worked it out
  private reached = 0;

  private count = 0;
  private places = new Float64Array(CLIP_ROW * PLACE);
  // The frame above each, its slot and one, and whether it clips
  private parents = new Uint32Array(CLIP_ROW);
  private clips = new Uint8Array(CLIP_ROW);
  // Whether a frame is hidden, and whether it or one above it is (told by refresh)
  private hides = new Uint8Array(CLIP_ROW);
  private gone = new Uint8Array(CLIP_ROW);
  // The opacity of each on its own, and times those above it (told by refresh), from 0 to 1
  private fades = new Float32Array(CLIP_ROW).fill(1);
  private shown = new Float32Array(CLIP_ROW).fill(1);
  // The slots of the bricks faded on their own, by their frame's slot and their opacity
  private readonly faded = new Map<number, number>();
  // The slot the hidden bricks are drawn within, and one; 0 until one is hidden
  private nothing = 0;
  // The slots by the frames' ids, and by the references of those made here
  private readonly byId = new Map<number, number>();
  private readonly byRef = new Map<string, number>();
  // What a drag holds: the bricks' keys, and the slots of the frames among them
  private held: ReadonlySet<string> | undefined;
  private readonly heldSlots = new Set<number>();
  // Whether the frames above were told again since a frame changed holder or clip
  private linked = true;
  // What each slot is (KIND_FRAME…), its frame's scroll (x, y, past 0 when its contents move up and
  // left), for a sticky child where it lies on the board, and the shift worked out from them
  private kinds = new Uint8Array(CLIP_ROW);
  private scrolls = new Float64Array(CLIP_ROW * 2);
  private anchors = new Float64Array(CLIP_ROW * 2);
  private shifts = new Float64Array(CLIP_ROW * 2);
  // Which slots' shifts the pass worked out already
  private done = new Uint8Array(CLIP_ROW);
  // The slots of the children that stay in place, by their frame's slot; of those that stick, by key
  private readonly fixedSlots = new Map<number, number>();
  private readonly stickySlots = new Map<string, number>();
  // Whether the shifts are to be worked out again, and whether one of them is not 0
  private moved = false;
  private shifted = false;

  /**
   * slotOf
   *
   * Args:    frame: a frame as a brick's parent names it; undefined, null or 0 for none
   * Returns: its slot and one, made when it has none yet (its place comes with its chunk); 0 for
   *          none
   */
  slotOf(frame: BrickFields['parent']): number {
    if (frame === undefined || frame === null || frame === 0) {
      return 0;
    }

    const id = typeof frame === 'number' ? frame : savedId(frame);
    const known = id === undefined ? this.byRef.get(frame as string) : this.byId.get(id);

    if (known !== undefined) {
      return known + 1;
    }

    const slot = this.added();

    if (id === undefined) {
      this.byRef.set(frame as string, slot);
    } else {
      this.byId.set(id, slot);
    }

    return slot + 1;
  }

  /** The slot the hidden bricks and arrows are drawn within, and one: it holds no point. */
  get hiddenSlot(): number {
    if (this.nothing === 0) {
      this.nothing = this.added() + 1;
      this.hang(this.nothing - 1, 0, false, true, 1);
    }

    return this.nothing;
  }

  /**
   * hidesAll
   *
   * Args:    slot: a slot and one, as slotFor gives it
   * Returns: whether nothing drawn within it is seen: the hidden bricks' slot, a hidden frame's, or
   *          that of a frame a hidden one holds
   */
  hidesAll(slot: number): boolean {
    if (slot === 0 || this.clipping === 0) {
      return false;
    }

    this.refresh();

    return this.gone[slot - 1] === 1;
  }

  /**
   * slotFor
   *
   * Args:    key: a brick's; brick: the frame it is in, whether it is hidden, and its style, for its
   *          own opacity
   * Returns: the slot it is drawn within, and one: its frame's, that of the bricks of the frame faded
   *          as it is, or the hidden bricks'; 0 for none, or while a drag holds the brick and not
   *          its frame: it is then seen whole
   */
  slotFor(
    key: string,
    brick: Pick<BrickFields, 'parent' | 'hidden' | 'styleMore'> &
      Partial<Pick<BrickFields, 'layoutMore' | 'x' | 'y'>>,
  ): number {
    return brick.hidden === true
      ? this.hiddenSlot
      : this.fadedSlot(
          this.stayedSlot(this.frameSlot(key, brick.parent), key, brick.layoutMore, brick),
          brick.styleMore,
        );
  }

  // The slot of a child of a frame that stays while the frame scrolls: the frame's children that
  // stay in place share one, each that sticks has its own; the frame's own for any other
  private stayedSlot(
    within: number,
    key: string,
    layoutMore: string | undefined,
    at: { x?: number | undefined; y?: number | undefined },
  ): number {
    if (within === 0 || layoutMore?.includes('stay:') !== true) {
      return within;
    }

    const stay = parseMore(layoutMore).stay;

    if (stay === 'fixed') {
      let slot = this.fixedSlots.get(within);

      if (slot === undefined) {
        slot = this.added() + 1;
        this.kinds[slot - 1] = KIND_FIXED;
        this.hang(slot - 1, within, false, false, 1);
        this.fixedSlots.set(within, slot);
      }

      return slot;
    }

    if (stay !== 'sticky') {
      return within;
    }

    let slot = this.stickySlots.get(key);

    if (slot === undefined) {
      slot = this.added() + 1;
      this.kinds[slot - 1] = KIND_STICKY;
      this.stickySlots.set(key, slot);
    }

    const anchor = (slot - 1) * 2;

    if (this.anchors[anchor] !== at.x || this.anchors[anchor + 1] !== at.y) {
      this.anchors[anchor] = at.x ?? 0;
      this.anchors[anchor + 1] = at.y ?? 0;
      this.moved = true;
    }

    this.hang(slot - 1, within, false, false, 1);

    return slot;
  }

  /** The largest shift a slot has along either axis, in board units: how far a brick may be seen
   * from where it lies; 0 on the board. */
  get reach(): number {
    if (this.scrolling > 0 || this.shifted) {
      this.refresh();
    }

    return this.reached;
  }

  /**
   * scroll
   *
   * Args:    frame: a frame's key (`#id`, or the reference it was made by); x, y: how far its
   *          contents are scrolled, in board units, past 0 when they move up and left
   * Purpose: what it holds, at any depth, drawn, met and clipped that far, its children that stay
   *          aside; the slots of the frame and of those it holds written again before the next frame
   */
  scroll(frame: string, x: number, y: number): void {
    const slot = this.slotOf(frame) - 1;
    const at = slot * 2;
    const was = this.scrolls[at] !== 0 || this.scrolls[at + 1] !== 0;

    if (this.scrolls[at] === x && this.scrolls[at + 1] === y) {
      return;
    }

    this.scrolls[at] = x;
    this.scrolls[at + 1] = y;
    this.scrolling += (x !== 0 || y !== 0 ? 1 : 0) - (was ? 1 : 0);
    this.moved = true;
    this.version += 1;
  }

  /**
   * scrollOf
   *
   * Args:    frame: a frame's key
   * Returns: how far its contents are scrolled, as scroll() set it; 0 both ways for most
   */
  scrollOf(frame: string): { x: number; y: number } {
    const id = savedId(frame);
    const slot = id === undefined ? this.byRef.get(frame) : this.byId.get(id);

    return slot === undefined
      ? { x: 0, y: 0 }
      : { x: this.scrolls[slot * 2] ?? 0, y: this.scrolls[slot * 2 + 1] ?? 0 };
  }

  /**
   * unscroll
   *
   * Purpose: every frame back where it lies: Play closed, nothing of its scrolls kept
   */
  unscroll(): void {
    if (this.scrolling === 0) {
      return;
    }

    this.scrolls.fill(0);
    this.scrolling = 0;
    this.moved = true;
    this.version += 1;
  }

  /**
   * shiftOf
   *
   * Args:    slot: a slot and one, as slotFor gives it
   * Returns: how far what is drawn within it is moved from where it lies, in board units; 0 both
   *          ways for most
   */
  shiftOf(slot: number): { x: number; y: number } {
    // A first scroll not worked out yet has shifted nothing so far: asked of the scrolls too, so the
    // frame that draws it is told it
    if (slot === 0 || (this.scrolling === 0 && !this.shifted)) {
      return NO_SHIFT;
    }

    this.refresh();

    return { x: this.shifts[(slot - 1) * 2] ?? 0, y: this.shifts[(slot - 1) * 2 + 1] ?? 0 };
  }

  // The slot of the bricks of a frame with a style's opacity, made when none has it yet; the frame's
  // own for a brick at its full opacity
  private fadedSlot(within: number, styleMore: string | undefined): number {
    const opacity = opacityIn(styleMore);

    if (opacity === 100) {
      return within;
    }

    const key = within * 101 + opacity;
    const known = this.faded.get(key);

    if (known !== undefined) {
      return known;
    }

    const slot = this.added() + 1;
    this.hang(slot - 1, within, false, false, opacity / 100);
    this.faded.set(key, slot);

    return slot;
  }

  /**
   * fadeOf
   *
   * Args:    slot: a slot and one, as slotFor gives it
   * Returns: the opacity of what is drawn within it, from 0 to 1: what the shaders multiply by, for
   *          what the browser and PixiJS draw themselves
   */
  fadeOf(slot: number): number {
    if (slot === 0 || this.fading === 0) {
      return 1;
    }

    this.refresh();

    return this.shown[slot - 1] ?? 1;
  }

  private frameSlot(key: string, parent: BrickFields['parent']): number {
    const slot = this.slotOf(parent);

    return slot !== 0 && this.held?.has(key) === true && !this.heldSlots.has(slot - 1) ? 0 : slot;
  }

  /**
   * setFrame
   *
   * Args:    key: a live brick's; fields: its state, null once deleted
   * Purpose: its slot written again, when it is a frame or was one
   */
  setFrame(key: string, fields: BrickFields | null): void {
    if (fields?.shape !== SHAPE_FRAME) {
      const id = savedId(key);
      const was = id === undefined ? this.byRef.get(key) : this.byId.get(id);

      if (was !== undefined) {
        this.hang(was, 0, false, false, 1);
      }

      return;
    }

    const slot = this.slotOf(key) - 1;
    this.place(
      slot,
      fields.x,
      fields.y,
      fields.width,
      fields.height,
      fields.look ?? 0,
      fields.styleMore,
    );
    this.hang(
      slot,
      this.stayedSlot(this.frameSlot(key, fields.parent), key, fields.layoutMore, fields),
      fields.clip === true,
      fields.hidden === true,
      opacityIn(fields.styleMore) / 100,
    );
  }

  /**
   * identify
   *
   * Args:    key: a frame made here, by its reference; id: the id the API gave it
   * Purpose: one slot, whichever name a brick gives its frame
   */
  identify(key: string, id: number): void {
    const slot = this.byRef.get(key);

    if (slot !== undefined && !this.byId.has(id)) {
      this.byId.set(id, slot);
    }
  }

  /**
   * addChunk
   *
   * Args:    chunk: a chunk just loaded; live: whether a brick is in the live layer, which then
   *          says what it is
   * Purpose: the slots of its frames written
   */
  addChunk(
    chunk: {
      readonly cx: number;
      readonly cy: number;
      readonly instances: ArrayBuffer;
      readonly ids: Uint32Array;
      readonly parents?: ChunkParents | undefined;
    },
    live: (id: number) => boolean,
  ): void {
    const bytes = new Uint8Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);
    const floats = new Float32Array(chunk.instances);
    const { parents } = chunk;
    // The parents are listed by increasing index, as the bricks are read
    let entry = 0;

    for (let i = 0; i < chunk.ids.length; i += 1) {
      while (parents && (parents.index[entry] ?? Infinity) < i) {
        entry += 1;
      }

      const id = chunk.ids[i] ?? 0;

      if (shapeAt(bytes, i) !== SHAPE_FRAME || live(id)) {
        continue;
      }

      const at = (i * INSTANCE_BYTES) / 4;
      const slot = this.slotOf(id) - 1;
      const own = parents?.index[entry] === i;
      const placing = own ? (parents.placing[entry] ?? 0) : 0;
      const style = own ? parents.style[entry] : undefined;
      const x = chunk.cx * CHUNK_SIZE + (floats[at] ?? 0);
      const y = chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0);
      this.place(slot, x, y, floats[at + 2] ?? 0, floats[at + 3] ?? 0, lookAt(shorts, i), style);
      this.hang(
        slot,
        own
          ? this.stayedSlot(this.slotOf(parents.id[entry]), `#${String(id)}`, parents.more[entry], {
              x,
              y,
            })
          : 0,
        (placing & PLACING_CLIP) !== 0,
        (placing & PLACING_HIDDEN) !== 0,
        opacityIn(style) / 100,
      );
    }
  }

  /**
   * chunkSlots
   *
   * Args:    parents: a chunk's; count: its bricks
   * Returns: the slot each brick is drawn within and one, 0 for none; undefined when no frame holds
   *          any and none is hidden nor faded
   */
  chunkSlots(
    parents: ChunkParents | undefined,
    count: number,
    chunk?: {
      readonly cx: number;
      readonly cy: number;
      readonly instances: ArrayBuffer;
      readonly ids: Uint32Array;
    },
  ): Float32Array<ArrayBuffer> | undefined {
    if (
      !parents?.id.some(
        (id, n) =>
          id !== 0 ||
          ((parents.placing[n] ?? 0) & PLACING_HIDDEN) !== 0 ||
          opacityIn(parents.style[n]) !== 100,
      )
    ) {
      return undefined;
    }

    const slots = new Float32Array(count);
    const placed = chunk && { chunk, floats: new Float32Array(chunk.instances) };

    for (let n = 0; n < parents.index.length; n += 1) {
      const hidden = ((parents.placing[n] ?? 0) & PLACING_HIDDEN) !== 0;
      const index = parents.index[n] ?? 0;
      const more = parents.more[n];
      // Where a child that sticks lies, read only for one
      const at =
        placed && more?.includes('stay:') === true
          ? {
              x: placed.chunk.cx * CHUNK_SIZE + (placed.floats[(index * INSTANCE_BYTES) / 4] ?? 0),
              y:
                placed.chunk.cy * CHUNK_SIZE +
                (placed.floats[(index * INSTANCE_BYTES) / 4 + 1] ?? 0),
            }
          : {};
      slots[index] = hidden
        ? this.hiddenSlot
        : this.fadedSlot(
            this.stayedSlot(
              this.slotOf(parents.id[n]),
              `#${String(chunk?.ids[index] ?? 0)}`,
              more,
              at,
            ),
            parents.style[n],
          );
    }

    return slots;
  }

  /**
   * hold
   *
   * Args:    keys: the bricks a drag moves, undefined once it is over
   * Purpose: they are seen whole while they are dragged, out of the frames that stay where they
   *          are; the owner writes the bricks held again, and the frames among them (setFrame)
   */
  hold(keys: ReadonlySet<string> | undefined): void {
    this.held = keys;
    this.heldSlots.clear();

    for (const key of keys ?? []) {
      const id = savedId(key);
      const slot = id === undefined ? this.byRef.get(key) : this.byId.get(id);

      if (slot !== undefined) {
        this.heldSlots.add(slot);
      }
    }

    this.structure += 1;
  }

  /**
   * refresh
   *
   * Purpose: each slot's next clip above, its opacity times those above, and whether it holds nothing
   *          at all, worked out again when a frame changed holder, clip or opacity, was hidden or
   *          shown: before `data` is read
   */
  refresh(): void {
    if (this.moved && this.linked) {
      if (this.scrolling > 0 || this.shifted) {
        this.reshift();
      } else {
        this.moved = false;
      }
    }

    if (this.linked) {
      return;
    }

    this.linked = true;

    for (let slot = 0; slot < this.count; slot += 1) {
      let above = this.parents[slot] ?? 0;

      for (let depth = 0; above !== 0 && depth < MAX_DEPTH; depth += 1) {
        if (this.clips[above - 1] === 1) {
          break;
        }

        above = this.parents[above - 1] ?? 0;
      }

      const gone = this.underHidden(slot) ? 1 : 0;
      const next = gone === 0 && above !== 0 && this.clips[above - 1] === 1 ? above : 0;

      const shown = this.fading === 0 ? 1 : Math.fround(this.fadeDown(slot));

      if (
        this.data[slot * CLIP_FLOATS + 7] !== next ||
        this.gone[slot] !== gone ||
        this.shown[slot] !== shown
      ) {
        this.gone[slot] = gone;
        this.shown[slot] = shown;
        this.data[slot * CLIP_FLOATS + 7] = next;
        this.outlined(slot);
      }
    }

    if (this.scrolling > 0 || this.shifted) {
      this.reshift();
    }
  }

  // Each slot's shift worked out again from the scrolls, those that changed written: a slot's
  // shift is that of the slot above it, less its frame's scroll; a frame's place is drawn where it
  // is shifted by the slot above it
  private reshift(): void {
    this.moved = false;
    const { shifts, done } = this;
    done.fill(0, 0, this.count);
    let reach = 0;
    let any = false;

    for (let slot = 0; slot < this.count; slot += 1) {
      this.shiftDown(slot, shifts, done);
    }

    for (let slot = 0; slot < this.count; slot += 1) {
      const x = shifts[slot * 2] ?? 0;
      const y = shifts[slot * 2 + 1] ?? 0;
      reach = Math.max(reach, Math.abs(x), Math.abs(y));
      any ||= x !== 0 || y !== 0;
      const at = slot * CLIP_FLOATS + SHIFT_AT;

      if (this.data[at] !== Math.fround(x) || this.data[at + 1] !== Math.fround(y)) {
        this.data[at] = x;
        this.data[at + 1] = y;
        this.written(slot);
      }
    }

    this.shifted = any;
    this.reached = reach;

    for (let slot = 0; slot < this.count; slot += 1) {
      this.writePlace(slot);
    }
  }

  // A slot's shift, those above it first; a chain past MAX_DEPTH, or one that loops, is left at 0
  private shiftDown(slot: number, shifts: Float64Array, done: Uint8Array, depth = 0): void {
    if (done[slot] === 1 || depth > MAX_DEPTH) {
      return;
    }

    done[slot] = 1;
    const above = (this.parents[slot] ?? 0) - 1;
    let x = 0;
    let y = 0;

    if (above >= 0) {
      this.shiftDown(above, shifts, done, depth + 1);
      x = shifts[above * 2] ?? 0;
      y = shifts[above * 2 + 1] ?? 0;
    }

    const kind = this.kinds[slot] ?? KIND_FRAME;
    const scrolledX = above >= 0 ? (this.scrolls[above * 2] ?? 0) : 0;
    const scrolledY = above >= 0 ? (this.scrolls[above * 2 + 1] ?? 0) : 0;

    if (kind === KIND_FIXED) {
      // None of its frame's scroll
      x += scrolledX;
      y += scrolledY;
    } else if (kind === KIND_STICKY && above >= 0) {
      // As much as keeps it within its frame's top and left once it meets them
      const fromX = (this.anchors[slot * 2] ?? 0) - (this.places[above * PLACE] ?? 0);
      const fromY = (this.anchors[slot * 2 + 1] ?? 0) - (this.places[above * PLACE + 1] ?? 0);
      x += Math.max(0, scrolledX - fromX);
      y += Math.max(0, scrolledY - fromY);
    } else {
      x -= this.scrolls[slot * 2] ?? 0;
      y -= this.scrolls[slot * 2 + 1] ?? 0;
    }

    shifts[slot * 2] = x;
    shifts[slot * 2 + 1] = y;
  }

  // A slot's opacity times those of the slots above it
  private fadeDown(slot: number): number {
    let at = slot + 1;
    let product = 1;

    for (let depth = 0; at !== 0 && depth < MAX_DEPTH; depth += 1) {
      product *= this.fades[at - 1] ?? 1;
      at = this.parents[at - 1] ?? 0;
    }

    return product;
  }

  // Whether a slot or one above it is hidden, however far
  private underHidden(slot: number): boolean {
    let at = slot + 1;

    for (let depth = 0; at !== 0 && depth < MAX_DEPTH; depth += 1) {
      if (this.hides[at - 1] === 1) {
        return true;
      }

      at = this.parents[at - 1] ?? 0;
    }

    return false;
  }

  /**
   * clean
   *
   * Purpose: what was written is on the GPU
   */
  clean(): void {
    this.dirtyFrom = Infinity;
    this.dirtyTo = 0;
  }

  /**
   * clipsOf
   *
   * Args:    slot: a frame's and one, as slotFor gives it
   * Returns: the outlines what it holds is seen through, the innermost first; none for most
   */
  clipsOf(slot: number): readonly ClipBox[] {
    if (slot === 0 || this.clipping === 0) {
      return NO_CLIPS;
    }

    this.refresh();

    if (this.gone[slot - 1] === 1) {
      return NOTHING_CLIPS;
    }

    let at = this.clips[slot - 1] === 1 ? slot : (this.data[(slot - 1) * CLIP_FLOATS + 7] ?? 0);

    if (at === 0) {
      return NO_CLIPS;
    }

    const found: ClipBox[] = [];

    while (at !== 0 && found.length < MAX_CLIPS) {
      const p = (at - 1) * PLACE;
      const drawn = this.bodyShift(at - 1);
      const x = (this.places[p] ?? 0) + drawn.x;
      const y = (this.places[p + 1] ?? 0) + drawn.y;
      found.push({
        minX: x,
        minY: y,
        maxX: x + (this.places[p + 2] ?? 0),
        maxY: y + (this.places[p + 3] ?? 0),
        ...this.roundingOf(p),
      });
      at = this.data[(at - 1) * CLIP_FLOATS + 7] ?? 0;
    }

    return found;
  }

  /**
   * shared
   *
   * Args:    a, b: the slots of the frames holding an arrow's two ends, and one
   * Returns: that of the innermost frame holding both, 0 for none
   */
  shared(a: number, b: number): number {
    const above = new Set<number>();

    for (let at = a; at !== 0 && above.size < MAX_DEPTH; at = this.parents[at - 1] ?? 0) {
      above.add(at);
    }

    let at = b;

    for (let depth = 0; at !== 0 && depth < MAX_DEPTH; depth += 1) {
      if (above.has(at)) {
        return at;
      }

      at = this.parents[at - 1] ?? 0;
    }

    return 0;
  }

  // A slot's corners as an outline holds them: one radius, or the largest and the four
  private roundingOf(p: number): Pick<ClipBox, 'radius' | 'corners'> {
    const corners: Corners = [
      this.places[p + 4] ?? 0,
      this.places[p + 5] ?? 0,
      this.places[p + 6] ?? 0,
      this.places[p + 7] ?? 0,
    ];
    const radius = Math.max(...corners);

    return corners.every((corner) => corner === radius) ? { radius } : { radius, corners };
  }

  /** The frames that clip, are hidden or faded, by their names: `#id`, or the reference they were made by. */
  *clippingFrames(): IterableIterator<string> {
    if (this.clipping === 0 && this.fading === 0) {
      return;
    }

    for (const [id, slot] of this.byId) {
      if (this.clips[slot] === 1 || this.hides[slot] === 1 || this.fades[slot] !== 1) {
        yield `#${String(id)}`;
      }
    }

    for (const [key, slot] of this.byRef) {
      if (this.clips[slot] === 1 || this.hides[slot] === 1 || this.fades[slot] !== 1) {
        yield key;
      }
    }
  }

  // Where a frame is, and its corners
  private place(
    slot: number,
    x: number,
    y: number,
    width: number,
    height: number,
    look: number,
    styleMore: string | undefined,
  ): void {
    const p = slot * PLACE;
    const [tl, tr, br, bl] = frameCorners({ x, y, width, height, look, styleMore });

    if (
      this.places[p] === x &&
      this.places[p + 1] === y &&
      this.places[p + 2] === width &&
      this.places[p + 3] === height &&
      this.places[p + 4] === tl &&
      this.places[p + 5] === tr &&
      this.places[p + 6] === br &&
      this.places[p + 7] === bl
    ) {
      return;
    }

    this.places[p] = x;
    this.places[p + 1] = y;
    this.places[p + 2] = width;
    this.places[p + 3] = height;
    this.places[p + 4] = tl;
    this.places[p + 5] = tr;
    this.places[p + 6] = br;
    this.places[p + 7] = bl;
    this.writePlace(slot);
    this.moved ||= this.shifted;
    this.outlined(slot);
  }

  // Where a frame's outline is drawn: where it lies, shifted by the slot its body is drawn within
  private writePlace(slot: number): void {
    const p = slot * PLACE;
    const at = slot * CLIP_FLOATS;
    const above = (this.parents[slot] ?? 0) - 1;
    const shifted = this.shifted && above >= 0;
    const x = (this.places[p] ?? 0) + (shifted ? (this.shifts[above * 2] ?? 0) : 0);
    const y = (this.places[p + 1] ?? 0) + (shifted ? (this.shifts[above * 2 + 1] ?? 0) : 0);
    const cellX = Math.floor(x / CLIP_CELL);
    const cellY = Math.floor(y / CLIP_CELL);
    const inX = Math.fround(x - cellX * CLIP_CELL);
    const inY = Math.fround(y - cellY * CLIP_CELL);
    const { data } = this;

    if (
      data[at] === cellX &&
      data[at + 1] === cellY &&
      data[at + 2] === inX &&
      data[at + 3] === inY
    ) {
      return;
    }

    data[at] = cellX;
    data[at + 1] = cellY;
    data[at + 2] = inX;
    data[at + 3] = inY;
    this.written(slot);
  }

  // The shift of the slot a frame's body is drawn within: that of the slot above its own
  private bodyShift(slot: number): { x: number; y: number } {
    const above = (this.parents[slot] ?? 0) - 1;

    return !this.shifted || above < 0
      ? NO_SHIFT
      : { x: this.shifts[above * 2] ?? 0, y: this.shifts[above * 2 + 1] ?? 0 };
  }

  // What the shaders cut and fade by: a frame's size, its opacity and one, below zero when it does not
  // clip, and its corners; no point of what holds nothing
  private outlined(slot: number): void {
    const p = slot * PLACE;
    const at = slot * CLIP_FLOATS;
    const gone = this.gone[slot] === 1;
    this.data[at + 4] = gone ? NO_SIDE : (this.places[p + 2] ?? 0);
    this.data[at + 5] = gone ? NO_SIDE : (this.places[p + 3] ?? 0);
    const shown = 1 + (this.shown[slot] ?? 1);
    this.data[at + 6] = gone || this.clips[slot] === 1 ? shown : -shown;

    for (let corner = 0; corner < 4; corner += 1) {
      this.data[at + 8 + corner] = this.places[p + 4 + corner] ?? 0;
    }

    this.written(slot);
  }

  // A slot more, of which nothing is known yet: it clips nothing
  private added(): number {
    const slot = this.count;
    this.count += 1;
    this.grow();
    this.outlined(slot);

    return slot;
  }

  // A slot changed
  private written(slot: number): void {
    this.dirtyFrom = Math.min(this.dirtyFrom, slot);
    this.dirtyTo = Math.max(this.dirtyTo, slot + 1);
    this.version += 1;
  }

  // The frame above a frame, whether it clips, whether it is hidden and its own opacity
  private hang(slot: number, parent: number, clip: boolean, hidden: boolean, fade: number): void {
    const was = this.clips[slot] === 1 || this.hides[slot] === 1;

    if (
      (this.parents[slot] ?? 0) === parent &&
      (this.clips[slot] === 1) === clip &&
      (this.hides[slot] === 1) === hidden
    ) {
      this.fade(slot, fade);
      return;
    }

    this.parents[slot] = parent;
    this.clips[slot] = clip ? 1 : 0;
    this.hides[slot] = hidden ? 1 : 0;
    this.clipping += (clip || hidden ? 1 : 0) - (was ? 1 : 0);
    this.linked = false;
    this.fade(slot, fade);
    this.outlined(slot);
    this.structure += 1;
  }

  // A slot's own opacity; which arrows lie within it is told again only when it is first faded, or
  // no longer is
  private fade(slot: number, fade: number): void {
    const was = this.fades[slot] ?? 1;
    const now = Math.fround(fade);

    if (was === now) {
      return;
    }

    this.fades[slot] = now;
    this.linked = false;
    this.version += 1;

    if ((was === 1) !== (now === 1)) {
      this.fading += now === 1 ? -1 : 1;
      this.structure += 1;
    }
  }

  // Room for the slots in use, whole rows
  private grow(): void {
    if (this.count * CLIP_FLOATS <= this.data.length) {
      return;
    }

    const size = this.parents.length * 2;
    const data = new Float32Array(size * CLIP_FLOATS);
    const places = new Float64Array(size * PLACE);
    const parents = new Uint32Array(size);
    const clips = new Uint8Array(size);
    const hides = new Uint8Array(size);
    const gone = new Uint8Array(size);
    const fades = new Float32Array(size).fill(1);
    const shown = new Float32Array(size).fill(1);
    const kinds = new Uint8Array(size);
    const scrolls = new Float64Array(size * 2);
    const anchors = new Float64Array(size * 2);
    const shifts = new Float64Array(size * 2);
    this.done = new Uint8Array(size);
    kinds.set(this.kinds);
    scrolls.set(this.scrolls);
    anchors.set(this.anchors);
    shifts.set(this.shifts);
    this.kinds = kinds;
    this.scrolls = scrolls;
    this.anchors = anchors;
    this.shifts = shifts;
    data.set(this.data);
    places.set(this.places);
    parents.set(this.parents);
    clips.set(this.clips);
    hides.set(this.hides);
    gone.set(this.gone);
    fades.set(this.fades);
    shown.set(this.shown);
    this.data = data;
    this.places = places;
    this.parents = parents;
    this.clips = clips;
    this.hides = hides;
    this.gone = gone;
    this.fades = fades;
    this.shown = shown;
  }
}

const NO_CLIPS: readonly ClipBox[] = [];
const NO_SHIFT: { readonly x: number; readonly y: number } = { x: 0, y: 0 };

// A style's whole opacity, in percent: 100 for none. Most styles have none, told without reading them
function opacityIn(styleMore: string | undefined): number {
  return !styleMore?.includes('opacity:') ? 100 : (parseStyle(styleMore).opacity ?? 100);
}

// A saved brick's id from its key (`#id`), undefined for a reference
function savedId(key: string): number | undefined {
  return key.startsWith('#') ? Number(key.slice(1)) : undefined;
}

/**
 * seenThrough
 *
 * Args:    clips: a brick's clips; x, y: a board point
 * Returns: whether the brick is seen there
 */
export function seenThrough(clips: readonly ClipBox[], x: number, y: number): boolean {
  return clips.every((clip) => clipHolds(clip, x, y));
}

/**
 * seenRect
 *
 * Args:    clips: a brick's clips; box: the brick
 * Returns: the rectangle it is seen in: its own, turned, within every clip's box; undefined when
 *          none of it is seen
 */
export function seenRect(clips: readonly ClipBox[], box: Box): Rect | undefined {
  const turned = turnedBox(box);

  if (clips.length === 0) {
    return turned;
  }

  const seen = { ...turned };

  for (const clip of clips) {
    seen.minX = Math.max(seen.minX, clip.minX);
    seen.minY = Math.max(seen.minY, clip.minY);
    seen.maxX = Math.min(seen.maxX, clip.maxX);
    seen.maxY = Math.min(seen.maxY, clip.maxY);
  }

  return seen.minX < seen.maxX && seen.minY < seen.maxY ? seen : undefined;
}

/**
 * cutBy
 *
 * Args:    clips: a brick's clips; box: the brick
 * Returns: whether a part of its box is hidden: one of its corners lies outside a clip, whose
 *          outline is convex
 */
export function cutBy(clips: readonly ClipBox[], box: Box): boolean {
  if (clips.length === 0) {
    return false;
  }

  const inner = {
    x: box.x + INSET,
    y: box.y + INSET,
    width: Math.max(0, box.width - 2 * INSET),
    height: Math.max(0, box.height - 2 * INSET),
    angle: box.angle,
  };

  return corners(inner).some(({ x, y }) => !seenThrough(clips, x, y));
}

/**
 * clipPolygon
 *
 * Args:    clips: a brick's clips; from: a convex polygon, clockwise on the screen, to cut; the
 *          first clip's outline when left out
 * Returns: the polygon seen through them all, its corners' arcs in CORNER_POINTS steps; empty when
 *          nothing is
 * Purpose: what the browser clips a text to, and a page card's tile: the clips are convex, so each
 *          cuts the polygon left by the one before by its own edges (Sutherland–Hodgman)
 */
export function clipPolygon(
  clips: readonly ClipBox[],
  from?: readonly { x: number; y: number }[],
): { x: number; y: number }[] {
  if (hiddenBy(clips)) {
    return [];
  }

  const first = clips[0];
  let left = from ? [...from] : first ? polygonOf(first) : [];

  for (const clip of from ? clips : clips.slice(1)) {
    const edges = polygonOf(clip);

    for (let e = 0; e < edges.length && left.length > 0; e += 1) {
      const a = edges[e] ?? { x: 0, y: 0 };
      const b = edges[(e + 1) % edges.length] ?? a;
      // Clockwise on the screen: inside is on the right of each edge
      const side = (p: { x: number; y: number }): number =>
        (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      const next: { x: number; y: number }[] = [];

      for (let i = 0; i < left.length; i += 1) {
        const p = left[i] ?? a;
        const q = left[(i + 1) % left.length] ?? a;
        const dp = side(p);
        const dq = side(q);

        if (dp >= 0) {
          next.push(p);
        }

        if (dp >= 0 !== dq >= 0) {
          const t = dp / (dp - dq);
          next.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        }
      }

      left = next;
    }
  }

  return left.length < 3 ? [] : left;
}

// A clip's outline as a polygon, clockwise on the screen from its top left
function polygonOf(clip: ClipBox): { x: number; y: number }[] {
  const { minX, minY, maxX, maxY, radius } = clip;

  if (radius <= 0) {
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }

  const [tl, tr, br, bl] = clip.corners ?? [radius, radius, radius, radius];
  const centres = [
    { x: minX + tl, y: minY + tl, r: tl },
    { x: maxX - tr, y: minY + tr, r: tr },
    { x: maxX - br, y: maxY - br, r: br },
    { x: minX + bl, y: maxY - bl, r: bl },
  ];

  return centres.flatMap(({ x, y, r }, quarter) =>
    // A square corner is one point
    Array.from({ length: r === 0 ? 1 : CORNER_POINTS + 1 }, (_, i) => {
      const angle = Math.PI + (quarter + i / CORNER_POINTS) * (Math.PI / 2);
      return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
    }),
  );
}
