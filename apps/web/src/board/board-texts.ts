// The bricks' texts on the board (docs/specs/brick.md, Front): glyphs instanced from one
// distance-field font, drawn after the shapes and depth-tested against them, so a text shows only where its brick
// is on top (depth.ts, board-glyphs.ts). A chunk's texts are built a cell at a time
// (text-cells.ts), and in a cell a size at a time: a size's texts are laid out only once the
// cell is in view and that size is readable, so a view far out where only titles can be read
// (docs/specs/free-text.md) lays out the titles alone. As many as fit in BUILD_BUDGET_MS of a
// frame, one at least, the rest the next frames. Each cell keeps its texts in eight layers, one a
// size, shown only while that size is readable (text-layout.ts): a zoom changes which layers
// show, and builds the layers it makes readable, not one text again. The cells out of view are freed when more than
// KEPT_CELLS are built. A baked brick hidden by the live layer (its size zero) has no text here;
// the live layer's texts are laid out apart, a brick's glyphs kept while its text, size and
// width do not change, so a brick dragged costs a copy of its glyphs a frame, not a layout
// (docs/specs/live-layer.md). A frame's title is written in the frames' depth band (depth.ts),
// above its frame (docs/specs/frames.md). Each text is in its brick's font and line height
// (docs/specs/typography.md); the glyphs of several families lie on several atlas pages
// (glyph-pages.ts): a cell keeps the pages its glyphs lie on, says each frame that it draws them,
// and is built again when one was emptied for other glyphs while it was out of view. A text whose
// face is not loaded yet (face-loads.ts) is left out, and added to its cell once it is.
import {
  FRAME_TITLE_GAP,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_ICON,
  borderHalves,
  insideAt,
  textBand,
  textSizeCode,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { Container, type Geometry, type Mesh, type Shader } from 'pixi.js';
import {
  createGlyphMesh,
  createGlyphsKit,
  setGlyphs,
  setGlyphsZoom,
  type GlyphsKit,
} from './board-glyphs.js';
import type { BrickFont } from './brick-font.js';
import type { ChunkExtras } from '@applied/contracts/chunk';
import {
  extraIndexAt,
  hasText,
  textAt,
  textColorAt,
  type ChunkTextColors,
  type LoadedChunk,
  type TextBlock,
  parentAtIndex,
} from './chunk-load.js';
import {
  angleAt,
  chunkKey,
  INSTANCE_BYTES,
  letteringAt,
  borderHalvesAt,
  lineColorAt,
  lineColorOf,
  lookAt,
  richAt,
  shapeAt,
  textBandAt,
} from './gpu-layout.js';
import type { Place } from './levels.js';
import type { Rect } from './rect.js';
import { cellInView, textCells } from './text-cells.js';
import type { LargeBricks } from './large-bricks.js';
import type { LiveLayer } from './live-layer.js';
import { GLYPH_FLOATS, GLYPH_RANK, GLYPH_U0, titleTurn, writeGlyphs } from './text-glyphs.js';
import { layoutText, readable } from './text-layout.js';
import { parseStyle } from '@applied/contracts/style-more';
import type { ChunkParents } from '@applied/contracts/chunk';

// The time a frame may spend building texts, as it may uploading chunks
const BUILD_BUDGET_MS = 4;

// The cells kept built while out of view, for a view that comes back
const KEPT_CELLS = 64;

// The text sizes, S to Display (docs/specs/free-text.md); the largest is read first as the view
// zooms in
const SIZES = [0, 1, 2, 3, 4, 5, 6, 7];
const LARGEST = 7;

// A chunk's texts: its instances and texts as they arrived, its cells once first needed, and
// the cells built
interface ChunkTexts {
  container: Container;
  instances: ArrayBuffer;
  texts: TextBlock;
  order: Uint32Array;
  // Its bricks' fonts and line heights, for those that have one
  extras: ChunkExtras | undefined;
  // Its texts' colours its instances do not hold (docs/specs/stroke-colour.md)
  textColors: ChunkTextColors | undefined;
  // Its bricks' looks past their columns (docs/specs/inspector-looks.md), for those that have one
  parents: ChunkParents | undefined;
  // Its large bricks, whose texts are a cell of their own
  large: LargeBricks | undefined;
  // The slots of their bricks' frames, when some are in one (clips.ts)
  frames: Float32Array | undefined;
  // Its texts by cell, a map a size, made once that size is first readable in view
  cells: (Map<number, number[]> | undefined)[];
  built: Map<number, BuiltCell>;
  // The largest size of its texts (NO_TEXT for none): out of view until that size is readable
  largest: number;
}

// The largest size of a chunk or board with no text
const NO_TEXT = -1;

// The largest size of the chunk's texts, or NO_TEXT
function largestSize(instances: ArrayBuffer, texts: TextBlock): number {
  const bytes = new Uint8Array(instances);
  let largest = NO_TEXT;

  for (let i = 0; i < texts.offsets.length - 1; i++) {
    if (hasText(texts, i)) {
      largest = Math.max(largest, textBandAt(bytes, i));
    }
  }

  return largest;
}

// Whether a live brick has a text these layers draw: an icon's is its name, never drawn
// (docs/specs/icon-library.md); a page card's is in its tile (docs/specs/page-cards-tile.md)
function isLettered(fields: BrickFields): boolean {
  return fields.text !== '' && fields.shape !== SHAPE_ICON && fields.shape !== SHAPE_CARD;
}

// Whether a text of the largest size given may be read at this scale; never with no text
function readableUpTo(largest: number, scale: number): boolean {
  return largest !== NO_TEXT && readable(largest, scale);
}

// A cell's texts of one size: their layer, whether it is built, how many texts it holds; those
// left out for a face not loaded yet, and the faces they wait for, a bit a face
interface SizeLayer {
  layer: Container;
  built: boolean;
  count: number;
  waiting: number[];
  faces: number;
}

// A cell met: a layer a size, its meshes, the frame it was last in view; the atlas pages its glyphs
// lie on, a bit a page, how many pages had been emptied when the first was written, and whether
// some glyph found no room on them
interface BuiltCell {
  container: Container;
  sizes: SizeLayer[];
  meshes: Mesh<Geometry, Shader>[];
  seen: number;
  pages: number;
  emptied: number;
  missed: boolean;
}

// A live brick's glyphs around its centre, the layer of its size, and the atlas pages they lie on
interface LiveGlyphs {
  size: number;
  glyphs: Float32Array;
  pages: number;
}

/**
 * TextFrame
 *
 * Usage:  what update() did: the texts shown, and whether cells are left to build (another frame
 * is needed).
 */
export interface TextFrame {
  drawn: number;
  pending: boolean;
}

/**
 * BoardTexts
 *
 * Usage:  `layer` goes after the bricks; add() each chunk as it arrives, setFont() once the font
 * is ready, update() every frame with the chunks drawn.
 */
export class BoardTexts {
  readonly layer = new Container();
  private font: BrickFont | undefined;
  private kit: GlyphsKit | undefined;
  private readonly chunks = new Map<string, ChunkTexts>();
  private builtCells = 0;
  private frame = 0;
  // The largest size of the board's texts: a board without titles wants no text, nor its font,
  // before its own sizes are readable
  private largest = NO_TEXT;
  // The largest size of the live bricks' texts, and the layer's edits when it was read
  private liveLargest = NO_TEXT;
  private liveRead = -1;
  // The live layer's texts: a layer a size, its mesh once it has glyphs, and each brick's glyphs
  // around its centre, by what they depend on
  private readonly live = new Container();
  private readonly liveSizes = SIZES.map(() => ({
    layer: new Container(),
    mesh: undefined as Mesh<Geometry, Shader> | undefined,
    count: 0,
  }));
  private liveGlyphs = new Map<string, LiveGlyphs>();
  private liveBuilt = false;
  // The atlas pages the live texts' glyphs lie on, and how many had been emptied when written
  private livePages = 0;
  private liveEmptied = 0;
  // Whether some glyph of theirs found no room on the pages
  private liveMissed = false;
  // The faces not loaded yet that some of them wait for, a bit a face
  private liveFaces = 0;

  constructor() {
    this.live.addChild(...this.liveSizes.map(({ layer }) => layer));
    this.layer.addChild(this.live);
  }

  /**
   * wanted
   *
   * Args:    scale: screen pixels per board unit; live: the live layer
   * Returns: whether a text may be read at this scale, of a chunk or of a live brick (a page just
   *          written has no chunk yet): the font is needed from then on, and this asked no more
   */
  wanted(scale: number, live: LiveLayer): boolean {
    if (readableUpTo(this.largest, scale)) {
      return true;
    }

    if (live.edits !== this.liveRead) {
      this.liveRead = live.edits;
      this.liveLargest = NO_TEXT;

      for (const { fields } of live.all) {
        if (fields && isLettered(fields)) {
          this.liveLargest = Math.max(
            this.liveLargest,
            textBand(textSizeCode(fields.textSize, fields.textPx)),
          );
        }
      }
    }

    return readableUpTo(this.liveLargest, scale);
  }

  /** The font, once its first face is ready: no text is drawn before. */
  setFont(font: BrickFont): void {
    this.font = font;
    this.kit = createGlyphsKit();
  }

  /**
   * add
   *
   * Args:    place: the chunk; chunk: what it holds: its bricks in the GPU layout; their texts;
   *          their orders, their ranks (docs/specs/stacking-order.md); the fonts and line heights of
   *          those that have one (docs/specs/typography.md); the text colours of those whose border
   *          has its own (docs/specs/stroke-colour.md); its large bricks
   *          (docs/specs/layouts-without-limits.md); frames: the slots of their frames (clips.ts)
   * Purpose: keeps the chunk's texts, to build when they come into view
   */
  add(
    place: Place,
    {
      instances,
      texts,
      order,
      extras,
      textColors,
      large,
      parents,
    }: Pick<
      LoadedChunk,
      'instances' | 'texts' | 'order' | 'extras' | 'textColors' | 'large' | 'parents'
    >,
    frames?: Float32Array,
  ): void {
    this.remove(chunkKey(place.cx, place.cy));
    const container = new Container();
    container.visible = false;
    this.layer.addChild(container);
    this.chunks.set(chunkKey(place.cx, place.cy), {
      container,
      instances,
      texts,
      order,
      extras,
      textColors,
      parents,
      large,
      frames,
      cells: SIZES.map(() => undefined),
      built: new Map(),
      largest: largestSize(instances, texts),
    });
    this.findLargest();
  }

  // The board's largest size, from its chunks'
  private findLargest(): void {
    this.largest = NO_TEXT;

    for (const chunk of this.chunks.values()) {
      this.largest = Math.max(this.largest, chunk.largest);
    }
  }

  /**
   * remove
   *
   * Args:    key: a chunk leaving the GPU
   * Purpose: its texts freed
   */
  remove(key: string): void {
    const chunk = this.chunks.get(key);

    if (!chunk) {
      return;
    }

    this.freeChunkCells(chunk);
    chunk.container.destroy({ children: true });
    this.chunks.delete(key);
    this.findLargest();
  }

  /**
   * invalidate
   *
   * Args:    key: a chunk whose bricks changed (one hidden or shown again by the live layer)
   * Purpose: its built cells freed, built again when next in view
   */
  invalidate(key: string): void {
    const chunk = this.chunks.get(key);

    if (chunk) {
      this.freeChunkCells(chunk);
    }
  }

  /**
   * updateLive
   *
   * Args:
   *   - layer: the live layer
   *   - scale: screen pixels per board unit
   *   - place: shows the live texts' container at the live layer's origin
   *
   * Returns: the live texts shown
   * Purpose: the live layer's glyphs written again when its bricks changed, each brick's laid
   * out again only when its text, size or width changed
   */
  updateLive(
    layer: LiveLayer,
    scale: number,
    place: (container: Container, x: number, y: number) => void,
  ): number {
    const { font, kit } = this;

    if (kit) {
      setGlyphsZoom(kit, scale);
    }

    if (!font || !kit || !readable(LARGEST, scale) || layer.count === 0) {
      this.live.visible = false;
      return 0;
    }

    place(this.live, layer.origin.x, layer.origin.y);

    font.pages.touch(this.livePages);

    if (
      layer.textsDirty ||
      !this.liveBuilt ||
      font.pages.stale(this.livePages, this.liveEmptied) ||
      (this.liveMissed && font.pages.roomy) ||
      (this.liveFaces & font.faces.loaded) !== 0
    ) {
      layer.textsDirty = false;
      this.liveBuilt = true;
      this.buildLive(layer, font, kit);
    }

    let shown = 0;

    this.liveSizes.forEach(({ layer: sizeLayer, count }, size) => {
      sizeLayer.visible = readable(size, scale);
      shown += sizeLayer.visible ? count : 0;
    });

    return shown;
  }

  /**
   * update
   *
   * Args:
   *   - drawn: the chunks drawn this frame
   *   - view:  the part of the board in view, in board units
   *   - scale: screen pixels per board unit
   *   - place: shows a chunk's container where its mesh is
   *
   * Returns: the texts shown, and whether cells are left to build
   */
  update(
    drawn: readonly Place[],
    view: Rect,
    scale: number,
    place: (container: Container, cx: number, cy: number) => void,
  ): TextFrame {
    this.frame += 1;

    for (const chunk of this.chunks.values()) {
      chunk.container.visible = false;
    }

    const { font, kit } = this;

    if (!font || !kit || !readableUpTo(this.largest, scale)) {
      return { drawn: 0, pending: false };
    }

    const deadline = performance.now() + BUILD_BUDGET_MS;
    let built = 0;
    let shown = 0;
    let pending = false;

    for (const { cx, cy } of drawn) {
      const chunk = this.chunks.get(chunkKey(cx, cy));

      // No size of its readable: not one cell of it is looked at
      if (!chunk || !readableUpTo(chunk.largest, scale)) {
        continue;
      }

      place(chunk.container, cx, cy);
      const local = {
        minX: view.minX - cx * CHUNK_SIZE,
        minY: view.minY - cy * CHUNK_SIZE,
        maxX: view.maxX - cx * CHUNK_SIZE,
        maxY: view.maxY - cy * CHUNK_SIZE,
      };

      // The sizes readable now, the largest first: a size's cells are made, then its texts built
      // in each cell in view, the frame's budget allowing
      for (let size = chunk.largest; size >= 0 && readable(size, scale); size--) {
        let cells = chunk.cells[size];

        if (!cells) {
          if (built > 0 && performance.now() > deadline) {
            pending = true;
            break;
          }

          cells = textCells(chunk.instances, chunk.texts, size, chunk.large);
          chunk.cells[size] = cells;
          built += 1;
        }

        for (const [index, bricks] of cells) {
          if (!cellInView(index, local, chunk.large?.reach)) {
            continue;
          }

          let cell = chunk.built.get(index);

          // Its glyphs' page emptied while it was out of view, or some that found no room where
          // there may be some now: written again
          if (
            cell &&
            cell.seen !== this.frame &&
            (font.pages.stale(cell.pages, cell.emptied) || (cell.missed && font.pages.roomy))
          ) {
            this.freeCell(cell);
            chunk.built.delete(index);
            cell = undefined;
          }

          if (!cell) {
            cell = this.meetCell(chunk, font);
            chunk.built.set(index, cell);
          }

          cell.seen = this.frame;
          font.pages.touch(cell.pages);
          const layer = cell.sizes[size];

          // Built, but for those whose face has just been loaded: these alone are added, the
          // others staying on the screen
          const late = layer?.built === true && (layer.faces & font.faces.loaded) !== 0;

          if (!layer || (layer.built && !late)) {
            continue;
          }

          if (built > 0 && performance.now() > deadline) {
            pending = true;
            continue;
          }

          this.buildSize(chunk, cell, size, late ? layer.waiting : bricks, font, kit);
          built += 1;
        }
      }

      for (const cell of chunk.built.values()) {
        if (cell.seen === this.frame) {
          shown += this.showSizes(cell, scale);
        }
      }

      for (const cell of chunk.built.values()) {
        cell.container.visible = cell.seen === this.frame;
      }
    }

    this.freeCells();

    return { drawn: shown, pending };
  }

  // A cell met in view: an empty layer a size, built when that size is readable
  private meetCell(chunk: ChunkTexts, font: BrickFont): BuiltCell {
    const container = new Container();
    const sizes = SIZES.map(() => {
      const layer = new Container();
      return { layer, built: false, count: 0, waiting: [], faces: 0 };
    });
    container.addChild(...sizes.map(({ layer }) => layer));
    chunk.container.addChild(container);
    this.builtCells += 1;

    return {
      container,
      sizes,
      meshes: [],
      seen: this.frame,
      pages: 0,
      emptied: font.pages.emptied,
      missed: false,
    };
  }

  // A cell's texts of one size, each laid out in its brick, its glyphs in that size's layer: one
  // mesh a size, and one more for those added once their face is loaded
  private buildSize(
    chunk: ChunkTexts,
    cell: BuiltCell,
    size: number,
    bricks: readonly number[],
    font: BrickFont,
    kit: GlyphsKit,
  ): void {
    const floats = new Float32Array(chunk.instances);
    const shorts = new Uint16Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const out: number[] = [];
    const { extras, textColors } = chunk;
    const { missed } = font.pages;
    const waiting: number[] = [];
    let waited = 0;
    let count = 0;
    font.pages.met = 0;

    for (const i of bricks) {
      const at = (i * INSTANCE_BYTES) / 4;
      const [x = 0, y = 0, width = 0, height = 0] = floats.subarray(at, at + 4);
      // Hidden by the live layer: drawn there; a page card's name: in its tile
      // (docs/specs/page-cards-tile.md)
      if (width === 0 || shapeAt(bytes, i) === SHAPE_CARD) {
        continue;
      }

      // Its own size, or its preset's; its layer is its band's (docs/specs/free-values.md)
      const lettering = letteringAt(bytes, i);
      const extra = extraIndexAt(extras, i);
      font.faces.missing = 0;
      const layout = layoutText(
        textAt(chunk.texts, i),
        lettering.textSize,
        width,
        height,
        font.measure,
        shapeAt(bytes, i),
        lettering.align,
        richAt(bytes, i),
        lookAt(shorts, i),
        extras?.font[extra] ?? 0,
        extras?.lineHeight[extra] ?? 0,
        parseStyle(chunk.parents?.style[parentAtIndex(chunk.parents, i)]),
      );

      if (layout.lines.length === 0) {
        continue;
      }

      const shape = shapeAt(bytes, i);
      const rank = chunk.order[i] ?? 0;
      const color = textColorAt(bytes, i, textColors);
      const angle = angleAt(shorts, at / (INSTANCE_BYTES / 4));
      const from = out.length;
      const written = writeGlyphs(
        out,
        layout,
        x + width / 2,
        y + height / 2,
        rank,
        font,
        color,
        angle,
        shape === SHAPE_FRAME
          ? { x, y: y - FRAME_TITLE_GAP, textSize: lettering.textSize, width }
          : undefined,
        chunk.frames?.[i] ?? 0,
        lineColorAt(bytes, i),
        borderHalvesAt(bytes, i) / 2,
      );

      // Laid out without one of its faces: left out, and again once it is loaded
      if (font.faces.missing !== 0) {
        out.length = from;
        waiting.push(i);
        waited |= font.faces.missing;
      } else if (written > 0) {
        count += 1;
      }
    }

    const layer = cell.sizes[size];

    // A size of the cell's: always there
    /* v8 ignore next 3 */
    if (!layer) {
      return;
    }

    layer.built = true;
    layer.count += count;
    layer.waiting = waiting;
    layer.faces = waited;

    // What it held before is as it was: it is all as fresh as this size
    if (!font.pages.stale(cell.pages, cell.emptied)) {
      cell.emptied = font.pages.emptied;
    }

    cell.pages |= font.pages.met;
    cell.missed ||= font.pages.missed > missed;

    if (out.length > 0) {
      const mesh = createGlyphMesh(kit, font.atlas, Float32Array.from(out));
      cell.meshes.push(mesh);
      layer.layer.addChild(mesh);
    }
  }

  // Shows the sizes readable at this scale; returns the texts shown
  private showSizes(cell: BuiltCell, scale: number): number {
    let shown = 0;

    cell.sizes.forEach(({ layer, built, count }, size) => {
      layer.visible = built && readable(size, scale);
      shown += layer.visible ? count : 0;
    });

    return shown;
  }

  // The live layer's glyphs: each brick's around its centre, kept by what they depend on, moved
  // to its centre and given its rank, one array a size
  private buildLive(layer: LiveLayer, font: BrickFont, kit: GlyphsKit): void {
    const lists = SIZES.map((): number[] => []);
    const counts = SIZES.map(() => 0);
    const kept = new Map<string, LiveGlyphs>();
    const { missed } = font.pages;
    // The page shown: the origin follows the view's centre
    const page = insideAt(layer.origin.x, layer.origin.y);
    this.livePages = 0;
    this.liveFaces = 0;

    if (this.liveMissed) {
      this.liveGlyphs.clear();
    }

    for (const brick of layer.all) {
      const fields = brick.fields;

      // A brick of another page is live too until the server bakes it: never on the screen with this
      // one, its glyphs would take the room of those that are
      if (
        !fields ||
        !isLettered(fields) ||
        brick.key === layer.edited ||
        insideAt(fields.x, fields.y) !== page
      ) {
        continue;
      }

      // Its own size, or its preset's; its layer is its band's (docs/specs/free-values.md)
      const code = textSizeCode(fields.textSize, fields.textPx);
      const border = borderHalves(fields.border, fields.borderWidth) / 2;
      const key = `${String(fields.color)}|${String(lineColorOf(fields))}|${String(border)}|${String(code)}|${String(fields.align)}|${String(fields.shape)}|${String(fields.look ?? 0)}|${String(fields.width)}|${String(fields.height)}|${fields.rich === true ? 'r' : ''}|${String(fields.font ?? 0)}|${String(fields.lineHeight ?? 0)}|${fields.styleMore ?? ''}|${fields.text}`;
      let glyphs = kept.get(key) ?? this.liveGlyphs.get(key);

      // Written before one of its pages was emptied: again
      if (glyphs && font.pages.stale(glyphs.pages, this.liveEmptied)) {
        glyphs = undefined;
      }

      if (!glyphs) {
        const out: number[] = [];
        font.faces.missing = 0;
        const layout = layoutText(
          fields.text,
          code,
          fields.width,
          fields.height,
          font.measure,
          fields.shape,
          fields.align,
          fields.rich === true,
          fields.look ?? 0,
          fields.font ?? 0,
          fields.lineHeight ?? 0,
          parseStyle(fields.styleMore),
        );
        font.pages.met = 0;
        const lines = lineColorOf(fields);
        writeGlyphs(out, layout, 0, 0, 0, font, fields.color, 0, undefined, 0, lines, border);

        // Laid out without one of its faces: left out, not kept, and again once it is loaded
        if (font.faces.missing !== 0) {
          this.liveFaces |= font.faces.missing;
          continue;
        }

        glyphs = {
          size: textBand(code),
          glyphs: Float32Array.from(out),
          pages: font.pages.met,
        };
      }

      this.livePages |= glyphs.pages;
      font.pages.touch(glyphs.pages);

      kept.set(key, glyphs);
      const list = lists[glyphs.size];

      if (!list || glyphs.glyphs.length === 0) {
        continue;
      }

      const centreX = fields.x - layer.origin.x + fields.width / 2;
      const centreY = fields.y - layer.origin.y + fields.height / 2;

      for (let at = 0; at < glyphs.glyphs.length; at += GLYPH_FLOATS) {
        list.push(
          (glyphs.glyphs[at] ?? 0) + centreX,
          (glyphs.glyphs[at + 1] ?? 0) + centreY,
          glyphs.glyphs[at + 2] ?? 0,
          glyphs.glyphs[at + 3] ?? 0,
          glyphs.glyphs[at + GLYPH_U0] ?? 0,
          ...glyphs.glyphs.subarray(at + GLYPH_U0 + 1, at + GLYPH_RANK),
          brick.rank,
          // Turned about the brick's centre (docs/specs/rotation.md); a frame's title grown
          // about its corner (docs/specs/text-sharpness.md)
          ...(fields.shape === SHAPE_FRAME
            ? [
                centreX - fields.width / 2,
                centreY - fields.height / 2 - FRAME_TITLE_GAP,
                titleTurn({ x: 0, y: 0, textSize: code, width: fields.width }),
              ]
            : [centreX, centreY, fields.angle]),
          brick.clip,
        );
      }

      counts[glyphs.size] = (counts[glyphs.size] ?? 0) + 1;
    }

    this.liveGlyphs = kept;
    this.liveEmptied = font.pages.emptied;
    this.liveMissed = font.pages.missed > missed;
    this.liveSizes.forEach((size, index) => {
      const list = lists[index] ?? [];
      size.count = counts[index] ?? 0;

      if (!size.mesh && list.length > 0) {
        size.mesh = createGlyphMesh(kit, font.atlas, Float32Array.from(list));
        size.layer.addChild(size.mesh);
      } else if (size.mesh) {
        setGlyphs(size.mesh, Float32Array.from(list));
        size.mesh.renderable = list.length > 0;
      }
    });
  }

  // A chunk's built cells freed
  private freeChunkCells(chunk: ChunkTexts): void {
    for (const [index, cell] of chunk.built) {
      this.freeCell(cell);
      chunk.built.delete(index);
    }
  }

  // A built cell freed
  private freeCell(cell: BuiltCell): void {
    for (const mesh of cell.meshes) {
      mesh.geometry.getBuffer('aGlyph').destroy();
    }

    cell.container.destroy({ children: true });
    this.builtCells -= 1;
  }

  // Frees the cells out of view, while more than KEPT_CELLS are built
  private freeCells(): void {
    for (const chunk of this.chunks.values()) {
      for (const [index, cell] of chunk.built) {
        if (this.builtCells <= KEPT_CELLS) {
          return;
        }

        if (cell.seen !== this.frame) {
          this.freeCell(cell);
          chunk.built.delete(index);
        }
      }
    }
  }
}
