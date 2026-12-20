// The random bricks of the chunk's property tests (docs/specs/faster-safer-development.md, item 7),
// written once so the tests (test/properties.spec.ts) and the shared fixtures (write-fixtures.mjs,
// whose seeded draw is checked by Rust too) read the same ones. A row has the values any person
// could give a brick, in the shape the fixtures hold them; what the chunk's format cannot hold
// (a stroke's points, a picture, a layout) is left to the hand-made cases.
import * as fc from 'fast-check';

/**
 * chunkArbitrary
 *
 * Args:    none
 * Returns: a fast-check arbitrary of a chunk: its place and its bricks' rows, each with an id
 * Purpose: the generator of the round-trip property and of the generated fixtures
 */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- typed in chunk-arbitrary.d.mts
export function chunkArbitrary() {
  return fc
    .record({ cx: fc.integer({ min: -20, max: 20 }), cy: fc.integer({ min: -20, max: 20 }) })
    .chain(({ cx, cy }) =>
      fc
        .array(rowArbitrary(cx, cy), { maxLength: 12 })
        .map((rows) => ({ cx, cy, rows: rows.map((row, i) => ({ ...row, id: 1 + i * 3 })) })),
    );
}

// A brick inside chunk (cx, cy): places in 32nds, as the format keeps them
function rowArbitrary(cx, cy) {
  const place = fc.integer({ min: 0, max: 32768 * 32 - 1 }).map((steps) => steps / 32);
  const small = (max) => fc.integer({ min: 0, max });

  return fc
    .record({
      x: place,
      y: place,
      width: fc.integer({ min: 1, max: 1999 }),
      height: fc.integer({ min: 1, max: 1999 }),
      fill: small(7),
      color: small(7),
      border: small(2),
      dashed: small(2),
      textSize: small(7),
      align: small(2),
      shape: small(5),
      handSized: small(1),
      text: fc.string({ unit: 'binary', maxLength: 40 }).filter((text) => !text.includes('\0')),
      order: small(40),
      groups: fc
        .uniqueArray(fc.integer({ min: 1, max: 1_000_000 }), { maxLength: 3 })
        .map((ids) => ids.map((id, i) => id * 4 + i)),
      angle: small(359),
      locked: small(1),
      font: small(15),
      hidden: small(1),
      name: fc.string({ maxLength: 12 }),
      parent: small(99),
      clip: small(1),
    })
    .map((row) => ({
      ...row,
      x: cx * 32768 + row.x,
      y: cy * 32768 + row.y,
      points: '',
      image: '',
      imageAverage: 0,
      inside: 0,
      insideScale: 1,
      layout: 0,
      look: 0,
      borderWidth: 0,
      textPx: 0,
    }));
}
