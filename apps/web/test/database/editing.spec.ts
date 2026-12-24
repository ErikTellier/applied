// What the hand on a database page comes to (src/database/editing/), without a board: where a text is and
// which comes next, the types offered as they are typed, where a column dragged lands, which columns a
// relation dragged joins, where a table made by the keyboard goes; then the desk itself over a real
// editor and its history, the selection and the shell answered for.
import { SHAPE_FRAME, SHAPE_TABLE } from '@applied/contracts/brick';
import {
  NO_PAGE,
  writeDefinition,
  type ColumnDef,
  type TableDef,
} from '@applied/contracts/database';
import type { BrickFields } from '@applied/contracts/change';
import { EDGE, ROW, tableLayout, typeLabel } from '@applied/contracts/database-layout';
import { newBrick } from '../../src/board/creation.js';
import {
  faceAt,
  faceOf,
  fieldAfter,
  fieldAt,
  type Field,
} from '../../src/database/editing/fields.js';
import { freePlace, joiningOf, landingOf } from '../../src/database/editing/gestures.js';
import { splitType, typesOffered } from '../../src/database/editing/types-offered.js';
import { sizeOf, type DatabaseModel, type TableBlock } from '../../src/database/model.js';
import {
  addColumn,
  changeColumn,
  changeValue,
  moveValue,
  newEnum,
  newNamedType,
  newTable,
} from '../../src/database/table-edits.js';
import { opened } from './open-desk.js';

const filled = (name: string, columns: [string, string, Partial<ColumnDef>?][]): TableDef =>
  columns.reduce<TableDef>(
    (table, [column, type, more]) =>
      addColumn(table, { name: column, type, ...more })?.table ?? table,
    { ...newTable(name), columns: [], next: 1 },
  );

const block = (key: string, def: TableDef, x = 0): TableBlock => ({
  key,
  x,
  y: 0,
  ...sizeOf(def, 'all'),
  color: 2,
  parent: undefined,
  locked: false,
  def,
});

const modelOf = (...tables: TableBlock[]): DatabaseModel => ({
  level: 'all',
  tables: new Map(tables.map((one) => [one.key, one])),
  types: new Map(),
  views: new Map(),
  page: NO_PAGE,
  groups: new Map(),
  relations: new Map(),
});

describe('a group made by its tool', () => {
  it('is written as every group that says nothing yet', () => {
    // board-engine.ts writes it by hand, to leave the definitions out of the first script
    expect(writeDefinition({ kind: 'group', purpose: '', state: 'inPlace' })).toBe(
      '{"kind":"group"}',
    );
  });
});

