// A Database page's relations as objects (docs/specs/database-editor.md, items 3, 9 and 17): the
// ends placed at their columns' rows on the facing sides and kept there through a reorder and a
// move (followRelations, in the same batch), the row handles' hit test, the relation made between
// two columns, and the relations of a table's columns found for deleting.
import {
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  SIDE_E,
  SIDE_W,
} from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import type { PageArrow } from '../../src/board/arrows.js';
import type { ArrowEdit, EditChange } from '../../src/board/board-editor.js';
import { ROLE_RELATION, ROLE_TABLE } from '../../src/diagrams/database.js';
import {
  headerAt,
  hiddenCount,
  ROW_HEIGHT,
  rowTop,
  shownColumns,
  tableHeight,
  tableSize,
} from '../../src/diagrams/database-layout.js';
import {
  addColumn,
  blankColumn,
  moveColumnTo,
  readRelation,
  readTable,
  writeRelation,
  writeTable,
  type TableDef,
} from '../../src/diagrams/database-model.js';
import {
  HANDLE_ZONE,
  columnAt,
  columnOfAt,
  followRelations,
  handleAt,
  makeRelation,
  relationNullable,
  relationsOf,
  rowUnder,
  type RelationWorld,
} from '../../src/diagrams/database-relations.js';

// customers (id uuid, email text) and orders (id, customer_id, total)
const customers: TableDef = {
  name: 'customers',
  icon: null,
  note: null,
  next: 3,
  columns: [
    { ...blankColumn(1, 'id', 'uuid'), pk: true, notNull: true },
    { ...blankColumn(2, 'email', 'text'), notNull: true },
  ],
};
const orders: TableDef = {
  name: 'orders',
  icon: null,
  note: null,
  next: 4,
  columns: [
    { ...blankColumn(1, 'id', 'uuid'), pk: true, notNull: true },
    blankColumn(2, 'customer_id'),
    blankColumn(3, 'total', 'numeric'),
  ],
};

// shipments (id, order_id, line_no) to order_items, whose key is (order_id, line_no)
const shipments: TableDef = {
  name: 'shipments',
  icon: null,
  note: null,
  next: 4,
  columns: [
    { ...blankColumn(1, 'id', 'integer'), pk: true, notNull: true },
    { ...blankColumn(2, 'order_id', 'integer'), notNull: true },
    { ...blankColumn(3, 'line_no', 'smallint'), notNull: true },
  ],
};
const orderItems: TableDef = {
  name: 'order_items',
  icon: null,
  note: null,
  next: 4,
  columns: [
    { ...blankColumn(1, 'order_id', 'integer'), pk: true, notNull: true },
    { ...blankColumn(2, 'line_no', 'smallint'), pk: true, notNull: true },
    blankColumn(3, 'quantity', 'integer'),
  ],
};

const HEIGHT = 200;
const brick = (x: number, y: number, table: TableDef): BrickFields =>
  ({ x, y, width: 280, height: HEIGHT, role: ROLE_TABLE, text: writeTable(table) }) as BrickFields;

// orders.customer_id → customers.id, as made: orders (#1) left of customers (#2)
const relation = (from = 2, to = 1): PageArrow => ({
  locked: false,
  role: ROLE_RELATION,
  start: { brick: '#1', side: SIDE_E, at: columnAt(orders, from, HEIGHT), x: 280, y: 0 },
  end: { brick: '#2', side: SIDE_W, at: columnAt(customers, to, HEIGHT), x: 600, y: 0 },
  width: 1,
  dashed: false,
  startHead: HEAD_ONE_OR_MANY,
  endHead: HEAD_ONE,
  route: 0,
  bends: [],
  text: writeRelation({ from, to, onDelete: null, onUpdate: null, name: null }),
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
});

