// The live layer's bricks (docs/specs/live-layer.md, Front): the bricks changed since the chunks
// were baked, drawn over them from their own buffer, while their baked copies are hidden in their
// chunks (their size set to zero in the chunk's instances, their bytes kept to put back). A
// brick's rank in the depth buffer is its order (docs/specs/stacking-order.md), live or baked, so a
// live brick needs nothing from its chunk to be drawn in its place. This is the layer's bookkeeping, on the
// CPU: the renderer sends its buffer and the chunks it touched to the GPU (board-renderer.ts). A
// stroke (docs/specs/pencil.md) is hidden in its chunk's strip too (its vertices' kind set to
// KIND_HIDDEN), and its live copy drawn by the renderer's live strip, built again when
// `strokesDirty` says a live stroke changed. The frames with an inside (docs/specs/insides.md) are
// listed from the chunks and the live bricks, for the page to find each compact frame's region.
import {
  BORDER_HALVES,
  borderHalves,
  NO_IMAGE,
  NO_SHADOW,
  textBand,
  TEXT_SIZES,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  type ChunkExtras,
  type ChunkParents,
  CHUNK_SIZE,
  letteringOf,
  NO_IMAGE_INDEX,
  PLACING_ABSOLUTE,
  PLACING_CLIP,
  PLACING_HIDDEN,
  shapeAlign,
  shapeBytes,
  styleOf,
  styleParts,
} from '@applied/contracts/chunk';
import { STROKE_HIGHLIGHTER, toBase64 } from '@applied/contracts/stroke';
import { parseStyle } from '@applied/contracts/style-more';
import { LIVE_INSTANCE_BYTES } from './board-bricks.js';
import { ClipTable, type ClipBox } from './clips.js';
import {
  extraFieldsAt,
  extraIndexAt,
  groupsAt,
  iconNameAt,
  insideAtIndex,
  layoutAtIndex,
  parentAtIndex,
  textAt,
  textColorAt,
  type ChunkIcons,
  type ChunkImages,
  type ChunkInsides,
  type ChunkLayouts,
  type ChunkTextColors,
  type GroupBlock,
  type TextBlock,
} from './chunk-load.js';
import { FrameChildren } from './frame-children.js';
import type { InsideFrame } from './insides.js';
import {
  ANGLE_OFFSET,
  angleAt,
  angleStep,
  borderHalvesAt,
  chunkKey,
  fillFlags,
  FILL_OFFSET,
  BORDER_OFFSET,
  GROUP_FLAG,
  LOCKED_FLAG,
  INSTANCE_BYTES,
  letteringAt,
  lineColorAt,
  lineColorOf,
  LOOK_OFFSET,
  lookAt,
  lookHalves,
  SHADOW_OFFSET,
  shapeAt,
  effectFlags,
} from './gpu-layout.js';
import type { LargeBricks } from './large-bricks.js';
import { codeOf, databaseCode, holdsPlot } from './plot-code.js';
import type { Rect } from './rect.js';
import { KIND_HIDDEN, setStrokeKind, type ChunkStrokes } from './stroke-shape.js';
import { drawnStyled } from './styled-bricks.js';

// The floats of a live instance, and those of a chunk's
const LIVE_FLOATS = LIVE_INSTANCE_BYTES / 4;
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// The live bricks the buffer holds at first; it doubles when full
const FIRST_CAPACITY = 64;

const NO_CLIPS: readonly ClipBox[] = [];

/**
 * BakedChunk
 *
 * Usage:  a chunk on the GPU, as the live layer sees it: its instances (changed in place to hide
 * a brick), its bricks' ids, texts, strokes' points and orders in drawing order (by order, then
 * id; the last brick's order is the chunk's top), the bricks' indices by increasing id (byId,
 * for a search), its strokes' strips (changed in place to hide a stroke) and its bricks' groups.
 */
export interface BakedChunk {
  key: string;
  cx: number;
  cy: number;
  instances: ArrayBuffer;
  ids: Uint32Array;
  texts: TextBlock;
  points?: TextBlock | undefined;
  strokes?: ChunkStrokes | undefined;
  order: Uint32Array;
  byId: Uint32Array;
  groups?: GroupBlock | undefined;
  images?: ChunkImages | undefined;
  icons?: ChunkIcons | undefined;
  insides?: ChunkInsides | undefined;
  layouts?: ChunkLayouts | undefined;
  extras?: ChunkExtras | undefined;
  textColors?: ChunkTextColors | undefined;
  large?: LargeBricks | undefined;
  parents?: ChunkParents | undefined;
  /** The slot of each brick's frame in the clips' table (ClipTable.chunkSlots), none when no frame
   * holds any of them. */
  frames?: Float32Array | undefined;
  /** The places of its bricks' styles in the table of the styles, by their index (style-table.ts):
   * those drawn with one alone. */
  styles?: ReadonlyMap<number, number> | undefined;
}

