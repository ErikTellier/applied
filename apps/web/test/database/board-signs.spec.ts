// What a database page draws of its views, its triggers, its filtered rows and its keys' order
// (docs/specs/database-behaviour.md, step BE2), apart from any canvas: the lines of a view, the signs under the
// pointer and what their card says, what is painted, and the view made by the Table tool.
import { NO_PAGE, type RightDef, type TableDef, type ViewDef } from '@applied/contracts/database';
import {
  BARE,
  EDGE,
  HEADER,
  ROW,
  tableLayout,
  typeLayout,
} from '@applied/contracts/database-layout';
import {
  addPolicy,
  addTrigger,
  addViewColumn,
  newView,
  setFilter,
} from '../../src/database/behaviour-edits.js';
import { mayOf, type May } from '../../src/database/focus.js';
import { partOf, type BlockPart } from '../../src/database/hover.js';
import { ICONS } from '../../src/database/icons.js';
import type { DatabaseModel } from '../../src/database/model.js';
import { cardOf } from '../../src/database/purpose-card.js';
import { slipsOf } from '../../src/database/slips.js';
import { addColumn, changeColumn, newTable } from '../../src/database/table-edits.js';
import { paintBlock, type Brush } from '../../src/database/table-paint.js';
import { roundedPath, viewLine } from '../../src/database/view-lines.js';
import { opened } from './open-desk.js';

const place = { x: 0, y: 0, width: 236, height: 120, color: 2, parent: undefined, locked: false };
const box = (x: number, y: number, rows: number, width = 232) => ({
  x,
  y,
  width,
  height: rows === 0 ? BARE : HEADER + EDGE * 2 + rows * ROW,
});

describe('viewLine', () => {
  it('goes round by the left to a table over the view, and never to the middle of a row', () => {
    const line = viewLine(box(0, 400, 2), box(0, 0, 6));
    expect(line).toEqual([
      [0, 400 + HEADER + EDGE + ROW / 2],
      [-10, 400 + HEADER + EDGE + ROW / 2],
      [-10, HEADER + EDGE + ROW * 2],
      [0, HEADER + EDGE + ROW * 2],
    ]);
  });

  it('goes across to one that stands apart, on the side that faces it', () => {
    const [from, to] = [box(0, 0, 1), box(400, 0, 3)];
    expect(viewLine(from, to).map(([x]) => x)).toEqual([232, 242, 242, 400]);
    expect(viewLine(to, from).map(([x]) => x)).toEqual([400, 390, 390, 232]);
  });

  it('leaves and reaches the middle of what shows its name alone', () => {
    const line = viewLine(box(0, 0, 0), box(400, 100, 0));
    expect([line[0]?.[1], line[3]?.[1]]).toEqual([BARE / 2, 100 + BARE / 2]);
  });
});

describe('roundedPath', () => {
  it('rounds each corner, less between two that are near, from the origin given', () => {
    const corner = roundedPath(
      [
        [100, 100],
        [120, 100],
        [120, 140],
      ],
      100,
      100,
    );
    expect(corner).toBe('M0 0L14 0Q20 0 20 6L20 40');
    const near = roundedPath(
      [
        [0, 0],
        [20, 0],
        [20, 4],
        [40, 4],
      ],
      0,
      0,
    );
    expect(near).toBe('M0 0L18 0Q20 0 20 2L20 2Q20 4 22 4L40 4');
    // On one level, there is no corner
    const level = [
      [0, 5],
      [10, 5],
      [10, 5],
      [40, 5],
    ] as const;
    expect(roundedPath(level, 0, 0)).toBe('M0 5L40 5');
  });
});

// `flights`: two triggers, one described, its rows filtered by a rule
function flights(): TableDef {
  const base = { ...newTable('flights'), purpose: 'One take-off and one landing' };
  const events = ['delete'] as const;
  const one = addTrigger(base, {
    name: 'closed',
    events: [...events],
    function: 'refuse',
    purpose: 'Never deleted',
  });
  const two = addTrigger(one?.table ?? base, {
    name: 'ready',
    events: [...events],
    function: 'refuse',
  });
  const ruled = addPolicy(two?.table ?? base, { name: 'own_park', purpose: 'Each its own' });
  return setFilter(ruled?.table ?? base, true, true);
}

const modelOf = (tables: Record<string, TableDef>, view?: ViewDef): DatabaseModel => ({
  level: 'all',
  tables: new Map(Object.entries(tables).map(([key, def]) => [key, { ...place, key, def }])),
  types: new Map(),
  views: new Map(view ? [['#8', { ...place, key: '#8', def: view }]] : []),
  groups: new Map(),
  relations: new Map(),
  page: NO_PAGE,
});

