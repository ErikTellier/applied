// What a database does and who may touch it, on the page (docs/specs/database-behaviour.md, step BE1), without a
// board: its edits (src/database/behaviour-edits.ts), what they carry with them in a draft, copies of a view, and
// what the page answers of it (access.ts), some of it on a database of the size of a real one.
import {
  NO_PAGE,
  readPageDef,
  writeDefinition,
  writePageDef,
  type PageDef,
  type RightDef,
  type TableDef,
  type ViewDef,
} from '@applied/contracts/database';
import type { BrickFields } from '@applied/contracts/change';
import {
  accessOf,
  readersOf,
  functionOf,
  readsOf,
  signsOf,
  touchedBy,
  triggersUsing,
} from '../../src/database/access.js';
import {
  addFunction,
  addPolicy,
  addRole,
  addTrigger,
  addViewColumn,
  changeFunction,
  changePolicy,
  changeRole,
  changeTrigger,
  changeViewColumn,
  deleteFunction,
  deletePolicy,
  deleteRight,
  deleteRole,
  deleteTrigger,
  deleteViewColumn,
  editFunctionRights,
  editRights,
  editSchemaRights,
  explainRight,
  grant,
  grantFunction,
  grantSchema,
  newView,
  policyActions,
  recalledRights,
  setExtensions,
  setFilter,
  setReads,
  toggled,
  wordFor,
} from '../../src/database/behaviour-edits.js';
import { landedCopies, type Made } from '../../src/database/copies.js';
import { definitionOf } from '../../src/database/database-store.js';
import { DatabaseDraft } from '../../src/database/draft.js';
import { focusOf, typesOf } from '../../src/database/focus.js';
import type { DatabaseModel } from '../../src/database/model.js';
import {
  addColumn,
  changeColumn,
  deleteColumn,
  keyOf,
  moveKey,
  newTable,
  setIndex,
} from '../../src/database/table-edits.js';

const place = {
  x: 0,
  y: 0,
  width: 236,
  height: 120,
  color: 2,
  parent: undefined,
  locked: false,
};

const modelOf = (
  tables: Record<string, TableDef>,
  views: Record<string, ViewDef>,
  page: PageDef = NO_PAGE,
): DatabaseModel => ({
  level: 'all',
  tables: new Map(Object.entries(tables).map(([key, def]) => [key, { ...place, key, def }])),
  types: new Map(),
  views: new Map(Object.entries(views).map(([key, def]) => [key, { ...place, key, def }])),
  groups: new Map(),
  relations: new Map(),
  page,
});

// Its columns are id (1), branch (2) and mail (3), the first two its key
function member(): TableDef {
  const table = ['branch', 'mail'].reduce(
    (now, name) => addColumn(now, { name, type: 'uuid', key: name === 'branch' })?.table ?? now,
    newTable('member'),
  );

  return table;
}

// What is written is read back the same: nothing an edit gives is refused by the server
const kept = <D extends TableDef | ViewDef>(def: D): D => {
  expect(definitionOf(writeDefinition(def))).toEqual(def);
  return def;
};
const keptPage = (page: PageDef): PageDef => {
  expect(readPageDef(writePageDef(page))).toEqual(page);
  return page;
};

describe('the order of a key', () => {
  it('is said only when it is not that of the columns', () => {
    const table = member();
    expect(keyOf(table)).toEqual([1, 2]);
    const moved = kept(moveKey(table, 2, 0));
    expect(moved.keyOrder).toEqual([2, 1]);
    expect(moveKey(moved, 1, 0).keyOrder).toEqual([]);
    expect(moveKey(table, 3, 0)).toBe(table);
  });

  it('follows the columns that join the key and leave it', () => {
    const moved = moveKey(member(), 2, 0);
    expect(kept(changeColumn(moved, 3, { key: true })).keyOrder).toEqual([2, 1, 3]);
    expect(kept(changeColumn(moved, 1, { key: false })).keyOrder).toEqual([]);
    expect(kept(deleteColumn(moved, 2)).keyOrder).toEqual([]);
  });
});