/**
 * LiveBrick
 *
 * Usage:  a brick of the live layer: its key (`#id` for a saved brick, the page's reference for
 * one created and not saved yet), its id once known, its state (null once deleted), the number
 * of its last change saved (0 while none is), its rank (its order, the last known while deleted),
 * the slot of the frame it is drawn within (clips.ts, 0 for none), its style's place in the table of
 * the styles (set by the styled layer, 0 for none) and where its baked copy is hidden.
 */
export interface LiveBrick {
  key: string;
  id: number | undefined;
  fields: BrickFields | null;
  seq: number;
  rank: number;
  slot: number;
  clip: number;
  style?: number;
  hidden: Hidden | undefined;
}

// A baked copy hidden: its chunk, its index there, its width and height to put back
interface Hidden {
  chunk: BakedChunk;
  index: number;
  width: number;
  height: number;
}

/**
 * LiveLayer
 *
 * Usage:  addChunk() and removeChunk() as chunks reach and leave the GPU; put() and remove() as
 *         bricks change and go back into their chunks; then, before a frame, `instances` and
 *         `count` (positions from `origin`) and the chunks changed since takeChangedChunks().
 */
export class LiveLayer {
  /** The live bricks, LIVE_INSTANCE_BYTES each, the first `count` drawn. */
  instances = new Float32Array(FIRST_CAPACITY * LIVE_FLOATS);
  count = 0;
  /** Whether `instances` changed since the last frame. */
  dirty = false;
  /** Whether the bricks' texts changed since the last frame (a text, a size, a place). */
  textsDirty = false;
  /** Whether a live stroke changed since the renderer last built their strip. */
  strokesDirty = false;
  /** The live layer's origin, a chunk's corner: its positions are from there. */
  origin = { x: 0, y: 0 };

  private editedKey: string | undefined;

  /** The brick whose text is being edited: its drawn text left out (the text field shows it). */
  get edited(): string | undefined {
    return this.editedKey;
  }

  set edited(key: string | undefined) {
    if (key !== this.editedKey) {
      this.editedKey = key;
      this.textsDirty = true;
    }
  }

  private readonly bricks = new Map<string, LiveBrick>();
  private readonly byId = new Map<number, LiveBrick>();
  // The brick in each slot, in slot order
  private slots: LiveBrick[] = [];
  private readonly chunks = new Map<string, BakedChunk>();
  // The one bakedFields() found its last brick in
  private lastRead: BakedChunk | undefined;
  private readonly changedChunks = new Set<string>();

  /**
   * The edits made to the layer so far (an instance or a chunk's to send), and those on the GPU:
   * the renderer calls markSent() once it sent them.
   */
  edits = 0;
  sentEdits = 0;
  /** The edits that touched a frame: the table of insides is read again when they change. */
  frameEdits = 0;

  /** Whether every edit so far is on the GPU. */
  get sent(): boolean {
    return this.sentEdits === this.edits;
  }

  /** The instances and the chunks changed are on the GPU, up to the last edit. */
  markSent(): void {
    this.sentEdits = this.edits;
  }

  /** Grows whenever a chunk reaches or leaves the GPU: what is read from the chunks is kept until then. */
  chunkVersion = 0;
  /** The frames with a layout (docs/specs/container-layout.md): how many the chunks on the GPU
   * hold, and the keys of the live bricks that have one, kept as they come so a batch asks in O(1)
   * whether any layout may be touched. */
  chunkLayouts = 0;
  readonly layoutKeys = new Set<string>();
  /** What each frame holds (docs/specs/layouts-without-limits.md, step 2). */
  private readonly children = new FrameChildren();
  /** The frames, and which clip what they hold (step 3). */
  readonly clips = new ClipTable();
  // The bricks a drag holds, drawn whole
  private held: ReadonlySet<string> | undefined;

  /** The live bricks. */
  get all(): IterableIterator<LiveBrick> {
    return this.bricks.values();
  }

  /**
   * boundsWith
   *
   * Args:    bounds: a rectangle, undefined for none; of: whether a place is of what is asked about
   * Returns: the rectangle holding it and the live bricks there, undefined when there is neither
   */
  boundsWith(bounds: Rect | undefined, of: (x: number, y: number) => boolean): Rect | undefined {
    let all = bounds;

    for (const { fields } of this.bricks.values()) {
      if (fields && of(fields.x, fields.y)) {
        const { x, y, width, height } = fields;
        all = {
          minX: Math.min(all?.minX ?? x, x),
          minY: Math.min(all?.minY ?? y, y),
          maxX: Math.max(all?.maxX ?? x, x + width),
          maxY: Math.max(all?.maxY ?? y, y + height),
        };
      }
    }

    return all;
  }

  /** The number of live bricks, deleted ones included. */
  get size(): number {
    return this.bricks.size;
  }

  /** The live bricks drawn, one a slot (the pictures' layer draws the images among them). */
  get drawn(): readonly LiveBrick[] {
    return this.slots;
  }

  /** The loaded chunks. */
  get loadedChunks(): IterableIterator<BakedChunk> {
    return this.chunks.values();
  }

  /** How far the loaded chunks' large bricks reach, by chunk key, those with none left out
   * (docs/specs/layouts-without-limits.md). */
  readonly largeReaches = new Map<string, Rect>();

