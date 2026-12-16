// A chunk's binary format (criterion 1 of docs/specs/brick.md): each value comes back within half
// its step (1/32 unit), fill, style, text and id exact, 19 bytes a brick and its text; a buffer that
// is not a chunk of this version is refused, and so is a brick outside its chunk or its limits.
import {
  allocateBricks,
  type Bricks,
  insideOrigin,
  SHAPE_ELLIPSE,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  borderHalves,
  borderOfWidth,
  DASH_DOTTED,
  fontOf,
  IMAGE_FIT_CONTAIN,
  NO_STROKE_COLOR,
  packShadow,
  SHAPE_DIAMOND,
  SHAPE_NOTE,
  SIZING_FILL,
  SIZING_HUG,
  sizingOf,
  unpackShadow,
} from '../src/board.brick.js';
import {
  CELL_SIZE,
  CHUNK_BRICK_BYTES,
  CHUNK_CELLS,
  CHUNK_HEADER_BYTES,
  CHUNK_SIZE,
  CHUNK_STEP,
  CHUNK_VERSION,
  CHUNK_VERSION_BEFORE_EXTRAS,
  CHUNK_VERSION_BEFORE_LARGE,
  CHUNK_VERSION_BEFORE_PARENTS,
  CHUNK_VERSION_BEFORE_STROKE_COLORS,
  CHUNK_VERSION_BEFORE_LOOKS,
  CHUNK_VERSION_BEFORE_PAINTS,
  CHUNK_VERSION_BEFORE_SIZES,
  CHUNK_VERSION_BEFORE_WIDE_LOOKS,
  chunkBricks,
  chunkGroups,
  chunkImageHash,
  chunkOf,
  chunkTexts,
  decodeChunk,
  encodeChunk,
  letteringOf,
  letteringParts,
  letteringShape,
  NO_IMAGE_INDEX,
  paintOf,
  styleOf,
  styleParts,
} from '../src/board.chunk.js';
import { DEFAULT_LAYOUT, LAYOUT_GRID, packLayout, unpackLayout } from '../src/board.layout.js';
import { CORNERS_PILL, DEFAULT_LOOK, packFreeLook, packLook } from '../src/board.look.js';

// A chunk encoded with ids 1, 2, 3… in its order
const encode = (cx: number, cy: number, bricks: Bricks): ArrayBuffer =>
  encodeChunk(
    cx,
    cy,
    bricks,
    Array.from(bricks.x, (_, i) => i + 1),
  );

// A chunk of version 24 without a child, a large brick cut back to version 22: the count of none taken off
const beforeLarge = (buffer: ArrayBuffer): ArrayBuffer => {
  const v22 = buffer.slice(0, buffer.byteLength - 8);
  new DataView(v22).setUint32(4, CHUNK_VERSION_BEFORE_LARGE, true);
  return v22;
};

// A chunk of version 24 without a child, a large brick nor a border's own colour cut back to version 21: the counts of
// none taken off
const beforeStrokeColors = (buffer: ArrayBuffer): ArrayBuffer => {
  const v21 = buffer.slice(0, buffer.byteLength - 12);
  new DataView(v21).setUint32(4, CHUNK_VERSION_BEFORE_STROKE_COLORS, true);
  return v21;
};

// A chunk of version 24 without a child, a large brick, a border's colour nor an extra cut back to version 20: the counts
// of none taken off
const beforeExtras = (buffer: ArrayBuffer): ArrayBuffer => {
  const v20 = buffer.slice(0, buffer.byteLength - 16);
  new DataView(v20).setUint32(4, CHUNK_VERSION_BEFORE_EXTRAS, true);
  return v20;
};

// A chunk of version 24 without a child, a large brick, a border's colour, an extra nor a free size cut back to version 19:
// the counts of none taken off
const beforeSizes = (buffer: ArrayBuffer): ArrayBuffer => {
  const v19 = buffer.slice(0, buffer.byteLength - 20);
  new DataView(v19).setUint32(4, CHUNK_VERSION_BEFORE_SIZES, true);
  return v19;
};

// A chunk of version 24 without a child, a large brick, a border's colour, an extra, a size nor a paint cut back to version
// 17: the counts of none taken off
const beforePaints = (buffer: ArrayBuffer): ArrayBuffer => buffer.slice(0, buffer.byteLength - 24);

// A chunk of version 24 without a child, a large brick, a border's colour, an extra, a size, a paint nor a look cut back to
// version 16: the counts of none taken off
const beforeLooks = (buffer: ArrayBuffer): ArrayBuffer => buffer.slice(0, buffer.byteLength - 28);

// A chunk of version 24 without a child, a large brick, a border's colour, an extra, a size, a paint, a look nor a layout
// cut back to version 15: the counts of none taken off
const beforeLayouts = (buffer: ArrayBuffer): ArrayBuffer => buffer.slice(0, buffer.byteLength - 32);

// A chunk of version 24 without a child, a large brick, a border's colour, an extra, a size, a paint, a look, a layout nor
// an inside cut back to version 14: its counts of none, then its insides (the image indexes' padding to 4 bytes, the
// count of none) taken off
const beforeInsides = (buffer: ArrayBuffer, count: number): ArrayBuffer =>
  buffer.slice(0, buffer.byteLength - 32 - (count % 2) * 2 - 4);

// A chunk of version 18 without an image, an inside, a layout nor a look cut back to version 13:
// its looks, layouts, insides, then
// its image table (the angles' padding to 4 bytes, no image, an index a brick) taken off
const beforeImages = (buffer: ArrayBuffer, count: number): ArrayBuffer => {
  const v14 = beforeInsides(buffer, count);
  return v14.slice(0, v14.byteLength - (count % 2) * 2 - 4 - count * 2);
};

// A brick: [x, y, width, height, fill, border, dashed, textSize, text]
type Row = [number, number, number, number, number, number, number, number, string];

// Bricks from rows
function bricksOf(rows: Row[]): Bricks {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, width, height, fill, border, dashed, textSize, text], i) => {
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = width;
    bricks.height[i] = height;
    bricks.fill[i] = fill;
    bricks.border[i] = border;
    bricks.dashed[i] = dashed;
    bricks.textSize[i] = textSize;
    bricks.text[i] = text;
  });

  return bricks;
}

