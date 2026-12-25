// The icons' atlas (docs/specs/icon-library.md, Front): the icons on screen are drawn from one
// texture of ATLAS_SIDE a side, white strokes on clear, each icon at three sizes (32, 128 and 512
// pixels), the size taken the nearest above the icon's on the screen. The atlas is split in three
// regions, one a size, each a grid of cells; a cell missing is drawn by a worker (Path2D on an
// OffscreenCanvas, icon-atlas.worker.ts) and written in when it comes back, and when a region is
// full the cell seen least recently, and not this frame, makes room. While a size is drawn, a size
// of the same icon already there stands in, so a zoom never shows a hole. The cells of 512 are
// blurred and thresholded by the shader, so an icon larger than them on the screen stays sharp.
// This part keeps the cells, apart from the GPU, so it is unit tested alone; board-icons.ts
// writes them into the texture. A cell is drawn by its icon's kind (docs/specs/icon-sets.md):
// Lucide's strokes in white, a logo's path filled in its brand colour (the worker, both), a cloud
// icon's SVG decoded as an image on the main thread; only the strokes' cells of 512 are blurred.
import type { IconEntry, IconKind } from './icon-set.js';

/** The atlas's side, in pixels. */
export const ATLAS_SIDE = 2048;

/** The sizes an icon is drawn at in the atlas, in pixels, smallest first. */
export const ICON_LEVELS = [32, 128, 512] as const;

/**
 * The share of a cell the icon's box takes: the cell holds Lucide's 24 × 24 box and 2 more on each
 * side, where the strokes' round ends and the blur reach.
 */
export const CELL_ICON_SHARE = 24 / 28;

// Each size's region of the atlas: its top row, in pixels, and its columns and rows of cells
const REGIONS: Record<number, { top: number; columns: number; rows: number }> = {
  512: { top: 0, columns: 4, rows: 2 },
  128: { top: 1024, columns: 16, rows: 4 },
  32: { top: 1536, columns: 64, rows: 16 },
};

/**
 * iconLevel
 *
 * Args:    side: an icon's side on the screen, in device pixels
 * Returns: the size it is drawn from: the smallest of ICON_LEVELS not under its cell on the
 *          screen, the largest past them
 */
export function iconLevel(side: number): number {
  const cell = side / CELL_ICON_SHARE;

  for (const level of ICON_LEVELS) {
    if (cell <= level) {
      return level;
    }
  }

  return ICON_LEVELS[ICON_LEVELS.length - 1] ?? 512;
}

/**
 * AtlasCell
 *
 * Usage:  where an icon of a size lies in the atlas: its texture coordinates (0 to 1, from the
 *         top-left corner), and whether it is blurred to be thresholded (the cells of 512).
 */
export interface AtlasCell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  sdf: boolean;
}

/**
 * CellWrite
 *
 * Usage:  a cell drawn, to write into the texture: its picture and its top-left corner, pixels.
 */
export interface CellWrite<P> {
  picture: P;
  x: number;
  y: number;
}

// A cell of a region: the icon it holds (or is being drawn), whether its picture is in, the frame
// it was last wanted
interface Slot {
  name: string;
  ready: boolean;
  seen: number;
}

/**
 * IconAtlas
 *
 * Usage:  begin() each frame; want(name, level) for each icon on screen, which answers the cell to
 *         draw it from, or undefined while none of its sizes is in; takeWrites() the cells drawn
 *         since, to write into the texture. `draw` makes a cell's picture (a worker), `ready` is
 *         called when one came back (a frame to ask for), `dispose` frees a picture written.
 */
export class IconAtlas<P> {
  private frame = 0;
  // Each size's cells, and its cell by icon
  private readonly slots = new Map<number, (Slot | undefined)[]>();
  private readonly byName = new Map<number, Map<string, number>>();
  private writes: CellWrite<P>[] = [];

  constructor(
    private readonly draw: (name: string, level: number) => Promise<P>,
    private readonly ready: () => void,
    private readonly dispose: (picture: P) => void = () => undefined,
  ) {
    for (const level of ICON_LEVELS) {
      const region = REGIONS[level];
      this.slots.set(
        level,
        new Array<Slot | undefined>((region?.columns ?? 0) * (region?.rows ?? 0)),
      );
      this.byName.set(level, new Map());
    }
  }

  /** Whether an icon of this frame is still being drawn at the size it wants. */
  get busy(): boolean {
    for (const slots of this.slots.values()) {
      if (slots.some((slot) => slot !== undefined && !slot.ready && slot.seen === this.frame)) {
        return true;
      }
    }

    return false;
  }

  /** A new frame: what it wants is kept over what earlier frames wanted. */
  begin(): void {
    this.frame += 1;
  }