  /** The loaded chunks with large bricks. */
  *largeChunks(): IterableIterator<BakedChunk> {
    for (const key of this.largeReaches.keys()) {
      const chunk = this.chunks.get(key);

      if (chunk) {
        yield chunk;
      }
    }
  }

  /** The loaded chunk at (cx, cy), if any. */
  chunkAt(cx: number, cy: number): BakedChunk | undefined {
    return this.chunks.get(chunkKey(cx, cy));
  }

  /**
   * childrenOf
   *
   * Args:    frame: the keys a frame is known by; id: its id, once it is saved
   * Returns: the keys of the bricks the page holds that say they are in it: the live ones as they
   *          are now, the baked ones that are not live
   */
  childrenOf(frame: readonly string[], id: number | undefined): string[] {
    const keys: string[] = [];

    for (const key of frame) {
      for (const child of this.children.liveIn(key)) {
        keys.push(child);
      }
    }

    if (id !== undefined) {
      for (const child of this.children.bakedIn(id)) {
        if (!this.byId.has(child)) {
          keys.push(keyOf(child));
        }
      }
    }

    return keys;
  }

  /** Whether the page holds any brick with pins (docs/specs/inspector-looks.md, item 18). */
  get anyPinned(): boolean {
    return this.children.anyPinned;
  }

  /** The keys of the hidden bricks the page holds: the live ones as they are now, the baked ones that
   * are not live. */
  *hiddenBricks(): IterableIterator<string> {
    yield* this.children.hiddenKeys;

    for (const id of this.children.hiddenIds) {
      if (!this.byId.has(id)) {
        yield keyOf(id);
      }
    }
  }

  /** Grows when a frame gains or loses a brick, which frames clip changes, or a brick is hidden or
   * shown: which arrows lie in a frame that clips, or on a hidden brick, is told again then. */
  get holding(): number {
    return this.children.version + this.clips.structure;
  }

  /**
   * hold
   *
   * Args:    keys: the bricks a drag moves, undefined once it is over
   * Purpose: they are drawn whole while they are dragged, whatever frame they came from
   *          (docs/specs/layouts-without-limits.md, step 3)
   */
  hold(keys: ReadonlySet<string> | undefined): void {
    if (keys === this.held) {
      return;
    }

    const touched = [...(this.held ?? []), ...(keys ?? [])];
    this.held = keys;
    this.clips.hold(keys);

    for (const key of new Set(touched)) {
      const brick = this.bricks.get(key);

      if (brick) {
        this.clips.setFrame(key, brick.fields);
        this.writeSlot(brick);
        this.textsDirty = true;
        this.strokesDirty ||= isStroke(brick.fields);
      }
    }
  }

  /**
   * clipsAt
   *
   * Args:    key: a brick's; brick: the frame it is in, and whether it is hidden
   * Returns: the outlines it is seen through, the innermost first; none for most
   */
  clipsAt(
    key: string,
    brick: Pick<BrickFields, 'parent' | 'hidden' | 'styleMore'>,
  ): readonly ClipBox[] {
    return this.clips.clipping === 0
      ? NO_CLIPS
      : this.clips.clipsOf(this.clips.slotFor(key, brick));
  }

  /**
   * fadeAt
   *
   * Args:    brick: a live brick by its key and its fields, or a chunk's by its chunk and index
   * Returns: the opacity it is drawn at (docs/specs/inspector-looks.md, item 8), its own times those
   *          of the frames that hold it: for what the browser draws, the shaders reading the table
   */
  fadeAt(brick: {
    key: string;
    fields?: BrickFields | undefined;
    chunk?: BakedChunk | undefined;
    index: number;
  }): number {
    if (this.clips.fading === 0) {
      return 1;
    }

    return this.clips.fadeOf(
      brick.fields
        ? this.clips.slotFor(brick.key, brick.fields)
        : (brick.chunk?.frames?.[brick.index] ?? 0),
    );
  }

  /**
   * shiftAt
   *
   * Args:    brick: a live brick by its key and its fields, or a chunk's by its chunk and index
   * Returns: how far it is drawn from where it lies by the frames that scroll in Play
   *          (docs/specs/variables-and-prefabs.md, item 37); 0 both ways for every brick on the board
   */
  shiftAt(brick: {
    key: string;
    fields?: BrickFields | undefined;
    chunk?: BakedChunk | undefined;
    index: number;
  }): { x: number; y: number } {
    return this.clips.shiftOf(
      this.clips.scrolling === 0
        ? 0
        : brick.fields
          ? this.clips.slotFor(brick.key, brick.fields)
          : (brick.chunk?.frames?.[brick.index] ?? 0),
    );
  }

  /** The outlines a brick of a loaded chunk is seen through, by its index in it. */
  clipsIn(chunk: BakedChunk, index: number): readonly ClipBox[] {
    return this.clips.clipping === 0 ? NO_CLIPS : this.clips.clipsOf(chunk.frames?.[index] ?? 0);
  }

