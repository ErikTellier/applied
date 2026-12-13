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
// above its frame (docs/specs/frames.md). A Database page's rows (docs/specs/database-tables.md,
// item 11; docs/specs/database-editor.md) are kept apart in each layer, hidden under BARS_BELOW,
// where the blocks draw them as bars: a table's or an enum's texts are one brick's, its header's
// name kept with the other texts, its rows' put in the rows' layer. A table's text is its
// definition, never a frame's title, whatever its shape.
import { FRAME_TITLE_GAP, SHAPE_FRAME, SHAPE_ICON } from '@applied/contracts/brick';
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
import { depthRank } from './depth.js';
import { hasText, textAt, type TextBlock } from './chunk-load.js';
import {
  ANGLE_FLOAT,
  chunkKey,
  colorAt,
  INSTANCE_BYTES,
  letteringAt,
  richAt,
  shapeAt,
  textSizeAt,
} from './gpu-layout.js';
import type { Place } from './levels.js';
import type { Rect } from './rect.js';
import { cellInView, textCells } from './text-cells.js';
import type { LiveLayer } from './live-layer.js';
import { GLYPH_FLOATS, GLYPH_RANK, GLYPH_U0, titleTurn, writeGlyphs } from './text-glyphs.js';
import { blockPart, layoutText, readable } from './text-layout.js';
import { BARS_BELOW, isCardRole } from './table-blocks.js';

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
  // Its bricks' roles on a diagram page, one byte each; none for a chunk of no role
  roles: Uint8Array | undefined;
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
      largest = Math.max(largest, textSizeAt(bytes, i));
    }
  }

  return largest;
}

// Whether a text of the largest size given may be read at this scale; never with no text
function readableUpTo(largest: number, scale: number): boolean {
  return largest !== NO_TEXT && readable(largest, scale);
}

// A cell met: a layer a size, whether it is built and how many texts it holds, its meshes, and
// the frame it was last in view
interface BuiltCell {
  container: Container;
  sizes: { layer: Container; rows: Container; built: boolean; count: number }[];
  meshes: Mesh<Geometry, Shader>[];
  seen: number;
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
  // The live layer's texts: a layer a size, its mesh once it has glyphs, and each brick's glyphs
  // around its centre, by what they depend on
  private readonly live = new Container();
  private readonly liveSizes = SIZES.map(() => ({
    layer: new Container(),
    mesh: undefined as Mesh<Geometry, Shader> | undefined,
    count: 0,
  }));
  private liveGlyphs = new Map<string, { size: number; glyphs: Float32Array }>();
  private liveBuilt = false;
  // Whether the live rows' texts were left out, the view being under BARS_BELOW
  private liveBars = false;

  constructor() {
    this.live.addChild(...this.liveSizes.map(({ layer }) => layer));
    this.layer.addChild(this.live);
  }
  /** Whether a text may be read at this scale: the font is needed from then on. */
  wanted(scale: number): boolean {
    return readableUpTo(this.largest, scale);
  }

  /** The font, once it is ready: no text is drawn before. */
  setFont(font: BrickFont): void {
    this.font = font;
    this.kit = createGlyphsKit();
  }

