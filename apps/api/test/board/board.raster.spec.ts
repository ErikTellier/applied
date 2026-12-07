// The raster tiles' pixels (criterion 5 of docs/specs/board-tiles.md): a square fills its rounded
// pixels, at least one, later ids over earlier ones, the rest transparent; a parent pixel is the
// mean of its four, weighted by their opacity.
import { allocate, type Squares } from '@applied/contracts/board';
import { paintTile, reduceTiles, TILE_PX, type TilePixels } from '../../src/board/board.raster.js';

// A level-0 pixel covers 8 board units
const UNIT = 8;

// Squares from [x, y, size, color] rows
function squaresOf(rows: [number, number, number, number][]): Squares {
  const { squares } = allocate(rows.length);

  rows.forEach(([x, y, size, color], i) => {
    squares.x[i] = x;
    squares.y[i] = y;
    squares.size[i] = size;
    squares.color[i] = color;
  });

  return squares;
}

// The RGBA of a pixel
function pixel(tile: TilePixels | null, x: number, y: number): number[] {
  const at = (y * TILE_PX + x) * 4;

  return Array.from(tile?.subarray(at, at + 4) ?? []);
}

// The pixels whose alpha is not 0, as "x,y"
function paintedPixels(tile: TilePixels | null): string[] {
  const painted: string[] = [];

  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      if (pixel(tile, x, y)[3] !== 0) {
        painted.push(`${String(x)},${String(y)}`);
      }
    }
  }

  return painted;
}

// A tile of one colour and alpha
function filled(red: number, green: number, blue: number, alpha: number): TilePixels {
  const tile = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);

  for (let at = 0; at < tile.length; at += 4) {
    tile.set([red, green, blue, alpha], at);
  }

  return tile;
}

describe('paintTile', () => {
  it('fills the pixels between the rounded edges of a square, opaque, in its colour', () => {
    // From 2.5 px to 5 px across (rounded 3 to 5), 1 px to 3.5 px down (1 to 4)
    const tile = paintTile(squaresOf([[20, 8, 20, 0x123456]]), 0, 0);

    expect(paintedPixels(tile)).toEqual(['3,1', '4,1', '3,2', '4,2', '3,3', '4,3']);
    expect(pixel(tile, 3, 1)).toEqual([0x12, 0x34, 0x56, 255]);
  });

  it('gives a square smaller than a pixel one pixel', () => {
    const tile = paintTile(squaresOf([[10 * UNIT + 1, 7 * UNIT + 1, 2, 0xffffff]]), 0, 0);

    expect(paintedPixels(tile)).toEqual(['10,7']);
  });

  it('paints a later square over an earlier one', () => {
    const tile = paintTile(
      squaresOf([
        [0, 0, 4 * UNIT, 0xff0000],
        [2 * UNIT, 2 * UNIT, 4 * UNIT, 0x0000ff],
      ]),
      0,
      0,
    );

    expect(pixel(tile, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(pixel(tile, 3, 3)).toEqual([0, 0, 255, 255]);
  });

  it('places the squares from the tile origin and clips those overhanging it', () => {
    const originX = 2048;
    const originY = -2048;
    const tile = paintTile(
      squaresOf([
        // 4 px square overhanging the left edge by 2 px: columns 0 and 1, rows 10 to 13
        [originX - 2 * UNIT, originY + 10 * UNIT, 4 * UNIT, 0x00ff00],
        // Overhangs the bottom-right corner
        [originX + 255 * UNIT, originY + 255 * UNIT, 4 * UNIT, 0x00ff00],
      ]),
      originX,
      originY,
    );

    expect(paintedPixels(tile)).toEqual([
      '0,10',
      '1,10',
      '0,11',
      '1,11',
      '0,12',
      '1,12',
      '0,13',
      '1,13',
      '255,255',
    ]);
  });

  it('leaves everything else transparent, and gives null when no square touches the tile', () => {
    expect(pixel(paintTile(squaresOf([[0, 0, 10, 0xffffff]]), 0, 0), 100, 100)).toEqual([
      0, 0, 0, 0,
    ]);
    expect(paintTile(squaresOf([[5000, 0, 40, 0xffffff]]), 0, 0)).toBeNull();
    expect(paintTile(squaresOf([]), 0, 0)).toBeNull();
  });
});

describe('reduceTiles', () => {
  it('puts each child in its quarter, at half size', () => {
    const parent = reduceTiles([
      filled(255, 0, 0, 255),
      filled(0, 255, 0, 255),
      filled(0, 0, 255, 255),
      null,
    ]);

    expect(pixel(parent, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(parent, 127, 127)).toEqual([255, 0, 0, 255]);
    expect(pixel(parent, 128, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(parent, 0, 128)).toEqual([0, 0, 255, 255]);
    expect(pixel(parent, 255, 255)).toEqual([0, 0, 0, 0]);
  });

  it('makes each pixel the mean of its four, transparent ones not darkening it', () => {
    const child = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
    // Under parent pixel (0, 0): red, blue, transparent, transparent
    child.set([255, 0, 0, 255], 0);
    child.set([0, 0, 255, 255], 4);
    // Under parent pixel (1, 0): one half-transparent white, three transparent
    child.set([255, 255, 255, 128], 8);

    const parent = reduceTiles([child, null, null, null]);

    expect(pixel(parent, 0, 0)).toEqual([128, 0, 128, 128]);
    expect(pixel(parent, 1, 0)).toEqual([255, 255, 255, 32]);
    expect(pixel(parent, 2, 0)).toEqual([0, 0, 0, 0]);
  });

  it('gives null when all four children are empty', () => {
    expect(reduceTiles([null, null, null, null])).toBeNull();
  });
});