  /** A live brick, by key. */
  get(key: string): LiveBrick | undefined {
    return this.bricks.get(key);
  }

  /** A live brick, by id. */
  byIdOf(id: number): LiveBrick | undefined {
    return this.byId.get(id);
  }

  /**
   * bakedFields
   *
   * Args:    id: a brick's
   * Returns: its state as its loaded chunk holds it (as baked, even while hidden), undefined when
   *          no loaded chunk holds it
   */
  bakedFields(id: number): BrickFields | undefined {
    // The chunk of the last one read first: those read in turn are neighbours most often, and a
    // search in every chunk, for each of a thousand bricks at each frame, shows
    const { lastRead } = this;

    if (lastRead && this.chunks.get(lastRead.key) === lastRead) {
      const index = indexOf(lastRead, id);

      if (index >= 0) {
        return this.fieldsIn(lastRead, index, id);
      }
    }

    for (const chunk of this.chunks.values()) {
      const index = chunk === lastRead ? -1 : indexOf(chunk, id);

      if (index >= 0) {
        this.lastRead = chunk;
        return this.fieldsIn(chunk, index, id);
      }
    }

    return undefined;
  }

  // A brick's state at its index in its chunk, as it was baked
  private fieldsIn(chunk: BakedChunk, index: number, id: number): BrickFields {
    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);
    const look = lookAt(shorts, index);
    const halves = borderHalvesAt(bytes, index);
    const at = index * CHUNK_FLOATS;
    const hidden = this.byId.get(id)?.hidden;
    const { border, dashed, handSized, rich } = styleParts(bytes[at * 4 + FILL_OFFSET + 3] ?? 0);
    // Its size code: the band its lettering holds, and its own size (docs/specs/free-values.md)
    const { textSize: code, align } = letteringAt(bytes, index);
    const shape = shapeAt(bytes, index);

