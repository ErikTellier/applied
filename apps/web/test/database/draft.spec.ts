// A page's database changed through a draft (src/database/draft.ts), and copies made to land on it
// (copies.ts), without a board: the bricks and the arrows they call for.
import type { BrickFields } from '@applied/contracts/change';
import {
  NO_PAGE,
  fullName,
  readDefinition,
  writeDefinition,
  type TableDef,
} from '@applied/contracts/database';
import { EDGE, HEADER, ROW } from '@applied/contracts/database-layout';
import { isArrowEdit, type EditChange } from '../../src/board/board-editor.js';
import type { PageArrow } from '../../src/board/arrows.js';
import { landedCopies, type Made } from '../../src/database/copies.js';
import { DatabaseDraft } from '../../src/database/draft.js';
import { sizeOf, type DatabaseModel, type TableBlock } from '../../src/database/model.js';
import {
  addColumn,
  changeColumn,
  deleteColumn,
  moveColumn,
  newEnum,
  newNamedType,
  newTable,
} from '../../src/database/table-edits.js';

const EMPTY: DatabaseModel = {
  level: 'all',
  tables: new Map(),
  types: new Map(),
  views: new Map(),
  page: NO_PAGE,
  groups: new Map(),
  relations: new Map(),
};

let made = 0;
const ref = (): string => `n${String((made += 1))}`;

const block = (key: string, def: TableDef, x: number, locked = false): TableBlock => ({
  key,
  x,
  y: 0,
  ...sizeOf(def, 'all'),
  color: 2,
  parent: undefined,
  locked,
  def,
});

// customers, and orders with customer_id (2) pointing at it
function shop(locked = false): DatabaseModel {
  const orders = addColumn(newTable('orders'), { name: 'customer_id', type: 'bigint' })?.table;

  return {
    ...EMPTY,
    tables: new Map([
      ['#1', block('#1', newTable('customers'), 0, locked)],
      ['#2', block('#2', orders ?? newTable('orders'), 400)],
    ]),
    relations: new Map([
      [
        'a#9',
        {
          key: 'a#9',
          from: '#2',
          to: '#1',
          locked: false,
          def: {
            kind: 'relation',
            pairs: [[2, 1]],
            fromEnd: 'many',
            toEnd: 'one',
            onDelete: '',
            unenforced: false,
            name: '',
            purpose: '',
            state: 'inPlace',
          },
        },
      ],
    ]),
  };
}

const arrowOf = (change: EditChange | undefined): Partial<PageArrow> =>
  change && isArrowEdit(change)
    ? change.op === 'create'
      ? change.arrow
      : change.op === 'update'
        ? change.fields
        : {}
    : {};

const tableOf = (model: DatabaseModel, key: string): TableDef =>
  model.tables.get(key)?.def ?? newTable('?');

// The middle of a table's row, from the top of its name
const rowAt = (at: number): number => HEADER + EDGE + ROW * (at + 0.5);

