// A preview tile reduced to a palette (docs/specs/engine-optimisation.md, Seed): painted on the
// board's background, so it needs no transparency, then its colours reduced to at most 256, so
// it is stored as an indexed PNG, one byte a pixel: about four times lighter than RGBA, a block's
// mean colour within one level of 255. A tile of few colours keeps them exactly; one of more is
// reduced by k-means, fitted on a sample of its pixels, every pixel then given its nearest colour.

/**
 * PaletteImage
 *
 * Usage:  an image of at most 256 colours.
 * Fields: palette (red, green, blue for each colour), indices (a pixel's colour, row after row)
 */
export interface PaletteImage {
  palette: Uint8Array;
  indices: Uint8Array;
}

/** The colours a palette holds at most. */
export const MAX_COLORS = 256;

const CHANNELS = 4;
const RGB = 3;
const OPAQUE = 255;

// The k-means: fitted on SAMPLE_PIXELS pixels at most, spread evenly over the image (a tile's
// pixel out of 2; one out of 50 of a million squares' atlas), over ITERATIONS rounds: its time
// stays the same whatever the image's size
const SAMPLE_PIXELS = 32_768;
const ITERATIONS = 10;

/**
 * toPaletteImage
 *
 * Args:    pixels: RGBA pixels, not premultiplied; background: the colour under them (0xRRGGBB)
 * Returns: the same image painted on the background, its colours reduced to at most 256; the
 * same input always gives the same output
 */
export function toPaletteImage(pixels: Uint8ClampedArray, background: number): PaletteImage {
  const colors = onBackground(pixels, background);
  const exact = exactPalette(colors);

  return exact ?? reducedPalette(colors);
}

/**
 * toGivenPalette
 *
 * Args:    pixels: RGBA pixels, not premultiplied; background: the colour under them (0xRRGGBB);
 *          palette: the colours of the image they are painted into
 * Returns: the same pixels painted on the background, as indices into that palette, and the
 * palette, which a colour it lacks joins while it holds fewer than 256 (the colours then stay
 * exact), the nearest standing for it once full
 * Purpose: a preview tile painted again into the atlas, its other tiles left as they are
 */