    return {
      x: chunk.cx * CHUNK_SIZE + (floats[at] ?? 0),
      y: chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
      width: hidden?.chunk === chunk ? hidden.width : (floats[at + 2] ?? 0),
      height: hidden?.chunk === chunk ? hidden.height : (floats[at + 3] ?? 0),
      fill: bytes[at * 4 + FILL_OFFSET] ?? 0,
      color: textColorAt(bytes, index, chunk.textColors),
      border,
      dashed: dashed === 1,
      // An icon's name is kept apart from the texts (chunk-load.ts)
      text: shape === SHAPE_ICON ? iconNameAt(chunk.icons, index) : textAt(chunk.texts, index),
      textSize: textBand(code),
      align,
      shape,
      handSized: handSized === 1,
      points: chunk.points ? toBase64(pointsAt(chunk.points, index)) : '',
      order: chunk.order[index] ?? 0,
      groups: chunk.groups ? groupsAt(chunk.groups, index) : [],
      angle: angleAt(shorts, index),
      locked: ((bytes[at * 4 + BORDER_OFFSET] ?? 0) & LOCKED_FLAG) !== 0,
      image: imageOf(chunk.images, index),
      ...insideFieldsOf(chunk.insides, index),
      ...layoutFieldsOf(chunk.layouts, index),
      // As the layout: absent for today's look (docs/specs/shape-settings.md)
      ...(look === 0 ? {} : { look }),
      // Absent for a plain text, as the server sends it (docs/specs/rich-text.md)
      ...(rich === 1 ? { rich: true } : {}),
      // Absent for a preset's width, as the server sends it (docs/specs/free-values.md)
      ...((BORDER_HALVES as readonly number[]).includes(halves) ? {} : { borderWidth: halves }),
      ...(code >= TEXT_SIZES.length ? { textPx: code } : {}),
      // Absent for today's values, as the server sends them (docs/specs/figma-like-pocs.md)
      ...extraFieldsAt(chunk.extras, index),
      // Absent for a border that follows its colour (docs/specs/stroke-colour.md)
      ...(extraIndexAt(chunk.textColors, index) < 0
        ? {}
        : { strokeColor: lineColorAt(bytes, index) }),
      ...parentFieldsOf(chunk.parents, index),
    };
  }

  /**
   * insideFrames
   *
   * Returns: the frames with an inside the page holds now (docs/specs/insides.md): those its
   *          loaded chunks list, as they are live if they are, and the live ones made since;
   *          none deleted
   * Purpose: few frames have an inside, so the chunks' short lists are read whole
   */
  insideFrames(): InsideFrame[] {
    const frames: InsideFrame[] = [];
    const seen = new Set<string>();

    for (const brick of this.bricks.values()) {
      seen.add(brick.key);
      const fields = brick.fields;

      if (fields && (fields.inside ?? 0) > 0) {
        frames.push(insideFrameOf(brick.key, fields));
      }
    }

    for (const chunk of this.chunks.values()) {
      const insides = chunk.insides;

      if (!insides) {
        continue;
      }

      for (const index of insides.index) {
        const key = keyOf(chunk.ids[index] ?? 0);
        const fields = seen.has(key) ? undefined : this.bakedFields(Number(key.slice(1)));

        if (fields) {
          frames.push(insideFrameOf(key, fields));
        }
      }
    }

    return frames;
  }

  /**
   * put
   *
   * Args:
   *   - key:    the brick's key (keyOf(id), or the page's reference for a brick created)
   *   - id:     its id, if it has one
   *   - fields: its state now, null once deleted
   *   - seq:    the number of its last change saved, 0 if none is yet
   *
   * Purpose: the brick drawn as it is now, its baked copy hidden (when its chunk is loaded)
   */
  put(key: string, id: number | undefined, fields: BrickFields | null, seq: number): void {
    let brick = this.bricks.get(key);

    if ((fields?.layout ?? 0) !== 0) {
      this.layoutKeys.add(key);
    } else {
      this.layoutKeys.delete(key);
    }

    if (!brick) {
      brick = {
        key,
        id,
        fields: null,
        seq,
        rank: fields?.order ?? 0,
        slot: -1,
        clip: 0,
        style: 0,
        hidden: undefined,
      };
      this.bricks.set(key, brick);

      if (id !== undefined) {
        this.byId.set(id, brick);
        this.locate(brick);
      }
    }

    brick.rank = fields?.order ?? brick.rank;
    brick.seq = Math.max(brick.seq, seq);
    this.children.setLive(key, brick.fields?.parent, fields?.parent);
    this.children.hideLive(key, fields?.hidden === true);
    this.children.pinLive(key, fields?.layoutMore);
    this.strokesDirty ||= isStroke(brick.fields) || isStroke(fields);

    // A plot's code is asked for as it is written, not at the frame that draws it
    if (fields?.rich === true && fields.text !== brick.fields?.text && holdsPlot(fields.text)) {
      void codeOf(fields.text).ask();
    }

    if (fields?.definition) {
      void databaseCode.ask();
    }

    brick.fields = fields;
    this.clips.setFrame(key, fields);
    this.textsDirty = true;

    if (fields === null) {
      this.freeSlot(brick);
      return;
    }

    if (brick.slot < 0) {
      brick.slot = this.slots.length;
      this.slots.push(brick);
      this.grow(this.slots.length);
      this.count = this.slots.length;
    }

    this.writeSlot(brick);
  }

  /**
   * identify
   *
   * Args:    key: a brick created, by its reference; id: the id the API gave it
   * Purpose: the brick known by its id from now on (its key stays)
   */
  identify(key: string, id: number): void {
    const brick = this.bricks.get(key);

    if (brick) {
      brick.id = id;
      this.byId.set(id, brick);
      this.clips.identify(key, id);
    }
  }

  /**
   * remove
   *
   * Args:    key: a live brick's
   * Purpose: the brick leaves the live layer: its baked copy shown again, if hidden
   */
  remove(key: string): void {
    const brick = this.bricks.get(key);
    this.layoutKeys.delete(key);

    if (!brick) {
      return;
    }

    this.children.setLive(key, brick.fields?.parent, undefined);
    this.children.hideLive(key, false);
    this.children.pinLive(key, undefined);
    this.freeSlot(brick);
    const hidden = brick.hidden;
    this.show(brick);
    this.bricks.delete(key);

    // A frame back in its chunk: as it was baked
    if (hidden && brick.fields?.shape === SHAPE_FRAME && brick.id !== undefined) {
      this.clips.setFrame(keyOf(brick.id), this.bakedFields(brick.id) ?? null);
    }

    this.textsDirty = true;
    this.strokesDirty ||= isStroke(brick.fields);

    if (brick.id !== undefined) {
      this.byId.delete(brick.id);
    }
  }

  /**
   * inGroup
   *
   * Args:    group: a group's id (docs/specs/groups.md)
   * Returns: the keys of the bricks the page holds in it, at any depth: the live ones as they are
   *          now, the baked ones of the loaded chunks that are not live
   */
  inGroup(group: number): string[] {
    const keys: string[] = [];

    for (const brick of this.bricks.values()) {
      if (brick.fields?.groups.includes(group)) {
        keys.push(brick.key);
      }
    }

    for (const chunk of this.chunks.values()) {
      const groups = chunk.groups;

      // Most chunks hold no group: nothing to read
      if (!groups || groups.ids.length === 0 || !groups.ids.includes(group)) {
        continue;
      }

      for (let i = 0; i < chunk.ids.length; i++) {
        const start = groups.offsets[i] ?? 0;
        const end = groups.offsets[i + 1] ?? 0;

        if (end > start && groups.ids.subarray(start, end).includes(group)) {
          const id = chunk.ids[i] ?? 0;

          if (!this.byId.has(id)) {
            keys.push(keyOf(id));
          }
        }
      }
    }

    return keys;
  }

  /**
   * forEachChunk
   *
   * Args:    visit: called with each chunk on the GPU
   */
  forEachChunk(visit: (chunk: BakedChunk) => void): void {
    for (const chunk of this.chunks.values()) {
      visit(chunk);
    }
  }

  /**
   * addChunk
   *
   * Args:    chunk: a chunk just on the GPU
   * Purpose: the live bricks it holds hidden in it, and ranked as their baked copies
   */
  addChunk(chunk: BakedChunk): void {
    const old = this.chunks.get(chunk.key);

    if (old) {
      this.children.removeChunk(old.ids, old.parents);
    }

    this.children.addChunk(chunk.ids, chunk.parents);
    this.clips.addChunk(chunk, (id) => this.byId.has(id));
    this.chunkLayouts -= old?.layouts?.index.length ?? 0;
    this.chunkLayouts += chunk.layouts?.index.length ?? 0;
    this.chunks.set(chunk.key, chunk);
    this.chunkVersion += 1;

    if (chunk.large) {
      this.largeReaches.set(chunk.key, chunk.large.reach);
    } else {
      this.largeReaches.delete(chunk.key);
    }

    for (const brick of this.bricks.values()) {
      if (brick.id !== undefined && !brick.hidden) {
        this.hideIn(brick, chunk);
      }
    }
  }

  /**
   * removeChunk
   *
   * Args:    key: a chunk leaving the GPU (replaced by a newer bake, or emptied)
   * Purpose: the live bricks hidden in it no longer are (its instances go with it)
   */
  removeChunk(key: string): void {
    const gone = this.chunks.get(key);

    if (gone) {
      this.children.removeChunk(gone.ids, gone.parents);
    }

    this.chunkLayouts -= gone?.layouts?.index.length ?? 0;
    this.chunks.delete(key);
    this.largeReaches.delete(key);
    this.chunkVersion += 1;
    this.changedChunks.delete(key);

    for (const brick of this.bricks.values()) {
      if (brick.hidden?.chunk.key === key) {
        brick.hidden = undefined;
      }
    }
  }

  /**
   * setOrigin
   *
   * Args:    x, y: a board point (the view's centre)
   * Purpose: the origin moved to its chunk's corner, every live brick written again from there,
   * so float32 keeps their places exact near the view; nothing when it is the same chunk
   */
  setOrigin(x: number, y: number): void {
    const origin = {
      x: Math.floor(x / CHUNK_SIZE) * CHUNK_SIZE,
      y: Math.floor(y / CHUNK_SIZE) * CHUNK_SIZE,
    };

    if (origin.x === this.origin.x && origin.y === this.origin.y) {
      return;
    }

    this.origin = origin;
    this.slots.forEach((brick) => {
      this.writeSlot(brick);
    });
    this.textsDirty = true;
    this.strokesDirty = true;
  }

  /**
   * takeChangedChunks
   *
   * Returns: the keys of the chunks whose instances changed since the last call (a brick hidden
   * or shown again), to send to the GPU and to build their texts again
   */
  takeChangedChunks(): string[] {
    const keys = [...this.changedChunks];
    this.changedChunks.clear();
    return keys;
  }

  // The brick's baked copy found in a loaded chunk, hidden
  private locate(brick: LiveBrick): void {
    for (const chunk of this.chunks.values()) {
      if (this.hideIn(brick, chunk)) {
        return;
      }
    }
  }

  // The brick hidden in this chunk if it holds it; whether it does
  private hideIn(brick: LiveBrick, chunk: BakedChunk): boolean {
    const index = brick.id === undefined ? -1 : indexOf(chunk, brick.id);

    if (index < 0) {
      return false;
    }

    const floats = new Float32Array(chunk.instances);
    const at = index * CHUNK_FLOATS;
    brick.hidden = { chunk, index, width: floats[at + 2] ?? 0, height: floats[at + 3] ?? 0 };
    floats[at + 2] = 0;
    floats[at + 3] = 0;
    hideStroke(chunk, index, true);
    this.strokesDirty ||= isStroke(brick.fields);
    this.changedChunks.add(chunk.key);
    this.edits += 1;
    this.writeSlot(brick);
    this.textsDirty = true;

    return true;
  }

  // The brick's baked copy shown again
  private show(brick: LiveBrick): void {
    const hidden = brick.hidden;

    if (!hidden || !this.chunks.has(hidden.chunk.key)) {
      return;
    }

    const floats = new Float32Array(hidden.chunk.instances);
    floats[hidden.index * CHUNK_FLOATS + 2] = hidden.width;
    floats[hidden.index * CHUNK_FLOATS + 3] = hidden.height;
    hideStroke(hidden.chunk, hidden.index, false);
    brick.hidden = undefined;
    this.changedChunks.add(hidden.chunk.key);
    this.edits += 1;
    this.frameTouched(brick);
  }

  // The brick's slot given up: the last slot's brick moved into it
  private freeSlot(brick: LiveBrick): void {
    if (brick.slot < 0) {
      return;
    }

    const last = this.slots.pop();

    if (last && last !== brick) {
      last.slot = brick.slot;
      this.slots[brick.slot] = last;
      this.writeSlot(last);
    }

    brick.slot = -1;
    this.count = this.slots.length;
    this.dirty = true;
    this.edits += 1;
    this.frameTouched(brick);
  }

  // Room for this many bricks
  private grow(needed: number): void {
    if (needed * LIVE_FLOATS <= this.instances.length) {
      return;
    }

    const grown = new Float32Array(this.instances.length * 2);
    grown.set(this.instances);
    this.instances = grown;
  }

  // A brick's slot written: its place from the origin, size, fill, style and rank
  private writeSlot(brick: LiveBrick): void {
    const fields = brick.fields;

    if (brick.slot < 0 || !fields) {
      return;
    }

    brick.clip = this.clips.slotFor(brick.key, fields);
    writeLiveInstance(this.instances, brick.slot, fields, this.origin, brick.rank, brick.clip);
    this.dirty = true;
    this.edits += 1;
    this.frameTouched(brick);
  }

  // A frame or a page card changed, shown, hidden or gone: the table of cards may change with it
  // (docs/specs/page-cards-tile.md); any other brick leaves it as it is, so an edit of 1 000
  // bricks a frame does not read them all again
  private frameTouched(brick: LiveBrick): void {
    if (!brick.fields || brick.fields.shape === SHAPE_FRAME || brick.fields.shape === SHAPE_CARD) {
      this.frameEdits += 1;
    }
  }
}

