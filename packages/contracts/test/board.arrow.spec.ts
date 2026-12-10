// The arrow (docs/specs/arrows.md, arrow-shaping.md, arrow-text.md, arrow-heads-and-curves.md): its snapshot encoded and decoded as it was, and its changes
// checked as the bricks' are: within the limits they pass, places rounded to the chunks' step;
// out of them they fail, naming the field.
import {
  ARROW_BYTES,
  ARROW_TEXT_SIZE,
  ARROW_THICK,
  ARROW_THIN,
  ARROWS_HEADER_BYTES,
  BEND_BYTES,
  decodeArrows,
  encodeArrows,
  HEAD_ARROW,
  HEAD_NONE,
  HEAD_ONE,
  HEAD_ZERO_OR_MANY,
  LABEL_MIDDLE,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_W,
  type ArrowFields,
} from '../src/board.arrow.js';
import { ChangeError, isArrowChange, parseChanges } from '../src/board.change.js';

const anchored: ArrowFields = {
  start: { brick: 12, side: SIDE_E, at: 0.5, x: 300, y: 36 },
  end: { brick: 4_000_000, side: SIDE_W, at: 0.25, x: 600, y: 18 },
  width: ARROW_THIN,
  dashed: false,
  startHead: HEAD_NONE,
  endHead: HEAD_ARROW,
  route: ROUTE_ELBOW,
  bends: [450, 36, 450, 18],
  text: 'HTTPS é',
  textSize: 2,
  labelAt: 0.25,
  color: 6,
  groups: [4, 90],
  locked: false,
};

const free: ArrowFields = {
  start: { brick: null, side: 0, at: 0, x: -1000.5, y: 20 },
  end: { brick: null, side: 0, at: 0, x: 2000, y: -4000.25 },
  width: ARROW_THICK,
  dashed: true,
  startHead: HEAD_ONE,
  endHead: HEAD_ZERO_OR_MANY,
  route: ROUTE_CURVED,
  bends: [],
  text: '',
  textSize: ARROW_TEXT_SIZE,
  labelAt: LABEL_MIDDLE,
  color: 0,
  groups: [],
  locked: true,
};

// The path of the error a batch throws, or undefined when it passes
const refused = (changes: unknown): string | undefined => {
  try {
    parseChanges({ changes });
    return undefined;
  } catch (error) {
    if (error instanceof ChangeError) {
      return error.path;
    }

    throw error;
  }
};

