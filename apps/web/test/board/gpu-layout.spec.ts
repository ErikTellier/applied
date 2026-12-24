// The GPU layout (criterion 2 of docs/specs/brick.md): each brick's position from its chunk's
// origin, its size, fill, colour and style as encoded, 20 bytes an instance, in the chunk's order;
// a point inside each shape (docs/specs/diamond-and-colours.md).
import {
  borderHalves,
  allocateBricks,
  packShadow,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  type Bricks,
} from '@applied/contracts/brick';
import {
  CELL_SIZE,
  CHUNK_SIZE,
  chunkBricks,
  decodeChunk,
  encodeChunk,
  letteringOf,
  styleOf,
} from '@applied/contracts/chunk';
import {
  BORDER_OFFSET,
  lineColorAt,
  lineColorOf,
  FILL_OFFSET,
  GROUP_FLAG,
  holds,
  INSTANCE_BYTES,
  lookAt,
  OWN_SHADOW_FLAG,
  PICTURE_FLAG,
  shadowAt,
  toGpuLayout,
  angleAt,
  borderHalvesAt,
} from '../../src/board/gpu-layout.js';
import { CORNERS_PILL, DEFAULT_LOOK, packLook } from '@applied/contracts/look';

// A chunk encoded with ids 1, 2, 3… in its order
const encode = (cx: number, cy: number, bricks: Bricks): ArrayBuffer =>
  encodeChunk(
    cx,
    cy,
    bricks,
    Array.from(bricks.x, (_, i) => i + 1),
  );

// A brick: [x, y, width, height, fill, border, dashed, textSize, color]
type Row = [number, number, number, number, number, number, number, number, number];

// Bricks from rows, without text
function bricksOf(rows: Row[]): Bricks {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, width, height, fill, border, dashed, textSize, color], i) => {
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = width;
    bricks.height[i] = height;
    bricks.fill[i] = fill;
    bricks.border[i] = border;
    bricks.dashed[i] = dashed;
    bricks.textSize[i] = textSize;
    bricks.color[i] = color;
  });

  return bricks;
}

// The float32 an instance takes
const FLOATS = INSTANCE_BYTES / 4;

// The instances of a layout, as [x, y, width, height, fill, colour, spare, style]
function instances(buffer: ArrayBuffer): number[][] {
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);
  const shorts = new Uint16Array(buffer);

  return Array.from({ length: buffer.byteLength / INSTANCE_BYTES }, (_, i) => [
    ...floats.subarray(i * FLOATS, i * FLOATS + 4),
    ...bytes.subarray(i * INSTANCE_BYTES + FILL_OFFSET, i * INSTANCE_BYTES + FILL_OFFSET + 4),
    // The angle, in turns (docs/specs/rotation.md), then the border's width in half units
    // (docs/specs/free-values.md)
    angleAt(shorts, i),
    borderHalvesAt(bytes, i),
  ]);
}