describe('the texts', () => {
  const orders = filled('orders', [
    ['id', 'bigint', { key: true }],
    ['code', 'varchar', { size: '8' }],
  ]);
  const layout = tableLayout(orders, 'all', new Set());

  it('are written in the very box they are read in', () => {
    const name = faceOf({ of: 'column', key: 'a', column: 1 }, orders, 'all', undefined);
    expect(name).toMatchObject({ box: layout.rows[0]?.name, size: 12, weight: 600, text: 'id' });
    const type = faceOf({ of: 'type', key: 'a', column: 2 }, orders, 'all', undefined);
    expect(type).toMatchObject({ size: 11, right: true, text: 'varchar(8)' });
    // The column to come is a row under the last
    const next = faceOf({ of: 'column', key: 'a', column: null }, orders, 'all', undefined);
    expect(next?.box).toMatchObject({ y: layout.height - EDGE, height: ROW });
    expect(faceOf({ of: 'column', key: 'a', column: 9 }, orders, 'all', undefined)).toBeUndefined();
  });

  it('are found under the pointer', () => {
    const at = (x: number, y: number): Field | undefined =>
      fieldAt('a', orders, 'all', undefined, x, y);
    const row = layout.rows[1]?.box.y ?? 0;
    expect(at(60, 10)).toEqual({ of: 'name', key: 'a' });
    expect(at(40, row + 9)).toEqual({ of: 'column', key: 'a', column: 2 });
    expect(at(layout.width - 14, row + 9)).toEqual({ of: 'type', key: 'a', column: 2 });
  });

  it('follow each other as they are read', () => {
    const after = (field: Field, way: Parameters<typeof fieldAfter>[1], made = false) =>
      fieldAfter(field, way, orders, layout, made);
    const column = (id: number | null): Field => ({ of: 'column', key: 'a', column: id });
    const type = (id: number | null): Field => ({ of: 'type', key: 'a', column: id });
    expect(after({ of: 'name', key: 'a' }, 'tab')).toEqual(column(1));
    expect(after(column(1), 'tab')).toEqual(type(1));
    expect(after(type(1), 'tab')).toEqual(column(2));
    expect(after(type(1), 'enter')).toEqual(column(2));
    expect(after(column(2), 'enter')).toEqual(column(null));
    expect(after(column(2), 'back')).toEqual(type(1));
    expect(after(column(1), 'down')).toEqual(column(2));
    // The arrows never make a row, and Enter leaves a name but for a table just made
    expect(after(column(2), 'down')).toBeUndefined();
    expect(after({ of: 'name', key: 'a' }, 'enter')).toBeUndefined();
    expect(after({ of: 'name', key: 'a' }, 'enter', true)).toEqual(column(null));
  });

  it("go through an enum's values, then a new one", () => {
    const list = changeValue(newEnum('state'), 0, { name: 'open' });
    expect(fieldAfter({ of: 'name', key: 'e' }, 'enter', list, undefined, true)).toEqual({
      of: 'value',
      key: 'e',
      at: 1,
    });
    expect(fieldAfter({ of: 'value', key: 'e', at: 0 }, 'enter', list, undefined, false)).toEqual({
      of: 'value',
      key: 'e',
      at: 1,
    });
  });
});

describe('the types offered', () => {
  const named = [newEnum('text_kind'), { ...newNamedType('email'), schema: 'shop' }];
  const best = (typed: string): string | undefined => {
    const { choices, taken } = typesOffered(typed, named);
    return choices[taken]?.word;
  };

  it("are the usual ones, then the page's, none taken before a letter is typed", () => {
    const { choices, taken } = typesOffered('', named);
    expect(choices[0]?.word).toBe('bigint');
    expect(choices.slice(-2)).toMatchObject([
      { word: 'text_kind', from: 'page', own: 'enum' },
      { word: 'email', from: 'page', own: 'type' },
    ]);
    // The others come as they are typed, or in the menu of the panel
    const listed = (all: typeof choices) => all.filter(({ from }) => from === 'list').length;
    expect(listed(typesOffered('', named, true).choices)).toBeGreaterThan(listed(choices));
    expect(taken).toBe(-1);
  });

  it('take what the letters begin, else the word as typed', () => {
    expect(best('bigi')).toBe('bigint');
    expect(best('ema')).toBe('email');
    // The same word wins over one of the page that only begins with it
    expect(best('text')).toBe('text');
    expect(best('varchar(80)')).toBe('varchar');
    expect(best('geography')).toBe('geography');
    expect(typesOffered('geography', named).choices[0]?.from).toBe('typed');
  });

  it('keep a length apart', () => {
    expect(splitType('varchar(80)')).toEqual({ type: 'varchar', size: '80' });
    expect(splitType('numeric (12, 2')).toEqual({ type: 'numeric', size: '12, 2' });
    expect(splitType('timestamp(3) with time zone').type).toBe('timestamp(3) with time zone');
    expect(typeLabel(splitType('varchar(80)'))).toBe('varchar(80)');
  });
});