describe('a unique index', () => {
  it('is a constraint only while it can be one', () => {
    const index = {
      name: 'one_mail',
      unique: true,
      constraint: true,
      columns: [3],
      descending: [],
      condition: '',
      purpose: '',
    };
    const at = (more: object) => kept(setIndex(member(), 0, { ...index, ...more })).indexes[0];
    expect(at({})?.constraint).toBe(true);
    expect(at({ unique: false })?.constraint).toBe(false);
    expect(at({ condition: 'closed is null' })?.constraint).toBe(false);
    expect(at({ descending: [3] })?.constraint).toBe(false);
  });
});

describe('the triggers of a table', () => {
  it('are made, changed and deleted, their numbers never given again', () => {
    const one = addTrigger(member(), { name: 'touch', events: ['update', 'insert'], columns: [3] });
    const two = one && addTrigger(one.table, { name: 'touch' });
    expect(two?.table.triggers.map(({ name }) => name)).toEqual(['touch', 'touch_2']);
    const table = kept(two?.table ?? member());
    expect(table.triggers[0]?.events).toEqual(['insert', 'update']);

    // A name taken, no event: refused; set off by no update, it has no columns
    expect(changeTrigger(table, two?.id ?? 0, { name: 'Touch' })).toBe(table);
    expect(changeTrigger(table, one?.id ?? 0, { events: [] })).toBe(table);
    const less = kept(changeTrigger(table, one?.id ?? 0, { events: ['delete'] }));
    expect(less.triggers[0]?.columns).toEqual([]);
    expect(addTrigger(deleteTrigger(table, two?.id ?? 0))?.id).toBe(table.next);
  });

  it('go with the one column that sets them off, and keep the others', () => {
    const made = [[3], [2, 3]].reduce(
      (table, columns) => addTrigger(table, { events: ['update'], columns })?.table ?? table,
      member(),
    );
    const left = kept(deleteColumn(made, 3)).triggers;
    expect(left.map(({ columns }) => columns)).toEqual([[2]]);
  });
});

describe('who may touch a table', () => {
  it('has its rules, for some roles and some actions', () => {
    const table = addPolicy(setFilter(member(), true, true), {
      name: 'own',
      roles: ['desk', ' ', 'Desk'],
      actions: ['update', 'select'],
      using: 'true',
    });
    const policy = kept(table?.table ?? member()).policies[0];
    expect(policy?.roles).toEqual(['desk']);
    expect(policy?.actions).toEqual(['select', 'update']);
    const all = changePolicy(table?.table ?? member(), table?.id ?? 0, {
      actions: ['delete', 'update', 'insert', 'select'],
    });
    expect(kept(all).policies[0]?.actions).toEqual([]);
    expect(setFilter(all, false)).toMatchObject({ filtered: false, forced: false });
    expect(kept(deletePolicy(all, table?.id ?? 0)).policies).toEqual([]);
    expect(deletePolicy(all, 99).policies).toHaveLength(1);
  });

  it('has a line a role, an action in one state at a time', () => {
    let table = grant(member(), 'desk', 'update', 'given');
    table = grant(table, 'desk', 'select', 'given');
    table = grant(table, 'Desk', 'update', { columns: [3, 3] });
    table = grant(table, 'desk', 'delete', 'taken');
    table = explainRight(table, 'desk', 'Serves');
    expect(kept(table).rights).toEqual([
      {
        id: 4,
        role: 'desk',
        given: ['select'],
        partly: [{ action: 'update', columns: [3] }],
        taken: ['delete'],
        purpose: 'Serves',
      },
    ]);
    expect(
      (['select', 'update', 'delete', 'insert'] as const).map((action) =>
        accessOf(table.rights, 'DESK', action),
      ),
    ).toEqual(['given', 'partly', 'taken', undefined]);
    expect(kept(deleteColumn(table, 3)).rights[0]?.partly).toEqual([]);

    // Taken back on the whole and given on some columns: the two are held apart, and each goes alone
    const both = grant(table, 'desk', 'update', 'taken');
    expect(kept(both).rights[0]).toMatchObject({
      partly: [{ action: 'update', columns: [3] }],
      taken: ['update', 'delete'],
    });
    expect(accessOf(both.rights, 'desk', 'update')).toBe('partly');
    expect(kept(grant(both, 'desk', 'update', { columns: [] })).rights[0]).toMatchObject({
      partly: [],
      taken: ['update', 'delete'],
    });
    expect(grant(both, 'desk', 'update', 'untaken').rights[0]?.taken).toEqual(['delete']);
    expect(grant(both, 'desk', 'update', 'given').rights[0]).toMatchObject({
      given: ['select', 'update'],
      partly: [],
      taken: ['delete'],
    });

    // Those seldom said are in their order too, and those of a schema, whichever came first
    const more = grant(grant(table, 'desk', 'trigger', 'given'), 'desk', 'references', {
      columns: [1],
    });
    expect(kept(more).rights[0]?.given).toEqual(['select', 'trigger']);
    const inSchema = grantSchema(NO_PAGE, 'lending', 'desk', 'create', 'given');
    keptPage(grantSchema(inSchema, 'lending', 'desk', 'usage', 'given'));
    const merged = recalledRights(
      [
        { ...right(1, 'a'), given: ['update'] },
        { ...right(2, 'b'), given: ['select'], taken: ['update'] },
      ],
      'a',
      'b',
    );
    expect(merged).toMatchObject([{ id: 1, role: 'b', given: ['select', 'update'], taken: [] }]);

    // Nothing more said, no line; nothing said of one that has none
    const none = (['select', 'update', 'delete'] as const).reduce(
      (now, action) => grant(now, 'desk', action, 'none'),
      table,
    );
    expect(none.rights).toEqual([]);
    expect(grant(none, 'desk', 'select', 'none')).toBe(none);
    expect(deleteRight(table, 'desk').rights).toEqual([]);
  });
});

