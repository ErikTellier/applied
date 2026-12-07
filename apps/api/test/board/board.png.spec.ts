// The PNG encoder (docs/specs/engine-optimisation.md, Seed): a standard decoder (pngjs) gives each
// pixel its palette colour back, opaque.
import { PNG } from 'pngjs';
import type { PaletteImage } from '../../src/board/board.palette.js';
import { decodePng, encodePng, FAST } from '../../src/board/board.png.js';
import { TILE_PX } from '../../src/board/board.raster.js';

// An image of `colors` colours, its pixels' indices from a seeded sequence
function noise(width: number, height: number, colors = 256): PaletteImage {
  let state = 12_345;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    return state >>> 24;
  };

  return {
    palette: Uint8Array.from({ length: colors * 3 }, next),
    indices: Uint8Array.from({ length: width * height }, () => next() % colors),
  };
}

// The RGBA pixels the image stands for
function rgba({ palette, indices }: PaletteImage): Uint8Array {
  const pixels = new Uint8Array(indices.length * 4);

  indices.forEach((index, i) => {
    pixels.set([...palette.subarray(index * 3, index * 3 + 3), 255], i * 4);
  });

  return pixels;
}

describe('encodePng', () => {
  it('encodes a tile a standard decoder reads back pixel for pixel', () => {
    const image = noise(TILE_PX, TILE_PX);

    const decoded = PNG.sync.read(encodePng(image, TILE_PX, TILE_PX));

    expect(decoded.width).toBe(TILE_PX);
    expect(decoded.height).toBe(TILE_PX);
    expect(new Uint8Array(decoded.data)).toEqual(rgba(image));
  });

  it('encodes an image that is not square, of few colours', () => {
    const image = noise(3, 5, 2);

    const decoded = PNG.sync.read(encodePng(image, 3, 5));

    expect([decoded.width, decoded.height]).toEqual([3, 5]);
    expect(new Uint8Array(decoded.data)).toEqual(rgba(image));
  });

  it('keeps a tile of one colour small', () => {
    const image = {
      palette: Uint8Array.of(200, 200, 200),
      indices: new Uint8Array(TILE_PX * TILE_PX),
    };

    expect(encodePng(image, TILE_PX, TILE_PX).length).toBeLessThan(1_000);
  });

  it.each([
    ['pixels that do not match the size', noise(2, 3), 2, 2],
    ['a palette of no colour', { palette: new Uint8Array(0), indices: new Uint8Array(4) }, 2, 2],
    ['a palette of 257 colours', noise(2, 2, 257), 2, 2],
    [
      'a palette not made of whole colours',
      { palette: new Uint8Array(4), indices: new Uint8Array(4) },
      2,
      2,
    ],
  ])('refuses %s', (_, image, width, height) => {
    expect(() => encodePng(image, width, height)).toThrow(RangeError);
  });
});

describe('decodePng', () => {
  it('reads back what encodePng wrote, at any level', () => {
    const image = noise(300, 7, 40);

    for (const png of [encodePng(image, 300, 7), encodePng(image, 300, 7, FAST)]) {
      expect(decodePng(png)).toEqual({ image, width: 300, height: 7 });
    }
  });

  it('refuses a PNG of another kind', () => {
    const rgba = new PNG({ width: 2, height: 2 });

    expect(() => decodePng(PNG.sync.write(rgba))).toThrow(RangeError);
    expect(() => decodePng(Buffer.from('not a png'))).toThrow(RangeError);
  });
});