describe('the arrows snapshot', () => {
  it('decodes the arrows encoded, 48 bytes an arrow, 8 a bend, the texts and the groups', () => {
    const bytes = encodeArrows([3, 9, 11], [anchored, free, anchored]);
    const text = new TextEncoder().encode(anchored.text).byteLength;
    const texts = ARROWS_HEADER_BYTES + 3 * ARROW_BYTES + 4 + 4 * BEND_BYTES + 2 * text;

    // The groups on the next multiple of 4: 4 offsets, then the two arrows' two groups each
    expect(bytes.byteLength).toBe(Math.ceil(texts / 4) * 4 + 4 * 4 + 4 * 4);
    expect(decodeArrows(bytes)).toEqual({ ids: [3, 9, 11], arrows: [anchored, free, anchored] });
  });

  it('reads a snapshot of version 5 as arrows in no group', () => {
    const plain = { ...anchored, groups: [] };
    const bytes = encodeArrows([3], [plain]);
    const text = new TextEncoder().encode(anchored.text).byteLength;
    const v5 = bytes.slice(0, ARROWS_HEADER_BYTES + ARROW_BYTES + 4 + 2 * BEND_BYTES + text);
    new DataView(v5.buffer).setUint32(4, 5, true);

    expect(decodeArrows(v5)).toEqual({ ids: [3], arrows: [plain] });
    expect(() => decodeArrows(bytes.slice(0, bytes.byteLength - 4))).toThrow(/wrong length/);
  });

  it('reads a snapshot of version 1, its offsets dropped', () => {
    // Version 1: a header of 12 bytes, 49 bytes an arrow (three offsets before the flags)
    const buffer = new ArrayBuffer(12 + 49);
    const view = new DataView(buffer);
    for (let i = 0; i < 4; i += 1) {
      view.setUint8(i, 'ARW1'.charCodeAt(i));
    }
    view.setUint32(4, 1, true);
    view.setUint32(8, 1, true);
    view.setUint32(12, 7, true);
    view.setFloat32(12 + 12, 300, true);
    view.setFloat32(12 + 36, 40, true);
    view.setUint8(12 + 48, 1 | (3 << 2) | (2 << 6));

    expect(decodeArrows(new Uint8Array(buffer))).toMatchObject({
      ids: [7],
      arrows: [
        {
          start: { side: 1, x: 300 },
          end: { side: 3 },
          startHead: HEAD_NONE,
          endHead: HEAD_ARROW,
          route: ROUTE_ELBOW,
          bends: [],
        },
      ],
    });
  });

  it('reads a snapshot of version 2, its arrows without a label', () => {
    // Version 2: 38 bytes an arrow, the bends after the places, then the counts and the flags
    const buffer = new ArrayBuffer(16 + 38 + 8);
    const view = new DataView(buffer);
    for (let i = 0; i < 4; i += 1) {
      view.setUint8(i, 'ARW1'.charCodeAt(i));
    }
    view.setUint32(4, 2, true);
    view.setUint32(8, 1, true);
    view.setUint32(12, 1, true);
    view.setUint32(16, 7, true);
    view.setFloat32(16 + 12, 300, true);
    view.setFloat32(16 + 36, 50, true);
    view.setFloat32(16 + 40, 60, true);
    view.setUint8(16 + 44, 1);
    view.setUint8(16 + 45, 1 | (2 << 6));

    expect(decodeArrows(new Uint8Array(buffer))).toMatchObject({
      ids: [7],
      arrows: [
        {
          start: { side: 1, x: 300 },
          startHead: HEAD_NONE,
          endHead: HEAD_ARROW,
          route: ROUTE_ELBOW,
          bends: [50, 60],
          text: '',
          textSize: ARROW_TEXT_SIZE,
          labelAt: LABEL_MIDDLE,
        },
      ],
    });
  });

  it('reads a straight arrow and every head in its heads byte', () => {
    const arrows = Array.from({ length: 14 }, (_, head) => ({
      ...free,
      startHead: 13 - head,
      endHead: head,
      route: ROUTE_STRAIGHT,
    }));
    const ids = arrows.map((_, i) => i + 1);

    expect(decodeArrows(encodeArrows(ids, arrows))).toEqual({ ids, arrows });
  });

  it('reads a batch still carrying heads (a page opened before) as Arrow heads', () => {
    expect(
      parseChanges({
        changes: [
          { op: 'update', kind: 'arrow', id: 5, fields: { heads: 1 } },
          { op: 'update', kind: 'arrow', id: 6, fields: { heads: 3, endHead: HEAD_ONE } },
        ],
      }),
    ).toMatchObject([
      { fields: { startHead: HEAD_ARROW, endHead: HEAD_NONE } },
      { fields: { startHead: HEAD_ARROW, endHead: HEAD_ONE } },
    ]);
  });

  it('refuses a snapshot whose texts do not add up', () => {
    const bytes = encodeArrows([1], [anchored]);
    // The first offset past the second: text 0 from 9 to its end
    new DataView(bytes.buffer).setUint32(ARROWS_HEADER_BYTES + 40, 9, true);
    expect(() => decodeArrows(bytes)).toThrow(RangeError);
  });

  it('refuses more bends than MAX_BENDS', () => {
    expect(() => encodeArrows([1], [{ ...free, bends: new Array<number>(34).fill(0) }])).toThrow(
      RangeError,
    );
  });

  it('decodes an empty snapshot, and refuses other bytes', () => {
    expect(decodeArrows(encodeArrows([], []))).toEqual({ ids: [], arrows: [] });
    expect(() => decodeArrows(new Uint8Array(12))).toThrow(RangeError);
    expect(() => decodeArrows(encodeArrows([1], [free]).slice(0, 30))).toThrow(RangeError);
  });

  it('refuses an id beyond 32 bits', () => {
    expect(() => encodeArrows([2 ** 32], [free])).toThrow(RangeError);
  });
});