describe('the signs of a table', () => {
  const layout = tableLayout(flights(), 'all', new Set());
  const middle = (one: { x: number; width: number } | null): number =>
    one ? one.x + one.width / 2 : NaN;

  it('are found under the pointer, and stay on the name for a press', () => {
    expect(partOf(layout, middle(layout.triggers), 9)).toEqual({ part: 'triggers' });
    expect(partOf(layout, middle(layout.filtered), 9)).toEqual({ part: 'filtered' });
    expect(partOf(layout, 40, 9)).toEqual({ part: 'title' });
    const plain = tableLayout(newTable('parks'), 'all', new Set());
    expect(partOf(plain, plain.width - 7, 9)).toEqual({ part: 'title' });
  });

  const on = (table: TableDef, part: BlockPart, may?: { role: string; may: readonly May[] }) =>
    cardOf({ kind: 'block', key: '#1', part, x: 0, y: 0 }, modelOf({ '#1': table }), true, may);

  it('are said with the table, by what they guarantee', () => {
    expect(on(flights(), { part: 'title' })?.signs).toEqual([
      { icon: 'bolt', text: 'Never deleted' },
      { icon: 'bolt', text: 'ready' },
      { icon: 'shield', text: 'Each its own' },
    ]);
    expect(on(newTable('parks'), { part: 'title' })).toBeUndefined();
  });

  it('are named by a card of their own', () => {
    expect(on(flights(), { part: 'triggers' })).toMatchObject({
      title: 'Triggers',
      signs: [
        { icon: 'bolt', text: 'closed: Never deleted' },
        { icon: 'bolt', text: 'ready' },
      ],
    });
    expect(on(flights(), { part: 'filtered' })).toMatchObject({
      title: 'Rows filtered',
      detail: 'for its owner too',
    });
    const bare = on(setFilter(newTable('parks'), true), { part: 'filtered' });
    expect(bare?.signs?.[0]?.text).toContain('nobody reads them');
  });

  it('are those of a view too, for its triggers', () => {
    const plain = newView('late', [], ['reviews']);
    const view =
      addTrigger(plain, { name: 'write', purpose: 'Reviews are written through it' })?.table ??
      plain;
    const at = typeLayout(view, 'all');
    expect(typeLayout(plain, 'all').triggers).toBeNull();
    expect(partOf(at, middle(at.triggers), 9)).toEqual({ part: 'triggers' });
    expect(partOf(at, 40, 9)).toEqual({ part: 'title' });
    const said = (part: BlockPart) =>
      cardOf({ kind: 'block', key: '#8', part, x: 0, y: 0 }, modelOf({}, view), true);
    expect(said({ part: 'triggers' })).toMatchObject({
      title: 'Triggers',
      signs: [{ icon: 'bolt', text: 'write: Reviews are written through it' }],
    });
    expect(said({ part: 'title' })?.signs).toEqual([
      { icon: 'bolt', text: 'Reviews are written through it' },
    ]);
  });

  it('give their place to what a role may do, said with the table', () => {
    const may = [
      { does: 'read', partly: false },
      { does: 'change', partly: true },
    ] as const;
    const card = on(flights(), { part: 'filtered' }, { role: 'drone', may });
    expect(card?.title).toBe('flights');
    expect(card?.facts).toEqual(['drone may read, change on some columns']);
  });

  it('are not drawn for a mere guess: a table left without the filter is listed alone', () => {
    const mark = { rule: 'notFiltered', text: '', brick: 1 };
    const model = modelOf({ '#1': newTable('reviews') });
    const slips = (underlined: boolean) =>
      slipsOf([{ ...mark, underlined }], model, () => undefined);
    expect(slips(false).size).toBe(0);
    expect(slips(true).get('#1')).toEqual(new Set(['name']));
  });
});

describe('the card of a view', () => {
  const view: ViewDef = {
    ...addViewColumn(newView('late', [], ['reviews']), { name: 'days', purpose: 'Since the ask' }),
    condition: 'answered_at is null',
  };
  const on = (def: ViewDef, part: BlockPart, near = true) =>
    cardOf({ kind: 'block', key: '#8', part, x: 0, y: 0 }, modelOf({}, def), near);

  it('says what its block does not', () => {
    expect(on(view, { part: 'title' })).toBeUndefined();
    expect(on(view, { part: 'title' }, false)?.facts).toEqual(['answered_at is null']);
    const long = { ...view, condition: 'answered_at is null\nand asked_at < now()' };
    expect(on(long, { part: 'value', at: 1 })?.facts).toEqual([long.condition]);
    expect(on(view, { part: 'value', at: 2 })).toMatchObject({
      title: 'days',
      text: 'Since the ask',
    });
  });
});

describe('mayOf', () => {
  it('says the four things in one order, some columns apart', () => {
    const right: RightDef = {
      id: 1,
      role: 'app',
      given: ['truncate', 'select'],
      partly: [{ action: 'update', columns: [1] }],
      taken: ['insert'],
      purpose: '',
    };
    expect(mayOf(right)).toEqual([
      { does: 'read', partly: false },
      { does: 'change', partly: true },
      { does: 'delete', partly: false },
    ]);
    expect(mayOf({ given: ['references', 'trigger'], partly: [] })).toEqual([
      { does: 'reference', partly: false },
      { does: 'add triggers', partly: false },
    ]);
  });
});

