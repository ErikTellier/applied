// A preview tile reduced to a palette: painted on the background, its own colours kept when they
// are 256 or fewer, else reduced to 256 with every 32-pixel block's mean colour within one level.
import {
  MAX_COLORS,
  toGivenPalette,
  toPaletteImage,
  type PaletteImage,
} from '../../src/board/board.palette.js';

const BACKGROUND = 0x102030;
const SIDE = 256;

// The colour of a pixel, as [red, green, blue]
function colorAt({ palette, indices }: PaletteImage, i: number): number[] {
  const index = indices[i] ?? 0;
  return Array.from(palette.subarray(index * 3, index * 3 + 3));
}

// A SIDE × SIDE image whose pixel i is color(i), opaque
function image(color: (i: number) => [number, number, number]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(SIDE * SIDE * 4);

  for (let i = 0; i < SIDE * SIDE; i++) {
    pixels.set([...color(i), 255], i * 4);
  }

  return pixels;
}

describe('toPaletteImage', () => {
  it('paints the pixels on the background by their alpha', () => {
    const pixels = Uint8ClampedArray.of(0, 0, 0, 0, 255, 255, 255, 255, 200, 100, 0, 128);

    const result = toPaletteImage(pixels, BACKGROUND);

    expect(colorAt(result, 0)).toEqual([0x10, 0x20, 0x30]);
    expect(colorAt(result, 1)).toEqual([255, 255, 255]);
    expect(colorAt(result, 2)).toEqual([108, 66, 24]);
  });

  it('keeps an image of 256 colours or fewer exactly', () => {
    const pixels = image((i) => [i % 256, 7, 9]);

    const result = toPaletteImage(pixels, BACKGROUND);

    expect(result.palette.length).toBe(256 * 3);
    for (const i of [0, 1, 255, 256, SIDE * SIDE - 1]) {
      expect(colorAt(result, i)).toEqual([i % 256, 7, 9]);
    }
  });

  it('reduces an image of more colours to 256, each block of 32 pixels within one level', () => {
    // Noise from a seeded sequence: every pixel its own colour, or nearly
    let state = 12_345;
    const random = (): number => {
      state = (state * 1_103_515_245 + 12_345) >>> 0;
      return state >>> 24;
    };
    const pixels = image(() => [random(), random(), random()]);

    const result = toPaletteImage(pixels, BACKGROUND);

    expect(result.palette.length).toBe(MAX_COLORS * 3);
    let worst = 0;

    for (let by = 0; by < SIDE; by += 32) {
      for (let bx = 0; bx < SIDE; bx += 32) {
        const before = [0, 0, 0];
        const after = [0, 0, 0];

        for (let y = by; y < by + 32; y++) {
          for (let x = bx; x < bx + 32; x++) {
            const i = y * SIDE + x;
            const color = colorAt(result, i);

            for (let c = 0; c < 3; c++) {
              before[c] = (before[c] ?? 0) + (pixels[i * 4 + c] ?? 0);
              after[c] = (after[c] ?? 0) + (color[c] ?? 0);
            }
          }
        }

        before.forEach((sum, c) => {
          worst = Math.max(worst, Math.abs(sum - (after[c] ?? 0)) / (32 * 32));
        });
      }
    }

    expect(worst).toBeLessThanOrEqual(1);
  });

  it('gives the same result for the same image', () => {
    const pixels = image((i) => [(i * 7) % 251, (i * 13) % 241, (i * 17) % 239]);

    expect(toPaletteImage(pixels, BACKGROUND)).toEqual(toPaletteImage(pixels, BACKGROUND));
  });
});

describe('toGivenPalette', () => {
  // Opaque RGBA pixels of the colours given (0xRRGGBB)
  const opaque = (colors: number[]): Uint8ClampedArray =>
    Uint8ClampedArray.from(
      colors.flatMap((c) => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff, 255]),
    );

  it('gives each pixel its colour in the palette, adding those it lacks while there is room', () => {
    const palette = Uint8Array.of(0x10, 0x20, 0x30, 0xff, 0xff, 0xff);

    const image = toGivenPalette(opaque([0xffffff, 0x102030, 0xabcdef]), 0x000000, palette);

    expect(Array.from(image.indices)).toEqual([1, 0, 2]);
    expect(Array.from(image.palette)).toEqual([
      0x10, 0x20, 0x30, 0xff, 0xff, 0xff, 0xab, 0xcd, 0xef,
    ]);
  });

  it('gives a colour a full palette lacks the nearest of its colours', () => {
    const palette = Uint8Array.from({ length: MAX_COLORS * 3 }, (_, i) =>
      Math.floor(i / 3) === 7 ? 200 : 0,
    );

    const image = toGivenPalette(opaque([0xc8c8c9]), 0x000000, palette);

    expect(Array.from(image.indices)).toEqual([7]);
    expect(image.palette).toHaveLength(MAX_COLORS * 3);
  });
});
