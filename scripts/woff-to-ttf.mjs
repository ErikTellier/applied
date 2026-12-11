// A WOFF (version 1) font turned back into the TrueType file it was made from, for the server's
// thumbnails (crates/applied-server/fonts/, docs/specs/rich-text.md): the faces the board draws
// come from @fontsource as WOFF, and the server's font crate reads TTF alone. A WOFF 1 file is the
// sfnt's tables, each zlib-compressed when that is smaller, so the TTF is rebuilt from them: the
// table directory sorted by tag with offsets worked out again, each table padded to 4 bytes, the
// tables' checksums kept from the WOFF's entries and the head table's checkSumAdjustment computed
// for the new file. Run once by hand; the TTFs it wrote are committed.
//
// Usage: node scripts/woff-to-ttf.mjs <in.woff> <out.ttf> [<in.woff> <out.ttf> ...]
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const WOFF_SIGNATURE = 0x774f4646; // "wOFF"
const WOFF_HEADER_BYTES = 44;
const WOFF_ENTRY_BYTES = 20;
const SFNT_HEADER_BYTES = 12;
const SFNT_RECORD_BYTES = 16;
const HEAD_ADJUSTMENT_OFFSET = 8;
const CHECKSUM_MAGIC = 0xb1b0afba;

/**
 * woffToTtf
 *
 * Args:    woff: a WOFF 1 file's bytes
 * Returns: the sfnt (TrueType) file it holds
 * Purpose: throws when the bytes are not a WOFF 1 file
 */
export function woffToTtf(woff) {
  const header = Buffer.from(woff);

  if (header.readUInt32BE(0) !== WOFF_SIGNATURE) {
    throw new Error('Not a WOFF 1 file.');
  }

  const flavor = header.readUInt32BE(4);
  const count = header.readUInt16BE(12);
  const tables = [];

  for (let i = 0; i < count; i++) {
    const at = WOFF_HEADER_BYTES + i * WOFF_ENTRY_BYTES;
    const offset = header.readUInt32BE(at + 4);
    const compressed = header.readUInt32BE(at + 8);
    const length = header.readUInt32BE(at + 12);
    const stored = header.subarray(offset, offset + compressed);
    // A table is stored as it is when compressing it would not make it smaller
    const data = compressed < length ? inflateSync(stored) : Buffer.from(stored);

    if (data.length !== length) {
      throw new Error(`Table ${String(i)}: ${String(data.length)} bytes, not ${String(length)}.`);
    }

    tables.push({ tag: header.readUInt32BE(at), checksum: header.readUInt32BE(at + 16), data });
  }

  tables.sort((a, b) => a.tag - b.tag);
  // The binary search fields of the offset table, from the largest power of 2 not above count
  const power = 2 ** Math.floor(Math.log2(count));
  let size = SFNT_HEADER_BYTES + count * SFNT_RECORD_BYTES;

  for (const table of tables) {
    table.offset = size;
    size += Math.ceil(table.data.length / 4) * 4;
  }

  const out = Buffer.alloc(size);
  out.writeUInt32BE(flavor, 0);
  out.writeUInt16BE(count, 4);
  out.writeUInt16BE(power * 16, 6);
  out.writeUInt16BE(Math.log2(power), 8);
  out.writeUInt16BE(count * 16 - power * 16, 10);
  let head;

  tables.forEach((table, i) => {
    const at = SFNT_HEADER_BYTES + i * SFNT_RECORD_BYTES;
    out.writeUInt32BE(table.tag, at);
    out.writeUInt32BE(table.checksum, at + 4);
    out.writeUInt32BE(table.offset, at + 8);
    out.writeUInt32BE(table.data.length, at + 12);
    table.data.copy(out, table.offset);

    if (table.tag === 0x68656164) {
      head = table;
    }
  });

  // The whole file's checksum, the head's adjustment zeroed, then the adjustment that makes it
  // the magic number, as the OpenType spec asks
  if (head !== undefined) {
    out.writeUInt32BE(0, head.offset + HEAD_ADJUSTMENT_OFFSET);
    out.writeUInt32BE(
      (CHECKSUM_MAGIC - sum(out) + 2 ** 32) % 2 ** 32,
      head.offset + HEAD_ADJUSTMENT_OFFSET,
    );
  }

  return out;
}

// The sum of a buffer's big-endian uint32s, modulo 2^32 (its length a multiple of 4)
function sum(bytes) {
  let total = 0;

  for (let at = 0; at < bytes.length; at += 4) {
    total = (total + bytes.readUInt32BE(at)) % 2 ** 32;
  }

  return total;
}

const paths = process.argv.slice(2);

if (paths.length === 0 || paths.length % 2 !== 0) {
  console.error('Usage: node scripts/woff-to-ttf.mjs <in.woff> <out.ttf> [...]');
  process.exit(1);
}

for (let i = 0; i < paths.length; i += 2) {
  const ttf = woffToTtf(readFileSync(paths[i]));
  writeFileSync(paths[i + 1], ttf);
  console.log(`${paths[i + 1]}: ${String(ttf.length)} bytes`);
}