const right = (id: number, role: string): RightDef => ({
  id,
  role,
  given: [],
  partly: [],
  taken: [],
  purpose: '',
});

describe('a view', () => {
  it('has triggers, that act instead of the change, and columns that may be empty', () => {
    const plain = ['id', 'lost_at'].reduce(
      (now, name) => addViewColumn(now, { name, type: 'date', empty: name === 'lost_at' }),
      newView('parcel_seen'),
    );
    expect(kept(plain).columns.map(({ empty }) => empty)).toEqual([false, true]);
    const made = addTrigger(plain, { name: 'write', events: ['update'], columns: [2] });
    const view = kept(made?.table ?? plain);
    expect(view.triggers).toMatchObject([{ id: 3, instead: true, after: false }]);
    expect(changeTrigger(view, 3, { events: [] })).toBe(view);
    const after = kept(changeTrigger(view, 3, { instead: false, after: true }));
    expect(after.triggers[0]).toMatchObject({ instead: false, after: true });
    expect(deleteTrigger(view, 3).triggers).toEqual([]);
    expect(kept(deleteViewColumn(view, 2)).triggers).toEqual([]);
    expect(kept(deleteViewColumn(view, 1)).triggers).toHaveLength(1);
  });

  it('has a name of its own among the tables, what it reads, its columns', () => {
    let view = newView('member', ['member'], ['member', ' member', '']);
    expect(view).toMatchObject({ name: 'member_2', reads: ['member'] });
    view = addViewColumn(addViewColumn(view, { name: 'id', type: 'uuid' }), { name: 'id' });
    expect(view.columns.map(({ name }) => name)).toEqual(['id', 'id_2']);
    expect(changeViewColumn(view, 2, { name: 'ID' })).toBe(view);
    view = grant(view, 'desk', 'select', { columns: [1] });
    expect(kept(deleteViewColumn(view, 1)).rights).toEqual([]);
    expect(kept(setReads(view, ['a', 'b', 'A'])).reads).toEqual(['a', 'b']);
  });
});

