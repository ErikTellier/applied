// The bricks' texts on the board (docs/specs/brick.md, Front): glyphs instanced from one
// distance-field font, drawn after the shapes and depth-tested against them, so a text shows only where its brick
// is on top (depth.ts, board-glyphs.ts). A chunk's texts are built a cell at a time
// (text-cells.ts), when the cell first comes into view close enough to read: as many cells as
// fit in BUILD_BUDGET_MS of a frame, one at least, the rest the next frames. Each cell keeps its
// texts in four layers, one a size, shown only while that size is readable (text-layout.ts): a
// zoom changes which layers show, not one text. The cells out of view are freed when more than
// KEPT_CELLS are built.
import { CHUNK_SIZE, styleParts } from '@applied/contracts/chunk';
import { Container, type Geometry, type Mesh, type Shader } from 'pixi.js';
import { createGlyphMesh, createGlyphsKit, type GlyphsKit } from './board-glyphs.js';
import type { BrickFont } from './brick-font.js';
import { textAt, type TextBlock } from './chunk-load.js';
import { chunkKey, FILL_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';
import type { Place } from './levels.js';
import type { Rect } from './rect.js';
import { cellInView, textCells } from './text-cells.js';
import { writeGlyphs } from './text-glyphs.js';
import { layoutText, readable } from './text-layout.js';

// The time a frame may spend building texts, as it may uploading chunks
const BUILD_BUDGET_MS = 4;

// The cells kept built while out of view, for a view that comes back
const KEPT_CELLS = 64;

// The text sizes, S to XL; the largest is read first as the view zooms in
const SIZES = [0, 1, 2, 3];
const LARGEST = 3;

// A chunk's texts: its instances and texts as they arrived, its cells once first needed, and
// the cells built
interface ChunkTexts {
  container: Container;
  instances: ArrayBuffer;
  texts: TextBlock;
  orderBase: number;
  cells: Map<number, number[]> | undefined;
  built: Map<number, BuiltCell>;
}

// A built cell: a layer a size and how many texts each holds, its meshes, and the frame it was
// last in view
interface BuiltCell {
  container: Container;
  sizes: { layer: Container; count: number }[];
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
  /** Whether a text may be read at this scale: the font is needed from then on. */
  wanted(scale: number): boolean {
    return readable(LARGEST, scale);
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
   *          orderBase: the rank of its first brick in the drawing order
   * Purpose: keeps the chunk's texts, to build when they come into view
   */
  add(place: Place, instances: ArrayBuffer, texts: TextBlock, orderBase: number): void {
    const container = new Container();
    container.visible = false;
    this.layer.addChild(container);
    this.chunks.set(chunkKey(place.cx, place.cy), {
      container,
      instances,
      texts,
      orderBase,
      cells: undefined,
      built: new Map(),
    });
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

    if (!font || !kit || !readable(LARGEST, scale)) {
      return { drawn: 0, pending: false };
    }

    const deadline = performance.now() + BUILD_BUDGET_MS;
    let built = 0;
    let shown = 0;
    let pending = false;

    for (const { cx, cy } of drawn) {
      const chunk = this.chunks.get(chunkKey(cx, cy));

      if (!chunk) {
        continue;
      }

      place(chunk.container, cx, cy);
      chunk.cells ??= textCells(chunk.instances, chunk.texts);
      const local = {
        minX: view.minX - cx * CHUNK_SIZE,
        minY: view.minY - cy * CHUNK_SIZE,
        maxX: view.maxX - cx * CHUNK_SIZE,
        maxY: view.maxY - cy * CHUNK_SIZE,
      };

      for (const [index, bricks] of chunk.cells) {
        if (!cellInView(index, local)) {
          continue;
        }

        let cell = chunk.built.get(index);

        if (!cell) {
          if (built > 0 && performance.now() > deadline) {
            pending = true;
            continue;
          }

          cell = this.buildCell(chunk, bricks, font, kit);
          chunk.built.set(index, cell);
          built += 1;
        }

        cell.seen = this.frame;
        shown += this.showSizes(cell, scale);
      }

      for (const cell of chunk.built.values()) {
        cell.container.visible = cell.seen === this.frame;
      }
    }

    this.freeCells();

    return { drawn: shown, pending };
  }

  // A cell's texts, each laid out in its brick and centred on it, its glyphs in the layer of its
  // size: one mesh a size
  private buildCell(
    chunk: ChunkTexts,
    bricks: number[],
    font: BrickFont,
    kit: GlyphsKit,
  ): BuiltCell {
    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const glyphs = SIZES.map((): number[] => []);
    const counts = SIZES.map(() => 0);

    for (const i of bricks) {
      const at = (i * INSTANCE_BYTES) / 4;
      const [x = 0, y = 0, width = 0, height = 0] = floats.subarray(at, at + 4);
      const { textSize } = styleParts(bytes[i * INSTANCE_BYTES + FILL_OFFSET + 3] ?? 0);
      const layout = layoutText(textAt(chunk.texts, i), textSize, width, height, font.measure);
      const out = glyphs[textSize];

      if (layout.lines.length === 0 || !out) {
        continue;
      }

      const rank = chunk.orderBase + i;

      if (writeGlyphs(out, layout, x + width / 2, y + height / 2, rank, font) > 0) {
        counts[textSize] = (counts[textSize] ?? 0) + 1;
      }
    }

    const container = new Container();
    const meshes: Mesh<Geometry, Shader>[] = [];
    const sizes = glyphs.map((list, size) => {
      const layer = new Container();

      if (list.length > 0) {
        const mesh = createGlyphMesh(kit, font.atlas, Float32Array.from(list));
        meshes.push(mesh);
        layer.addChild(mesh);
      }

      return { layer, count: counts[size] ?? 0 };
    });

    container.addChild(...sizes.map(({ layer }) => layer));
    chunk.container.addChild(container);
    this.builtCells += 1;

    return { container, sizes, meshes, seen: this.frame };
  }

  // Shows the sizes readable at this scale; returns the texts shown
  private showSizes(cell: BuiltCell, scale: number): number {
    let shown = 0;

    cell.sizes.forEach(({ layer, count }, size) => {
      layer.visible = readable(size, scale);
      shown += layer.visible ? count : 0;
    });

    return shown;
  }

  // Frees the cells out of view, while more than KEPT_CELLS are built
  private freeCells(): void {
    for (const chunk of this.chunks.values()) {
      for (const [index, cell] of chunk.built) {
        if (this.builtCells <= KEPT_CELLS) {
          return;
        }

        if (cell.seen !== this.frame) {
          for (const mesh of cell.meshes) {
            mesh.geometry.getBuffer('aGlyph').destroy();
          }

          cell.container.destroy({ children: true });
          chunk.built.delete(index);
          this.builtCells -= 1;
        }
      }
    }
  }
}
