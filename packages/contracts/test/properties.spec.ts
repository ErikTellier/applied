// Property tests of the binary formats (docs/specs/faster-safer-development.md, item 7): chunks and
// arrows made of random values are written and read back. A fault in a codec loses or damages a
// board without a sign, so each is held to what it promises on inputs nobody wrote by hand. The Rust
// side has the same properties (crates/applied-contracts/tests/properties.rs), and the shared
// fixtures hold the two languages to each other, on chunks drawn at random too.
import { Buffer } from 'node:buffer';
import * as fc from 'fast-check';
import { chunkArbitrary } from '../scripts/chunk-arbitrary.mjs';
import { chunkOf } from '../scripts/write-fixtures.mjs';
import { decodeArrows, encodeArrows, type ArrowEnd, type ArrowFields } from '../src/board.arrow.js';
import { chunkBricks, chunkGroups, decodeChunk } from '../src/board.chunk.js';

// A few hundred draws each, so the series stays short
const RUNS = { numRuns: 300 };

describe('the chunk format', () => {
  it('reads back every brick as it was written', async () => {
    await fc.assert(
      fc.property(chunkArbitrary(), ({ cx, cy, rows }) => {
        const written = chunkOf('drawn', cx, cy, rows);
        const bytes = Buffer.from(written.bytes, 'base64');
        const chunk = decodeChunk(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        );
        const bricks = chunkBricks(chunk);

        expect([...chunk.id]).toEqual(written.ids);
        written.bricks.forEach((row, i) => {
          for (const key of [
            'x',
            'y',
            'width',
            'height',
            'fill',
            'color',
            'border',
            'dashed',
            'textSize',
            'align',
            'shape',
            'handSized',
            'order',
            'angle',
            'locked',
            'font',
            'hidden',
            'parent',
            'clip',
          ] as const) {
            expect(bricks[key][i], `${key} of brick ${String(i)}`).toBe(row[key]);
          }

          expect(bricks.text[i]).toBe(row.text);
          expect(bricks.name[i]).toBe(row.name);
          expect(chunkGroups(chunk, i)).toEqual(row.groups);
        });
      }),
      RUNS,
    );
  });

  it('keeps the mark U+FEFF a text starts with', async () => {
    const text = '\uFEFFMarked';
    await fc.assert(
      fc.property(chunkArbitrary(), ({ cx, cy, rows }) => {
        const marked = rows.map((row) => ({ ...row, text }));
        const bytes = Uint8Array.from(
          Buffer.from(chunkOf('drawn', cx, cy, marked).bytes, 'base64'),
        );
        const read = chunkBricks(decodeChunk(bytes.buffer)).text;
        expect([...read]).toEqual(rows.map(() => text));
      }),
      { numRuns: 10 },
    );
  });
});

// A place that float32 keeps exactly
const exact = fc.integer({ min: -100_000, max: 100_000 }).map((n) => n / 8);
const fraction = fc.integer({ min: 0, max: 16 }).map((n) => n / 16);

const end: fc.Arbitrary<ArrowEnd> = fc.record({
  brick: fc.option(fc.integer({ min: 1, max: 100_000 }), { nil: null }),
  side: fc.integer({ min: 0, max: 3 }),
  at: fraction,
  x: exact,
  y: exact,
});

const arrow: fc.Arbitrary<ArrowFields> = fc
  .record({
    start: end,
    end,
    width: fc.integer({ min: 1, max: 2 }),
    dashed: fc.boolean(),
    startHead: fc.integer({ min: 0, max: 13 }),
    endHead: fc.integer({ min: 0, max: 13 }),
    route: fc.integer({ min: 0, max: 2 }),
    bends: fc.array(
      fc.integer({ min: -4000, max: 4000 }).map((n) => n / 4),
      { maxLength: 8 },
    ),
    text: fc.string({ maxLength: 30 }),
    textSize: fc.integer({ min: 0, max: 3 }),
    labelAt: fraction,
    color: fc.integer({ min: 0, max: 7 }),
    locked: fc.boolean(),
  })
  // Bends come as pairs, x then y
  .map((fields) => ({
    ...fields,
    bends: fields.bends.slice(0, fields.bends.length - (fields.bends.length % 2)),
    groups: [],
  }));

describe('the arrows format', () => {
  it('reads back every arrow as it was written, and writes the same bytes again', async () => {
    await fc.assert(
      fc.property(fc.array(arrow, { maxLength: 8 }), (arrows) => {
        const ids = arrows.map((_, i) => 10 + i * 2);
        const bytes = encodeArrows(ids, arrows);
        const read = decodeArrows(bytes);

        expect(read.ids).toEqual(ids);
        read.arrows.forEach((got, i) => {
          expect(got).toMatchObject(arrows[i] ?? {});
        });
        expect(encodeArrows(read.ids, read.arrows)).toEqual(bytes);
      }),
      RUNS,
    );
  });
});