// Bricks spread over chunk (cx, cy) from a seeded sequence, every style and some texts
function spread(cx: number, cy: number, count: number): Bricks {
  const bricks = allocateBricks(count);
  let state = 7;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) >>> 0;
    return state / 4_294_967_296;
  };

  for (let i = 0; i < count; i++) {
    bricks.x[i] = cx * CHUNK_SIZE + next() * CHUNK_SIZE;
    bricks.y[i] = cy * CHUNK_SIZE + next() * CHUNK_SIZE;
    bricks.width[i] = 40 + next() * 2_000;
    bricks.height[i] = 40 + next() * 2_000;
    bricks.fill[i] = i % 8;
    bricks.border[i] = i % 3;
    bricks.dashed[i] = i % 2;
    bricks.textSize[i] = i % 4;
    bricks.text[i] = i % 5 === 0 ? '' : `Brique ${String(i)} — été`;
  }

  return bricks;
}

// The largest gap between two columns
function largestGap(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Array.from(a).reduce(
    (largest, value, i) => Math.max(largest, Math.abs(value - (b[i] ?? 0))),
    0,
  );
}

const ONE: Row = [1, 2, 40, 40, 0, 0, 0, 0, 'ab'];

// A valid chunk whose header is then changed by `change`
function corrupted(change: (header: DataView) => void): ArrayBuffer {
  const buffer = encode(0, 0, bricksOf([ONE]));
  change(new DataView(buffer));
  return buffer;
}