describe('the values of an enum', () => {
  it('keep what they mean through a new name and a new place', () => {
    let list = changeValue(newEnum('state'), 0, { name: 'open', purpose: 'Not dealt with' });
    list = changeValue(list, 1, { name: 'closed' });
    list = moveValue(changeValue(list, 0, { name: 'new' }), 0, 1);
    expect(list.values).toEqual([
      { name: 'closed', purpose: '' },
      { name: 'new', purpose: 'Not dealt with' },
    ]);
    // Neither an empty name nor one said already
    expect(changeValue(list, 0, { name: ' ' })).toBe(list);
    expect(changeValue(list, 0, { name: 'new' })).toBe(list);
    expect(changeValue(list, 0, null).values).toHaveLength(1);
  });
});

describe('the drags', () => {
  it('land a column between two others', () => {
    const table = filled('t', [
      ['a', 'text'],
      ['b', 'text'],
      ['c', 'text'],
    ]);
    const layout = tableLayout(table, 'all', new Set());
    const top = layout.rows[0]?.box.y ?? 0;
    expect(landingOf(table, layout, 3, top + 2)).toEqual({ to: 0, line: top });
    expect(landingOf(table, layout, 1, top + 3 * ROW)).toEqual({ to: 2, line: top + 3 * ROW });
    expect(landingOf(table, layout, 1, top + ROW + 20)).toEqual({ to: 1, line: top + 2 * ROW });
  });

  const seats = filled('seats', [
    ['hall', 'text', { key: true }],
    ['number', 'integer', { key: true }],
  ]);
  const customers = filled('customers', [
    ['id', 'bigint', { key: true }],
    ['email', 'text'],
  ]);
  const orders = filled('orders', [
    ['id', 'bigint', { key: true }],
    ['customer', 'bigint'],
  ]);
  const model = modelOf(block('s', seats), block('c', customers), block('o', orders));

  it('join a key whole, with a column made for each of its own', () => {
    const joining = joiningOf(model, { table: 'o' }, { table: 's' });
    expect(joining).toMatchObject({ from: { table: 'o' }, to: { table: 's' } });
    expect(joining?.adds.map(({ type }) => type)).toEqual(['text', 'integer']);
  });

  it('put the foreign key where it has to be, whichever end they began at', () => {
    expect(joiningOf(model, { table: 'o', column: 2 }, { table: 'c', column: 1 })).toMatchObject({
      from: { table: 'o', column: 2 },
      to: { table: 'c', column: 1 },
      adds: [],
    });
    expect(joiningOf(model, { table: 'c', column: 1 }, { table: 'o', column: 2 })).toMatchObject({
      from: { table: 'o', column: 2 },
      to: { table: 'c', column: 1 },
    });
    // The key of a table dropped on another: the column is made there
    const back = joiningOf(model, { table: 'c', column: 1 }, { table: 'o' });
    expect(back?.from).toEqual({ table: 'o' });
    expect(back?.adds.map(({ name }) => name)).toEqual(['customer_id']);
    // Onto a row whose type could not be joined, the table is what was aimed at
    expect(joiningOf(model, { table: 'o', column: 2 }, { table: 'c', column: 2 })?.to).toEqual({
      table: 'c',
    });
    expect(joiningOf(model, { table: 'o' }, { table: 'o' })).toBeUndefined();
  });

  it('leave a table made by the keyboard where nothing is', () => {
    const size = { width: 236, height: 88 };
    const one = modelOf(block('c', customers));
    const at = freePlace(one, { x: 118, y: 44 }, size);
    expect(at).toEqual({ x: 296, y: 0 });
    expect(freePlace(modelOf(), { x: 118, y: 44 }, size)).toEqual({ x: 0, y: 0 });
  });
});