// A page of two tables and one relation, as the editor shows it to followRelations
const world = (
  bricks: Map<string, BrickFields>,
  arrows: Map<string, PageArrow>,
): RelationWorld => ({
  fieldsOf: (key) => bricks.get(key),
  keysOf: (key) => [key],
  arrowOf: (key) => arrows.get(key),
  arrowsOf: (key) =>
    [...arrows].flatMap(([own, arrow]) =>
      arrow.start.brick === key || arrow.end.brick === key ? [own] : [],
    ),
  brickKey: (id) => (typeof id === 'number' ? `#${String(id)}` : id),
  arrowKey: (id) => (typeof id === 'number' ? `a#${String(id)}` : id),
});

// The arrow update a batch gains, applied over the arrow
const followed = (
  changes: EditChange[],
  bricks: Map<string, BrickFields>,
  arrows: Map<string, PageArrow>,
): PageArrow | undefined => {
  const follow = followRelations(changes, world(bricks, arrows));
  const update = follow.find(
    (change): change is Extract<ArrowEdit, { op: 'update' }> =>
      'kind' in change && change.op === 'update',
  );
  const arrow = arrows.get('a#1');
  return update && arrow ? { ...arrow, ...update.fields } : undefined;
};

describe('columnAt and columnOfAt', () => {
  it("place an end at its column's row's middle, and read the column back", () => {
    const at = columnAt(orders, 3, HEIGHT);

    expect(at * HEIGHT).toBe(rowTop(2) + ROW_HEIGHT / 2);
    expect(columnOfAt(orders, at, HEIGHT)).toBe(3);
    expect(columnOfAt(orders, 0.05, HEIGHT)).toBeUndefined();
    // A column not shown (or not there): the header's middle (database-detail-levels.md, item 4)
    expect(columnAt(orders, 99, HEIGHT)).toBe(headerAt(HEIGHT));
  });
});