describe('chunk codec', () => {
  it('gives back each brick within half a step, fill, style and text exact', () => {
    const bricks = spread(-3, 2, 5_000);

    const chunk = decodeChunk(encode(-3, 2, bricks));
    const decoded = chunkBricks(chunk);

    for (const column of ['x', 'y', 'width', 'height'] as const) {
      expect(largestGap(decoded[column], bricks[column])).toBeLessThanOrEqual(
        CHUNK_STEP / 2 + 1e-9,
      );
    }

    expect(decoded.fill).toEqual(bricks.fill);
    expect(decoded.border).toEqual(bricks.border);
    expect(decoded.dashed).toEqual(bricks.dashed);
    expect(decoded.textSize).toEqual(bricks.textSize);
    expect(decoded.text).toEqual(bricks.text);
    expect(chunkTexts(chunk)).toEqual(bricks.text);
  });

  it('gives back exactly the values on the 1/32 grid, in their order', () => {
    const bricks = bricksOf([
      [0, 0, 40, 40, 0, 0, 0, 0, ''],
      [CELL_SIZE * 3 + 12.5, CELL_SIZE * 7 + 0.03125, 176, 72, 2, 1, 0, 1, 'API passerelle'],
      [CHUNK_SIZE - CHUNK_STEP, 100.25, 2047, 2046.96875, 7, 2, 1, 3, 'Ça marche ✓'],
    ]);

    const decoded = chunkBricks(decodeChunk(encode(0, 0, bricks)));

    expect(decoded).toEqual(bricks);
  });

  it('names the cell of each brick in the chunk, y × 16 + x', () => {
    const chunk = decodeChunk(
      encode(
        1,
        0,
        bricksOf([
          [CHUNK_SIZE, 0, 40, 40, 0, 0, 0, 0, ''],
          [CHUNK_SIZE + CELL_SIZE * 2, CELL_SIZE * 5, 40, 40, 0, 0, 0, 0, ''],
          [CHUNK_SIZE * 2 - 1, CHUNK_SIZE - 1, 40, 40, 0, 0, 0, 0, ''],
        ]),
      ),
    );

    expect(Array.from(chunk.cell)).toEqual([0, 5 * CHUNK_CELLS + 2, 255]);
  });

  it('keeps a brick rounding onto the far edge on the last step', () => {
    const decoded = chunkBricks(
      decodeChunk(encode(0, 0, bricksOf([[CHUNK_SIZE - 0.001, 0, 40, 40, 0, 0, 0, 0, '']]))),
    );

    expect(decoded.x[0]).toBe(CHUNK_SIZE - CHUNK_STEP);
  });

  it('gives back the ids, which must increase', () => {
    const bricks = bricksOf([ONE, ONE, ONE]);

    expect(Array.from(decodeChunk(encodeChunk(0, 0, bricks, [3, 70, 71])).id)).toEqual([3, 70, 71]);
    expect(() => encodeChunk(0, 0, bricks, [3, 3, 4])).toThrow(/id 3/);
    expect(() => encodeChunk(0, 0, bricks, [0, 1, 2])).toThrow(/id 0/);
    expect(() => encodeChunk(0, 0, bricks, [1, 2])).toThrow(/2 ids for 3 bricks/);
  });

  it('weighs 19 bytes a brick and its text after a 20-byte header, and says where it lies', () => {
    const bricks = bricksOf([ONE, [3, 4, 50, 60, 1, 1, 1, 1, 'été']]);
    bricks.x.forEach((x, i) => {
      bricks.x[i] = x + 4 * CHUNK_SIZE;
      bricks.y[i] = (bricks.y[i] ?? 0) - CHUNK_SIZE;
    });
    const buffer = encode(4, -1, bricks);
    const chunk = decodeChunk(buffer);

    // 'ab' is 2 bytes, 'été' 5; the offsets hold one more than the bricks; the points' offsets
    // start on the next multiple of 4, three of them for no point; then the two orders, the
    // groups' three offsets for no group, the two angles, then no image and the two indexes, then
    // no inside, then no layout, then no look, then no paint, then no free size, then no extra,
    // then no border's colour, then no large brick, then no child
    const textsEnd = CHUNK_HEADER_BYTES + 2 * CHUNK_BRICK_BYTES + 4 + 7;
    expect(buffer.byteLength).toBe(
      Math.ceil(textsEnd / 4) * 4 +
        3 * 4 +
        2 * 4 +
        3 * 4 +
        2 * 2 +
        4 +
        2 * 2 +
        4 +
        4 +
        4 +
        4 +
        4 +
        4 +
        4 +
        4 +
        4,
    );
    expect([chunk.cx, chunk.cy, chunk.count]).toEqual([4, -1, 2]);
    expect(Array.from(chunk.textOffsets)).toEqual([0, 2, 7]);
  });

  it('keeps the locked bricks in their paint, and reads a chunk of version 12 unlocked', () => {
    const bricks = bricksOf([ONE, ONE]);
    bricks.locked[1] = 1;
    bricks.fill[1] = 4;
    bricks.color[1] = 7;
    const buffer = encode(0, 0, bricks);
    const back = chunkBricks(decodeChunk(buffer));

    expect(Array.from(back.locked)).toEqual([0, 1]);
    expect([back.fill[1], back.color[1]]).toEqual([4, 7]);

    // Version 12 has the same layout, its bit never set
    const v12 = beforeImages(encode(0, 0, bricksOf([ONE])), 1);
    new DataView(v12).setUint32(4, 12, true);
    expect(Array.from(chunkBricks(decodeChunk(v12)).locked)).toEqual([0]);
  });

  it("keeps the bricks' angles, and reads a chunk of version 11 as bricks not turned", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.angle[0] = 16_384;
    bricks.angle[2] = 65_535;
    bricks.groups[1] = [5];
    const buffer = encode(0, 0, bricks);

    expect(Array.from(decodeChunk(buffer).angle)).toEqual([16_384, 0, 65_535]);
    expect(Array.from(chunkBricks(decodeChunk(buffer)).angle)).toEqual([16_384, 0, 65_535]);
    expect(chunkBricks(decodeChunk(buffer)).groups).toEqual([[], [5], []]);

    // Version 11 ends with its groups
    const v13 = beforeImages(buffer, 3);
    const v11 = v13.slice(0, v13.byteLength - 3 * 2);
    new DataView(v11).setUint32(4, 11, true);
    expect(Array.from(decodeChunk(v11).angle)).toEqual([0, 0, 0]);
    expect(chunkBricks(decodeChunk(v11)).groups).toEqual([[], [5], []]);
  });

  it("keeps the bricks' groups, and reads a chunk of version 10 as bricks in no group", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.groups[0] = [7];
    bricks.groups[2] = [7, 2 ** 31 - 1];
    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);

    expect([0, 1, 2].map((i) => chunkGroups(chunk, i))).toEqual([[7], [], [7, 2 ** 31 - 1]]);
    expect(chunkBricks(chunk).groups).toEqual([[7], [], [7, 2 ** 31 - 1]]);

    // Version 10 ends with its orders: no groups' offsets nor ids, no angles
    const v13 = beforeImages(buffer, 3);
    const v10 = v13.slice(0, v13.byteLength - (4 + 3) * 4 - 3 * 2);
    new DataView(v10).setUint32(4, 10, true);
    expect(chunkBricks(decodeChunk(v10)).groups).toEqual([[], [], []]);

    bricks.groups[1] = [0];
    expect(() => encode(0, 0, bricks)).toThrow(/groups/);
    bricks.groups[1] = Array.from({ length: 17 }, (_, i) => i + 1);
    expect(() => encode(0, 0, bricks)).toThrow(/groups/);
  });

  it("keeps the images' hashes once each and their averages, and reads version 13 without", () => {
    const bricks = bricksOf([ONE, ONE, ONE, ONE]);
    const first = 'ab'.repeat(32);
    const second = '0f'.repeat(32);

    for (const [i, hash, average] of [
      [0, first, 0x123456],
      [2, second, 0xabcdef],
      [3, first, 0x123456],
    ] as const) {
      bricks.shape[i] = SHAPE_IMAGE;
      bricks.fill[i] = 0;
      bricks.text[i] = '';
      bricks.image[i] = hash;
      bricks.imageAverage[i] = average;
    }

    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);

    expect(Array.from(chunk.imageIndex)).toEqual([0, NO_IMAGE_INDEX, 1, 0]);
    expect(Array.from(chunk.imageAverages)).toEqual([0x123456, 0xabcdef]);
    expect([chunkImageHash(chunk, 0), chunkImageHash(chunk, 1)]).toEqual([first, second]);
    const back = chunkBricks(chunk);
    expect(back.image).toEqual([first, '', second, first]);
    expect(Array.from(back.shape)).toEqual([SHAPE_IMAGE, 0, SHAPE_IMAGE, SHAPE_IMAGE]);
    expect(Array.from(back.imageAverage)).toEqual([0x123456, 0, 0xabcdef, 0x123456]);

    // A chunk of version 13 holds no image
    const v13 = beforeImages(encode(0, 0, bricksOf([ONE, ONE, ONE])), 3);
    new DataView(v13).setUint32(4, 13, true);
    expect(Array.from(decodeChunk(v13).imageIndex)).toEqual([
      NO_IMAGE_INDEX,
      NO_IMAGE_INDEX,
      NO_IMAGE_INDEX,
    ]);

    // An image without a hash, a hash on a shape a picture cannot fill, a hash that is not one;
    // a rectangle may hold one (docs/specs/figma-like-pocs.md)
    bricks.image[0] = '';
    expect(() => encode(0, 0, bricks)).toThrow(/no such image/);
    bricks.image[0] = first;
    bricks.image[1] = first;
    expect(() => encode(0, 0, bricks)).not.toThrow();
    bricks.shape[1] = SHAPE_FRAME;
    expect(() => encode(0, 0, bricks)).toThrow(/no such image/);
    bricks.shape[1] = 0;
    bricks.image[1] = '';
    bricks.image[0] = 'AB'.repeat(32);
    expect(() => encode(0, 0, bricks)).toThrow(/no such image/);
  });

  it('encodes an empty chunk', () => {
    const chunk = decodeChunk(encode(0, 0, allocateBricks(0)));

    expect(chunk.count).toBe(0);
  });

  it('refuses a brick outside its chunk', () => {
    expect(() => encode(0, 0, bricksOf([[-1, 0, 40, 40, 0, 0, 0, 0, '']]))).toThrow(
      /outside its chunk/,
    );
    expect(() => encode(0, 0, bricksOf([[0, CHUNK_SIZE, 40, 40, 0, 0, 0, 0, '']]))).toThrow(
      /outside its chunk/,
    );
  });

  it("refuses a brick beyond a brick's limits", () => {
    const refused: [Row, RegExp][] = [
      [[0, 0, 0.5, 40, 0, 0, 0, 0, ''], /side/],
      [[0, 0, 40, 32_001, 0, 0, 0, 0, ''], /side/],
      [[0, 0, 40, 40, 255, 0, 0, 0, ''], /fill/],
      [[0, 0, 40, 40, 0, 3, 0, 0, ''], /border/],
      [[0, 0, 40, 40, 0, 0, 3, 0, ''], /dash/],
      [[0, 0, 40, 40, 0, 0, 0, 8, ''], /text size/],
      [[0, 0, 40, 40, 0, 0, 0, 0, 'é'.repeat(5001)], /longer/],
    ];

    for (const [row, message] of refused) {
      expect(() => encode(0, 0, bricksOf([row]))).toThrow(message);
    }

    expect(() =>
      encode(0, 0, bricksOf([[0, 0, 40, 40, 0, 0, 0, 0, '✓'.repeat(5000)]])),
    ).not.toThrow();
  });

  it('refuses a buffer too short, of another magic, version or length', () => {
    expect(() => decodeChunk(new ArrayBuffer(8))).toThrow(/at least/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint8(0, 0x41);
        }),
      ),
    ).toThrow(/magic/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint32(4, CHUNK_VERSION + 1, true);
        }),
      ),
    ).toThrow(/version/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          header.setUint32(8, 2, true);
        }),
      ),
    ).toThrow(/holds at least|lacks/);
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          // The last offset, the texts' length: past the points' offsets (or the groups', past the end)
          header.setUint32(CHUNK_HEADER_BYTES + 12 + 4, 9, true);
        }),
      ),
    ).toThrow(
      /lacks its (points|groups|images|insides|layouts|looks|paints|sizes|extras|borders|large|parents)/,
    );
    expect(() =>
      decodeChunk(
        corrupted((header) => {
          // The points' length: one byte more than there is
          header.setUint32(CHUNK_HEADER_BYTES + CHUNK_BRICK_BYTES + 4 + 4 + 4, 1, true);
        }),
      ),
    ).toThrow(/holds [0-9]+ bytes|lacks its (groups|images|insides|layouts|looks)/);
  });
});

