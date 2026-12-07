// A PNG encoder for the preview tiles (docs/specs/engine-optimisation.md, Seed): 8-bit indexed
// colour (a palette of at most 256 colours, board.palette.ts), not interlaced, rows unfiltered
// (filters do not help indices), compressed by Node's zlib. No image library: the tiles need
// nothing more.
import { crc32, deflateSync } from 'node:zlib';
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

// The smallest output: the seed encodes one tile a chunk, a handful
const COMPRESSION_LEVEL = 9;

/**
 * encodePng
 *
 * Args:    image: its palette and a byte a pixel; width, height: its size
 * Returns: the PNG file
 */
export function encodePng(
  { palette, indices }: PaletteImage,
  width: number,
  height: number,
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
    chunk('IDAT', deflateSync(rows, { level: COMPRESSION_LEVEL })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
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
