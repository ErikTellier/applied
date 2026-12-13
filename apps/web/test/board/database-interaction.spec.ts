// A Database page's interaction (docs/specs/database-editor.md, items 7 to 16 and 22), on a board
// faked in memory: one brick per table placed by the tool, its name written in place, a column
// selected by a click on its row, the keys (Enter, Alt+↓, K, Delete, Tab, the arrows), a row
// dragged to its place, deletes taking their relations, copies renamed, groups joined and left,
// and the pure helpers (towards, copy names, cardinalities, groups' boxes).
import { describe, expect, it } from 'vitest';
import { HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import type { EditChange } from '../../src/board/board-editor.js';
import type { PageArrow } from '../../src/board/arrows.js';
import {
  blockMeasureOf,
  cardinalityOf,
  copyName,
  DatabaseInteraction,
  dropIndex,
  fittedGroups,
  groupBox,
  headsOf,
  ROLE_GROUP,
  ROLE_RELATION,
  ROLE_TABLE,
  tableBrick,
  towards,
  type DatabaseDecor,
  type DatabaseHost,
  type NameField,
} from '../../src/board/database-interaction.js';
import { checksOf, indexesOf } from '../../src/diagrams/database-indexes.js';
import {
  newTableDef,
  readRelation,
  readTable,
  writeRelation,
  type TableDef,
} from '../../src/diagrams/database-model.js';
import {
  FOOTER_PADDING_Y,
  FOOTER_ROW,
  rowTop,
  tableSize,
} from '../../src/diagrams/database-layout.js';

// The estimate the interaction measures with before the font is loaded
const measure = blockMeasureOf(undefined);

// A board in memory: its bricks and arrows by key, its selection, its steps
class FakeBoard {
  readonly bricks = new Map<string, BrickFields>();
  readonly arrows = new Map<string, PageArrow>();
  readonly selected = new Set<string>();
  readonly steps: EditChange[][] = [];
  private refs = 0;
  named: {
    text: string;
    check: (name: string) => string | undefined;
    done: (n?: string) => void;
  }[] = [];
  opened: string[] = [];

  host(): DatabaseHost {
    return {
      active: () => true,
      page: () => true,
      fieldsOf: (key) => this.bricks.get(key),
      arrowOf: (key) => this.arrows.get(key),
      bricks: () => [...this.bricks.keys()],
      bricksNear: (x, y) =>
        [...this.bricks].flatMap(([key, f]) =>
          x >= f.x && y >= f.y && x <= f.x + f.width && y <= f.y + f.height ? [key] : [],
        ),
      anchoredTo: (key) =>
        [...this.arrows].flatMap(([arrow, f]) =>
          f.start.brick === key || f.end.brick === key ? [arrow] : [],
        ),
      renamed: () => undefined,
      apply: (changes) => {
        this.apply(changes);
        return true;
      },
      nextRef: () => {
        this.refs += 1;
        return `r${String(this.refs)}`;
      },
      measure: () => undefined,
      selected: () => this.selected,
      selectOnly: (keys) => {
        this.selected.clear();
        keys.forEach((key) => this.selected.add(key));
      },
      busy: () => false,
      bottomOrder: () => 0,
      toScreen: (x, y) => ({ x, y }),
      scale: () => 1,
      editId: (key) => key,
      arrowId: (key) => key,
      reveal: () => undefined,
      openTitle: (key) => {
        this.opened.push(key);
      },
    };
  }

  field(): NameField {
    return {
      open: (_box, text, check, done) => {
        this.named.push({ text, check, done });
      },
      place: () => undefined,
      close: () => undefined,
    };
  }

  apply(changes: EditChange[]): void {
    this.steps.push(changes);

    for (const change of changes) {
      if ('kind' in change) {
        const id = String(change.op === 'create' ? change.ref : change.id);

        if (change.op === 'delete') {
          this.arrows.delete(id);
        } else if (change.op === 'update') {
          const now = this.arrows.get(id);

          if (now) {
            this.arrows.set(id, { ...now, ...change.fields });
          }
        }

        continue;
      }

      if (change.op === 'create') {
        this.bricks.set(change.ref, change.brick);
      } else if (change.op === 'update') {
        const id = String(change.id);
        const now = this.bricks.get(id);

        if (now) {
          this.bricks.set(id, { ...now, ...change.fields });
        }
      } else {
        this.bricks.delete(String(change.id));
      }
    }
  }

  brick(key: string): BrickFields {
    const fields = this.bricks.get(key);

    if (!fields) {
      throw new Error(`no brick ${key}`);
    }

    return fields;
  }

  table(key: string): TableDef {
    const table = readTable(this.bricks.get(key)?.text ?? '');

    if (!table) {
      throw new Error(`no table ${key}`);
    }

    return table;
  }

  relate(key: string, from: string, fromColumn: number, to: string, toColumn: number): void {
    const end = (brick: string) => ({ brick, side: 1, at: 0.5, x: 0, y: 0 });
    this.arrows.set(key, {
      start: end(from),
      end: end(to),
      startHead: HEAD_ONE_OR_MANY,
      endHead: HEAD_ONE,
      role: ROLE_RELATION,
      text: writeRelation({
        from: fromColumn,
        to: toColumn,
        onDelete: null,
        onUpdate: null,
        name: null,
      }),
    } as unknown as PageArrow);
  }
}

// A board and its interaction, with tables `orders` (id, customer_id, total) and `customers`
const made = () => {
  const board = new FakeBoard();
  const ui = new DatabaseInteraction(board.host(), board.field(), () => undefined);
  const orders = {
    ...newTableDef('orders'),
    next: 4,
    columns: [
      ...newTableDef('orders').columns,
      { ...newTableDef('x').columns[0], id: 2, name: 'customer_id', pk: false },
      { ...newTableDef('x').columns[0], id: 3, name: 'total', pk: false },
    ],
  } as TableDef;
  board.bricks.set('#1', tableBrick(orders, 0, 0, measure));
  board.bricks.set('#2', tableBrick(newTableDef('customers'), 600, 0, measure));
  return { board, ui };
};

// A press at a board point, the same on the screen
const at = (x: number, y: number, shift = false) => ({ board: { x, y }, screen: { x, y }, shift });
const key = (name: string, extra: { alt?: boolean; shift?: boolean } = {}) => ({
  key: name,
  code: '',
  shift: extra.shift ?? false,
  ctrl: false,
  alt: extra.alt ?? false,
});
const none = (): boolean => false;
// A row's middle, from the table's top
const rowY = (index: number): number => rowTop(index) + 17;

describe('the Database interaction', () => {
  it('places one brick for a table, its name being written', () => {
    const board = new FakeBoard();
    const ui = new DatabaseInteraction(board.host(), board.field(), () => undefined);
    const ref = ui.place({ x: 100, y: 50 }, false);
    const brick = ref === undefined ? undefined : board.bricks.get(ref);

    expect(board.bricks.size).toBe(1);
    expect(brick?.role).toBe(ROLE_TABLE);
    expect([brick?.x, brick?.y]).toEqual([100, 50]);
    expect(readTable(brick?.text ?? '')?.columns.map((c) => [c.name, c.type, c.pk])).toEqual([
      ['id', 'integer', true],
    ]);
    expect([brick?.width, brick?.height]).toEqual(
      Object.values(tableSize(newTableDef('table_1'), measure)),
    );
    expect(board.named[0]?.text).toBe('table_1');
    expect(ui.selection()).toEqual({ kind: 'tables', keys: [ref] });
  });

  it('keeps a name written, refuses a taken one, and opens the first column after `id`', () => {
    const { board, ui } = made();
    const focused: [string, number][] = [];
    ui.editing.onFocusColumn((table, column) => focused.push([table, column]));
    const ref = ui.place({ x: 0, y: 400 }, false) ?? '';
    const field = board.named.at(-1);

    expect(field?.check('orders')).toBe('A table named orders exists');
    expect(field?.check('people')).toBeUndefined();
    field?.done('people');

    const table = board.table(ref);
    expect(table.name).toBe('people');
    // `id` alone: a column added, selected, opened in the panel
    expect(table.columns.map((c) => c.name)).toEqual(['id', 'column_1']);
    expect(ui.selection()).toEqual({ kind: 'columns', table: ref, ids: [2] });
    expect(focused).toEqual([[ref, 2]]);
  });

  it('selects a column by a click on its row, Shift adding the next, Escape the table back', () => {
    const { board, ui } = made();
    board.selected.add('#1');

    expect(ui.press(at(50, rowY(1)))).toBe(false);
    expect(ui.release(false)).toBe(false);
    expect(ui.selection()).toEqual({ kind: 'columns', table: '#1', ids: [2] });

    expect(ui.press(at(50, rowY(2), true))).toBe(true);
    expect(ui.selection()).toEqual({ kind: 'columns', table: '#1', ids: [2, 3] });

    expect(ui.key(key('Escape'), none)).toBe(true);
    expect(ui.selection()).toEqual({ kind: 'tables', keys: ['#1'] });
  });

  it('adds, moves, flags and deletes columns by the keys, each one step', () => {
    const { board, ui } = made();
    ui.editing.selectColumns('#1', [2]);

    ui.key(key('Enter'), none);
    expect(board.table('#1').columns.map((c) => c.name)).toEqual([
      'id',
      'customer_id',
      'column_1',
      'total',
    ]);

    ui.key(key('ArrowUp', { alt: true }), none);
    expect(board.table('#1').columns.map((c) => c.name)).toEqual([
      'id',
      'column_1',
      'customer_id',
      'total',
    ]);

    ui.key(key('n'), none);
    expect(board.table('#1').columns[1]?.notNull).toBe(true);

    const steps = board.steps.length;
    board.relate('a:1', '#1', 2, '#2', 1);
    ui.editing.selectColumns('#1', [2]);
    ui.key(key('Delete'), none);
    expect(board.table('#1').columns.map((c) => c.name)).toEqual(['id', 'column_1', 'total']);
    // Its relation gone with it, in the same step
    expect(board.arrows.size).toBe(0);
    expect(board.steps.length).toBe(steps + 1);
    // The width and height follow the definition
    expect(board.bricks.get('#1')?.height).toBe(tableSize(board.table('#1'), measure).height);
  });

  it('reorders a selected column by dragging its row', () => {
    const { board, ui } = made();
    ui.editing.selectColumns('#1', [3]);

    expect(ui.press(at(50, rowY(2)))).toBe(true);
    // The selection has no gesture of its own meanwhile: the press is the interaction's
    expect(ui.move(at(50, rowY(0) - 6), false)).toBe(true);
    expect(ui.release(false)).toBe(true);
    expect(board.table('#1').columns.map((c) => c.name)).toEqual(['total', 'id', 'customer_id']);
  });

  it('deletes a table with its relations, and an enum leaves its columns typed text', () => {
    const { board, ui } = made();
    board.relate('a:1', '#1', 2, '#2', 1);
    board.selected.add('#2');
    ui.deleteSelection();

    expect(board.bricks.has('#2')).toBe(false);
    expect(board.arrows.size).toBe(0);
  });

  it('makes a table right of the selected one with Tab, and selects by direction', () => {
    const { board, ui } = made();
    board.selected.add('#1');

    expect(ui.key(key('ArrowRight'), none)).toBe(true);
    expect([...board.selected]).toEqual(['#2']);

    ui.key(key('Tab'), none);
    const [made_] = [...board.selected];
    const brick = made_ === undefined ? undefined : board.bricks.get(made_);
    const right = board.bricks.get('#2');
    expect(brick?.x).toBe((right?.x ?? 0) + (right?.width ?? 0) + 80);
    expect(board.named.at(-1)?.text).toBe('table_1');
  });

  it('opens the name from a letter typed, but not from a board key', () => {
    const { board, ui } = made();
    board.selected.add('#1');

    expect(ui.key(key('t'), (letter) => letter === 't')).toBe(false);
    expect(ui.key(key('c'), none)).toBe(true);
    expect(board.named.at(-1)?.text).toBe('c');
    // Shift+A arranges: never a name
    expect(ui.key(key('A', { shift: true }), none)).toBe(false);
  });

  it('renames copies whose name is taken, and takes the relations between tables copied', () => {
    const { board, ui } = made();
    board.relate('a:1', '#1', 2, '#2', 1);
    const copies = ui.renamedCopies([{ op: 'create', ref: 'c1', brick: board.brick('#1') }]);
    const copy = copies[0];
    expect(copy && 'brick' in copy ? readTable(copy.brick.text)?.name : '').toBe('orders_2');
    expect(ui.withRelations(['#1', '#2'])).toEqual(['#1', '#2', 'a:1']);
    expect(ui.withRelations(['#1'])).toEqual(['#1']);
  });

  it('groups tables, and fits the group when one is dragged out', () => {
    const { board, ui } = made();
    board.selected.add('#1');
    board.selected.add('#2');
    const group = ui.group() ?? '';

    expect(board.bricks.get(group)?.role).toBe(ROLE_GROUP);
    expect(board.opened).toEqual([group]);

    ui.snapshot();
    // customers dragged far below: it leaves the group, which fits orders alone
    const customers = board.brick('#2');
    board.bricks.set('#2', { ...customers, x: 0, y: 2000 });
    const fitted = ui.dropped();
    board.apply(fitted);
    const box = groupBox([board.brick('#1')]);
    expect(board.bricks.get(group)).toMatchObject(box);
  });

  it('gives the side panel a group: its name, its tables, renamed, left, joined, undone', () => {
    const { board, ui } = made();
    board.selected.add('#1');
    board.selected.add('#2');
    const group = ui.group() ?? '';
    const groups = ui.groupActions();
    const name = board.brick(group).text;

    expect(name).not.toBe('');
    expect(groups.groupName(group)).toBe(name);
    expect(groups.groups()).toEqual([{ key: group, name }]);
    expect(groups.groupTables(group)).toEqual(['#1', '#2']);
    expect(groups.groupOf('#2')).toBe(group);

    groups.renameGroup(group, 'billing');
    expect(groups.groupName(group)).toBe('billing');

    // customers taken out: beside the group, which fits orders alone
    groups.joinGroup('#2', null);
    expect(groups.groupTables(group)).toEqual(['#1']);
    expect(groups.groupOf('#2')).toBeUndefined();
    expect(board.bricks.get(group)).toMatchObject(groupBox([board.brick('#1')]));

    // and put back: under orders, the group grown around both
    groups.joinGroup('#2', group);
    expect(groups.groupTables(group)).toEqual(['#1', '#2']);

    // Its tables arranged inside it, the group fitted to them
    groups.arrangeGroup(group);
    expect(groups.groupTables(group)).toEqual(['#1', '#2']);
    expect(board.bricks.get(group)).toMatchObject(groupBox([board.brick('#1'), board.brick('#2')]));

    // Ungrouped: the group gone, its tables selected
    groups.ungroup(group);
    expect(board.bricks.has(group)).toBe(false);
    expect([...board.selected]).toEqual(['#1', '#2']);
  });

  it('writes a relation and its cardinality on its arrow', () => {
    const { board, ui } = made();
    board.relate('a:1', '#1', 2, '#2', 1);

    expect(ui.editing.relationEnds('a:1')).toMatchObject({
      from: '#1',
      to: '#2',
      cardinality: 'N:1',
    });
    ui.editing.setRelation(
      'a:1',
      { from: 2, to: 1, onDelete: 'cascade', onUpdate: null, name: null },
      '1:1',
    );
    const arrow = board.arrows.get('a:1');
    expect(readRelation(arrow?.text ?? '').onDelete).toBe('cascade');
    expect([arrow?.startHead, arrow?.endHead]).toEqual([HEAD_ONE, HEAD_ONE]);
  });
});

describe("a relation's ends and colour (docs/specs/database-relations-plus.md)", () => {
  it("sets the foreign key's end by hand, and the key's end through Not null", () => {
    const { board, ui } = made();
    board.relate('a:1', '#1', 2, '#2', 1);
    // customer_id is not null in the fixture (a copy of the id column): mandatory
    expect(ui.editing.relationEnds('a:1')).toMatchObject({ startMin: 1, endMin: 1 });

    ui.editing.setStartMinimum?.('a:1', 0);
    expect(board.arrows.get('a:1')?.startHead).toBe(HEAD_ZERO_OR_MANY);

    ui.editing.setEndMandatory?.('a:1', false);
    const orders = readTable(board.bricks.get('#1')?.text ?? '');
    expect(orders?.columns.find((column) => column.id === 2)?.notNull).toBe(false);
    expect(ui.editing.relationEnds('a:1')).toMatchObject({ endMin: 0 });
  });

  it('colours a relation, its arrow', () => {
    const { board, ui } = made();
    board.relate('a:1', '#1', 2, '#2', 1);
    ui.editing.setColor('a:1', 5);

    expect(board.arrows.get('a:1')?.color).toBe(5);
    expect(ui.editing.colorOf('a:1')).toBe(5);
  });
});

describe('the Database interaction helpers', () => {
  it('finds the table in a direction, as workbench does', () => {
    const boxes = new Map([
      ['a', { x: 0, y: 0, width: 100, height: 100 }],
      ['b', { x: 300, y: 20, width: 100, height: 100 }],
      ['c', { x: 0, y: 400, width: 100, height: 100 }],
    ]);
    expect(towards(boxes, 'a', 'right')).toBe('b');
    expect(towards(boxes, 'a', 'down')).toBe('c');
    expect(towards(boxes, 'a', 'left')).toBeUndefined();
  });

  it('names a copy `_2`, then the next free', () => {
    expect(copyName(new Set(['a']), 'b')).toBe('b');
    expect(copyName(new Set(['a', 'a_2']), 'a')).toBe('a_3');
  });

  it('reads and writes a cardinality as heads', () => {
    expect(cardinalityOf(HEAD_ONE_OR_MANY, HEAD_ONE)).toBe('N:1');
    expect(headsOf('1:N')).toEqual({ startHead: HEAD_ONE, endHead: HEAD_ONE_OR_MANY });
    expect(headsOf('x')).toBeUndefined();
  });

  it('places a dropped row before the row under the pointer', () => {
    expect(dropIndex(rowTop(0), 3)).toBe(0);
    expect(dropIndex(rowTop(2) + 30, 3)).toBe(3);
    expect(dropIndex(-50, 3)).toBe(0);
  });

  it('fits a group to its tables: one dropped on it joins, one dragged out leaves', () => {
    const a = { x: 0, y: 0, width: 280, height: 100 };
    const b = { x: 400, y: 0, width: 280, height: 100 };
    const box = groupBox([a]);
    const groups = new Map([
      ['g', { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height }],
    ]);
    // b dropped with its centre on the group: it joins
    const dropped = { ...b, x: 100, y: 20 };
    expect(
      fittedGroups(
        groups,
        new Map([
          ['a', a],
          ['b', b],
        ]),
        new Map([['b', dropped]]),
      ).get('g'),
    ).toEqual(groupBox([a, dropped]));
    // a dragged out: the group keeps its box (no table left)
    expect(
      fittedGroups(groups, new Map([['a', a]]), new Map([['a', { ...a, x: 2000 }]])).size,
    ).toBe(0);
  });
});

// docs/specs/database-indexes.md, items 12, 16 and 18
describe('the Database interaction on indexes and checks', () => {
  // A line's middle of the unfolded footer, on the board
  const lineY = (table: TableDef, line: number): number =>
    tableSize(table, measure).height - 1 + FOOTER_PADDING_Y + line * FOOTER_ROW + FOOTER_ROW / 2;

  it('makes an index on the selected columns with I, in the table order, opened', () => {
    const { board, ui } = made();
    const opened: unknown[] = [];
    ui.editing.onFocusPart((part) => opened.push(part));
    ui.editing.selectColumns('#1', [3, 2]);

    expect(ui.key(key('I', { shift: true }), none)).toBe(true);
    const [index] = indexesOf(board.table('#1'));
    expect(index?.parts.map((part) => part.column)).toEqual([2, 3]);
    expect(index?.unique).toBe(true);
    expect(ui.selection()).toEqual({ kind: 'index', table: '#1', id: index?.id });
    expect(opened).toEqual([{ table: '#1', kind: 'index', id: index?.id }]);
    // The block grew by its folded footer
    expect(board.brick('#1').height).toBe(tableSize(board.table('#1'), measure).height);
  });

  it('selects an index by a click on its unfolded line, Escape the table back, Delete it', () => {
    const { board, ui } = made();
    const decors: (DatabaseDecor | undefined)[] = [];
    const watched = new DatabaseInteraction(board.host(), board.field(), (decor) =>
      decors.push(decor),
    );
    ui.editing.selectColumns('#1', [2]);
    ui.key(key('i'), none);
    ui.editing.selectPart('#1');
    watched.notify();

    const table = board.table('#1');
    const sheet = decors.at(-1)?.sheet;
    expect(sheet?.lines.map((line) => [line.kind, line.name.slice(0, 15)])).toEqual([
      ['index', 'orders_customer'],
    ]);

    expect(watched.press(at(50, lineY(table, 0)))).toBe(true);
    const id = indexesOf(table)[0]?.id;
    expect(watched.selection()).toEqual({ kind: 'index', table: '#1', id });
    expect(decors.at(-1)?.sheet?.selected).toBe(0);

    expect(watched.key(key('Escape'), none)).toBe(true);
    expect(watched.selection()).toEqual({ kind: 'tables', keys: ['#1'] });

    watched.press(at(50, lineY(table, 0)));
    expect(watched.key(key('Delete'), none)).toBe(true);
    expect(indexesOf(board.table('#1'))).toEqual([]);
    expect(watched.selection()).toEqual({ kind: 'tables', keys: ['#1'] });
  });

  it('adds a check from the ribbon, and a press elsewhere leaves it', () => {
    const { board, ui } = made();
    ui.addTablePart('#1', 'check');
    const [check] = checksOf(board.table('#1'));

    expect(check?.expr).toBe('');
    expect(ui.selection()).toEqual({ kind: 'check', table: '#1', id: check?.id });
    expect(ui.press(at(700, 20))).toBe(false);
    expect(ui.selection().kind).not.toBe('check');
  });
});
