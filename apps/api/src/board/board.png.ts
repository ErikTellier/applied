// A PNG encoder for the preview tiles (docs/specs/engine-optimisation.md, Seed): 8-bit indexed
// colour (a palette of at most 256 colours, board.palette.ts), not interlaced, rows unfiltered
// (filters do not help indices), compressed by Node's zlib; and the decoder of those files alone,
// for the preview painted again tile by tile. No image library: the tiles need nothing more.
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import type { PaletteImage } from './board.palette.js';

// The PNG signature, then a chunk's length, type and CRC
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const UINT32_BYTES = 4;

// IHDR: bit depth 8, colour type 3 (indexed), compression 0, filter 0, interlace 0
const BIT_DEPTH = 8;
const COLOR_TYPE_INDEXED = 3;
const HEADER_BYTES = 13;

// Filter type "None", before every row
const FILTER_NONE = 0;
const RGB = 3;
const MAX_COLORS = 256;

/** The smallest output: the seed encodes the atlas once. */
export const SMALLEST = 9;

/**
 * Nearly as small (6 % more on a million bricks' atlas), fourteen times faster: the atlas encoded
 * again at each bake of the preview.
 */
export const FAST = 3;

/**
 * encodePng
 *
 * Args:    image: its palette and a byte a pixel; width, height: its size; level: zlib's,
 *          SMALLEST by default
 * Returns: the PNG file
 */
export function encodePng(
  { palette, indices }: PaletteImage,
  width: number,
  height: number,
  level: number = SMALLEST,
): Buffer {
  const colors = palette.length / RGB;

  if (
    indices.length !== width * height ||
    !Number.isInteger(colors) ||
    colors < 1 ||
    colors > MAX_COLORS
  ) {
    throw new RangeError(
      `encodePng: ${String(indices.length)} pixels and ${String(palette.length)} palette bytes for ${String(width)}×${String(height)}`,
    );
  }

  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(BIT_DEPTH, 8);
  header.writeUInt8(COLOR_TYPE_INDEXED, 9);

  const rows = Buffer.alloc((width + 1) * height);

  for (let row = 0; row < height; row++) {
    rows[row * (width + 1)] = FILTER_NONE;
    rows.set(indices.subarray(row * width, (row + 1) * width), row * (width + 1) + 1);
  }

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('PLTE', Buffer.from(palette)),
    chunk('IDAT', deflateSync(rows, { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * decodePng
 *
 * Args:    png: a file encodePng wrote
 * Returns: its image, width and height; throws for any other PNG (another colour type, a
 * filtered row)
 */
export function decodePng(png: Buffer): { image: PaletteImage; width: number; height: number } {
  if (!png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
    throw new RangeError('decodePng: not a PNG');
  }

  let header: Buffer | undefined;
  let palette: Buffer | undefined;
  const data: Buffer[] = [];

  for (let at = SIGNATURE.length; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + UINT32_BYTES, at + 2 * UINT32_BYTES);
    const body = png.subarray(at + 2 * UINT32_BYTES, at + 2 * UINT32_BYTES + length);

    if (type === 'IHDR') {
      header = body;
    } else if (type === 'PLTE') {
      palette = body;
    } else if (type === 'IDAT') {
      data.push(body);
    }

    at += 3 * UINT32_BYTES + length;
  }

  if (
    !header ||
    !palette ||
    header.readUInt8(8) !== BIT_DEPTH ||
    header.readUInt8(9) !== COLOR_TYPE_INDEXED ||
    header.readUInt8(12) !== 0
  ) {
    throw new RangeError('decodePng: not an 8-bit indexed PNG, not interlaced');
  }

  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const rows = inflateSync(Buffer.concat(data));

  if (rows.length !== (width + 1) * height) {
    throw new RangeError('decodePng: the pixels do not fill the image');
  }

  const indices = new Uint8Array(width * height);

  for (let row = 0; row < height; row++) {
    if (rows[row * (width + 1)] !== FILTER_NONE) {
      throw new RangeError(`decodePng: row ${String(row)} is filtered`);
    }

    indices.set(rows.subarray(row * (width + 1) + 1, (row + 1) * (width + 1)), row * width);
  }

  return { image: { palette: new Uint8Array(palette), indices }, width, height };
}

// A chunk: its data's length, its type, its data, the CRC of type and data
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(UINT32_BYTES);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(UINT32_BYTES);
  crc.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, crc]);
}