describe('insides', () => {
  it("keeps a card's inside and its scale, and reads a chunk of version 14 with none", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.shape[1] = SHAPE_CARD;
    bricks.inside[1] = 2 ** 31 - 1;
    bricks.insideScale[1] = 0.125;
    bricks.shape[2] = SHAPE_FRAME;
    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);

    expect(Array.from(chunk.insides.index)).toEqual([1]);
    expect(Array.from(chunk.insides.id)).toEqual([2 ** 31 - 1]);
    expect(Array.from(chunk.insides.scale)).toEqual([0.125]);
    const back = chunkBricks(chunk);
    expect(Array.from(back.inside)).toEqual([0, 2 ** 31 - 1, 0]);
    expect(Array.from(back.insideScale)).toEqual([1, 0.125, 1]);

    // Version 14 ends with its image indexes
    const v14 = beforeInsides(encode(0, 0, bricksOf([ONE, ONE, ONE])), 3);
    new DataView(v14).setUint32(4, 14, true);
    expect(decodeChunk(v14).insides.id.length).toBe(0);
    expect(Array.from(chunkBricks(decodeChunk(v14)).insideScale)).toEqual([1, 1, 1]);

    // An inside on a brick that is not a card, or of a scale out of range
    bricks.inside[0] = 3;
    expect(() => encode(0, 0, bricks)).toThrow(/no such inside/);
    bricks.inside[0] = 0;
    bricks.insideScale[1] = 1 / 512;
    expect(() => encode(0, 0, bricks)).toThrow(/no such inside/);
  });

  it('keeps a brick of an inside, past 2^30, to the 1/32 unit', () => {
    const origin = insideOrigin(5_000);
    const { cx, cy } = chunkOf(origin.x, origin.y);
    const bricks = bricksOf([[origin.x + 0.03125, origin.y + 1.5, 40, 40, 0, 0, 0, 0, '']]);
    const back = chunkBricks(decodeChunk(encode(cx, cy, bricks)));

    expect([back.x[0], back.y[0]]).toEqual([origin.x + 0.03125, origin.y + 1.5]);
  });
});

describe('layouts', () => {
  it("keeps a frame's layout, and reads a chunk of version 15 with none", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    const grid = packLayout({
      mode: LAYOUT_GRID,
      gap: 2,
      padding: 1,
      columns: 12,
      children: 3,
      direction: 0,
    });
    bricks.shape[0] = SHAPE_FRAME;
    bricks.layout[0] = grid;
    bricks.shape[2] = SHAPE_FRAME;
    bricks.inside[2] = 0;
    bricks.layout[2] = packLayout({ ...DEFAULT_LAYOUT });
    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);

    expect(Array.from(chunk.layouts.index)).toEqual([0, 2]);
    expect(Array.from(chunk.layouts.layout)).toEqual([grid, packLayout(DEFAULT_LAYOUT)]);
    const back = chunkBricks(chunk);
    expect(Array.from(back.layout)).toEqual([grid, 0, packLayout(DEFAULT_LAYOUT)]);
    expect(Array.from(back.inside)).toEqual([0, 0, 0]);
    expect(unpackLayout(back.layout[0] ?? 0)).toEqual({
      mode: LAYOUT_GRID,
      gap: 2,
      padding: 1,
      columns: 12,
      children: 3,
      direction: 0,
    });

    // Version 15 ends with its insides
    const v15 = beforeLayouts(encode(0, 0, bricksOf([ONE, ONE])));
    new DataView(v15).setUint32(4, 15, true);
    expect(decodeChunk(v15).layouts.index.length).toBe(0);
    expect(Array.from(chunkBricks(decodeChunk(v15)).layout)).toEqual([0, 0]);

    // A layout on a brick that is not a frame, or out of its ranges
    bricks.layout[1] = grid;
    expect(() => encode(0, 0, bricks)).toThrow(/no such layout/);
    bricks.layout[1] = 0;
    bricks.layout[0] = 1 | (5 << 2);
    expect(() => encode(0, 0, bricks)).toThrow(/no such layout/);
  });
});

