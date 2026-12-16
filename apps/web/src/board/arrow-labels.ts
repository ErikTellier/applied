// The arrows' labels drawn by the GPU (docs/specs/arrow-text.md, Key functionality 9): while their
// size can be read and the browser does not draw the texts (html-texts.ts), each label on the
// screen is its lines as glyphs of the bricks' font, centred on its place on the route, in the
// line's colour (docs/specs/diamond-and-colours.md), or in the selection's colour when its arrow
// is selected: two instanced draws, over
// every brick as the arrows are. A label is readable from about zoom 21 %, so few are on the
// screen at once: the glyphs are built again, all of them, when a label changes, the view leaves
// the rectangle they were built for, or a size becomes readable or not.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { Container, type Geometry, type Mesh, type Shader } from 'pixi.js';
import { smallestLabel, type ArrowStore, type ShownLabel } from './arrows.js';
import {
  createGlyphMesh,
  setGlyphs,
  withColour,
  withLineColours,
  type GlyphsKit,
} from './board-glyphs.js';
import { OVER_ALL } from './depth.js';
import type { BrickFont } from './brick-font.js';
import type { Rect } from './rect.js';
import { writeGlyphs } from './text-glyphs.js';

/** The selection's colour, #2563EB, a selected arrow's label drawn in it. */
export const SELECTED_LABEL_COLOR = 0x2563eb;

/**
 * ArrowLabels
 *
 * Usage:  `layer` goes after the arrows; setFont() once the font is loaded; update() once a
 *         frame, given where to place the layer.
 */
export class ArrowLabels {
  /** The labels' meshes: the ink's, then the selection's. */
  readonly layer = new Container();
  /** The labels drawn at the last update. */
  drawn = 0;
  private readonly inkKit: GlyphsKit;
  private readonly selectedKit: GlyphsKit;
  private font: BrickFont | undefined;
  private ink: Mesh<Geometry, Shader> | undefined;
  private selected: Mesh<Geometry, Shader> | undefined;
  // What the glyphs were built for: the labels' edits, the rectangle, and between which smallest
  // sizes they stay the same (over the largest label left out, up to the smallest drawn)
  private builtEdits = -1;
  private builtOver = 0;
  private builtUpTo = 0;
  private builtHidden: string | undefined;
  private built: Rect | undefined;
  // The atlas pages the glyphs lie on, a bit a page, and how many pages had been emptied then
  // (docs/specs/typography.md, glyph-pages.ts)
  private pages = 0;
  private emptied = 0;
  private origin = { x: 0, y: 0 };
  // The labels met, kept from one build to the next
  private readonly shown: ShownLabel[] = [];

  constructor(kit: GlyphsKit) {
    this.inkKit = withLineColours(kit);
    this.selectedKit = withColour(kit, SELECTED_LABEL_COLOR);
  }

  /**
   * setFont
   *
   * Args:    font: the bricks' font, once loaded
   * Purpose: the labels built at the next update
   */
  setFont(font: BrickFont): void {
    this.font = font;
    this.builtEdits = -1;
  }

  /**
   * update
   *
   * Args:
   *   - arrows: the arrows' store, their labels laid out and placed
   *   - rect:   the board's rectangle on the screen
   *   - scale:  screen pixels per board unit
   *   - hidden: the arrow whose label is being written, drawn by its field
   *   - place:  puts a container at a board point
   *
   * Returns: the labels drawn
   */
  update(
    arrows: ArrowStore,
    rect: Rect,
    scale: number,
    hidden: string | undefined,
    place: (container: Container, x: number, y: number) => void,
  ): number {
    const font = this.font;

    if (!font) {
      this.layer.visible = false;
      return 0;
    }

    const from = smallestLabel(scale);
    const built = this.built;
    const inside =
      built !== undefined &&
      rect.minX >= built.minX &&
      rect.maxX <= built.maxX &&
      rect.minY >= built.minY &&
      rect.maxY <= built.maxY;

    if (
      !inside ||
      arrows.labelEdits !== this.builtEdits ||
      from <= this.builtOver ||
      from > this.builtUpTo ||
      hidden !== this.builtHidden ||
      font.pages.stale(this.pages, this.emptied)
    ) {
      this.builtHidden = hidden;
      this.build(arrows, rect, from, font);
    }

    font.pages.touch(this.pages);
    this.layer.visible = this.drawn > 0;
    place(this.layer, this.origin.x, this.origin.y);
    return this.drawn;
  }

  /** The meshes freed. */
  destroy(): void {
    this.layer.destroy({ children: true });
  }

  // The glyphs of the labels readable (`from` units and over) within the rectangle and half its size around it, from the
  // corner of the chunk of its centre
  private build(arrows: ArrowStore, rect: Rect, from: number, font: BrickFont): void {
    const width = rect.maxX - rect.minX;
    const height = rect.maxY - rect.minY;
    const around = {
      minX: rect.minX - width / 2,
      minY: rect.minY - height / 2,
      maxX: rect.maxX + width / 2,
      maxY: rect.maxY + height / 2,
    };
    this.built = around;
    this.builtEdits = arrows.labelEdits;
    this.origin = {
      x: Math.floor((rect.minX + width / 2) / CHUNK_SIZE) * CHUNK_SIZE,
      y: Math.floor((rect.minY + height / 2) / CHUNK_SIZE) * CHUNK_SIZE,
    };
    const ink: number[] = [];
    const selected: number[] = [];
    this.shown.length = 0;
    this.drawn = 0;
    this.builtOver = arrows.largestLabel;
    this.builtUpTo = Infinity;

    if (from <= arrows.largestLabel) {
      arrows.labelsIn(around, this.shown, from);
      this.builtOver = arrows.largestHidden;
    }

    font.pages.met = 0;

    for (const { key, label, selected: chosen, clip } of this.shown) {
      this.builtUpTo = Math.min(this.builtUpTo, label.layout.fontSize);

      if (key === this.builtHidden) {
        continue;
      }

      writeGlyphs(
        chosen ? selected : ink,
        label.layout,
        label.x - this.origin.x,
        label.y - this.origin.y,
        // Over the bricks its arrow is over, as its line (arrowDepth)
        label.order === undefined ? OVER_ALL : label.order + 0.25,
        font,
        label.color,
        0,
        undefined,
        clip,
      );
      this.drawn += 1;
    }

    this.pages = font.pages.met;
    this.emptied = font.pages.emptied;
    this.ink = this.set(this.ink, this.inkKit, ink, font);
    this.selected = this.set(this.selected, this.selectedKit, selected, font);
  }

  // A mesh given its glyphs: made at the first glyphs, its instances replaced after
  private set(
    mesh: Mesh<Geometry, Shader> | undefined,
    kit: GlyphsKit,
    glyphs: number[],
    font: BrickFont,
  ): Mesh<Geometry, Shader> | undefined {
    if (!mesh && glyphs.length === 0) {
      return undefined;
    }

    const data = new Float32Array(glyphs);

    if (!mesh) {
      const made = createGlyphMesh(kit, font.atlas, data);
      this.layer.addChild(made);
      return made;
    }

    setGlyphs(mesh, data);
    mesh.visible = glyphs.length > 0;
    return mesh;
  }
}