describe('DatabaseDesk', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes a table and its columns by the keyboard, a step for each', async () => {
    const { shell, key, write, history, table, desk, undo } = await opened();
    shell.set({ tool: 'table' });
    expect(key('Enter')).toBe(true);
    expect(desk.get().field?.of).toBe('name');
    write('customers', 'enter');
    expect(history.undoCount).toBe(1);
    write('email', 'tab');
    // Nothing is written before the row is whole
    expect(history.undoCount).toBe(1);
    write('varchar(80)', 'enter');
    expect(history.undoCount).toBe(2);
    expect(table('customers')?.def.columns.at(-1)).toMatchObject({
      name: 'email',
      type: 'varchar',
      size: '80',
    });
    write('', 'enter');
    expect(desk.get().field).toBeUndefined();
    undo();
    undo();
    expect(table('customers')).toBeUndefined();
  });

  it('gives a table and a type made in a group its colour, and each new group a tint of its own', async () => {
    const { shell, history, key, write, desk, tables, table } = await opened();
    expect(desk.tint).toEqual({ fill: 7, color: 7 });
    history.apply([
      {
        op: 'create',
        ref: 'g1',
        brick: {
          ...newBrick({ x: 0, y: 0 }, { x: 1000, y: 800 }, true, SHAPE_FRAME),
          text: 'Sales',
          definition: '{"kind":"group"}',
          fill: 7,
          color: 7,
        },
      },
    ]);
    // The next one is not of the tint taken
    expect(desk.tint).toEqual({ fill: 2, color: 2 });
    shell.set({ tool: 'table' });
    key('Enter');
    write('customers', 'enter');
    write('', 'enter');
    expect(table('customers')?.color).toBe(7);
    shell.set({ tool: 'enum' });
    key('Enter');
    write('states', 'enter');
    expect([...tables.model.types.values()].map(({ color }) => color)).toEqual([7]);
  });

  it('gives the keys to the column selected, then to its table', async () => {
    const { shell, key, write, desk, table } = await opened();
    shell.set({ tool: 'table' });
    key('Enter');
    write('t', 'enter');
    write('a', 'enter');
    write('', 'enter');
    expect(desk.get().column).toBe(2);
    expect(key('u')).toBe(true);
    expect(table('t')?.def.columns[1]?.unique).toBe(true);
    key('ArrowUp', { alt: true });
    expect(table('t')?.def.columns.map(({ name }) => name)).toEqual(['a', 'id']);
    key('ArrowDown');
    expect(desk.get().column).toBe(1);
    key('Escape');
    expect(desk.get().column).toBeUndefined();
    // The table alone is selected: its Delete is the board's
    expect(key('Delete')).toBe(false);
    expect(key('Enter')).toBe(true);
    expect(desk.get().field?.of).toBe('name');
    desk.giveUp();
    expect(table('t')).toBeDefined();
  });

  it("draws a relation with the tool's settings, kept for the next", async () => {
    const { desk, shell, drag, tables } = await opened();
    desk.edit((draft) => {
      draft.addTable(newTable('customers'), { x: 0, y: 0 });
      draft.addTable(newTable('orders'), { x: 400, y: 0 });
      return true;
    });
    expect(desk.get().relating).toBeUndefined();
    shell.set({ tool: 'relation' });
    expect(desk.get().relating).toMatchObject({ fromEnd: 'many', toEnd: 'one', unenforced: false });
    desk.setRelating({ fromEnd: 'one', toEnd: 'one' });
    desk.setRelating({ unenforced: true });
    drag([450, 10], [50, 10]);
    expect([...tables.model.relations.values()][0]?.def).toMatchObject({
      fromEnd: 'one',
      toEnd: 'one',
      unenforced: true,
    });
    expect(desk.get().relating).toBeUndefined();
    shell.set({ tool: 'relation' });
    expect(desk.get().relating).toMatchObject({ fromEnd: 'one', unenforced: true });
  });

  it('keeps all that a relation says, its name first, when it goes to another table', async () => {
    const { desk, tables, table } = await opened();
    desk.edit((draft) => {
      const [people = '', , orders = ''] = ['people', 'firms', 'orders'].map((name, i) =>
        draft.addTable(newTable(name), { x: i * 400, y: 0 }),
      );
      const said = { name: 'orders_buyer', onDelete: 'cascade', purpose: 'Who pays' } as const;
      return draft.relate({ table: orders }, { table: people }, said) !== undefined;
    });
    const [link] = tables.model.relations.values();
    const firms = table('firms')?.key ?? '';
    desk.setTarget(link?.key ?? '', firms);
    expect([...tables.model.relations.values()]).toMatchObject([
      {
        to: firms,
        def: { name: 'orders_buyer', onDelete: 'cascade', purpose: 'Who pays' },
      },
    ]);
  });

  it('rings the card of a table, its name left out, and all of it from afar', async () => {
    const { tables } = await opened();
    const fields = { shape: SHAPE_TABLE, height: 84 } as BrickFields;
    const rect = (scale: number) => ({ x: 100, y: 50, width: 232 * scale, height: 84 * scale });
    const near = tables.view.ringOf(fields, rect(1));
    expect(near?.box.x0).toBeCloseTo(100, -1);
    // The name is 22 high over the card
    expect(near?.box.y0).toBeGreaterThan(50 + 22 - 3);
    expect(tables.view.ringOf(fields, rect(0.2))?.box.y0).toBeLessThanOrEqual(50);
    expect(tables.view.ringOf({ ...fields, shape: SHAPE_FRAME }, rect(1))).toBeUndefined();
  });

  it('draws a relation from one table to another, with its tool', async () => {
    const { desk, shell, drag, tables, notices } = await opened();
    desk.edit((draft) => {
      draft.addTable(newTable('customers'), { x: 0, y: 0 });
      draft.addTable(newTable('orders'), { x: 400, y: 0 });
      draft.addTable(changeColumn(newTable('notes'), 1, { key: false }), { x: 800, y: 0 });
      return true;
    });
    shell.set({ tool: 'relation' });
    drag([450, 10], [50, 10]);
    const [relation] = tables.model.relations.values();
    expect(relation?.def.pairs).toEqual([[2, 1]]);
    expect(desk.get().target).toEqual({ kind: 'relation', key: relation?.key });
    expect(shell.get().tool).toBe('select');
    shell.set({ tool: 'relation' });
    drag([450, 10], [850, 10]);
    expect(notices).toEqual(['notes has no primary key for a relation to go to.']);
  });
});

