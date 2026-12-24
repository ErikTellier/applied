// The page cards on the screen as tiles (docs/specs/page-cards-names.md): over the box the GPU
// draws for each card of the level the view is in, a box in its colour's light fill, its page's name,
// its type's icon and what it holds (card-tile.ts lays them out). No picture of the page is loaded. A
// tile lies in board units, in a container the view places and scales, so a pan or a zoom moves it with
// little work; it is made again only when its size, colour, words or the zoom's step change. After a swap
// into a page by the zoom, the card it was entered through is drawn over the page's contents where it
// lay, and fades out (docs/specs/portal-zoom.md).
import { CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { PageKind } from '../api/notebook.js';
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
  tileStep,
  typeLine,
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

// The measures of the texts' widths at 1, for fitting them
const NAME_MEASURE = new TextStyle(NAME_STYLE);
const TYPE_MEASURE = new TextStyle(TYPE_STYLE);
const widthOf = (text: string, style: TextStyle): number =>
  CanvasTextMetrics.measureText(text, style).width;

// The most a text's resolution grows, past which it is drawn soft rather than held in memory
const MAX_TEXT_RESOLUTION = 16;

// How much larger a tile is drawn just before the zoom's next step (tileStep)
const NEXT_STEP = 2 ** (1 / 8);

// What is drawn for one card, and what it was last drawn from
interface Tile {
  root: Container;
  box: Graphics;
  icon: Graphics;
  name: Text;
  type: Text;
  // What the box, icon and texts were made for
  width: number;
  height: number;
  fill: number;
  background: number | undefined;
  title: string;
  kind: PageKind;
  count: number;
  step: number;
  // Where its name is written, for a press on it; undefined when it cannot be edited there
  words: { x: number; y: number; width: number; height: number } | undefined;
  // Whether its name is laid out (hidden while it is edited)
  named: boolean;
  // The outline it is cut to, while a frame that clips what it holds cuts it
  outline?: Graphics | undefined;
}

/**
 * CardPage
 *
 * Usage:  what a card says of its page: its type, and how many values a page of variables holds (a
 *         whiteboard's objects come with the description).
 */
export interface CardPage {
  kind: PageKind;
  values: number;
}

// A page the notebook does not know yet
const PLAIN_PAGE: CardPage = { kind: 'whiteboard', values: 0 };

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
  // Whether the texts' font is there
  private lettered = false;

  // The canvas's resolution, read when a tile's texts are painted: PixiJS knows it once started;
  // a page's own background (docs/specs/page-settings.md) and its type, by its region; and what asks for
  // a frame
  constructor(
    private readonly resolution: () => number,
    private readonly backgroundOf: (region: number) => number | undefined = () => undefined,
    private readonly pageOf: (region: number) => CardPage | undefined = () => undefined,
    private readonly changed: () => void = () => undefined,
  ) {
    this.backdrop = this.made();
    this.waitForFaces();
  }

  // The names wait for their font: measured in another, narrower one, they would lose their last letters,
  // and PixiJS keeps a measure for good. Without it after all, they are written in the browser's
  private waitForFaces(): void {
    const shown = (): void => {
      this.lettered = true;

      for (const tile of [this.backdrop, ...this.tiles.values()]) {
        tile.step = 0;
      }

      this.changed();
    };
    void Promise.all(
      [NAME_STYLE, TYPE_STYLE].map(({ fontWeight, fontSize }) =>
        document.fonts.load(`${fontWeight} ${String(fontSize)}px Inter`),
      ),
    ).then(shown, shown);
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

  /**
   * onName
   *
   * Args:    entry: a card; x, y: a point of the board
   * Returns: whether the point is on the words of its name, while they are at their own size: at the
   *          least size a name takes most of its card, and is too small to write over
   */
  onName(entry: InsideEntry, x: number, y: number): boolean {
    const words = this.tiles.get(entry.card)?.words;
    const [left, top] = [x - entry.x, y - entry.y];

    return (
      words !== undefined &&
      left >= words.x &&
      left <= words.x + words.width &&
      top >= words.y &&
      top <= words.y + words.height
    );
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
    return {
      root,
      box,
      icon,
      name,
      type,
      width: 0,
      height: 0,
      fill: 0,
      background: undefined,
      title: '',
      kind: 'whiteboard',
      count: 0,
      step: 0,
      words: undefined,
      named: false,
    };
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
    const background = this.backgroundOf(entry.id);
    const { kind, values } = this.pageOf(entry.id) ?? PLAIN_PAGE;
    const count = kind === 'variables' ? values : entry.own;
    const step = tileStep(scale);

    if (
      step !== tile.step ||
      width !== tile.width ||
      height !== tile.height ||
      entry.fill !== tile.fill ||
      background !== tile.background ||
      entry.title !== tile.title ||
      kind !== tile.kind ||
      count !== tile.count
    ) {
      tile.step = step;
      tile.width = width;
      tile.height = height;
      tile.fill = entry.fill;
      tile.background = background;
      tile.title = entry.title;
      tile.kind = kind;
      tile.count = count;
      this.drawn(tile);
    }

    tile.root.position.set(x, y);
    tile.root.scale.set(scale);
    tile.root.alpha = alpha;
    tile.root.visible = true;
  }

  // The pixels a text at 1 is painted with for a unit of its own, drawn at `size` of `base`: at the
  // least size exactly what the screen shows up to the next step, as it stays so; past it, the next
  // power of two, so that a zoom seldom paints it again
  private sharpness(size: number, base: number, step: number, least: boolean): number {
    const needed = (size / base) * step * this.resolution();

    return Math.min(
      MAX_TEXT_RESOLUTION,
      least ? needed * NEXT_STEP : 2 ** Math.ceil(Math.log2(needed * NEXT_STEP)),
    );
  }

  // A tile's box, icon and texts made for what it now holds
  private drawn(tile: Tile): void {
    const { width, height, step } = tile;
    const title = tile.title.trim() === '' ? 'Untitled page' : tile.title;
    const layout = tileLayout(width, height, step, (room, lines) =>
      this.lettered
        ? fitName(title, room * TILE_NAME_SIZE, lines, (text) => widthOf(text, NAME_MEASURE))
        : [title],
    );
    const colours = tileColours(tile.fill, tile.background);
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
      drawPageIcon(tile.icon, tile.kind, colours.icon);
      tile.icon.position.set(layout.icon.x, layout.icon.y);
      tile.icon.scale.set(layout.icon.size / 28);
    }

    const name = this.lettered ? layout.name : undefined;
    tile.named = name !== undefined;
    tile.name.visible = tile.named;
    tile.words = undefined;

    if (name) {
      const k = name.size / TILE_NAME_SIZE;
      tile.name.text = name.lines.join('\n');
      tile.name.style.fill = colours.name;
      tile.name.scale.set(k);
      tile.name.resolution = this.sharpness(name.size, TILE_NAME_SIZE, step, name.least);
      tile.name.position.set(name.x, name.y);

      if (!name.least) {
        tile.words = {
          x: name.x,
          y: name.y,
          width: k * Math.max(...name.lines.map((line) => widthOf(line, NAME_MEASURE))),
          height: name.lines.length * name.size * TILE_LINE,
        };
      }
    }

    // What the page holds, or its type alone where that is too wide
    const k = (layout.type?.size ?? 0) / TILE_TYPE_SIZE;
    const line = [typeLine(tile.kind, tile.count), PAGE_TYPES[tile.kind].word].find(
      (text) =>
        this.lettered && layout.type && widthOf(text, TYPE_MEASURE) * k <= layout.type.width,
    );
    tile.type.visible = line !== undefined;

    if (layout.type && line !== undefined) {
      tile.type.text = line;
      tile.type.style.fill = colours.word;
      tile.type.scale.set(k);
      tile.type.resolution = this.sharpness(layout.type.size, TILE_TYPE_SIZE, step, false);
      tile.type.position.set(layout.type.x, layout.type.y);
    }
  }
}

// A page's icon as the page tree has it (page-icon.tsx), on a 28-unit grid
function drawPageIcon(icon: Graphics, kind: PageKind, color: number): void {
  if (kind === 'variables') {
    icon
      .roundRect(4, 4.7, 20, 18.6, 2.9)
      .moveTo(4, 11.1)
      .lineTo(24, 11.1)
      .moveTo(4, 17.3)
      .lineTo(24, 17.3)
      .moveTo(11.1, 11.1)
      .lineTo(11.1, 23.3);
  } else if (kind === 'database') {
    icon
      .ellipse(14, 6.7, 8.8, 3.3)
      .moveTo(5.2, 6.7)
      .lineTo(5.2, 21.3)
      .bezierCurveTo(5.2, 25.7, 22.8, 25.7, 22.8, 21.3)
      .lineTo(22.8, 6.7)
      .moveTo(5.2, 14)
      .bezierCurveTo(5.2, 18.4, 22.8, 18.4, 22.8, 14);
  } else {
    icon.roundRect(3, 4, 10, 8, 1.5).circle(20, 18, 5).moveTo(8, 12).lineTo(8, 18).lineTo(15, 18);
  }

  icon.stroke({ width: 2.1, color, cap: 'round', join: 'round' });
}