describe('looks', () => {
  it("keeps a brick's look, pads the looks to 4 bytes, and reads a chunk of version 16 with none", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    const pill = packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL, slant: 2, points: 3 });
    const seen = packLook({ ...DEFAULT_LOOK, opacity: 2 });
    bricks.look[0] = pill;
    bricks.shape[2] = SHAPE_ELLIPSE;
    bricks.look[2] = seen;
    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);

    expect(buffer.byteLength % 4).toBe(0);
    expect(Array.from(chunk.looks.index)).toEqual([0, 2]);
    expect(Array.from(chunk.looks.look)).toEqual([pill, seen]);
    expect(Array.from(chunkBricks(chunk).look)).toEqual([pill, 0, seen]);

    // One look: its six bytes padded by two
    const one = bricksOf([ONE]);
    one.look[0] = pill;
    const odd = encode(0, 0, one);
    expect(odd.byteLength - encode(0, 0, bricksOf([ONE])).byteLength).toBe(8);
    expect(Array.from(chunkBricks(decodeChunk(odd)).look)).toEqual([pill]);

    // Version 16 ends with its layouts
    const v16 = beforeLooks(encode(0, 0, bricksOf([ONE, ONE])));
    new DataView(v16).setUint32(4, CHUNK_VERSION_BEFORE_LOOKS, true);
    expect(decodeChunk(v16).looks.index.length).toBe(0);
    expect(Array.from(chunkBricks(decodeChunk(v16)).look)).toEqual([0, 0]);

    // A look a shape cannot have, or out of its ranges
    bricks.look[2] = pill;
    expect(() => encode(0, 0, bricks)).toThrow(/no such look/);
    bricks.look[2] = 0;
    bricks.look[1] = 5 << 2;
    expect(() => encode(0, 0, bricks)).toThrow(/no such look/);
  });
});

describe('paints', () => {
  it("keeps a board's colours apart, pads them to 4 bytes, and reads a chunk of version 17 with none", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.fill[0] = 8;
    bricks.color[2] = 254;
    bricks.locked[2] = 1;
    const buffer = encode(0, 0, bricks);
    const chunk = decodeChunk(buffer);
    const back = chunkBricks(chunk);

    expect(buffer.byteLength % 4).toBe(0);
    expect(Array.from(chunk.paints.index)).toEqual([0, 2]);
    expect(Array.from(chunk.paints.pair)).toEqual([8, 0, 0, 254]);
    expect(Array.from(back.fill)).toEqual([8, 0, 0]);
    expect(Array.from(back.color)).toEqual([0, 0, 254]);
    expect(Array.from(back.locked)).toEqual([0, 0, 1]);

    // One paint: its six bytes padded by two
    const one = bricksOf([ONE]);
    one.color[0] = 100;
    expect(encode(0, 0, one).byteLength - encode(0, 0, bricksOf([ONE])).byteLength).toBe(8);

    // Version 17 ends with its looks
    const v17 = beforePaints(encode(0, 0, bricksOf([ONE, ONE])));
    new DataView(v17).setUint32(4, CHUNK_VERSION_BEFORE_PAINTS, true);
    expect(decodeChunk(v17).paints.index.length).toBe(0);
    expect(Array.from(chunkBricks(decodeChunk(v17)).fill)).toEqual([0, 0]);
  });
});

describe('free looks', () => {
  it('keeps a look of free values in 32 bits, and reads the 16-bit looks of version 18', () => {
    const bricks = bricksOf([ONE, ONE]);
    const free = packFreeLook({ radius: 12, slant: -10, points: 20, opacity: 60 });
    bricks.look[1] = free;
    const back = chunkBricks(decodeChunk(encode(0, 0, bricks)));
    expect(Array.from(back.look)).toEqual([0, free]);

    // Version 18: one look of 16 bits, padded by two bytes, then its paints' count
    const pill = packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL });
    const old = bricksOf([ONE, ONE]);
    old.look[0] = pill;
    const v19 = new Uint8Array(beforeSizes(encode(0, 0, old)));
    const v18 = new Uint8Array(v19.byteLength);
    const looksAt = v19.byteLength - 4 - 12;
    v18.set(v19.subarray(0, looksAt + 8));
    new DataView(v18.buffer).setUint16(looksAt + 8, pill, true);
    v18.set(v19.subarray(looksAt + 12), looksAt + 12);
    new DataView(v18.buffer).setUint32(4, CHUNK_VERSION_BEFORE_WIDE_LOOKS, true);
    expect(Array.from(chunkBricks(decodeChunk(v18.buffer)).look)).toEqual([pill, 0]);
  });
});

