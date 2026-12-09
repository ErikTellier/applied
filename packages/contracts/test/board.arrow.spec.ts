// The arrow (docs/specs/arrows.md, arrow-shaping.md): its snapshot encoded and decoded as it was, and its changes
// checked as the bricks' are: within the limits they pass, places rounded to the chunks' step;
// out of them they fail, naming the field.
import {
  ARROW_BYTES,
  ARROW_THICK,
  ARROW_THIN,
  ARROWS_HEADER_BYTES,
  BEND_BYTES,
  decodeArrows,
  encodeArrows,
  HEAD_END,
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
  heads: HEAD_END,
  bends: [450, 36, 450, 18],
};

const free: ArrowFields = {
  start: { brick: null, side: 0, at: 0, x: -1000.5, y: 20 },
  end: { brick: null, side: 0, at: 0, x: 2000, y: -4000.25 },
  width: ARROW_THICK,
  dashed: true,
  heads: 3,
  bends: [],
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
  it('decodes the arrows encoded, 38 bytes an arrow and 8 a bend', () => {
    const bytes = encodeArrows([3, 9, 11], [anchored, free, anchored]);

    expect(bytes.byteLength).toBe(ARROWS_HEADER_BYTES + 3 * ARROW_BYTES + 4 * BEND_BYTES);
    expect(decodeArrows(bytes)).toEqual({ ids: [3, 9, 11], arrows: [anchored, free, anchored] });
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
      arrows: [{ start: { side: 1, x: 300 }, end: { side: 3 }, heads: 2, bends: [] }],
    });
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
    expect(changes[1]).toMatchObject({
      kind: 'arrow',
      arrow: { start: { brick: 'b1', x: 10 } },
    });
  });

  it('refuses a value out of the arrow’s limits, naming it', () => {
    const create = (arrow: unknown) => [{ op: 'create', kind: 'arrow', ref: 'a', arrow }];

    expect(refused(create({ ...anchored, width: 0 }))).toBe('0.arrow.width');
    expect(refused(create({ ...anchored, heads: 4 }))).toBe('0.arrow.heads');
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
    expect(refused(create({ ...anchored, dashed: undefined }))).toBe('0.arrow.dashed');
    expect(refused([{ op: 'update', kind: 'arrow', id: 1, fields: {} }])).toBe('0.fields');
    expect(refused([{ op: 'delete', kind: 'line', id: 1 }])).toBe('0.kind');
  });
});