  /**
   * add
   *
   * Args:    place: the chunk; instances: its bricks in the GPU layout; texts: their texts;
   *          order: their orders, their ranks (docs/specs/stacking-order.md); roles: its bricks'
   *          on a diagram page, which lay a column's text out as its name and type
   * Purpose: keeps the chunk's texts, to build when they come into view
   */
  add(
    place: Place,
    instances: ArrayBuffer,
    texts: TextBlock,
    order: Uint32Array,
    roles?: Uint8Array,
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
      roles,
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

    const bars = scale < BARS_BELOW;

    if (layer.textsDirty || !this.liveBuilt || bars !== this.liveBars) {
      layer.textsDirty = false;
      this.liveBuilt = true;
      this.liveBars = bars;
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

          cells = textCells(chunk.instances, chunk.texts, size);
          chunk.cells[size] = cells;
          built += 1;
        }

        for (const [index, bricks] of cells) {
          if (!cellInView(index, local)) {
            continue;
          }

          let cell = chunk.built.get(index);

          if (!cell) {
            cell = this.meetCell(chunk);
            chunk.built.set(index, cell);
          }

          cell.seen = this.frame;
          const layer = cell.sizes[size];

          if (!layer || layer.built) {
            continue;
          }

          if (built > 0 && performance.now() > deadline) {
            pending = true;
            continue;
          }

          this.buildSize(chunk, cell, size, bricks, font, kit);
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
  private meetCell(chunk: ChunkTexts): BuiltCell {
    const container = new Container();
    const sizes = SIZES.map(() => {
      const layer = new Container();
      const rows = new Container();
      layer.addChild(rows);
      return { layer, rows, built: false, count: 0 };
    });
    container.addChild(...sizes.map(({ layer }) => layer));
    chunk.container.addChild(container);
    this.builtCells += 1;

    return { container, sizes, meshes: [], seen: this.frame };
  }

  // A cell's texts of one size, each laid out in its brick, its glyphs in that size's layer: one
  // mesh a size
  private buildSize(
    chunk: ChunkTexts,
    cell: BuiltCell,
    size: number,
    bricks: readonly number[],
    font: BrickFont,
    kit: GlyphsKit,
  ): void {
    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const out: number[] = [];
    // A Database page's rows apart, hidden when zoomed out (docs/specs/database-tables.md)
    const rowsOut: number[] = [];
    let count = 0;

    for (const i of bricks) {
      const at = (i * INSTANCE_BYTES) / 4;
      const [x = 0, y = 0, width = 0, height = 0] = floats.subarray(at, at + 4);
      // Hidden by the live layer: drawn there
      if (width === 0) {
        continue;
      }

      const layout = layoutText(
        textAt(chunk.texts, i),
        size,
        width,
        height,
        font.measure,
        shapeAt(bytes, i),
        letteringAt(bytes, i).align,
        richAt(bytes, i),
        chunk.roles?.[i] ?? 0,
      );

      if (layout.lines.length === 0) {
        continue;
      }

      // A frame's title in the frames' band, just in front of its frame (depth.ts)
      const shape = shapeAt(bytes, i);
      const rank = depthRank(chunk.order[i] ?? 0, shape === SHAPE_FRAME);
      const color = colorAt(bytes, i);
      const angle = floats[at + ANGLE_FLOAT] ?? 0;
      let written: number;

      if (isCardRole(chunk.roles?.[i] ?? 0)) {
        // A block's header with the texts, its rows apart, hidden when zoomed out
        written =
          writeGlyphs(
            out,
            blockPart(layout, true),
            x + width / 2,
            y + height / 2,
            rank,
            font,
            color,
            angle,
          ) +
          writeGlyphs(
            rowsOut,
            blockPart(layout, false),
            x + width / 2,
            y + height / 2,
            rank,
            font,
            color,
            angle,
          );
      } else {
        written = writeGlyphs(
          out,
          layout,
          x + width / 2,
          y + height / 2,
          rank,
          font,
          color,
          angle,
          shape === SHAPE_FRAME ? { x, y: y - FRAME_TITLE_GAP, textSize: size, width } : undefined,
        );
      }

      if (written > 0) {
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
    layer.count = count;

    if (out.length > 0) {
      const mesh = createGlyphMesh(kit, font.atlas, Float32Array.from(out));
      cell.meshes.push(mesh);
      layer.layer.addChild(mesh);
    }

    if (rowsOut.length > 0) {
      const mesh = createGlyphMesh(kit, font.atlas, Float32Array.from(rowsOut));
      cell.meshes.push(mesh);
      layer.rows.addChild(mesh);
    }
  }

  // Shows the sizes readable at this scale; returns the texts shown
  private showSizes(cell: BuiltCell, scale: number): number {
    let shown = 0;

    const rows = scale >= BARS_BELOW;

    cell.sizes.forEach(({ layer, rows: rowLayer, built, count }, size) => {
      layer.visible = built && readable(size, scale);
      rowLayer.visible = rows;
      shown += layer.visible ? count : 0;
    });

    return shown;
  }

  // The live layer's glyphs: each brick's around its centre, kept by what they depend on, moved
  // to its centre and given its rank, one array a size
  private buildLive(layer: LiveLayer, font: BrickFont, kit: GlyphsKit): void {
    const lists = SIZES.map((): number[] => []);
    const counts = SIZES.map(() => 0);
    const kept = new Map<string, { size: number; glyphs: Float32Array }>();

    for (const brick of layer.all) {
      const fields = brick.fields;

      // An icon's text is its name, never drawn (docs/specs/icon-library.md)
      if (
        !fields ||
        fields.text === '' ||
        fields.shape === SHAPE_ICON ||
        brick.key === layer.edited
      ) {
        continue;
      }

      // A block is drawn as a card, its text being its definition: its header alone when zoomed
      // out, the rows' texts giving way to bars
      const card = isCardRole(fields.role);
      const key = `${card && this.liveBars ? 'h' : ''}${String(fields.role)}|${String(fields.color)}|${String(fields.textSize)}|${String(fields.align)}|${String(fields.shape)}|${String(fields.width)}|${String(fields.height)}|${fields.rich === true ? 'r' : ''}|${fields.text}`;
      let glyphs = this.liveGlyphs.get(key) ?? kept.get(key);

      if (!glyphs) {
        const out: number[] = [];
        const layout = layoutText(
          fields.text,
          fields.textSize,
          fields.width,
          fields.height,
          font.measure,
          fields.shape,
          fields.align,
          fields.rich === true,
          fields.role,
        );
        // In the brick's colour: a row's own tones (a block's white or grey) stay as they are
        writeGlyphs(
          out,
          card && this.liveBars ? blockPart(layout, true) : layout,
          0,
          0,
          0,
          font,
          fields.color,
        );
        glyphs = { size: fields.textSize, glyphs: Float32Array.from(out) };
      }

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
          depthRank(brick.rank, fields.shape === SHAPE_FRAME),
          // Turned about the brick's centre (docs/specs/rotation.md); a frame's title grown
          // about its corner (docs/specs/text-sharpness.md); a block's texts are in its box
          ...(fields.shape === SHAPE_FRAME && !card
            ? [
                centreX - fields.width / 2,
                centreY - fields.height / 2 - FRAME_TITLE_GAP,
                titleTurn({ x: 0, y: 0, textSize: fields.textSize, width: fields.width }),
              ]
            : [centreX, centreY, fields.angle]),
        );
      }

      counts[glyphs.size] = (counts[glyphs.size] ?? 0) + 1;
    }

    this.liveGlyphs = kept;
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