describe('extras (docs/specs/figma-like-pocs.md)', () => {
  it('keeps a font, a line height, a sizing, a fit, a shadow and dots in 12 bytes a brick, and reads version 20 with none', () => {
    const plain = encode(0, 0, bricksOf([ONE, ONE, ONE]));
    const bricks = bricksOf([ONE, ONE, ONE]);
    const shadow = packShadow({ x: -4, y: 6, blur: 12, color: 200 });
    bricks.font[0] = fontOf(2, 3);
    bricks.lineHeight[0] = 150;
    bricks.sizing[0] = sizingOf(SIZING_FILL, SIZING_HUG);
    bricks.shadow[0] = shadow;
    bricks.image[0] = 'ab'.repeat(32);
    bricks.imageAverage[0] = 0x123456;
    bricks.imageFit[0] = IMAGE_FIT_CONTAIN;
    bricks.dashed[2] = DASH_DOTTED;
    const extended = encode(0, 0, bricks);
    // Two bricks of extras, and the picture's table entry (a hash, an average)
    expect(extended.byteLength - plain.byteLength).toBe(2 * 12 + 32 + 4);
    const back = chunkBricks(decodeChunk(extended));
    expect(Array.from(back.font)).toEqual([fontOf(2, 3), 0, 0]);
    expect(Array.from(back.lineHeight)).toEqual([150, 0, 0]);
    expect(Array.from(back.sizing)).toEqual([sizingOf(SIZING_FILL, SIZING_HUG), 0, 0]);
    expect(Array.from(back.shadow)).toEqual([shadow, 0, 0]);
    expect(Array.from(back.imageFit)).toEqual([IMAGE_FIT_CONTAIN, 0, 0]);
    expect(Array.from(back.dashed)).toEqual([0, 0, DASH_DOTTED]);
    expect(back.image[0]).toBe('ab'.repeat(32));
    expect(unpackShadow(shadow)).toEqual({ x: -4, y: 6, blur: 12, color: 200 });

    const old = chunkBricks(decodeChunk(beforeExtras(plain)));
    expect(Array.from(old.font)).toEqual([0, 0, 0]);
    expect(Array.from(old.shadow)).toEqual([0, 0, 0]);
  });

  it('refuses an extra out of its range, a fit or a picture on a shape that holds none', () => {
    const cases: [keyof Bricks, number][] = [
      ['font', 16],
      ['lineHeight', 99],
      ['lineHeight', 201],
      ['sizing', 3],
      ['imageFit', 2],
      ['shadow', packShadow({ x: 0, y: 0, blur: 65, color: 0 })],
      ['shadow', packShadow({ x: 0, y: 0, blur: 0, color: 255 })],
    ];

    for (const [key, value] of cases) {
      const bricks = bricksOf([ONE]);
      (bricks[key] as Uint8Array | Uint32Array)[0] = value;
      expect(() => encode(0, 0, bricks), `${key} ${String(value)}`).toThrow(RangeError);
    }

    const note = bricksOf([ONE]);
    note.shape[0] = SHAPE_NOTE;
    note.imageFit[0] = 1;
    expect(() => encode(0, 0, note)).toThrow(RangeError);
    note.imageFit[0] = 0;
    note.image[0] = 'ab'.repeat(32);
    expect(() => encode(0, 0, note)).toThrow(/no such image/);
    // A diamond takes one, as the other shapes of a box (docs/specs/shadow-and-image-fill.md)
    note.shape[0] = SHAPE_DIAMOND;
    note.imageFit[0] = 1;
    expect(() => encode(0, 0, note)).not.toThrow();
  });
});

describe("a border's own colour (docs/specs/stroke-colour.md)", () => {
  it('keeps it in 5 bytes and padding apart from the text colour, and reads version 21 with none', () => {
    const plain = encode(0, 0, bricksOf([ONE, ONE, ONE]));
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.color[0] = 3;
    // Ink is a colour as another, not the absence of one
    bricks.strokeColor[0] = 0;
    bricks.strokeColor[2] = 254;
    const outlined = encode(0, 0, bricks);
    expect(outlined.byteLength - plain.byteLength).toBe(Math.ceil((2 * 5) / 4) * 4);
    const back = chunkBricks(decodeChunk(outlined));
    expect(Array.from(back.strokeColor)).toEqual([0, NO_STROKE_COLOR, 254]);
    expect(Array.from(back.color)).toEqual([3, 0, 0]);

    const old = chunkBricks(decodeChunk(beforeStrokeColors(plain)));
    expect(Array.from(old.strokeColor)).toEqual([
      NO_STROKE_COLOR,
      NO_STROKE_COLOR,
      NO_STROKE_COLOR,
    ]);
  });

  it('refuses one on a brick with one colour', () => {
    const text = bricksOf([ONE]);
    text.shape[0] = SHAPE_TEXT;
    text.strokeColor[0] = 1;
    expect(() => encode(0, 0, text)).toThrow(/no colour of its own/);
  });
});

describe('large bricks (docs/specs/layouts-without-limits.md)', () => {
  it('keeps a side past the uint16 in 12 bytes a brick, and reads version 22 with none', () => {
    const plain = encode(0, 0, bricksOf([ONE, ONE, ONE]));
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.width[1] = 32_000;
    bricks.height[1] = 1;
    bricks.height[2] = 2047.5;
    const buffer = encode(0, 0, bricks);
    expect(buffer.byteLength - plain.byteLength).toBe(2 * 12);
    const chunk = decodeChunk(buffer);
    expect(Array.from(chunk.large.index)).toEqual([1, 2]);
    // Held to what a uint16 takes, so a reader of the columns alone still sees a large brick
    expect(chunk.width[1]).toBe(0xffff);
    const back = chunkBricks(chunk);
    expect(Array.from(back.width)).toEqual(Array.from(bricks.width));
    expect(Array.from(back.height)).toEqual(Array.from(bricks.height));

    const old = decodeChunk(beforeLarge(plain));
    expect(old.large.index.length).toBe(0);
    expect(Array.from(chunkBricks(old).width)).toEqual(
      Array.from(chunkBricks(decodeChunk(plain)).width),
    );
  });
});

describe("a frame's children (docs/specs/layouts-without-limits.md)", () => {
  it('keeps their parents in 9 bytes a child and padding, and reads version 23 with none', () => {
    const plain = encode(0, 0, bricksOf([ONE, ONE, ONE]));
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.parent[0] = 4_294_967_295;
    bricks.parent[2] = 7;
    bricks.absolute[2] = 1;
    // Nothing kept for a brick in no frame
    bricks.absolute[1] = 1;
    const buffer = encode(0, 0, bricks);
    expect(buffer.byteLength - plain.byteLength).toBe(Math.ceil((2 * 9) / 4) * 4);
    const back = chunkBricks(decodeChunk(buffer));
    expect(Array.from(back.parent)).toEqual([4_294_967_295, 0, 7]);
    expect(Array.from(back.absolute)).toEqual([0, 0, 1]);

    // A frame that clips, in no frame itself (step 3): kept with the children, its parent 0
    bricks.clip[1] = 1;
    const clipped = chunkBricks(decodeChunk(encode(0, 0, bricks)));
    expect(Array.from(clipped.clip)).toEqual([0, 1, 0]);
    expect(Array.from(clipped.parent)).toEqual([4_294_967_295, 0, 7]);
    expect(Array.from(clipped.absolute)).toEqual([0, 0, 1]);

    // Layout settings past the packed ones (step 4), of a child and of a brick of the board
    bricks.layoutMore[0] = 'align:2';
    bricks.layoutMore[1] = 'wrap:1 gap:600';
    const more = encode(0, 0, bricks);
    expect(more.byteLength % 4).toBe(0);
    expect(chunkBricks(decodeChunk(more)).layoutMore).toEqual(['align:2', 'wrap:1 gap:600', '']);
    expect(() => decodeChunk(more.slice(0, -4))).toThrow(RangeError);

    const v23 = plain.slice(0, plain.byteLength - 4);
    new DataView(v23).setUint32(4, CHUNK_VERSION_BEFORE_PARENTS, true);
    expect(Array.from(chunkBricks(decodeChunk(v23)).parent)).toEqual([0, 0, 0]);
  });
});

