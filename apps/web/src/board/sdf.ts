// A glyph's signed distance field (docs/specs/brick.md, Front): for each pixel of its raster,
// how far it lies from the glyph's outline, inside or out, so a shader finds the outline again,
// sharp, at any zoom. The exact Euclidean distance transform of Felzenszwalb and Huttenlocher,
// as Mapbox's tiny-sdf computes it: a pixel partly covered starts at its distance from the edge
// within it, half a pixel at most.

const INF = 1e20;

/**
 * signedDistanceField
 *
 * Args:
 *   - coverage: the glyph's raster, how much of each pixel it covers, 0 to 255, row by row
 *   - width, height: its size, in pixels
 *   - radius:   the distance, in pixels, the field spans from the outline
 *   - cutoff:   the share of the range kept for the outside: the outline lies at 1 - cutoff
 *
 * Returns: the field, 0 to 255, row by row: 255 × (1 - cutoff) on the outline, more inside, less
 * outside, saturated `radius × cutoff` pixels inside and `radius × (1 - cutoff)` outside (the
 * outside is what a shader smooths and what a halo would need)
 */
export function signedDistanceField(
  coverage: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  cutoff: number,
): Uint8ClampedArray {
  const size = width * height;
  const outer = new Float64Array(size);
  const inner = new Float64Array(size);

  for (let i = 0; i < size; i++) {
    const a = (coverage[i] ?? 0) / 255;

    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = 0.5 - a;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }

  const longest = Math.max(width, height);
  const f = new Float64Array(longest);
  const v = new Uint16Array(longest);
  const z = new Float64Array(longest + 1);
  transform(outer, width, height, f, v, z);
  transform(inner, width, height, f, v, z);

  const field = new Uint8ClampedArray(size);

  for (let i = 0; i < size; i++) {
    const distance = Math.sqrt(outer[i] ?? 0) - Math.sqrt(inner[i] ?? 0);
    field[i] = Math.round(255 - 255 * (distance / radius + cutoff));
  }

  return field;
}

// The squared distance transform of a grid, in place: by columns, then by rows
function transform(
  grid: Float64Array,
  width: number,
  height: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
): void {
  for (let x = 0; x < width; x++) {
    transform1d(grid, x, width, height, f, v, z);
  }

  for (let y = 0; y < height; y++) {
    transform1d(grid, y * width, 1, width, f, v, z);
  }
}

// The squared distance transform of one line of the grid: the lower envelope of the parabolas
// rooted at each sample
function transform1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
): void {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset] ?? INF;

  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride] ?? INF;
    const q2 = q * q;
    let s: number;

    do {
      const r = v[k] ?? 0;
      s = ((f[q] ?? 0) - (f[r] ?? 0) + q2 - r * r) / (q - r) / 2;
    } while (s <= (z[k] ?? 0) && --k > -1);

    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  for (let q = 0, k = 0; q < length; q++) {
    while ((z[k + 1] ?? INF) < q) {
      k++;
    }

    const r = v[k] ?? 0;
    const qr = q - r;
    grid[offset + q * stride] = (f[r] ?? 0) + qr * qr;
  }
}