describe('what the page holds that is no block', () => {
  it('has roles and functions, two of one name told apart by what they take', () => {
    let page = NO_PAGE;
    const role = addRole(page, { name: 'desk' });
    page = role?.page ?? page;
    page = addFunction(page, { name: 'renew', takes: 'loan uuid' })?.page ?? page;
    page = addFunction(page, { name: 'renew', takes: 'loan uuid, days integer' })?.page ?? page;
    page = addFunction(page, { name: 'renew', takes: 'loan uuid' })?.page ?? page;
    expect(page.functions.map(({ name }) => name)).toEqual(['renew', 'renew', 'renew_2']);
    expect(changeFunction(page, 4, { name: 'renew' })).toBe(page);
    page = grantFunction(page, 2, 'desk', 'given');
    page = grantSchema(page, 'lending', 'desk', 'usage', 'given');
    page = grantSchema(page, 'lending', 'public', 'create', 'taken');
    page = setExtensions(page, ['pgcrypto', 'PGCRYPTO', '']);
    keptPage(page);
    expect(page.extensions).toEqual(['pgcrypto']);
    expect(page.schemas[0]?.rights.map(({ id }) => id)).toEqual([6, 7]);
    page = grantSchema(page, 'lending', 'desk', 'usage', 'none');
    page = grantSchema(page, 'lending', 'public', 'create', 'none');
    expect(keptPage(page).schemas).toEqual([]);
    expect(deleteRole(page, role?.id ?? 0).roles).toEqual([]);
    expect(deleteFunction(page, 2).functions).toHaveLength(2);
  });
});

// member, with a trigger that calls touch, a rule and a right for desk; active, a view of it; busy, one of active
function library(): DatabaseModel {
  const page =
    addFunction(addRole(NO_PAGE, { name: 'desk' })?.page ?? NO_PAGE, { name: 'touch' })?.page ??
    NO_PAGE;
  const triggered = addTrigger(member(), { name: 't', function: 'touch' })?.table ?? member();
  const ruled = addPolicy(triggered, { name: 'own', roles: ['desk'] })?.table ?? triggered;

  return modelOf(
    { '#1': grant(ruled, 'desk', 'select', 'given'), '#2': newTable('loan') },
    {
      '#3': grant(
        addTrigger(newView('active', [], ['member']), { name: 'write', function: 'touch' })
          ?.table ?? newView('active'),
        'desk',
        'delete',
        'taken',
      ),
      '#4': newView('busy', [], ['active', 'nowhere']),
    },
    grantFunction(page, 2, 'desk', 'given'),
  );
}

describe('what names a thing called otherwise', () => {
  it('follows it, in the same step', () => {
    const draft = new DatabaseDraft(library(), () => 'n1');
    draft.setPage(
      changeFunction(changeRole(draft.page, 1, { name: 'counter' }), 2, { name: 'stamp' }),
    );
    const table = draft.table('#1');
    draft.setTable('#1', { ...(table ?? member()), name: 'reader' });
    draft.setView('#3', { ...(draft.viewOf('#3') ?? newView('')), name: 'reader_active' });
    const now = draft.table('#1');
    expect(now?.rights[0]?.role).toBe('counter');
    expect(now?.policies[0]?.roles).toEqual(['counter']);
    expect(now?.triggers[0]?.function).toBe('stamp');
    expect(draft.viewOf('#3')).toMatchObject({
      reads: ['reader'],
      rights: [{ role: 'counter' }],
      triggers: [{ function: 'stamp' }],
    });
    expect(draft.viewOf('#4')?.reads).toEqual(['reader_active', 'nowhere']);
    expect(draft.page.functions[0]?.rights[0]?.role).toBe('counter');
    const written = draft
      .changes()
      ?.flatMap((change) =>
        change.op === 'update' && 'definition' in change.fields ? [change.id] : [],
      );
    expect(written).toEqual(['#1', '#3', '#4']);
  });
});

describe('a view copied', () => {
  it('takes a free name, and reads the copy of what was copied with it', () => {
    const brick = (def: TableDef | ViewDef): BrickFields =>
      ({ ...place, definition: writeDefinition(def) }) as unknown as BrickFields;
    const { tables, views } = library();
    const copies = [tables.get('#1'), views.get('#3'), views.get('#4')].flatMap(
      (one, at): Made[] =>
        one ? [{ op: 'create', ref: `n${String(at)}`, brick: brick(one.def) }] : [],
    );
    const landed = landedCopies(copies, library()).map((change) =>
      'brick' in change ? definitionOf(change.brick.definition ?? '') : null,
    );
    expect(landed).toMatchObject([
      { name: 'member_2' },
      { name: 'active_2', reads: ['member_2'] },
      { name: 'busy_2', reads: ['active_2', 'nowhere'] },
    ]);
  });
});