describe('free sizes (docs/specs/free-values.md)', () => {
  it('keeps a border of its own width in 6 bytes and padding, and reads version 19 with none', () => {
    const plain = encode(0, 0, bricksOf([ONE, ONE]));
    const bricks = bricksOf([ONE, ONE]);
    const { border, borderWidth } = borderOfWidth(4);
    bricks.border[1] = border;
    bricks.borderWidth[1] = borderWidth;
    const sized = encode(0, 0, bricks);
    expect(sized.byteLength - plain.byteLength).toBe(8);
    const back = chunkBricks(decodeChunk(sized));
    expect([back.border[1], back.borderWidth[1]]).toEqual([1, 4]);
    expect(Array.from(chunkBricks(decodeChunk(beforeSizes(plain))).borderWidth)).toEqual([0, 0]);

    // A preset's width, or one on a brick of no border, is no width of its own
    bricks.borderWidth[1] = 3;
    expect(() => encode(0, 0, bricks)).toThrow(RangeError);
    bricks.border[1] = 0;
    bricks.borderWidth[1] = 4;
    expect(() => encode(0, 0, bricks)).toThrow(RangeError);
  });

  it('gives a width its border: a preset as itself, any other as the preset nearest', () => {
    expect(borderOfWidth(0)).toEqual({ border: 0, borderWidth: 0 });
    expect(borderOfWidth(3)).toEqual({ border: 1, borderWidth: 0 });
    expect(borderOfWidth(6)).toEqual({ border: 2, borderWidth: 0 });
    expect(borderOfWidth(1)).toEqual({ border: 1, borderWidth: 1 });
    expect(borderOfWidth(5)).toEqual({ border: 2, borderWidth: 5 });
    expect(borderOfWidth(99)).toEqual({ border: 2, borderWidth: 24 });
    expect(borderHalves(2)).toBe(6);
    expect(borderHalves(1, 4)).toBe(4);
  });
});

describe('rich texts', () => {
  it("keeps a rich text in the style's bit 3, with no other byte changed", () => {
    const bricks = bricksOf([ONE, ONE, ONE]);
    bricks.rich[1] = 1;
    bricks.shape[2] = SHAPE_FRAME;
    bricks.rich[2] = 1;
    const plain = new Uint8Array(encode(0, 0, bricksOf([ONE, ONE, ONE])));
    bricks.shape[2] = 0;
    bricks.rich[2] = 0;
    const rich = new Uint8Array(encode(0, 0, bricks));
    const differ = Array.from(rich.keys()).filter((i) => rich[i] !== plain[i]);

    expect(differ.length).toBe(1);
    expect((rich[differ[0] ?? 0] ?? 0) ^ (plain[differ[0] ?? 0] ?? 0)).toBe(0b1000);
    expect(Array.from(chunkBricks(decodeChunk(rich.buffer)).rich)).toEqual([0, 1, 0]);
  });

  it('keeps a frame rich, and refuses a rich stroke or a flag past 1', () => {
    const frame = bricksOf([[1, 2, 800, 600, 0, 0, 0, 0, '# Services']]);
    frame.shape[0] = SHAPE_FRAME;
    frame.rich[0] = 1;
    expect(Array.from(chunkBricks(decodeChunk(encode(0, 0, frame))).rich)).toEqual([1]);

    const wrong = bricksOf([ONE]);
    wrong.rich[0] = 2;
    expect(() => encode(0, 0, wrong)).toThrow(/no such rich flag/);
    wrong.rich[0] = 1;
    wrong.shape[0] = SHAPE_STROKE;
    expect(() => encode(0, 0, wrong)).toThrow(/no such rich flag/);
  });
});