describe('followRelations', () => {
  let bricks: Map<string, BrickFields>;
  let arrows: Map<string, PageArrow>;

  beforeEach(() => {
    bricks = new Map([
      ['#1', brick(0, 0, orders)],
      ['#2', brick(600, 0, customers)],
    ]);
    arrows = new Map([['a#1', relation()]]);
  });

  it('moves an end to its column once the columns are reordered, in the same batch', () => {
    const reordered = moveColumnTo(orders, 2, 0);
    const arrow = followed(
      [{ op: 'update', id: 1, fields: { text: writeTable(reordered) } }],
      bricks,
      arrows,
    );

    expect(arrow?.start.at).toBeCloseTo(columnAt(reordered, 2, HEIGHT));
    expect(arrow?.start.y).toBeCloseTo(rowTop(0) + ROW_HEIGHT / 2);
    expect(arrow?.end.at).toBeCloseTo(columnAt(customers, 1, HEIGHT));
  });

  it('keeps an end on its column when one is added before it', () => {
    const { table } = addColumn(orders, 1, 'created_at', 'timestamp');
    const arrow = followed(
      [{ op: 'update', id: 1, fields: { text: writeTable(table) } }],
      bricks,
      arrows,
    );

    expect(columnOfAt(table, arrow?.start.at ?? 0, HEIGHT)).toBe(2);
  });

  it('turns both ends to the facing sides when a table moves past the other', () => {
    const arrow = followed([{ op: 'update', id: 1, fields: { x: 1200 } }], bricks, arrows);

    expect(arrow?.start.side).toBe(SIDE_W);
    expect(arrow?.start.x).toBe(1200);
    expect(arrow?.end.side).toBe(SIDE_E);
    expect(arrow?.end.x).toBe(880);
  });

  it('adds nothing for a relation already right, so a batch expanded twice gains nothing', () => {
    const changes: EditChange[] = [{ op: 'update', id: 1, fields: { x: 1200 } }];
    const follow = followRelations(changes, world(bricks, arrows));

    expect(follow).toHaveLength(1);
    expect(followRelations([...changes, ...follow], world(bricks, arrows))).toEqual([]);
  });

  it('reads the column an end was dragged to from where it landed, the key off the rows', () => {
    const onEmail = followed(
      [
        {
          op: 'update',
          kind: 'arrow',
          id: 'a#1',
          fields: { end: { ...relation().end, at: columnAt(customers, 2, HEIGHT) } },
        },
      ],
      bricks,
      arrows,
    );
    expect(readRelation(onEmail?.text ?? '').to).toBe(2);

    arrows.set('a#1', relation(2, 2));
    const onHeader = followed(
      [
        {
          op: 'update',
          kind: 'arrow',
          id: 'a#1',
          fields: { end: { ...relation().end, at: 0.01 } },
        },
      ],
      bricks,
      arrows,
    );
    expect(readRelation(onHeader?.text ?? '').to).toBe(1);
    expect(onHeader?.end.at).toBeCloseTo(columnAt(customers, 1, HEIGHT));
  });

  it('places the ends from the text when the batch sets it (the side panel picking a column)', () => {
    const arrow = followed(
      [
        {
          op: 'update',
          kind: 'arrow',
          id: 'a#1',
          fields: { text: writeRelation({ ...readRelation(relation().text), from: 3 }) },
        },
      ],
      bricks,
      arrows,
    );

    expect(arrow?.start.at).toBeCloseTo(columnAt(orders, 3, HEIGHT));
  });

  it("sets the end's minimum from the foreign key's not null, and the start's into the four", () => {
    const nullable = followed([{ op: 'update', id: 1, fields: { x: 10 } }], bricks, arrows);
    expect([nullable?.startHead, nullable?.endHead]).toEqual([HEAD_ONE_OR_MANY, HEAD_ZERO_OR_ONE]);

    const notNull = writeTable({
      ...orders,
      columns: orders.columns.map((column) =>
        column.id === 2 ? { ...column, notNull: true } : column,
      ),
    });
    const mandatory = followed(
      [{ op: 'update', id: 1, fields: { text: notNull } }],
      bricks,
      arrows,
    );
    expect(mandatory?.endHead).toBe(HEAD_ONE);
  });

  it("places a composite end at the middle of its rows' span", () => {
    arrows.set('a#1', {
      ...relation(),
      text: writeRelation({
        from: 2,
        to: 1,
        more: [[3, 2]],
        onDelete: null,
        onUpdate: null,
        name: null,
      }),
    });
    const arrow = followed([{ op: 'update', id: 1, fields: { x: 10 } }], bricks, arrows);
    const middle = (columnAt(orders, 2, HEIGHT) + columnAt(orders, 3, HEIGHT)) / 2;

    expect(arrow?.start.at).toBeCloseTo(middle);
  });

  it('leaves a locked relation alone', () => {
    arrows.set('a#1', { ...relation(), locked: true });

    expect(
      followRelations([{ op: 'update', id: 1, fields: { x: 1200 } }], world(bricks, arrows)),
    ).toEqual([]);
  });
});

describe('handleAt and rowUnder', () => {
  const box = { x: 100, y: 50, width: 280, height: HEIGHT };
  const middle = (index: number): number => 50 + rowTop(index) + ROW_HEIGHT / 2;

  it('finds a handle within HANDLE_ZONE of either edge of a row, inside the card', () => {
    expect(handleAt(box, orders, 100 + HANDLE_ZONE - 1, middle(1))).toEqual({
      index: 1,
      column: 2,
      side: SIDE_W,
    });
    expect(handleAt(box, orders, 380 - 2, middle(2))).toEqual({
      index: 2,
      column: 3,
      side: SIDE_E,
    });
  });

  it('finds none in the middle of a row, in the header, or outside the card', () => {
    expect(handleAt(box, orders, 240, middle(1))).toBeUndefined();
    expect(handleAt(box, orders, 102, 60)).toBeUndefined();
    expect(handleAt(box, orders, 98, middle(1))).toBeUndefined();
    expect(rowUnder(box, orders, 240, middle(1))).toEqual({ index: 1, column: 2 });
  });
});