describe('toGpuLayout', () => {
  it("marks a database's group, painted in pale shades of its colour, and no other frame", () => {
    const bricks = bricksOf([
      [0, 0, 400, 300, 2, 1, 0, 0, 2],
      [500, 0, 400, 300, 2, 1, 0, 0, 2],
    ]);
    bricks.shape.fill(SHAPE_FRAME);
    bricks.definitions.set(1, '{"kind":"group"}');
    const bytes = new Uint8Array(toGpuLayout(decodeChunk(encode(0, 0, bricks))));
    const marked = [0, 1].map((i) => (bytes[i * INSTANCE_BYTES + BORDER_OFFSET] ?? 0) & GROUP_FLAG);
    expect(marked).toEqual([0, GROUP_FLAG]);
  });

  it("places each brick from its chunk's origin, in the chunk's order, its fill and style", () => {
    const cx = 2;
    const cy = -1;
    const bricks = bricksOf([
      [
        cx * CHUNK_SIZE + 3 * CELL_SIZE + 10.5,
        cy * CHUNK_SIZE + 7 * CELL_SIZE + 0.25,
        176,
        72,
        2,
        1,
        0,
        1,
        0,
      ],
      [cx * CHUNK_SIZE, cy * CHUNK_SIZE, 40.03125, 2047, 7, 2, 1, 3, 6],
    ]);
    const chunk = decodeChunk(encode(cx, cy, bricks));

    const layout = toGpuLayout(chunk);

    expect(layout.byteLength).toBe(2 * INSTANCE_BYTES);
    expect(instances(layout)).toEqual([
      [
        3 * CELL_SIZE + 10.5,
        7 * CELL_SIZE + 0.25,
        176,
        72,
        2,
        0,
        letteringOf(1, 0, 0),
        styleOf(1, 0, 0),
        0,
        3,
      ],
      [0, 0, 40.03125, 2047, 7, 6, letteringOf(3, 0, 0), styleOf(2, 1, 0), 0, 6],
    ]);
    expect(lineColorAt(new Uint8Array(layout), 1)).toBe(6);
  });

  it('gives the values the chunk decodes to, for a whole chunk', () => {
    const bricks = allocateBricks(500);

    for (let i = 0; i < 500; i++) {
      bricks.x[i] = CHUNK_SIZE + ((i * 37.13) % CHUNK_SIZE);
      bricks.y[i] = 2 * CHUNK_SIZE + ((i * 91.7) % CHUNK_SIZE);
      bricks.width[i] = 40 + (i % 201);
      bricks.height[i] = 40 + (i % 81);
      bricks.fill[i] = i % 8;
      bricks.border[i] = i % 3;
      bricks.dashed[i] = i % 2;
      bricks.textSize[i] = i % 4;
      bricks.color[i] = (i * 3) % 8;
      bricks.angle[i] = (i * 977) % 65_536;
    }

    const chunk = decodeChunk(encode(1, 2, bricks));
    const decoded = chunkBricks(chunk);

    expect(instances(toGpuLayout(chunk))).toEqual(
      Array.from(decoded.x, (x, i) => [
        x - CHUNK_SIZE,
        (decoded.y[i] ?? 0) - 2 * CHUNK_SIZE,
        decoded.width[i],
        decoded.height[i],
        decoded.fill[i],
        decoded.color[i],
        letteringOf(decoded.textSize[i] ?? 0, 0, 0),
        styleOf(decoded.border[i] ?? 0, decoded.dashed[i] ?? 0, 0),
        (decoded.angle[i] ?? 0) / 65_536,
        borderHalves(decoded.border[i] ?? 0, decoded.borderWidth[i] ?? 0),
      ]),
    );
  });

  it('holds a point in each shape: the box, the ellipse, the diamond', () => {
    // A fifth in from the top-left corner: inside the box and the ellipse, outside the diamond
    const quarter = [20, 12, 0, 0, 100, 60] as const;
    expect(holds(...quarter, SHAPE_RECTANGLE)).toBe(true);
    expect(holds(...quarter, SHAPE_ELLIPSE)).toBe(true);
    expect(holds(...quarter, SHAPE_DIAMOND)).toBe(false);
    // The diamond's corners and centre, its outline included
    for (const [x, y] of [
      [50, 0],
      [100, 30],
      [50, 60],
      [0, 30],
      [50, 30],
    ] as const) {
      expect(holds(x, y, 0, 0, 100, 60, SHAPE_DIAMOND)).toBe(true);
    }
  });

  it('carries each brick’s look, 0 for those with none (docs/specs/shape-settings.md)', () => {
    const bricks = bricksOf([
      [0, 0, 100, 60, 0, 0, 0, 0, 0],
      [200, 0, 100, 60, 0, 0, 0, 0, 0],
      [400, 0, 100, 60, 0, 0, 0, 0, 0],
    ]);
    const slanted = packLook({ ...DEFAULT_LOOK, slant: 1, opacity: 2 });
    bricks.look[1] = slanted;

    const shorts = new Uint16Array(toGpuLayout(decodeChunk(encode(0, 0, bricks))));

    expect([0, 1, 2].map((i) => lookAt(shorts, i))).toEqual([0, slanted, 0]);
  });

  it('carries each brick’s shadow in its last four bytes, 0 for none (docs/specs/figma-like-pocs.md)', () => {
    const bricks = bricksOf([
      [0, 0, 100, 60, 0, 0, 0, 0, 0],
      [200, 0, 100, 60, 0, 0, 0, 0, 0],
    ]);
    const shadow = packShadow({ x: -4, y: 6, blur: 12, color: 200 });
    bricks.shadow[1] = shadow;

    const words = new Uint32Array(toGpuLayout(decodeChunk(encode(0, 0, bricks))));

    expect([0, 1].map((i) => shadowAt(words, i))).toEqual([0, shadow]);
    expect(INSTANCE_BYTES).toBe(32);
  });

  it('holds the line’s colour, a border’s own where it has one (docs/specs/stroke-colour.md)', () => {
    const bricks = bricksOf([
      [0, 0, 100, 60, 0, 1, 0, 0, 5],
      [200, 0, 100, 60, 0, 1, 0, 0, 5],
    ]);
    bricks.strokeColor[1] = 0;
    const bytes = new Uint8Array(toGpuLayout(decodeChunk(encode(0, 0, bricks))));

    expect([0, 1].map((i) => lineColorAt(bytes, i))).toEqual([5, 0]);
    expect(lineColorOf({ color: 5 })).toBe(5);
    expect(lineColorOf({ color: 5, strokeColor: null })).toBe(5);
    expect(lineColorOf({ color: 5, strokeColor: 0 })).toBe(0);
  });

  it('marks a box filled with a picture and a note with its own shadow in the border’s byte (docs/specs/shadow-and-image-fill.md)', () => {
    const bricks = bricksOf([
      [0, 0, 100, 60, 0, 1, 0, 0, 0],
      [200, 0, 100, 60, 0, 1, 0, 0, 0],
      [400, 0, 100, 60, 0, 1, 0, 0, 0],
    ]);
    bricks.shape.set([SHAPE_DIAMOND, SHAPE_NOTE, SHAPE_NOTE]);
    bricks.image[0] = 'ab'.repeat(32);
    bricks.shadow[1] = packShadow({ x: 0, y: 4, blur: 12, color: 9 });

    const bytes = new Uint8Array(toGpuLayout(decodeChunk(encode(0, 0, bricks))));
    const flags = [0, 1, 2].map(
      (i) => (bytes[i * INSTANCE_BYTES + BORDER_OFFSET] ?? 0) & (PICTURE_FLAG | OWN_SHADOW_FLAG),
    );

    expect(flags).toEqual([PICTURE_FLAG, OWN_SHADOW_FLAG, 0]);
    // The width's bits are read without them
    expect(borderHalvesAt(bytes, 0)).toBe(borderHalvesAt(bytes, 2));
  });

  it('holds a point within a rectangle’s outline only, when its look sets one', () => {
    // A parallelogram of 100 × 60 leaning 15 % of its height (9 units) to the right at its top
    const slanted = packLook({ ...DEFAULT_LOOK, slant: 1 });
    expect(holds(2, 2, 0, 0, 100, 60, SHAPE_RECTANGLE, slanted)).toBe(false);
    expect(holds(50, 30, 0, 0, 100, 60, SHAPE_RECTANGLE, slanted)).toBe(true);
    expect(holds(98, 58, 0, 0, 100, 60, SHAPE_RECTANGLE, slanted)).toBe(false);
    // A pill: outside its rounded end, inside along its middle
    const pill = packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL });
    expect(holds(3, 3, 0, 0, 100, 60, SHAPE_RECTANGLE, pill)).toBe(false);
    expect(holds(1, 30, 0, 0, 100, 60, SHAPE_RECTANGLE, pill)).toBe(true);
    // The opacity alone keeps the box
    expect(
      holds(1, 1, 0, 0, 100, 60, SHAPE_RECTANGLE, packLook({ ...DEFAULT_LOOK, opacity: 2 })),
    ).toBe(true);
  });

  it('gives an empty layout for an empty chunk', () => {
    expect(toGpuLayout(decodeChunk(encode(0, 0, allocateBricks(0)))).byteLength).toBe(0);
  });
});