describe('DatabaseDraft', () => {
  it('grows the group of a table that grows, as little as it takes', () => {
    const def = newTable('orders');
    const size = sizeOf(def, 'all');
    const group = {
      key: '#5',
      x: 0,
      y: 0,
      width: size.width + 40,
      height: size.height + 40,
      color: 2,
      parent: undefined,
      locked: false,
      name: 'Sales',
      def: { kind: 'group', purpose: '', state: 'inPlace' } as const,
    };
    const model: DatabaseModel = {
      ...EMPTY,
      tables: new Map([['#1', { ...block('#1', def, 20), y: 20, parent: '#5' }]]),
      groups: new Map([['#5', group]]),
    };
    const draft = new DatabaseDraft(model, ref);
    draft.setTable('#1', addColumn(def, { name: 'placed_on', type: 'date' })?.table ?? def);
    expect(draft.changes()).toContainEqual({
      op: 'update',
      id: '#5',
      fields: { height: size.height + 40 + ROW },
    });

    // Said of itself: its name, its tint with its colour, its dashes with its state
    const said = new DatabaseDraft(model, ref);
    said.setGroup('#5', { ...group.def, state: 'planned' }, 'Shop');
    said.place('#5', { color: 3 });
    expect(said.changes()).toEqual([
      {
        op: 'update',
        id: '#5',
        fields: {
          color: 3,
          fill: 3,
          definition: '{"kind":"group","state":"planned"}',
          dashed: true,
          text: 'Shop',
        },
      },
    ]);
  });

  it('takes the places the server gives, a free object of a group with them', () => {
    const draft = new DatabaseDraft(shop(), ref);
    draft.arrange({
      blocks: [
        { id: 1, x: 900, y: 40 },
        { id: 7, x: 5, y: 6, from: [0, 0, 10, 10] },
      ],
      groups: [],
    });
    const changes = draft.changes() ?? [];
    expect(changes).toContainEqual({ op: 'update', id: '#1', fields: { x: 900, y: 40 } });
    expect(changes).toContainEqual({ op: 'update', id: '#7', fields: { x: 5, y: 6 } });
    // Its relation leaves by the other side, now that customers is on the right of orders
    expect(arrowOf(changes.find(isArrowEdit)).end).toMatchObject({ side: 3, x: 900 });
  });

  it('makes tables and a relation that makes its column', () => {
    const draft = new DatabaseDraft(EMPTY, ref);
    const customers = draft.addTable(newTable('customers'), { x: 0, y: 0 });
    const orders = draft.addTable(newTable('orders'), { x: 400, y: 0 });
    const relation = draft.relate({ table: orders }, { table: customers });
    expect(draft.table(orders)?.columns[1]).toMatchObject({ name: 'customer_id', type: 'bigint' });
    expect(draft.relate({ table: orders, column: 2 }, { table: customers })).toBe(relation);

    const changes = draft.changes() ?? [];
    expect(changes.map(({ op }) => op)).toEqual(['create', 'create', 'create']);
    // Its start on the left of orders, in the middle of its second row; its end on the key's
    const { start, end, startHead, endHead } = arrowOf(changes[2]);
    expect(start).toMatchObject({ brick: orders, side: 3, x: 400, y: rowAt(1) });
    expect(end).toMatchObject({ brick: customers, side: 1, x: 232, y: rowAt(0) });
    expect([startHead, endHead]).toEqual([9, 10]);
  });

  it('relates to nothing without a key, nor a column to itself', () => {
    const bare = { ...newTable('logs'), columns: [] };
    const draft = new DatabaseDraft(EMPTY, ref);
    const logs = draft.addTable(bare, { x: 0, y: 0 });
    const users = draft.addTable(newTable('users'), { x: 400, y: 0 });
    expect(draft.relate({ table: users }, { table: logs })).toBeUndefined();
    expect(draft.relate({ table: users, column: 1 }, { table: users })).toBeUndefined();
    // A table may point at itself, by another column; its key alone points once
    expect(draft.relate({ table: users }, { table: users })).toBeDefined();
    const alone = draft.relate({ table: users, column: 1 }, { table: users, column: 2 });
    expect(draft.relations.get(alone ?? '')?.def.fromEnd).toBe('one');
  });

  it('relates to a key of several columns by as many pairs, the shared ones first', () => {
    const tenant = { name: 'tenant', type: 'uuid', key: true };
    const keyed = (name: string): TableDef =>
      addColumn(newTable(name), tenant)?.table ?? newTable(name);
    const draft = new DatabaseDraft(EMPTY, ref);
    const roles = draft.addTable(keyed('roles'), { x: 0, y: 0 });
    const members = draft.addTable(keyed('members'), { x: 400, y: 0 });
    const link = draft.relate({ table: members }, { table: roles }) ?? '';
    // tenant (2) is shared, role_id (3) made for id (1), and the line is on it
    expect(draft.relations.get(link)?.def.pairs).toEqual([
      [2, 2],
      [3, 1],
    ]);
    expect(draft.table(members)?.columns[2]).toMatchObject({ name: 'role_id', type: 'bigint' });
    expect(draft.relate({ table: members, column: 3 }, { table: roles })).toBe(link);
    const { start, end } = arrowOf(draft.changes()?.[2]);
    expect([start?.y, end?.y]).toEqual([rowAt(2), rowAt(0)]);

    // To itself, by a column beside the shared one; one of its columns deleted, it goes whole
    const self = draft.relate({ table: roles }, { table: roles }) ?? '';
    expect(draft.relations.get(self)?.def.pairs).toEqual([
      [2, 2],
      [3, 1],
    ]);
    draft.setTable(members, deleteColumn(draft.table(members) ?? newTable('?'), 2));
    expect([...draft.relations.keys()]).toEqual([self]);
  });

  it('keeps a relation on its column through a move and a rename', () => {
    const model = shop();
    const draft = new DatabaseDraft(model, ref);
    draft.setTable(
      '#2',
      changeColumn(moveColumn(tableOf(model, '#2'), 2, 0), 2, { name: 'buyer' }),
    );
    const changes = draft.changes() ?? [];
    expect(changes).toHaveLength(2);
    expect(arrowOf(changes[1]).start?.y).toBe(rowAt(0));
    expect(arrowOf(changes[1]).definition).toBeUndefined();
  });

  it('deletes the relations of a column and of a table, before it', () => {
    const model = shop();
    const column = new DatabaseDraft(model, ref);
    column.setTable('#2', deleteColumn(tableOf(model, '#2'), 2));
    expect(column.changes()?.map(({ op, ...change }) => [op, 'id' in change && change.id])).toEqual(
      [
        ['delete', 'a#9'],
        ['update', '#2'],
      ],
    );

    const table = new DatabaseDraft(model, ref);
    table.remove('#1');
    expect(table.changes()).toEqual([
      { op: 'delete', kind: 'arrow', id: 'a#9' },
      { op: 'delete', id: '#1' },
    ]);
  });

  it('gives nothing for nothing, and refuses a locked block', () => {
    const model = shop(true);
    const draft = new DatabaseDraft(model, ref);
    draft.setTable('#1', { ...tableOf(model, '#1') });
    expect(draft.changes()).toEqual([]);
    draft.setTable('#1', { ...tableOf(model, '#1'), purpose: 'Who buys' });
    expect(draft.changes()).toBeUndefined();
  });

  it('has the columns of an enum follow its name', () => {
    const list = newEnum('state');
    const model = shop();
    const draft = new DatabaseDraft(
      { ...model, types: new Map([['#3', { ...block('#3', newTable('x'), 0), def: list }]]) },
      ref,
    );
    draft.setTable('#2', changeColumn(tableOf(model, '#2'), 2, { type: 'State' }));
    draft.setType('#3', { ...list, name: 'order_state' });
    expect(draft.table('#2')?.columns[1]?.type).toBe('order_state');
  });
});