/**
 * writeLiveInstance
 *
 * Args:
 *   - instances: live bricks, LIVE_INSTANCE_BYTES each
 *   - slot:      the instance to write
 *   - fields:    the brick
 *   - origin:    the point the instances' places are taken from, on the board
 *   - rank:      its rank in the drawing order (its order)
 *   - clip:      the slot of the frame it is drawn within (clips.ts), 0 for none
 * Purpose: one brick written as the bricks' shader reads it: its place from the origin, size,
 * fill, colour, lettering, style, angle, look and rank. The live layer writes its bricks so, and
 * the brick being drawn with a shape's tool is shown so (board-renderer.ts), the bricks' own
 * shader drawing it as the brick it will be, whatever its shape and look.
 */
export function writeLiveInstance(
  instances: Float32Array<ArrayBuffer>,
  slot: number,
  fields: BrickFields,
  origin: { x: number; y: number },
  rank: number,
  clip = 0,
): void {
  const at = slot * LIVE_FLOATS;
  instances[at] = fields.x - origin.x;
  instances[at + 1] = fields.y - origin.y;
  instances[at + 2] = fields.width;
  instances[at + 3] = fields.height;
  const bytes = new Uint8Array(instances.buffer, at * 4 + FILL_OFFSET, 4);
  bytes[0] = fields.fill;
  // The line's, as in a chunk's instance; the text's is read from the fields
  bytes[1] = lineColorOf(fields);
  // A free text's or a frame's style holds a rectangle, its lettering says what it is, as in a
  // chunk; a stroke's says it is drawn apart
  const { free, frame, apart, bits } = shapeBytes(fields.shape);
  bytes[2] = letteringOf(
    fields.textSize,
    shapeAlign(fields.shape, fields.align),
    free,
    frame,
    apart,
  );
  bytes[3] = styleOf(
    fields.border,
    fields.dashed ? 1 : 0,
    0,
    bits,
    fields.handSized ? 1 : 0,
    fields.rich === true ? 1 : 0,
  );
  const shadow = fields.shadow ?? NO_SHADOW;
  // The angle, then the border's width in half units with the lock (docs/specs/lock.md), the
  // picture's and the shadow's marks (docs/specs/shadow-and-image-fill.md) and the
  // text's own size in units, 0 for its preset's (docs/specs/free-values.md)
  new Uint16Array(instances.buffer, at * 4 + ANGLE_OFFSET, 2).set([
    angleStep(fields.angle),
    borderHalves(fields.border, fields.borderWidth) |
      (fields.locked ? LOCKED_FLAG : 0) |
      fillFlags(
        fields.shape,
        fields.image !== NO_IMAGE,
        shadow,
        drawnStyled(fields.shape, fields.look ?? 0, parseStyle(fields.styleMore)),
      ) |
      effectFlags(fields.shape, fields.image !== NO_IMAGE, fields.styleMore) |
      (fields.definition ? GROUP_FLAG : 0) |
      ((fields.textPx ?? 0) << 8),
  ]);
  // The look (docs/specs/shape-settings.md, more-shapes.md)
  new Uint16Array(instances.buffer, at * 4 + LOOK_OFFSET, 2).set(lookHalves(fields.look ?? 0));
  // The shadow, read by the shadows' pass (docs/specs/shadow-and-image-fill.md)
  new Uint32Array(instances.buffer, at * 4 + SHADOW_OFFSET, 1)[0] = shadow;
  instances[at + CHUNK_FLOATS] = rank;
  instances[at + CHUNK_FLOATS + 1] = clip;
}