describe('the drawing told by the desk', () => {
  it('is quiet while a text is written, and lights the ties of the column selected', async () => {
    const { desk, tables, shell, key, write } = await opened();
    const quiet = vi.spyOn(tables.view, 'quiet');
    const selectColumn = vi.spyOn(tables.view, 'selectColumn');
    shell.set({ tool: 'table' });
    key('Enter');
    expect(quiet.mock.lastCall).toEqual([true]);
    write('orders', 'enter');
    const table = desk.get().target?.key ?? '';
    desk.open({ of: 'column', key: table, column: 1 });
    expect(selectColumn.mock.lastCall).toEqual([table, 1]);
    desk.giveUp();
    expect(quiet.mock.lastCall).toEqual([false]);
    // Its column is still the one selected, until Escape
    expect(selectColumn.mock.lastCall).toEqual([table, 1]);
    key('Escape');
    expect(selectColumn.mock.lastCall?.[1]).toBeNull();
  });
});

describe('faceAt', () => {
  const def = changeColumn(newTable('orders'), 1, {
    name: 'state',
    type: 'order_state',
    key: false,
  });
  const at = (field: Field, scale: number) => {
    const face = faceOf(field, def, 'all', undefined);
    return face && faceAt(face, field, def, 'all', undefined, scale);
  };

  it('is the text as laid out from the zoom where it reads by itself', () => {
    const field: Field = { of: 'column', key: 'a', column: 1 };
    expect(at(field, 1)).toEqual(faceOf(field, def, 'all', undefined));
  });

  it('grows with the letters painted on a reduced board, a type from its right side', () => {
    const field: Field = { of: 'type', key: 'a', column: 1 };
    const [near, far] = [at(field, 1), at(field, 0.5)];
    const right = (face = near) => (face ? face.box.x + face.box.width : 0);
    expect(far?.size).toBeGreaterThan((near?.size ?? 0) * 1.2);
    expect(right(far)).toBeCloseTo(right(near));
  });
});