describe('schemas, named types and ties nothing guarantees', () => {
  const inSchema = <D extends { schema: string }>(def: D, schema: string): D => ({
    ...def,
    schema,
  });

  it('has columns and types follow a named type, its schema said when it has to be', () => {
    const draft = new DatabaseDraft(EMPTY, ref);
    const mail = draft.addType({ ...newNamedType('mail'), type: 'text' }, { x: 0, y: 0 });
    const work = draft.addType({ ...newNamedType('work_mail'), type: 'mail' }, { x: 0, y: 200 });
    draft.addType(inSchema(newEnum('address'), 'geo'), { x: 0, y: 400 });
    const users = draft.addTable(
      addColumn(newTable('users'), { name: 'mail', type: 'MAIL' })?.table ?? newTable('users'),
      { x: 400, y: 0 },
    );
    const typeNow = (): string | undefined => draft.table(users)?.columns[1]?.type;

    draft.setType(mail, { ...newNamedType('address'), type: 'text' });
    expect(typeNow()).toBe('address');
    expect(draft.typeOf(work)).toMatchObject({ type: 'address' });
    // Two schemas have an address now: the bare word no longer says which
    draft.setType(mail, inSchema({ ...newNamedType('address'), type: 'text' }, 'web'));
    expect(typeNow()).toBe('web.address');
    expect(draft.typeNames('geo')).toEqual(['address']);
    expect(draft.typeNames()).toEqual(['work_mail']);
  });

  it('draws a tie nothing guarantees with dots, and never with an onDelete', () => {
    const draft = new DatabaseDraft(EMPTY, ref);
    const a = draft.addTable(newTable('a'), { x: 0, y: 0 });
    const b = draft.addTable(inSchema(newTable('b'), 'other'), { x: 400, y: 0 });
    const given = { unenforced: true, onDelete: 'cascade' } as const;
    const link = draft.relate({ table: a }, { table: b }, given) ?? '';
    expect(draft.relations.get(link)?.def.onDelete).toBe('');
    draft.setRelation(link, { onDelete: 'cascade' });
    expect(draft.relations.get(link)?.def.onDelete).toBe('');
    expect(arrowOf(draft.changes()?.[2])).toMatchObject({ dashed: true, dotted: true });
  });

  it('keeps the name of a copy whose schema has no other of it', () => {
    const model = shop();
    const brick = (schema: string): BrickFields =>
      ({
        x: 0,
        y: 0,
        definition: writeDefinition(inSchema(newTable('orders'), schema)),
      }) as BrickFields;
    const landed = landedCopies(
      [
        { op: 'create', ref: 'a', brick: brick('old') },
        { op: 'create', ref: 'b', brick: brick('') },
      ],
      model,
    );
    const names = landed.map((change) => {
      const def = 'brick' in change ? readDefinition(change.brick.definition ?? '') : null;
      return def?.kind === 'table' ? fullName(def) : '';
    });
    expect(names).toEqual(['old.orders', 'orders_2']);
  });
});