/**
 * keyOf
 *
 * Args:    id: a brick's
 * Returns: its key in the live layer
 */
export function keyOf(id: number): string {
  return `#${String(id)}`;
}

// A baked frame's inside and its scale, as its chunk lists them; nothing for a brick with none, so
// its fields stay those of every brick before the insides
function insideFieldsOf(
  insides: ChunkInsides | undefined,
  index: number,
): { inside?: number; insideScale?: number } {
  const { inside, scale } = insideAtIndex(insides, index);
  return inside === 0 ? {} : { inside, insideScale: scale };
}

// A baked frame's layout, as its chunk lists it; nothing for a brick with none, so its fields stay
// those of every brick before the layouts (docs/specs/container-layout.md)
function layoutFieldsOf(layouts: ChunkLayouts | undefined, index: number): { layout?: number } {
  const layout = layoutAtIndex(layouts, index);
  return layout === 0 ? {} : { layout };
}

// The frame holding a baked brick, whether its layout leaves it where it is, whether it clips what it
// holds, its layout settings' text, whether it is hidden, its name, its look's settings and what a
// table, an enum or a group holds (docs/specs/database-diagram.md), as its chunk lists them;
// nothing for a brick with none of them (docs/specs/layouts-without-limits.md, steps 2 to 4;
// docs/specs/layers-and-modes.md)
function parentFieldsOf(
  parents: ChunkParents | undefined,
  index: number,
): Pick<
  BrickFields,
  'absolute' | 'clip' | 'layoutMore' | 'hidden' | 'name' | 'styleMore' | 'definition'