describe('what the page answers', () => {
  const model = library();

  it('says what a role may touch, and how', () => {
    const { blocks, functions, schemas } = touchedBy(model, 'Desk');
    expect([...blocks.keys()]).toEqual(['#1', '#3']);
    expect(blocks.get('#1')).toMatchObject({ may: true, policies: [{ name: 'own' }] });
    expect(blocks.get('#3')?.may).toBe(false);
    expect(functions.map(({ name }) => name)).toEqual(['touch']);
    expect(schemas).toEqual([]);
    expect(touchedBy(model, 'public').blocks.size).toBe(0);
  });

  it('says which triggers use a function, and what a table shows of itself', () => {
    expect(triggersUsing(model, 2).map(({ key, trigger }) => [key, trigger.name])).toEqual([
      ['#1', 't'],
      ['#3', 'write'],
    ]);
    expect(triggersUsing(model, 99)).toEqual([]);
    const trigger = model.tables.get('#1')?.def.triggers[0];
    if (!trigger) throw new Error('the table has a trigger');
    expect(functionOf(model, trigger)?.name).toBe('touch');
    expect(functionOf(model, { ...trigger, function: 'gone' })).toBeUndefined();
    expect(signsOf(model.tables.get('#1')?.def ?? member())).toEqual({
      triggers: 1,
      filtered: false,
      forced: false,
      rules: 1,
    });
  });

  it('says what a view reads, and lights it', () => {
    expect(readsOf(model, '#4').map(({ word, block }) => [word, block?.key])).toEqual([
      ['active', '#3'],
      ['nowhere', undefined],
    ]);
    expect(readersOf(model, '#1')).toEqual(['#3']);
    const lit = focusOf([{ kind: 'block', key: '#3', column: null }], model, typesOf(new Map()));
    expect([...(lit?.blocks ?? [])]).toEqual(['#3', '#1', '#4']);
  });
});

describe('what the panels press', () => {
  it('turns an action on or off in the one order, a rule keeping one at least', () => {
    const all = ['insert', 'update', 'delete'] as const;
    expect(toggled(all, ['delete'], 'insert')).toEqual(['insert', 'delete']);
    expect(toggled(all, ['insert', 'delete'], 'insert')).toEqual(['delete']);

    const added = addPolicy(newTable('loan'), { name: 'own' });
    const actionsOf = (table: TableDef | undefined) => table?.policies[0];
    const every = actionsOf(added?.table);
    // None is said for all four: the first press takes one away
    expect(every && policyActions(every, 'delete')).toEqual(['select', 'insert', 'update']);
    const one = every && { ...every, actions: ['select' as const] };
    expect(one && policyActions(one, 'select')).toBe(one?.actions);
    expect(one && policyActions(one, 'delete')).toEqual(['select', 'delete']);
  });

  it('names a function by the shortest word that leads to it', () => {
    const made = [
      { name: 'touch' },
      { name: 'held', schema: 'ops' },
      { name: 'held', schema: 'team' },
      { name: 'held', schema: 'team', takes: 'desk uuid' },
    ].reduce((page, given) => addFunction(page, given)?.page ?? page, NO_PAGE);
    expect(made.functions.map((one) => wordFor(made.functions, one))).toEqual([
      'touch',
      'ops.held',
      'team.held',
      'team.held(desk uuid)',
    ]);
  });

  it('gives the same back when an edit of the rights changes nothing', () => {
    const table = grant(newTable('loan'), 'desk', 'select', 'given');
    expect(editRights(table, (held) => grant(held, 'report', 'select', 'none'))).toBe(table);
    expect(editRights(table, (held) => deleteRight(held, 'desk')).rights).toEqual([]);
    expect(editSchemaRights(NO_PAGE, 'lending', (held) => held)).toBe(NO_PAGE);
    expect(editFunctionRights(NO_PAGE, 9, (held) => grant(held, 'a', 'execute', 'given'))).toBe(
      NO_PAGE,
    );
  });
});