describe('landedCopies', () => {
  it('names the copies apart, their enum followed and their relation on its rows', () => {
    // What a page at the level "names" copied
    const model = shop();
    const copy = (name: string, x: number, type = 'bigint'): BrickFields => {
      const def = addColumn({ ...newTable(name) }, { name: 'state', type })?.table;
      return {
        x,
        y: 0,
        width: 236,
        height: 34,
        definition: writeDefinition(def ?? newTable(name)),
      } as BrickFields;
    };
    const list = { definition: writeDefinition(newEnum('state')) } as BrickFields;
    const relation = model.relations.get('a#9');
    const end = (brick: string) => ({ brick, side: 0, at: 0, x: 0, y: 0 });
    const given: Made[] = [
      { op: 'create', ref: 'a', brick: copy('orders', 400, 'state') },
      { op: 'create', ref: 'b', brick: copy('customers', 0) },
      { op: 'create', ref: 'c', brick: list },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'a:r',
        arrow: {
          start: end('a'),
          end: end('b'),
          definition: relation ? writeDefinition(relation.def) : '',
        } as PageArrow,
      },
    ];
    const landed = landedCopies(given, {
      ...model,
      types: new Map([['#3', { ...block('#3', newTable('x'), 0), def: newEnum('state') }]]),
    });
    const defs = landed.map((change) =>
      'brick' in change ? readDefinition(change.brick.definition ?? '') : null,
    );
    expect(defs.map((def) => (def && 'name' in def ? def.name : ''))).toEqual([
      'orders_2',
      'customers_2',
      'state_2',
      '',
    ]);
    expect(defs[0]?.kind === 'table' && defs[0].columns[1]?.type).toBe('state_2');
    expect('brick' in (landed[0] ?? {}) && landed[0]).toMatchObject({
      brick: { height: HEADER + 2 * EDGE + 2 * ROW },
    });
    expect(arrowOf(landed[3]).start).toMatchObject({ side: 3, x: 400, y: rowAt(1) });
    expect(landedCopies([], model)).toEqual([]);
  });
});