describe('lettering', () => {
  it('packs the text size, the alignment, the free-text and the frame flags in one byte', () => {
    for (const parts of [
      { textSize: 0, align: 0, free: 0, frame: 0, apart: 0 },
      { textSize: 7, align: 2, free: 1, frame: 0, apart: 0 },
      { textSize: 4, align: 1, free: 0, frame: 1, apart: 0 },
      { textSize: 0, align: 0, free: 0, frame: 0, apart: 1 },
    ]) {
      expect(
        letteringParts(
          letteringOf(parts.textSize, parts.align, parts.free, parts.frame, parts.apart),
        ),
      ).toEqual(parts);
    }

    expect(letteringOf(7, 2, 1)).toBe(0b110111);
    expect(letteringOf(1, 1, 0, 1)).toBe(0b1001001);
    expect(letteringShape(letteringOf(1, 0, 0, 1), styleOf(1, 0, 0))).toBe(SHAPE_FRAME);
    expect(letteringShape(letteringOf(1, 0, 1), styleOf(0, 0, 0))).toBe(SHAPE_TEXT);
    expect(letteringShape(letteringOf(1, 0, 0), styleOf(0, 0, 0, 3))).toBe(3);
  });

  it('keeps a frame through a chunk, its style a rectangle', () => {
    const bricks = allocateBricks(2);
    bricks.width.set([800, 120]);
    bricks.height.set([600, 60]);
    bricks.shape.set([SHAPE_FRAME, 1]);
    bricks.fill.set([3, 0]);
    bricks.textSize.set([6, 1]);
    bricks.border.set([1, 1]);
    bricks.text[0] = 'Services';
    const chunk = decodeChunk(encodeChunk(0, 0, bricks, [1, 2]));
    const back = chunkBricks(chunk);

    expect(Array.from(back.shape)).toEqual([SHAPE_FRAME, 1]);
    expect(Array.from(back.fill)).toEqual([3, 0]);
    expect(Array.from(back.textSize)).toEqual([6, 1]);
    expect(back.text).toEqual(['Services', '']);
    expect(styleParts(chunk.style[0] ?? 0).shape).toBe(0);
  });

  it('reads a chunk of version 7 as it was, with no frame', () => {
    const bricks = allocateBricks(1);
    bricks.width[0] = 160;
    bricks.height[0] = 25;
    bricks.shape[0] = SHAPE_TEXT;
    bricks.textSize[0] = 6;
    bricks.align[0] = 1;
    bricks.text[0] = 'Hi';
    // A chunk of version 7 ends with its texts: the points' block cut off
    const buffer = encodeChunk(0, 0, bricks, [1]).slice(
      0,
      CHUNK_HEADER_BYTES + CHUNK_BRICK_BYTES + 4 + 2,
    );
    new DataView(buffer).setUint32(4, 7, true);
    const back = chunkBricks(decodeChunk(buffer));

    expect(CHUNK_VERSION).toBe(24);
    expect(Array.from(back.shape)).toEqual([SHAPE_TEXT]);
    expect(Array.from(back.textSize)).toEqual([6]);
    expect(Array.from(back.align)).toEqual([1]);
    expect(back.text).toEqual(['Hi']);
  });

  it('keeps a free text, the large sizes and the alignments through a chunk', () => {
    const bricks = allocateBricks(2);
    bricks.width.set([160, 300]);
    bricks.height.set([25, 120]);
    bricks.shape.set([4, 3]);
    bricks.textSize.set([6, 7]);
    bricks.align.set([1, 2]);
    bricks.border.set([0, 1]);
    const chunk = decodeChunk(encodeChunk(0, 0, bricks, [1, 2]));
    const back = chunkBricks(chunk);

    expect(Array.from(back.shape)).toEqual([4, 3]);
    expect(Array.from(back.textSize)).toEqual([6, 7]);
    expect(Array.from(back.align)).toEqual([1, 2]);
    expect(Array.from(back.height)).toEqual([25, 120]);
    // A free text's style holds a rectangle; its lettering says it is one
    expect(styleParts(chunk.style[0] ?? 0).shape).toBe(0);
  });

  it('reads a chunk of version 6, centred, its size from its style', () => {
    // One ellipse of size L as version 6 wrote it: 19 bytes, the size in style's bits 3–4
    const buffer = new ArrayBuffer(CHUNK_HEADER_BYTES + 19 + 4 + 2);
    const view = new DataView(buffer);
    [0x42, 0x52, 0x4b, 0x31].forEach((byte, i) => {
      view.setUint8(i, byte);
    });
    view.setUint32(4, 6, true);
    view.setUint32(8, 1, true);
    view.setUint32(20, 5, true);
    [32, 64, 1280, 1280].forEach((value, i) => {
      view.setUint16(24 + i * 2, value, true);
    });
    view.setUint32(32, 0, true);
    view.setUint32(36, 2, true);
    view.setUint8(40, 0);
    view.setUint8(41, paintOf(1, 2));
    view.setUint8(42, styleOf(1, 0, 2, 1));
    view.setUint8(43, 0x48);
    view.setUint8(44, 0x69);
    const bricks = chunkBricks(decodeChunk(buffer));

    expect(Array.from(bricks.textSize)).toEqual([2]);
    expect(Array.from(bricks.align)).toEqual([0]);
    expect(Array.from(bricks.shape)).toEqual([1]);
    expect(bricks.text).toEqual(['Hi']);

    // A size whose low bit is set, in bit 3, is no rich flag in a chunk before version 7
    view.setUint8(42, styleOf(1, 0, 3, 1));
    const sized = decodeChunk(buffer);
    expect(Array.from(chunkBricks(sized).textSize)).toEqual([3]);
    expect(Array.from(chunkBricks(sized).rich)).toEqual([0]);
    expect(styleParts(sized.style[0] ?? 0).rich).toBe(0);
  });
});

describe('style', () => {
  it('packs the border, the dash, the text size, the shape and the hand-sized flag in one byte', () => {
    for (const parts of [
      { border: 0, dashed: 0, textSize: 0, shape: 0, handSized: 0 },
      { border: 2, dashed: 1, textSize: 3, shape: 1, handSized: 1 },
      { border: 1, dashed: 0, textSize: 2, shape: 2, handSized: 0 },
    ]) {
      // The text size's low bit is the rich flag's (docs/specs/rich-text.md): a chunk from
      // version 7 writes no size in its style
      expect(
        styleParts(
          styleOf(parts.border, parts.dashed, parts.textSize, parts.shape, parts.handSized),
        ),
      ).toEqual({ ...parts, rich: parts.textSize & 1 });
    }

    expect(styleOf(0, 0, 0, 0, 0, 1)).toBe(0b1000);
    expect(styleParts(styleOf(2, 1, 0, 3, 1, 1))).toEqual({
      border: 2,
      dashed: 1,
      textSize: 1,
      shape: 3,
      handSized: 1,
      rich: 1,
    });

    expect(styleOf(2, 1, 3)).toBe(0b11110);
    expect(styleOf(2, 1, 3, 1)).toBe(0b111110);
    expect(styleOf(2, 1, 3, 2, 1)).toBe(0b11011110);
  });
});

describe('chunkOf', () => {
  it('gives the chunk of a point, 16 384 units a side', () => {
    expect(chunkOf(0, 0)).toEqual({ cx: 0, cy: 0 });
    expect(chunkOf(CHUNK_SIZE - 0.5, CHUNK_SIZE)).toEqual({ cx: 0, cy: 1 });
    expect(chunkOf(-0.5, -CHUNK_SIZE)).toEqual({ cx: -1, cy: -1 });
  });
});