  /**
   * want
   *
   * Args:    name: an icon's; level: one of ICON_LEVELS
   * Returns: its cell at that size when in; else the cell of another size of it already in (the
   *          nearest), the size wanted being drawn when there is room; undefined when none is in
   */
  want(name: string, level: number): AtlasCell | undefined {
    const index = this.byName.get(level)?.get(name);
    const slots = this.slots.get(level);
    const slot = index === undefined ? undefined : slots?.[index];

    if (slot && index !== undefined) {
      slot.seen = this.frame;

      if (slot.ready) {
        return cellAt(level, index);
      }
    } else {
      this.ask(name, level);
    }

    return this.standIn(name, level);
  }

  /**
   * takeWrites
   *
   * Returns: the cells drawn since the last call, to write into the texture; none most frames
   */
  takeWrites(): CellWrite<P>[] {
    if (this.writes.length === 0) {
      return NO_WRITES;
    }

    const writes = this.writes;
    this.writes = [];

    return writes;
  }

  /** The cells held or being drawn, all sizes. */
  get cells(): number {
    let count = 0;

    for (const names of this.byName.values()) {
      count += names.size;
    }

    return count;
  }

  // The cell of another size of the icon already in, the nearest size first
  private standIn(name: string, level: number): AtlasCell | undefined {
    const others = [...ICON_LEVELS].sort((a, b) => Math.abs(a - level) - Math.abs(b - level));

    for (const other of others) {
      if (other === level) {
        continue;
      }

      const index = this.byName.get(other)?.get(name);
      const slot = index === undefined ? undefined : this.slots.get(other)?.[index];

      if (slot?.ready && index !== undefined) {
        slot.seen = this.frame;
        return cellAt(other, index);
      }
    }

    return undefined;
  }

  // A cell of the size given to the icon, a free one or the one seen least recently (not this
  // frame), and its picture asked for; nothing when every cell was wanted this frame
  private ask(name: string, level: number): void {
    const slots = this.slots.get(level);
    const names = this.byName.get(level);

    if (!slots || !names) {
      return;
    }

    let chosen = -1;
    let oldest = Infinity;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];

      if (!slot) {
        chosen = i;
        break;
      }

      if (slot.ready && slot.seen < this.frame && slot.seen < oldest) {
        oldest = slot.seen;
        chosen = i;
      }
    }

    if (chosen < 0) {
      return;
    }

    const evicted = slots[chosen];

    if (evicted) {
      names.delete(evicted.name);
    }

    const slot: Slot = { name, ready: false, seen: this.frame };
    slots[chosen] = slot;
    names.set(name, chosen);
    const region = REGIONS[level];
    const side = ATLAS_SIDE / (region?.columns ?? 1);

    this.draw(name, level).then(
      (picture) => {
        // Given back already (the cell made room for another while drawn)
        if (slots[chosen] !== slot) {
          this.dispose(picture);
          return;
        }

        slot.ready = true;
        this.writes.push({
          picture,
          x: (chosen % (region?.columns ?? 1)) * side,
          y: (region?.top ?? 0) + Math.floor(chosen / (region?.columns ?? 1)) * side,
        });
        this.ready();
      },
      () => {
        // A cell that could not be drawn is given back; it is asked again when wanted
        if (slots[chosen] === slot) {
          slots[chosen] = undefined;
          names.delete(name);
        }
      },
    );
  }
}

const NO_WRITES: CellWrite<never>[] = [];

// The cells' texture coordinates by size and index, made once each
const cellCache = new Map<number, AtlasCell>();

// A cell's texture coordinates
function cellAt(level: number, index: number): AtlasCell {
  const key = level * 100_000 + index;
  let cell = cellCache.get(key);

  if (!cell) {
    const region = REGIONS[level] ?? { top: 0, columns: 1, rows: 1 };
    const side = ATLAS_SIDE / region.columns;
    const x = (index % region.columns) * side;
    const y = region.top + Math.floor(index / region.columns) * side;
    cell = {
      u0: x / ATLAS_SIDE,
      v0: y / ATLAS_SIDE,
      u1: (x + side) / ATLAS_SIDE,
      v1: (y + side) / ATLAS_SIDE,
      sdf: level === 512,
    };
    cellCache.set(key, cell);
  }

  return cell;
}

/**
 * IconDrawRequest, IconDrawAnswer
 *
 * Usage:  what the atlas's worker is asked (an icon's path data, none for an unknown name, a
 *         size, and for a logo the colour its path is filled with, else it is stroked in white)
 *         and answers (the cell's picture, or why it could not be drawn).
 */
export interface IconDrawRequest {
  id: number;
  paths: string[] | null;
  level: number;
  fill?: string;
}

