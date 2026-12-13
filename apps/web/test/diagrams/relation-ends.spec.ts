// A relation's ends (docs/specs/database-relations-plus.md): the four crow's-foot heads read and
// written, the span of a composite end's rows, the pairs of a composite end moved to another
// table, and the C of a self relation, deeper for each row more it spans so loops nest.
import {
  HEAD_MANY,
  HEAD_NONE,
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  SIDE_E,
  SIDE_W,
} from '@applied/contracts/arrow';
import { ROW_GAP, ROW_HEIGHT, rowTop } from '../../src/diagrams/database-layout.js';
import { blankColumn, type TableDef } from '../../src/diagrams/database-model.js';
import {
  SELF_LOOP,
  SELF_LOOP_STEP,
  endOfHead,
  headOf,
  movedEnd,
  normalHead,
  notationOf,
  rowsSpan,
  selfLoop,
} from '../../src/diagrams/relation-ends.js';

const table = (name: string, names: string[], keys: number): TableDef => ({
  name,
  icon: null,
  note: null,
  next: names.length + 1,
  columns: names.map((column, i) => ({ ...blankColumn(i + 1, column, 'integer'), pk: i < keys })),
});

describe('the ends', () => {
  it('reads and writes the four heads, the others folded in', () => {
    for (const head of [HEAD_ONE, HEAD_ZERO_OR_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY]) {
      const end = endOfHead(head);
      expect(headOf(end.many, end.min)).toBe(head);
    }

    expect(normalHead(HEAD_MANY)).toBe(HEAD_ZERO_OR_MANY);
    expect(normalHead(HEAD_NONE)).toBe(HEAD_ONE);
    expect(
      [HEAD_ONE, HEAD_ZERO_OR_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY].map(notationOf),
    ).toEqual(['1', '0..1', '1..N', '0..N']);
  });
});

describe('rowsSpan', () => {
  it("gives the highest and the lowest rows' middles, the middle when none is found", () => {
    const shipments = table('shipments', ['id', 'order_id', 'note', 'line_no'], 1);
    const span = rowsSpan(shipments, [4, 2], 200);

    expect(span.top * 200).toBeCloseTo(rowTop(1) + ROW_HEIGHT / 2);
    expect(span.bottom * 200).toBeCloseTo(rowTop(3) + ROW_HEIGHT / 2);
    expect(rowsSpan(shipments, [9], 200)).toEqual({ top: 0.5, bottom: 0.5 });
  });
});

describe('movedEnd', () => {
  const items = table('order_items', ['order_id', 'line_no', 'quantity'], 2);
  const lines = table('lines', ['line_no', 'order_id'], 2);
  const shipments = table('shipments', ['id', 'order_id', 'line_no'], 1);
  const returns = table('returns', ['line_no', 'id', 'order_id'], 1);

  it("takes the new table's key in order at the end", () => {
    expect(
      movedEnd(
        [
          [2, 1],
          [3, 2],
        ],
        1,
        items,
        lines,
      ),
    ).toEqual([
      [2, 1],
      [3, 2],
    ]);
  });

  it('takes the columns of the same names at the start, 0 for one it lacks', () => {
    expect(
      movedEnd(
        [
          [2, 1],
          [3, 2],
        ],
        0,
        shipments,
        returns,
      ),
    ).toEqual([
      [3, 1],
      [1, 2],
    ]);
    expect(movedEnd([[1, 1]], 0, shipments, items)).toEqual([[0, 1]]);
  });
});

describe('selfLoop', () => {
  it('goes SELF_LOOP out of its side, farther for each row more it spans', () => {
    const out = new Float64Array(8);
    const pitch = ROW_HEIGHT + ROW_GAP;

    expect(selfLoop(out, SIDE_E, 280, 100, 100 + pitch)).toBe(4);
    expect([...out]).toEqual([
      280,
      100,
      280 + SELF_LOOP,
      100,
      280 + SELF_LOOP,
      100 + pitch,
      280,
      100 + pitch,
    ]);

    selfLoop(out, SIDE_W, 0, 100, 100 + 3 * pitch);
    expect(out[2]).toBe(-(SELF_LOOP + 2 * SELF_LOOP_STEP));
  });
});