describe('makeRelation', () => {
  it('makes a many-to-one relation, the foreign key typed as the key when it had no type', () => {
    const made = makeRelation(false, orders, 2, customers, 1);

    expect(made?.relation).toEqual({ from: 2, to: 1, onDelete: null, onUpdate: null, name: null });
    // 0..N at the foreign key's end; 0..1 at the key's, customer_id being nullable
    expect([made?.startHead, made?.endHead]).toEqual([HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE]);
    expect(made?.startTable?.columns.find((column) => column.id === 2)?.type).toBe('uuid');
  });

  it("goes to the table's primary key when dropped off its rows", () => {
    expect(makeRelation(false, orders, 2, customers, undefined)?.relation.to).toBe(1);
  });

  it('refuses the very same column, never differing types', () => {
    expect(makeRelation(true, orders, 2, orders, 2)).toBeUndefined();

    const typed = makeRelation(false, orders, 3, customers, 1);
    expect(typed?.relation.from).toBe(3);
    expect(typed?.startTable).toBeUndefined();
  });

  it('joins two columns of one table', () => {
    expect(makeRelation(true, orders, 2, orders, 1)?.relation).toMatchObject({ from: 2, to: 1 });
  });

  it('makes a composite relation from several columns, paired with the key in order', () => {
    const made = makeRelation(false, shipments, [2, 3], orderItems, undefined);

    expect(made?.relation).toEqual({
      from: 2,
      to: 1,
      more: [[3, 2]],
      onDelete: null,
      onUpdate: null,
      name: null,
    });
    // Every column of the foreign key not null: the key's end is mandatory
    expect(made?.endHead).toBe(HEAD_ONE);
  });

  it('completes a relation dropped on a composite key with the columns of the same names', () => {
    const made = makeRelation(false, shipments, 2, orderItems, undefined);
    expect(made?.relation.more).toEqual([[3, 2]]);
  });

  it('pairs several columns dropped on a row with that row and the rows after it', () => {
    const made = makeRelation(false, shipments, [2, 3], orderItems, 2);
    expect(made?.relation).toMatchObject({ from: 2, to: 2, more: [[3, 3]] });
  });
});

describe('relationsOf, a composite relation', () => {
  it('finds a composite relation by any of its columns', () => {
    const composite = {
      ...relation(),
      text: writeRelation({
        from: 2,
        to: 1,
        more: [[3, 2]],
        onDelete: null,
        onUpdate: null,
        name: null,
      }),
    };
    expect(relationsOf('#1', [3], [{ key: 'a#9', arrow: composite }])).toEqual(['a#9']);
    expect(relationsOf('#2', [2], [{ key: 'a#9', arrow: composite }])).toEqual(['a#9']);
  });
});

describe('relationsOf', () => {
  const arrows = [
    { key: 'a#1', arrow: relation(2, 1) },
    { key: 'a#2', arrow: relation(3, 2) },
    { key: 'a#3', arrow: { ...relation(2, 1), role: 0 } },
  ];

  it("finds the relations of a table's columns, at either end", () => {
    expect(relationsOf('#1', [2], arrows)).toEqual(['a#1']);
    expect(relationsOf('#2', [2], arrows)).toEqual(['a#2']);
    expect(relationsOf(['#1', 'b:1'], undefined, arrows)).toEqual(['a#1', 'a#2']);
    expect(relationsOf('#1', [1], arrows)).toEqual([]);
  });
});

describe('relationNullable', () => {
  it('says a column may be null when neither not null nor a key', () => {
    expect(relationNullable(brick(0, 0, orders), 2)).toBe(true);
    expect(relationNullable(brick(0, 0, orders), 1)).toBe(false);
    expect(relationNullable(brick(0, 0, customers), 2)).toBe(false);
    expect(relationNullable(undefined, 2)).toBe(false);
  });
});

// The definitions read back as written
it('reads a written table back', () => {
  expect(readTable(writeTable(orders))).toEqual(orders);
});