describe('arrow changes', () => {
  it('passes creates, updates and deletes, a brick named by a reference of the batch', () => {
    const changes = parseChanges({
      changes: [
        {
          op: 'create',
          ref: 'b1',
          brick: {
            x: 0,
            y: 0,
            width: 80,
            height: 40,
            fill: 0,
            border: 1,
            dashed: false,
            text: '',
            textSize: 1,
          },
        },
        {
          op: 'create',
          kind: 'arrow',
          ref: 'a1',
          arrow: { ...anchored, start: { ...anchored.start, brick: 'b1', x: 10.01 } },
        },
        { op: 'update', kind: 'arrow', id: 5, fields: { heads: 0, bends: [1, 2] } },
        { op: 'delete', kind: 'arrow', id: 6 },
      ],
    });

    expect(changes.map(isArrowChange)).toEqual([false, true, true, true]);
    expect(
      parseChanges({
        changes: [
          {
            op: 'create',
            kind: 'arrow',
            ref: 'a2',
            arrow: {
              start: free.start,
              end: free.end,
              width: 1,
              dashed: false,
              heads: 0,
              bends: [],
            },
          },
          { op: 'update', kind: 'arrow', id: 5, fields: { text: 'yes', labelAt: 0.75 } },
        ],
      }),
    ).toMatchObject([
      { arrow: { text: '', textSize: ARROW_TEXT_SIZE, labelAt: LABEL_MIDDLE } },
      { fields: { text: 'yes', labelAt: 0.75 } },
    ]);
    expect(changes[1]).toMatchObject({
      kind: 'arrow',
      arrow: { start: { brick: 'b1', x: 10 } },
    });
  });

  it('refuses a value out of the arrow’s limits, naming it', () => {
    const create = (arrow: unknown) => [{ op: 'create', kind: 'arrow', ref: 'a', arrow }];

    expect(refused(create({ ...anchored, width: 0 }))).toBe('0.arrow.width');
    expect(refused(create({ ...anchored, heads: 4 }))).toBe('0.arrow.heads');
    expect(refused(create({ ...anchored, endHead: 14 }))).toBe('0.arrow.endHead');
    expect(refused(create({ ...anchored, route: 3 }))).toBe('0.arrow.route');
    expect(refused(create({ ...anchored, start: { ...anchored.start, side: 4 } }))).toBe(
      '0.arrow.start.side',
    );
    expect(refused(create({ ...anchored, end: { ...anchored.end, at: 1.5 } }))).toBe(
      '0.arrow.end.at',
    );
    expect(refused(create({ ...anchored, bends: [1] }))).toBe('0.arrow.bends');
    expect(refused(create({ ...anchored, bends: new Array<number>(34).fill(0) }))).toBe(
      '0.arrow.bends',
    );
    expect(refused(create({ ...anchored, bends: [1, null] }))).toBe('0.arrow.bends.1');
    expect(refused(create({ ...anchored, colour: 1 }))).toBe('0.arrow.colour');
    expect(refused(create({ ...anchored, text: 3 }))).toBe('0.arrow.text');
    expect(refused(create({ ...anchored, text: 'a'.repeat(501) }))).toBe('0.arrow.text');
    expect(refused(create({ ...anchored, textSize: 4 }))).toBe('0.arrow.textSize');
    expect(refused(create({ ...anchored, labelAt: -0.1 }))).toBe('0.arrow.labelAt');
    expect(refused(create({ ...anchored, dashed: undefined }))).toBe('0.arrow.dashed');
    expect(refused([{ op: 'update', kind: 'arrow', id: 1, fields: {} }])).toBe('0.fields');
    expect(refused([{ op: 'delete', kind: 'line', id: 1 }])).toBe('0.kind');
  });
});