export interface IconDrawAnswer {
  id: number;
  bitmap?: ImageBitmap;
  error?: string;
}

/**
 * drawIconCell
 *
 * Args:    context: a 2D context of level × level pixels, cleared; paths: the icon's path data,
 *          null for an unknown name; level: the cell's size; makeCanvas: a canvas of a size, for
 *          the blur of the cells of 512; fill: a logo's colour (CSS), none for Lucide's strokes
 * Purpose: the icon drawn in its cell, the 24 box in the middle and 2 around it: Lucide's paths
 *          stroked in white, 2 wide with round caps and joins, the cells of 512 blurred for the
 *          shader's threshold; a logo's path filled in its colour, never blurred (its colours are
 *          shown as they are, see cellThresholded); an unknown name as a dashed square holding "?"
 */
export function drawIconCell(
  context: OffscreenCanvasRenderingContext2D,
  paths: string[] | null,
  level: number,
  makeCanvas: (side: number) => OffscreenCanvas,
  fill?: string,
): void {
  if (paths && fill !== undefined) {
    const scale = level / 28;
    context.setTransform(scale, 0, 0, scale, 2 * scale, 2 * scale);
    context.fillStyle = fill;

    for (const d of paths) {
      context.fill(new Path2D(d));
    }

    return;
  }

  const sdf = level === 512;
  const sharp = sdf ? makeCanvas(level).getContext('2d') : context;

  if (!sharp) {
    return;
  }

  const scale = level / 28;
  sharp.setTransform(scale, 0, 0, scale, 2 * scale, 2 * scale);
  sharp.strokeStyle = '#ffffff';
  sharp.fillStyle = '#ffffff';
  sharp.lineWidth = 2;
  sharp.lineCap = 'round';
  sharp.lineJoin = 'round';

  if (paths) {
    for (const d of paths) {
      sharp.stroke(new Path2D(d));
    }
  } else {
    sharp.setLineDash([3, 2.5]);
    sharp.strokeRect(3, 3, 18, 18);
    sharp.setLineDash([]);
    sharp.font = 'bold 12px sans-serif';
    sharp.textAlign = 'center';
    sharp.textBaseline = 'middle';
    sharp.fillText('?', 12, 12.5);
  }

  if (sdf) {
    // Blurred by a tenth of the stroke: its edge, at half its alpha, stays where it was
    context.filter = `blur(${String(level / 140)}px)`;
    context.drawImage(sharp.canvas, 0, 0);
    context.filter = 'none';
  }
}

/**
 * iconDrawRequest
 *
 * Args:    id: the request's; icon: the icon, undefined for a name no set holds; level: the size
 * Returns: what the worker is asked for a stroked or filled cell: Lucide's paths, or a logo's path
 *          and its brand colour, or nothing for an unknown name ("?"); a cloud icon is no worker's
 *          (its SVG is decoded on the main thread, drawImageCell)
 */
export function iconDrawRequest(
  id: number,
  icon: IconEntry | undefined,
  level: number,
): IconDrawRequest {
  if (!icon || icon.d.length === 0) {
    return { id, paths: null, level };
  }

  return icon.kind === 'fill'
    ? { id, paths: icon.d, level, fill: `#${icon.hex ?? '000000'}` }
    : { id, paths: icon.d, level };
}

/**
 * cellThresholded
 *
 * Args:    cell: an icon's cell; kind: the icon's
 * Returns: whether the shader thresholds the cell's coverage: a cell of 512 of Lucide's strokes,
 *          blurred for it; a logo's or a cloud icon's cell is drawn sharp, its colours as they are
 */
export function cellThresholded(cell: AtlasCell, kind: IconKind): boolean {
  return cell.sdf && kind === 'stroke';
}

/**
 * sizedSvg
 *
 * Args:    svg: a cloud icon's SVG (packages/icons gives its root a viewBox, no size); side: pixels
 * Returns: the SVG with that width and height, so an image decodes it at the size it is drawn
 */
export function sizedSvg(svg: string, side: number): string {
  return svg.replace('<svg', `<svg width="${String(side)}" height="${String(side)}"`);
}

/**
 * drawImageCell
 *
 * Args:    context: a 2D context of level × level pixels, cleared; image: a cloud icon's SVG
 *          decoded at the inner side (level × CELL_ICON_SHARE); level: the cell's size
 * Purpose: the image drawn in the cell's 24 box, 2 left around it as for the other kinds, in its
 *          own colours
 */
export function drawImageCell(
  context: OffscreenCanvasRenderingContext2D,
  image: CanvasImageSource,
  level: number,
): void {
  const margin = (level * 2) / 28;
  const side = level * CELL_ICON_SHARE;
  context.drawImage(image, margin, margin, side, side);
}