// docs/specs/database-detail-levels.md, items 1 to 4
describe('detail levels', () => {
  const atKeys: TableDef = { ...orders, detail: 'keys', linked: [] };

  it('shows a table at Keys its keys and the columns its relations join, in order', () => {
    expect(shownColumns(atKeys).map((column) => column.name)).toEqual(['id']);
    expect(shownColumns({ ...atKeys, linked: [3] }).map((column) => column.name)).toEqual([
      'id',
      'total',
    ]);
    expect(shownColumns({ ...orders, detail: 'header' })).toEqual([]);
    expect(hiddenCount({ ...orders, detail: 'header' })).toBe(3);
  });

  it('sizes a block from the rows its level shows, its width as at full', () => {
    const measure = (text: string): number => text.length * 7;
    const full = tableSize(orders, measure);
    const keys = tableSize({ ...atKeys, linked: [2] }, measure);
    const header = tableSize({ ...orders, detail: 'header' }, measure);

    expect(keys.height).toBe(tableHeight({ ...atKeys, linked: [2] }));
    expect(full.height - keys.height).toBe(ROW_HEIGHT + 2);
    expect(header.height).toBe(46);
    expect(header.width).toBe(full.width);
  });

  it('writes the level last, and only when not full, so a full table reads as before', () => {
    expect(writeTable(orders)).not.toContain('detail');
    expect(writeTable({ ...orders, linked: [2] })).not.toContain('linked');
    expect(writeTable({ ...atKeys, linked: [3, 2, 3] })).toMatch(
      /"columns":\[.*\],"detail":"keys","linked":\[2,3\]\}$/,
    );
    expect(readTable(writeTable({ ...orders, detail: 'header' }))?.detail).toBe('header');
    expect(readTable(writeTable({ ...atKeys, linked: [2] }))?.linked).toEqual([2]);
  });

  it('puts an end on the header when its row is hidden, and reads rows among those shown', () => {
    const header = { ...orders, detail: 'header' as const };
    expect(columnAt(header, 2, 46)).toBe(headerAt(46));

    const keys = { ...atKeys, linked: [3] };
    const height = tableHeight(keys);
    expect(columnAt(keys, 3, height) * height).toBe(rowTop(1) + ROW_HEIGHT / 2);
    expect(columnOfAt(keys, columnAt(keys, 3, height), height)).toBe(3);
  });

  it('keeps a table at Keys showing the columns its relations join, in the same batch', () => {
    const bricks = new Map([
      ['#1', { ...brick(0, 0, atKeys), height: tableHeight(atKeys) }],
      ['#2', brick(600, 0, customers)],
    ]);
    const arrows = new Map<string, PageArrow>();
    const made = relation();
    const follow = followRelations(
      [{ op: 'create', kind: 'arrow', ref: 'a:1', arrow: made }],
      world(bricks, arrows),
    );
    const update = follow.find((change) => !('kind' in change) && change.op === 'update');
    const fields = update && !('kind' in update) && update.op === 'update' ? update.fields : {};
    const table = readTable(fields.text ?? '');

    expect(table?.linked).toEqual([2]);
    expect(fields.height).toBe(tableHeight({ ...atKeys, linked: [2] }));
    // The relation then on customer_id's row, the table's second row shown
    const placed = follow.find((change) => 'kind' in change && change.op === 'update');
    expect(placed && 'kind' in placed && placed.fields.start?.y).toBe(rowTop(1) + ROW_HEIGHT / 2);

    // Its relation deleted: the column hidden again
    bricks.set('#1', { ...brick(0, 0, { ...atKeys, linked: [2] }), height: fields.height ?? 0 });
    arrows.set('a#1', made);
    const back = followRelations(
      [{ op: 'delete', kind: 'arrow', id: 'a#1' }],
      world(bricks, arrows),
    );
    const gone = back.find((change) => !('kind' in change) && change.op === 'update');
    expect(gone && !('kind' in gone) && gone.op === 'update' && gone.fields.height).toBe(
      tableHeight(atKeys),
    );
  });
});
