// The palettes as the shaders hold them (docs/specs/diamond-and-colours.md): a brick's instance and
// a glyph carry indices, not colours, so the eight fills and the eight colours live in the
// programs as constants, written once from the contracts' lists.
import { BRICK_COLORS, BRICK_FILLS, BRICK_TEXT_COLORS } from '@applied/contracts/brick';

/**
 * paletteGlsl
 *
 * Args:    name: the constant's name; colors: 0xRRGGBB colours
 * Returns: a GLSL ES 3.00 constant array of them, vec3s from 0 to 1
 */
export function paletteGlsl(name: string, colors: readonly number[]): string {
  const vectors = colors.map(
    (color) =>
      `vec3(${[color >>> 16, (color >>> 8) & 0xff, color & 0xff]
        .map((channel) => (channel / 255).toFixed(6))
        .join(', ')})`,
  );
  const count = String(colors.length);

  return `const vec3 ${name}[${count}] = vec3[${count}](${vectors.join(', ')});`;
}

/**
 * The texts' tones: the eight colours' text shades, padded to sixteen so a tone's index is read
 * with a mask.
 */
export const TEXT_TONES: readonly number[] = [
  ...BRICK_TEXT_COLORS,
  ...Array.from({ length: 16 - BRICK_TEXT_COLORS.length }, () => 0),
];

/** The fills (FILLS), the colours of the lines (COLORS) and of the texts (TEXT_COLORS), in GLSL. */
export const PALETTES_GLSL = [
  paletteGlsl('FILLS', BRICK_FILLS),
  paletteGlsl('COLORS', BRICK_COLORS),
  paletteGlsl('TEXT_COLORS', TEXT_TONES),
].join('\n');
