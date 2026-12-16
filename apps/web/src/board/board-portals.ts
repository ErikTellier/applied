// The page cards on the screen as tiles (docs/specs/page-cards-tile.md): over the box the GPU
// draws for each card of the level the view is in, a box in its colour's light fill, its page
// type's icon at the top left, its name and the type's word at the bottom left (card-tile.ts lays
// them out). No picture of the page is loaded. A tile lies in board units, in a container the view
// places and scales, so a pan or a zoom moves it with no work; its box and texts are made again
// only when its size, colour or name change, and its texts are painted again only when the zoom
// passes a step of their resolution. After a swap into a page by the zoom, the card it was entered
// through is drawn over the page's contents where it lay, and fades out (docs/specs/portal-zoom.md).
import { CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { View, Viewport } from './camera.js';
import {
  fitName,
  PAGE_TYPES,
  TILE_BORDER,
  TILE_LINE,
  TILE_NAME_SIZE,
  TILE_RADIUS,
  TILE_TYPE_SIZE,
  tileColours,
  tileLayout,
  type TileLayout,
} from './card-tile.js';
import { clipPolygon, cutBy, type ClipBox } from './clips.js';
import { corners } from './rotation.js';
import { cardInInside, THUMB_MIN_PX, type InsideEntry, type InsideTable } from './insides.js';

// The texts' faces, at their size at 1 (a tile's texts are scaled with it)
const NAME_STYLE = {
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: TILE_NAME_SIZE,
  fontWeight: '600',
  lineHeight: TILE_NAME_SIZE * TILE_LINE,
} as const;
const TYPE_STYLE = {
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: TILE_TYPE_SIZE,
  fontWeight: '500',
  lineHeight: TILE_TYPE_SIZE * TILE_LINE,
} as const;

// The measure of a name's width at 1, for fitting it
const NAME_MEASURE = new TextStyle(NAME_STYLE);

// The most a text's resolution grows, past which it is drawn soft rather than held in memory
const MAX_TEXT_RESOLUTION = 16;

// What is drawn for one card, and what it was last drawn from
interface Tile {
  root: Container;
  box: Graphics;
  icon: Graphics;
  name: Text;
  type: Text;
  // What the box, icon and texts were made for
  shape: string;
  // The texts' resolution step
  resolution: number;
  // Whether its name is laid out (hidden while it is edited)
  named: boolean;
  // The outline it is cut to, while a frame that clips what it holds cuts it
  outline?: Graphics | undefined;
}

/**
 * BoardPortals
 *
 * Usage:  `layer` in the stage, over the bricks; `update` at each frame with the level shown;
 *         `destroy` with the renderer.
 */
export class BoardPortals {
  readonly layer = new Container();
  // Each card's tile, by its key
  private readonly tiles = new Map<string, Tile>();
  // The card a page was entered through, over its contents while it fades out
  private readonly backdrop: Tile;

  // The canvas's resolution, read when a tile's texts are painted: PixiJS knows it once started;
  // and a page's own background by its region (docs/specs/page-settings.md)
  constructor(
    private readonly resolution: () => number,
    private readonly backgroundOf: (region: number) => number | undefined = () => undefined,
  ) {
    this.backdrop = this.made();
  }

  /**
   * update
   *
   * Args:
   *   - table:     the cards the page knows
   *   - level:     the level the view is in (0, the board)
   *   - view, viewport: the view
   *   - waiting:   whether chunks of the view are still on their way
   *   - fade:      the alpha of the card entered through over the page's contents after a swap in
   *                by the zoom, 0 for none (docs/specs/portal-zoom.md, item 5)
   *   - editing:   the brick whose text is open: a card's name is not drawn under its field
   *   - clipsOf:   the outlines a card is seen through, by its key
   *                (docs/specs/layouts-without-limits.md, step 3)
   *   - fadeOf:    the opacity a card is drawn at, by its key (docs/specs/inspector-looks.md)
   * Returns: the cards drawn
   * Purpose: places a tile over each card of the level on the screen, and the card the page was
   *          entered through over its contents while they load or fade in
   */
  update(
    table: InsideTable,
    level: number,
    view: View,
    viewport: Viewport,
    waiting: boolean,
    fade = 0,
    editing?: string,
    clipsOf: (card: string) => readonly ClipBox[] = () => [],
    fadeOf: (card: string) => number = () => 1,
  ): number {
    let calls = 0;
    const seen = new Set<string>();

    for (const entry of table.within(level)) {
      const x = (entry.x - view.centerX) * view.scale + viewport.width / 2;
      const y = (entry.y - view.centerY) * view.scale + viewport.height / 2;
      const width = entry.width * view.scale;
      const height = entry.height * view.scale;

      if (
        width < THUMB_MIN_PX ||
        x > viewport.width ||
        y > viewport.height ||
        x + width < 0 ||
        y + height < 0
      ) {
        continue;
      }

      seen.add(entry.card);
      let tile = this.tiles.get(entry.card);

      if (!tile) {
        tile = this.made();
        this.tiles.set(entry.card, tile);
      }

      const key = entry.key === '' ? entry.card : entry.key;
      this.place(tile, entry, entry.width, entry.height, x, y, view.scale, fadeOf(key));
      this.cut(tile, clipsOf(key), entry, view, viewport);
      tile.name.visible = tile.named && editing !== entry.card && editing !== entry.key;
      calls += 1;
    }

    for (const [card, tile] of this.tiles) {
      if (!seen.has(card)) {
        // Gone from the page: its tile freed; off the screen: hidden
        if (!table.isCard(card)) {
          tile.root.mask = null;
          tile.root.destroy({ children: true });
          tile.outline?.destroy();
          this.tiles.delete(card);
        } else {
          tile.root.visible = false;
        }
      }
    }

    // Inside a page entered by the zoom, the card it was entered through over its contents
    const own = level === 0 ? undefined : table.get(level);

    if (own && (waiting || fade > 0)) {
      const box = cardInInside(own);
      const scale = view.scale * ((box.maxX - box.minX) / own.width);
      this.place(
        this.backdrop,
        own,
        own.width,
        own.height,
        (box.minX - view.centerX) * view.scale + viewport.width / 2,
        (box.minY - view.centerY) * view.scale + viewport.height / 2,
        scale,
        waiting ? 1 : fade,
      );
      calls += 1;
    } else {
      this.backdrop.root.visible = false;
    }

    this.layer.visible = calls > 0;
    return calls;
  }

  /** Frees every display object. */
  destroy(): void {
    this.tiles.clear();
    this.layer.destroy({ children: true });
  }

  // A tile cut to the frames that clip its card, by a mask drawn on the screen. Once it has one it
  // keeps it, drawn round the whole tile when nothing cuts it any more: PixiJS draws a tile whose mask
  // is taken off and put on again without it
  private cut(
    tile: Tile,
    clips: readonly ClipBox[],
    box: { x: number; y: number; width: number; height: number },
    view: View,
    viewport: Viewport,
  ): void {
    const cut = cutBy(clips, { ...box, angle: 0 });

    if (!cut && !tile.outline) {
      return;
    }

    if (!tile.outline) {
      tile.outline = new Graphics();
      this.layer.addChild(tile.outline);
      tile.root.mask = tile.outline;
    }

    const points = (cut ? clipPolygon(clips) : corners({ ...box, angle: 0 })).map(({ x, y }) => ({
      x: (x - view.centerX) * view.scale + viewport.width / 2,
      y: (y - view.centerY) * view.scale + viewport.height / 2,
    }));
    tile.outline.clear();

    if (points.length > 0) {
      tile.outline.poly(points).fill(0xffffff);
    }
  }

  // A tile's parts, made empty and hidden, in the layer
  private made(): Tile {
    const root = new Container();
    const box = new Graphics();
    const icon = new Graphics();
    const name = new Text({ text: '', style: NAME_STYLE });
    const type = new Text({ text: '', style: TYPE_STYLE });
    root.addChild(box, icon, name, type);
    root.visible = false;
    this.layer.addChild(root);
    return { root, box, icon, name, type, shape: '', resolution: 0, named: false };
  }

  // A tile drawn for a card of `width` by `height` board units, its corner at (x, y) on the
  // screen, at `scale` pixels a unit
  private place(
    tile: Tile,
    entry: InsideEntry,
    width: number,
    height: number,
    x: number,
    y: number,
    scale: number,
    alpha: number,
  ): void {
    const layout = tileLayout(width, height, scale);
    const shape = [
      width,
      height,
      entry.fill,
      this.backgroundOf(entry.id) ?? '',
      entry.title,
      layout.icon ? 'i' : '',
      layout.name ? String(layout.name.lines) : '',
      layout.type ? 't' : '',
    ].join('|');

    if (shape !== tile.shape) {
      tile.shape = shape;
      this.drawn(tile, entry, width, height, layout);
    }

    // The texts painted again past a power of two of the zoom, so they stay sharp
    const resolution = Math.min(
      MAX_TEXT_RESOLUTION,
      2 ** Math.ceil(Math.log2(Math.max(scale * this.resolution(), 1 / 8))),
    );

    if (resolution !== tile.resolution) {
      tile.resolution = resolution;
      tile.name.resolution = resolution;
      tile.type.resolution = resolution;
    }

    tile.root.position.set(x, y);
    tile.root.scale.set(scale);
    tile.root.alpha = alpha;
    tile.root.visible = true;
  }

  // A tile's box, icon and texts made for a card's size, colour and name
  private drawn(
    tile: Tile,
    entry: InsideEntry,
    width: number,
    height: number,
    layout: TileLayout,
  ): void {
    const colours = tileColours(entry.fill, this.backgroundOf(entry.id));
    // Over the box the GPU draws (a rectangle's, its corners rounded by TILE_RADIUS), its border
    // included, so that its edge does not show around the tile
    const out = TILE_BORDER / 2;

    tile.box
      .clear()
      .roundRect(-out, -out, width + 2 * out, height + 2 * out, TILE_RADIUS + out)
      .fill(colours.fill)
      .stroke({ width: TILE_BORDER, color: colours.border, alignment: 1 });

    tile.icon.clear();

    if (layout.icon) {
      // The whiteboard's icon (page-icon.tsx), on its 28-unit grid
      const k = layout.icon.size / 28;
      tile.icon
        .roundRect(3, 4, 10, 8, 1.5)
        .circle(20, 18, 5)
        .moveTo(8, 12)
        .lineTo(8, 18)
        .lineTo(15, 18)
        .stroke({ width: 1.8, color: colours.icon, cap: 'round', join: 'round' });
      tile.icon.position.set(layout.icon.x, layout.icon.y);
      tile.icon.scale.set(k);
    }

    if (layout.name) {
      const k = layout.name.size / TILE_NAME_SIZE;
      const lines = fitName(
        entry.title.trim() === '' ? 'Untitled page' : entry.title,
        layout.name.width / k,
        layout.name.lines,
        (text) => CanvasTextMetrics.measureText(text, NAME_MEASURE).width,
      );
      tile.name.text = lines.join('\n');
      tile.name.style.fill = colours.name;
      tile.name.scale.set(k);
      // Its last line sits on the word: a single line is moved down by one
      tile.name.position.set(
        layout.name.x,
        layout.name.y + (layout.name.lines - lines.length) * layout.name.size * TILE_LINE,
      );
      tile.named = true;
    } else {
      tile.named = false;
    }

    tile.name.visible = tile.named;

    if (layout.type) {
      const k = layout.type.size / TILE_TYPE_SIZE;
      tile.type.text = PAGE_TYPES.whiteboard.word;
      tile.type.style.fill = colours.word;
      tile.type.scale.set(k);
      tile.type.position.set(layout.type.x, layout.type.y);
      tile.type.visible = true;
    } else {
      tile.type.visible = false;
    }
  }
}