export function toGivenPalette(
  pixels: Uint8ClampedArray,
  background: number,
  palette: Uint8Array,
): PaletteImage {
  const colors = onBackground(pixels, background);
  const count = colors.length / RGB;
  const indices = new Uint8Array(count);
  const known = new Map<number, number>();
  let grown = Array.from(palette);

  for (let k = 0; k < palette.length / RGB; k++) {
    const key =
      (at(palette, k * RGB) << 16) | (at(palette, k * RGB + 1) << 8) | at(palette, k * RGB + 2);

    if (!known.has(key)) {
      known.set(key, k);
    }
  }

  for (let i = 0; i < count; i++) {
    const key =
      (at(colors, i * RGB) << 16) | (at(colors, i * RGB + 1) << 8) | at(colors, i * RGB + 2);
    let index = known.get(key);

    if (index === undefined) {
      if (grown.length / RGB < MAX_COLORS) {
        index = grown.length / RGB;
        grown = [...grown, (key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff];
      } else {
        index = nearest(grown, colors, i);
      }

      known.set(key, index);
    }

    indices[i] = index;
  }

  return { palette: Uint8Array.from(grown), indices };
}

// RGB pixels: each RGBA pixel blended over the background by its alpha
function onBackground(pixels: Uint8ClampedArray, background: number): Uint8Array {
  const under = [(background >> 16) & 0xff, (background >> 8) & 0xff, background & 0xff];
  const count = pixels.length / CHANNELS;
  const colors = new Uint8Array(count * RGB);

  for (let i = 0; i < count; i++) {
    const alpha = at(pixels, i * CHANNELS + RGB) / OPAQUE;

    for (let c = 0; c < RGB; c++) {
      colors[i * RGB + c] = Math.round(
        at(pixels, i * CHANNELS + c) * alpha + at(under, c) * (1 - alpha),
      );
    }
  }

  return colors;
}

// The image's own colours, when they are 256 or fewer; null when more
function exactPalette(colors: Uint8Array): PaletteImage | null {
  const count = colors.length / RGB;
  const indexOf = new Map<number, number>();
  const indices = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const key =
      (at(colors, i * RGB) << 16) | (at(colors, i * RGB + 1) << 8) | at(colors, i * RGB + 2);
    let index = indexOf.get(key);

    if (index === undefined) {
      if (indexOf.size === MAX_COLORS) {
        return null;
      }

      index = indexOf.size;
      indexOf.set(key, index);
    }

    indices[i] = index;
  }

  const palette = new Uint8Array(indexOf.size * RGB);

  for (const [key, index] of indexOf) {
    palette.set([(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff], index * RGB);
  }

  return { palette, indices };
}

// 256 colours fitted by k-means on a sample, every pixel then given the nearest
function reducedPalette(colors: Uint8Array): PaletteImage {
  const count = colors.length / RGB;
  const every = Math.max(1, Math.floor(count / SAMPLE_PIXELS));
  const sample = Array.from({ length: Math.ceil(count / every) }, (_, i) => i * every);
  // Started on colours spread evenly over the sample
  const centres = new Float64Array(MAX_COLORS * RGB);

  for (let k = 0; k < MAX_COLORS; k++) {
    const pixel = at(sample, Math.floor(((k + 0.5) * sample.length) / MAX_COLORS));

    for (let c = 0; c < RGB; c++) {
      centres[k * RGB + c] = at(colors, pixel * RGB + c);
    }
  }

  for (let round = 0; round < ITERATIONS; round++) {
    const sums = new Float64Array(MAX_COLORS * (RGB + 1));

    for (const pixel of sample) {
      const k = nearest(centres, colors, pixel);

      for (let c = 0; c < RGB; c++) {
        sums[k * (RGB + 1) + c] = at(sums, k * (RGB + 1) + c) + at(colors, pixel * RGB + c);
      }

      sums[k * (RGB + 1) + RGB] = at(sums, k * (RGB + 1) + RGB) + 1;
    }

    // A centre no pixel chose stays where it is
    for (let k = 0; k < MAX_COLORS; k++) {
      const members = at(sums, k * (RGB + 1) + RGB);

      for (let c = 0; c < RGB && members > 0; c++) {
        centres[k * RGB + c] = at(sums, k * (RGB + 1) + c) / members;
      }
    }
  }

  const palette = Uint8Array.from(centres, (value) => Math.round(value));
  const indices = new Uint8Array(count);
  // A colour met again (the background, most of all) is not searched again
  const known = new Map<number, number>();

  for (let i = 0; i < count; i++) {
    const key =
      (at(colors, i * RGB) << 16) | (at(colors, i * RGB + 1) << 8) | at(colors, i * RGB + 2);
    let index = known.get(key);

    if (index === undefined) {
      index = nearest(palette, colors, i);
      known.set(key, index);
    }

    indices[i] = index;
  }

  return { palette, indices };
}

// The index of the centre nearest the pixel's colour
function nearest(centres: ArrayLike<number>, colors: Uint8Array, pixel: number): number {
  const red = at(colors, pixel * RGB);
  const green = at(colors, pixel * RGB + 1);
  const blue = at(colors, pixel * RGB + 2);
  let best = 0;
  let bestDistance = Infinity;

  for (let k = 0; k < centres.length / RGB; k++) {
    const dr = at(centres, k * RGB) - red;
    const dg = at(centres, k * RGB + 1) - green;
    const db = at(centres, k * RGB + 2) - blue;
    const distance = dr * dr + dg * dg + db * db;

    if (distance < bestDistance) {
      bestDistance = distance;
      best = k;
    }
  }

  return best;
}

// The value at i, i within the array: the fallback is never taken, hence left out of the coverage
function at(values: ArrayLike<number>, i: number): number {
  /* v8 ignore next */
  return values[i] ?? 0;
}