> & {
  parent?: number;
} {
  const at = parentAtIndex(parents, index);

  if (at < 0) {
    return {};
  }

  const parent = parents?.id[at] ?? 0;
  const placing = parents?.placing[at] ?? 0;
  const layoutMore = parents?.more[at] ?? '';
  const name = parents?.name[at] ?? '';
  const styleMore = parents?.style[at] ?? '';
  const definition = parents?.definition[at] ?? '';

  return {
    ...(parent === 0 ? {} : { parent }),
    ...((placing & PLACING_ABSOLUTE) === 0 ? {} : { absolute: true }),
    ...((placing & PLACING_CLIP) === 0 ? {} : { clip: true }),
    ...(layoutMore === '' ? {} : { layoutMore }),
    ...((placing & PLACING_HIDDEN) === 0 ? {} : { hidden: true }),
    ...(name === '' ? {} : { name }),
    ...(styleMore === '' ? {} : { styleMore }),
    ...(definition === '' ? {} : { definition }),
  };
}

// A portal's frame, as the table of portals reads it (docs/specs/portals.md)
function insideFrameOf(key: string, fields: BrickFields): InsideFrame {
  return {
    key,
    inside: fields.inside ?? 0,
    x: fields.x,
    y: fields.y,
    width: fields.width,
    height: fields.height,
    title: fields.text,
    fill: fields.fill,
  };
}

// A baked brick's image's hash, NO_IMAGE for a brick that is not one (docs/specs/images.md)
function imageOf(images: ChunkImages | undefined, index: number): string {
  const image = images?.index[index] ?? NO_IMAGE_INDEX;
  return image === NO_IMAGE_INDEX ? NO_IMAGE : (images?.hashes[image] ?? NO_IMAGE);
}

/**
 * isImage
 *
 * Args:    fields: a brick's state, or null once deleted
 * Returns: whether it is an image (docs/specs/images.md)
 */
export function isImage(fields: BrickFields | null | undefined): boolean {
  return fields?.shape === SHAPE_IMAGE;
}

/**
 * isIcon
 *
 * Args:    fields: a brick's state, or null once deleted
 * Returns: whether it is an icon (docs/specs/icon-library.md)
 */
export function isIcon(fields: BrickFields | null | undefined): boolean {
  return fields?.shape === SHAPE_ICON;
}

// Whether a brick's state is a stroke's
function isStroke(fields: BrickFields | null): boolean {
  return fields?.shape === SHAPE_STROKE;
}

// A stroke's points in its chunk, as bytes
function pointsAt(points: TextBlock, index: number): Uint8Array {
  return points.bytes.subarray(points.offsets[index], points.offsets[index + 1]);
}

// A baked stroke's strip hidden in its chunk's, or shown again; nothing for another brick
function hideStroke(chunk: BakedChunk, index: number, hide: boolean): void {
  const strokes = chunk.strokes;
  const from = strokes?.ranges[index * 2] ?? 0;
  const to = strokes?.ranges[index * 2 + 1] ?? 0;

  if (!strokes || !chunk.points || to <= from) {
    return;
  }

  const highlighter = pointsAt(chunk.points, index)[2] === STROKE_HIGHLIGHTER;
  const buffer = highlighter ? strokes.highlighter : strokes.pen;
  setStrokeKind(new Uint8Array(buffer), from, to, hide ? KIND_HIDDEN : highlighter ? 1 : 0);
}

// The index of an id in a chunk, -1 when absent: a binary search through its indices by id
function indexOf(chunk: BakedChunk, id: number): number {
  const { ids, byId } = chunk;
  let low = 0;
  let high = byId.length - 1;

  while (low <= high) {
    const middle = (low + high) >>> 1;
    const index = byId[middle] ?? 0;
    const value = ids[index] ?? 0;

    if (value === id) {
      return index;
    }

    if (value < id) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return -1;
}
