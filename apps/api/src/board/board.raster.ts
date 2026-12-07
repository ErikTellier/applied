// The raster tiles' pixels (docs/specs/board-tiles.md, Geometry): a tile of level 0 painted from
// bricks (docs/specs/brick.md: their fills), a tile of level z + 1 reduced from its four children. A tile is 256 × 256 RGBA pixels,
// row after row, not premultiplied; null stands for a tile with nothing on it.
import { BRICK_FILLS, type Bricks } from '@applied/contracts/brick';
import { CELL_SIZE } from '@applied/contracts/chunk';

/** The side of a tile, in pixels. */
export const TILE_PX = 256;

// Board units a pixel of level 0 covers
const UNITS_PER_PX = CELL_SIZE / TILE_PX;

const CHANNELS = 4;
const OPAQUE = 255;

/** A tile's pixels: TILE_PX × TILE_PX × RGBA. */
export type TilePixels = Uint8ClampedArray<ArrayBuffer>;

/**
 * paintTile
 *
 * Args:
 *   - bricks: the bricks to paint, in drawing order (id order); those off the tile are clipped
 *   - originX, originY: the board point at the tile's top-left corner
 *
 * Returns: the tile of level 0 there, or null when no brick touches it
 * Purpose: each brick's fill covers the whole pixels between its rounded edges, at least one,
 * opaque, a later brick over an earlier one; the rest stays transparent. Borders and texts are
 * left out: below a pixel at the levels the preview is drawn
 */
export function paintTile(bricks: Bricks, originX: number, originY: number): TilePixels | null {
  const pixels: TilePixels = new Uint8ClampedArray(TILE_PX * TILE_PX * CHANNELS);
  let painted = false;

  for (let i = 0; i < bricks.x.length; i++) {
    const x = ((bricks.x[i] ?? 0) - originX) / UNITS_PER_PX;
    const y = ((bricks.y[i] ?? 0) - originY) / UNITS_PER_PX;
    const width = (bricks.width[i] ?? 0) / UNITS_PER_PX;
    const height = (bricks.height[i] ?? 0) / UNITS_PER_PX;
    const left = Math.round(x);
    const top = Math.round(y);
    const right = Math.max(Math.round(x + width), left + 1);
    const bottom = Math.max(Math.round(y + height), top + 1);
    const x0 = Math.max(left, 0);
    const y0 = Math.max(top, 0);
    const x1 = Math.min(right, TILE_PX);
    const y1 = Math.min(bottom, TILE_PX);

    if (x0 >= x1 || y0 >= y1) {
      continue;
    }

    const color = BRICK_FILLS[bricks.fill[i] ?? 0] ?? BRICK_FILLS[0];
    const red = (color >>> 16) & 0xff;
    const green = (color >>> 8) & 0xff;
    const blue = color & 0xff;

    for (let row = y0; row < y1; row++) {
      for (let column = x0; column < x1; column++) {
        const at = (row * TILE_PX + column) * CHANNELS;
        pixels[at] = red;
        pixels[at + 1] = green;
        pixels[at + 2] = blue;
        pixels[at + 3] = OPAQUE;
      }
    }

    painted = true;
  }

  return painted ? pixels : null;
}

/**
 * reduceTiles
 *
 * Args:    children: the four tiles of the level below, top-left, top-right, bottom-left,
 *          bottom-right (null when empty)
 * Returns: their parent, each pixel the mean of the four it covers, or null when all are empty
 * Purpose: the transparency is the mean of the four; the colour, the mean of the colours weighted
 * by their opacity, so a transparent pixel does not darken its neighbours
 */
export function reduceTiles(
  children: readonly [TilePixels | null, TilePixels | null, TilePixels | null, TilePixels | null],
): TilePixels | null {
  if (children.every((child) => child === null)) {
    return null;
  }

  const parent: TilePixels = new Uint8ClampedArray(TILE_PX * TILE_PX * CHANNELS);
  const half = TILE_PX / 2;

  children.forEach((child, quarter) => {
    if (!child) {
      return;
    }

    const offsetX = (quarter % 2) * half;
    const offsetY = Math.floor(quarter / 2) * half;

    for (let row = 0; row < half; row++) {
      for (let column = 0; column < half; column++) {
        reducePixel(child, column * 2, row * 2, parent, offsetX + column, offsetY + row);
      }
    }
  });

  return parent;
}

// One parent pixel from the 2 × 2 child pixels whose top-left one is (x, y): unrolled, the
// million bricks' preview reduces some fifty million of them
function reducePixel(
  child: TilePixels,
  x: number,
  y: number,
  parent: TilePixels,
  parentX: number,
  parentY: number,
): void {
  const topLeft = (y * TILE_PX + x) * CHANNELS;
  const bottomLeft = topLeft + TILE_PX * CHANNELS;
  const a0 = child[topLeft + 3] ?? 0;
  const a1 = child[topLeft + CHANNELS + 3] ?? 0;
  const a2 = child[bottomLeft + 3] ?? 0;
  const a3 = child[bottomLeft + CHANNELS + 3] ?? 0;
  const alpha = a0 + a1 + a2 + a3;

  if (alpha === 0) {
    return;
  }

  const target = (parentY * TILE_PX + parentX) * CHANNELS;

  for (let c = 0; c < 3; c++) {
    const sum =
      (child[topLeft + c] ?? 0) * a0 +
      (child[topLeft + CHANNELS + c] ?? 0) * a1 +
      (child[bottomLeft + c] ?? 0) * a2 +
      (child[bottomLeft + CHANNELS + c] ?? 0) * a3;
    parent[target + c] = Math.round(sum / alpha);
  }

  parent[target + 3] = Math.round(alpha / 4);
}
