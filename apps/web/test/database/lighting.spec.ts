// What a role and a function light on a database page (docs/specs/database-behaviour.md, step BE2), without a
// board: the tables a role may touch and no other, those a function's triggers are on, and how long the light holds.
import { NO_PAGE, type PageDef, type RightDef, type TableDef } from '@applied/contracts/database';
import {
  addFunction,
  addRole,
  addTrigger,
  changeRole,
  grant,
  newView,
} from '../../src/database/behaviour-edits.js';
import { lightingKept, lightingOf } from '../../src/database/focus.js';
import type { DatabaseModel } from '../../src/database/model.js';
import { newTable } from '../../src/database/table-edits.js';
import { opened, type OpenDesk } from './open-desk.js';

const place = { x: 0, y: 0, width: 236, height: 120, color: 2, parent: undefined, locked: false };

let made = 0;
const right = (role: string, more: Partial<RightDef>): RightDef => ({
  id: (made += 1),
  role,
  given: [],
  partly: [],
  taken: [],
  purpose: '',
  ...more,
});

const withRights = (name: string, ...rights: RightDef[]): TableDef => ({
  ...newTable(name),
  rights,
});

const guarded = (name: string): TableDef => {
  const table = newTable(name);
  return (
    addTrigger(table, { name: 'kept', events: ['delete'], function: 'refuse' })?.table ?? table
  );
};

const withRole: PageDef = addRole(NO_PAGE, { name: 'app' })?.page ?? NO_PAGE;

const model: DatabaseModel = {
  level: 'all',
  tables: new Map(
    Object.entries({
      '#1': withRights('flights', right('app', { given: ['select'] })),
      '#2': withRights('photos', right('app', { taken: ['delete'] })),
      '#3': withRights('faults', right('APP', { partly: [{ action: 'update', columns: [1] }] })),
      '#4': guarded('reviews'),
      '#5': withRights('parks', right('public', { given: ['select'] })),
    }).map(([key, def]) => [key, { ...place, key, def }]),
  ),
  types: new Map(),
  views: new Map([
    [
      '#8',
      {
        ...place,
        key: '#8',
        def: { ...newView('live_flights'), rights: [right('app', { given: ['select'] })] },
      },
    ],
  ]),
  groups: new Map(),
  relations: new Map(),
  page: addFunction(withRole, { name: 'refuse' })?.page ?? withRole,
};

const lit = (...given: Parameters<typeof lightingOf>): string[] | undefined => {
  const blocks = lightingOf(...given)?.blocks;
  return blocks && [...blocks].sort();
};

describe('lightingOf', () => {
  it('lights what a role may touch: not what was taken back, nor what everyone may', () => {
    expect(lit({ kind: 'role', role: 'app' }, model)).toEqual(['#1', '#3', '#8']);
    expect(lit({ kind: 'role', role: 'public' }, model)).toEqual(['#5']);
    expect(lit({ kind: 'role', role: 'nobody' }, model)).toEqual([]);
  });

  it('lights the tables whose triggers call a function, and dims nothing when there is none', () => {
    const id = model.page.functions[0]?.id ?? 0;
    expect(lit({ kind: 'function', id }, model)).toEqual(['#4']);
    expect(lit({ kind: 'function', id: 99 }, model)).toBeUndefined();
  });
});

describe('lightingKept', () => {
  const was = withRole;
  const id = was.roles[0]?.id ?? 0;
  const role = { kind: 'role', role: 'app' } as const;

  it('follows a role called otherwise, and ends with it', () => {
    expect(lightingKept(role, was, changeRole(was, id, { name: 'web' }))).toEqual({
      kind: 'role',
      role: 'web',
    });
    expect(lightingKept(role, was, NO_PAGE)).toBeUndefined();
    expect(lightingKept({ kind: 'role', role: 'public' }, was, NO_PAGE)).toBeDefined();
    expect(lightingKept({ kind: 'function', id: 1 }, was, was)).toBeUndefined();
  });
});

describe('the desk', () => {
  let page: OpenDesk;

  beforeEach(async () => {
    page = await opened();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lights a role until something is selected on the board', async () => {
    const { desk, tables, selection } = page;
    let made = '';
    await tables.edit((draft) => {
      const def = grant(newTable('flights'), 'app', 'select', 'given');
      made = draft.addTable(def, { x: 0, y: 0 });
      return true;
    });
    desk.light({ kind: 'role', role: 'app' });
    expect(desk.get().lighting).toEqual({ kind: 'role', role: 'app' });
    expect([...(tables.view.lit?.blocks ?? [])]).toEqual([made]);

    selection.selectOnly([]);
    expect(desk.get().lighting).toBeDefined();
    selection.selectOnly([made]);
    expect(desk.get().lighting).toBeUndefined();

    desk.light({ kind: 'role', role: 'app' });
    desk.light(undefined);
    expect(tables.view.lit).toBeUndefined();
  });
});