describe('the painting', () => {
  // The icons and the words painted, in their order
  const painted = (
    def: TableDef | ViewDef,
    {
      scale = 1,
      may,
      level = 'all',
    }: { scale?: number; may?: May[]; level?: 'all' | 'names' } = {},
  ): string[] => {
    const names = new Map(Object.entries(ICONS).map(([name, path]) => [path as string, name]));
    const done: string[] = [];
    vi.stubGlobal(
      'Path2D',
      class {
        constructor(readonly path: string) {}
      },
    );
    const held: Record<string, unknown> = {
      measureText: (text: string) => ({ width: text.length * 5 }),
      fillText: (text: string) => done.push(text),
      stroke: (path?: { path: string }) => path && done.push(`<${names.get(path.path) ?? ''}>`),
    };
    const brush = new Proxy(held, {
      get: (all, name) => all[String(name)] ?? (() => undefined),
    }) as unknown as Brush;
    const layout =
      def.kind === 'table' ? tableLayout(def, level, new Set()) : typeLayout(def, level);
    const ownOf = (type: string) => (type === 'metres' ? 'type' : undefined);
    paintBlock(brush, { def, layout, color: 0, linked: undefined, ownOf, may }, scale, scale);
    return done;
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives a view its eye, what it reads and its condition, then its own columns', () => {
    const view = {
      ...addViewColumn(newView('by_park', [], ['faults', 'parks']), {
        name: 'longest',
        type: 'metres',
        empty: true,
      }),
      condition: 'open',
    };
    const all = painted(view).join(' ');
    expect(all).toMatch(
      /^<\w+> by_park <table> faults, parks <\w+> open <\w+> longest \? metres$/u,
    );
    // Its name alone, from afar, after the eye; and what goes there, on one just made
    expect(painted(view, { scale: 0.3 })).toHaveLength(2);
    expect(painted(view, { scale: 0.1 })).toHaveLength(1);
    expect(painted(newView('view'))).toContain('Reads');
  });

  it("shows a table's signs, or in their place what a role may do", () => {
    const signs = painted(flights()).filter((one) => /bolt|shield|pen/u.test(one));
    expect(signs).toEqual(['<bolt>', '<shield>']);
    const may: May[] = [{ does: 'change', partly: true }];
    const lit = painted(flights(), { may }).filter((one) => /bolt|shield|pen/u.test(one));
    expect(lit).toEqual(['<pen>']);
    // The two seldom said are drawn for a role that has nothing else, the card saying them otherwise
    const two: May[] = [
      { does: 'reference', partly: false },
      { does: 'add triggers', partly: false },
    ];
    const seldom = (all: May[]) =>
      painted(flights(), { may: all }).filter((one) => /bolt|link|pen/u.test(one));
    expect(seldom(two)).toEqual(['<link>', '<bolt>']);
    expect(seldom([...may, ...two])).toEqual(['<pen>']);
    expect(painted(addTrigger(newView('late'))?.table ?? newView('late'))).toContain('<bolt>');
    expect(painted(newTable('parks')).some((one) => /bolt|shield/u.test(one))).toBe(false);
  });

  it('keeps the name rather than the schema when a role takes the room', () => {
    const table = { ...newTable('loan'), schema: 'lending' };
    const may = (['read', 'add', 'change', 'delete'] as const).map((does) => ({
      does,
      partly: false,
    }));
    expect(painted(table, { level: 'names' })).toContain('lending.');
    const lit = painted(table, { level: 'names', may });
    expect(lit).toContain('loan');
    expect(lit).not.toContain('lending.');
  });

  it("numbers a key's columns once their order is said", () => {
    const base = ['park_id', 'pilot_id'].reduce((table, name) => {
      const added = addColumn(table, { name });
      return added ? changeColumn(added.table, added.column, { key: true }) : table;
    }, newTable('crew'));
    expect(painted(base)).not.toContain('2');
    const ids = base.columns.filter(({ key }) => key).map(({ id }) => id);
    const words = painted({ ...base, keyOrder: [...ids].reverse() });
    expect(words[words.indexOf('park_id') + 1]).toBe('2');
    expect(words[words.indexOf('pilot_id') + 1]).toBe('1');
  });
});

describe('the Table tool', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes a view once told to, a table each time it is taken up', async () => {
    const { desk, shell, tables, press, write, undo } = await opened();
    expect(desk.get().making).toBeUndefined();
    shell.set({ tool: 'table' });
    expect(desk.get().making).toBe('table');
    desk.setMaking('view');
    const at = { x: 300, y: 200 };
    const input = { board: at, screen: at, scale: 1, shift: false };
    desk.move(input);
    expect(desk.get().coming).toEqual(at);
    press(at.x, at.y);
    desk.release(input);
    write('live', 'enter');
    const views = [...tables.model.views.values()];
    expect(views.map(({ def }) => def.name)).toEqual(['live']);
    expect(desk.get()).toMatchObject({ target: { kind: 'view' }, making: undefined });
    expect(desk.get().coming).toBeUndefined();

    undo();
    expect(tables.model.views.size).toBe(0);
    shell.set({ tool: 'table' });
    expect(desk.get().making).toBe('table');
  });
});
