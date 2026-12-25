// What a database page shows and answers, apart from any canvas (src/database/): what a table, a column, a
// type or a relation is tied to, the part under the pointer, what the card says, and how a name and a line
// are fitted in their room.
import {
  NO_PAGE,
  readDefinition,
  type Definition,
  type RelationDef,
  type TableDef,
  type TypeDef,
} from '@applied/contracts/database';
import { tableLayout, typeLayout } from '@applied/contracts/database-layout';
import type { SeenBlock } from '../../src/database/blocks.js';
import { focusOf, keptLit, typesOf, type Focus, type Target } from '../../src/database/focus.js';
import {
  GRIP,
  partOf,
  pointedAt,
  samePointed,
  type Ground,
  type Placed,
} from '../../src/database/hover.js';
import type { DatabaseModel } from '../../src/database/model.js';
import { cardOf } from '../../src/database/purpose-card.js';
import {
  detailAt,
  fitted,
  farName,
  paintBlock,
  type Brush,
} from '../../src/database/table-paint.js';
import { IconPath } from './icon-path.js';

const read = (definition: object): Definition => {
  const def = readDefinition(JSON.stringify(definition));

  if (!def) {
    throw new Error('not a definition');
  }

  return def;
};

const column = (id: number, name: string, more: object = {}) => ({
  id,
  name,
  type: 'uuid',
  ...more,
});
const place = { x: 0, y: 0, width: 200, height: 200, color: 0, parent: undefined, locked: false };

const TABLES = {
  '#1': {
    name: 'sites',
    purpose: 'A place with turbines',
    columns: [column(1, 'id', { key: true }), column(2, 'name', { type: 'text' })],
  },
  '#2': {
    name: 'turbines',
    columns: [
      column(1, 'id', { key: true }),
      column(2, 'site_id', { purpose: 'Where it stands' }),
      column(3, 'state', { type: 'turbine_state' }),
      column(4, 'height', { type: 'integer' }),
    ],
  },
  '#3': { name: 'alone', columns: [column(1, 'id', { key: true })] },
} as const;

const model: DatabaseModel = {
  level: 'all',
  tables: new Map(
    Object.entries(TABLES).map(([key, table]) => [
      key,
      { ...place, key, def: read({ kind: 'table', next: 9, ...table }) as TableDef },
    ]),
  ),
  types: new Map([
    [
      '#9',
      {
        ...place,
        key: '#9',
        def: read({
          kind: 'enum',
          name: 'turbine_state',
          values: [{ name: 'running', purpose: 'It turns' }, { name: 'stopped' }],
        }) as TypeDef,
      },
    ],
  ]),
  views: new Map(),
  page: NO_PAGE,
  groups: new Map(),
  relations: new Map([
    [
      '#7',
      {
        key: '#7',
        from: '#2',
        to: '#1',
        locked: false,
        def: read({
          kind: 'relation',
          pairs: [[2, 1]],
          fromEnd: 'many',
          toEnd: 'one',
          unenforced: true,
        }) as RelationDef,
      },
    ],
  ]),
};

const typeOf = typesOf(model.types);
const focus = (...targets: Target[]): Focus | undefined => focusOf(targets, model, typeOf);
const lit = (one: Focus | undefined) =>
  one && { blocks: [...one.blocks].sort(), relations: [...one.relations] };
const block = (key: string, at: number | null = null): Target => ({
  kind: 'block',
  key,
  column: at,
});

describe('focusOf', () => {
  it('lights a table, its neighbours, their relation, its types and the rows that tie them', () => {
    const one = focus(block('#2'));
    expect(lit(one)).toEqual({ blocks: ['#1', '#2', '#9'], relations: ['#7'] });
    expect(one?.rows).toEqual([
      { key: '#2', column: 2 },
      { key: '#1', column: 1 },
    ]);
  });

  it('lights what a column alone is tied to', () => {
    expect(lit(focus(block('#2', 2)))).toEqual({ blocks: ['#1', '#2'], relations: ['#7'] });
    expect(lit(focus(block('#2', 3)))).toEqual({ blocks: ['#2', '#9'], relations: [] });
  });

  it('keeps the whole table lit on a column tied to nothing, without its rows', () => {
    const one = focus(block('#2', 4));
    expect(lit(one)).toEqual({ blocks: ['#1', '#2', '#9'], relations: ['#7'] });
    expect(one?.rows).toEqual([]);
  });

  it('lights the columns made of a type, and both ends of a relation', () => {
    const type = focus(block('#9'));
    expect(lit(type)).toEqual({ blocks: ['#2', '#9'], relations: [] });
    expect(type?.rows).toEqual([{ key: '#2', column: 3 }]);
    expect(lit(focus({ kind: 'relation', key: '#7' }))).toEqual({
      blocks: ['#1', '#2'],
      relations: ['#7'],
    });
  });

  it('joins several, and says nothing of what the page does not hold', () => {
    expect(lit(focus(block('#3'), { kind: 'relation', key: '#7' }))?.blocks).toEqual([
      '#1',
      '#2',
      '#3',
    ]);
    expect(focus()).toBeUndefined();
    expect(focus(block('#404'), { kind: 'relation', key: '#404' })).toBeUndefined();
  });
});

describe('keptLit', () => {
  it('never dims what is selected, whatever is pointed at', () => {
    const pointed = focus(block('#3'));
    const kept = keptLit(pointed, [block('#2'), { kind: 'relation', key: '#7' }]);
    expect(lit(kept)).toEqual({ blocks: ['#2', '#3'], relations: ['#7'] });
    // Its ties are not brought out for that: they are of what is pointed at alone
    expect(kept?.rows).toEqual(pointed?.rows);
    expect(keptLit(undefined, [block('#2')])).toBeUndefined();
  });
});

const defOf = (key: string): TableDef => {
  const def = model.tables.get(key)?.def;

  if (!def) {
    throw new Error(`no ${key}`);
  }

  return def;
};

const placed = (key: string, x: number, rank: number): Placed => {
  const layout = tableLayout(defOf(key), 'all', new Set([2]));
  const seen: SeenBlock = {
    key,
    x,
    y: 0,
    width: layout.width,
    height: layout.height,
    color: 0,
    rank,
    clip: 0,
    def: defOf(key),
  };
  return { block: seen, layout };
};

const ground = (blocks: Placed[], topmost = 0, relation?: string): Ground => ({
  blocks: () => blocks,
  block: (key) => blocks.find((one) => one.block.key === key),
  topAt: () => topmost,
  relationAt: () => relation,
});

describe('pointedAt', () => {
  const turbines = placed('#2', 0, 5);
  const second = 'rows' in turbines.layout ? turbines.layout.rows[1] : undefined;
  const middle = second && 'box' in second ? second.box.y + second.box.height / 2 : 0;

  it('finds the row, its grip and the handles past the sides', () => {
    const at = (x: number, y: number, scale = 1) => {
      const one = pointedAt(ground([turbines]), x, y, scale, [{ key: '#2', column: 2 }]);
      return one?.kind === 'block' ? one.part : one;
    };
    expect(at(60, middle)).toEqual({ part: 'name', column: 2 });
    expect(at(GRIP.x + 4, middle)).toEqual({ part: 'grip', column: 2 });
    expect(at(-2, middle)).toMatchObject({ part: 'handle', side: 'left', column: 2 });
    expect(at(turbines.layout.width + 3, middle)).toMatchObject({ part: 'handle', side: 'right' });
    expect(at(60, 10)).toMatchObject({ part: expect.stringMatching(/header|title/u) as string });
    // Too small for a hand to tell them from the rows
    expect(at(GRIP.x + 4, middle, 0.2)).toBeUndefined();
  });

  it('takes the topmost block, unless something covers it', () => {
    const over = placed('#3', 0, 8);
    expect(pointedAt(ground([turbines, over], 8), 20, 10, 1)).toMatchObject({ key: '#3' });
    expect(pointedAt(ground([turbines, over], 9), 20, 10, 1)).toBeUndefined();
  });

  it('finds a relation where no block is', () => {
    const one = pointedAt(ground([turbines], 0, '#7'), 2_000, 10, 1);
    expect(one).toEqual({ kind: 'relation', key: '#7' });
    expect(samePointed(one, { kind: 'relation', key: '#7' })).toBe(true);
    expect(samePointed(one, undefined)).toBe(false);
  });

  it('finds the value of an enum', () => {
    const type = model.types.get('#9');
    const layout = typeLayout(type?.def ?? (read({ kind: 'enum', name: 'x' }) as TypeDef), 'all');
    const row = layout.rows[1];
    expect(partOf(layout, 20, (row?.y ?? 0) + 5)).toEqual({ part: 'value', at: 1 });
    expect(partOf(layout, -5, 10)).toBeNull();
  });
});

describe('cardOf', () => {
  const on = (part: Parameters<typeof cardOf>[0], near = true) => cardOf(part, model, near);

  it('says a column in full, and nothing when the board shows it all', () => {
    const row = (column: number) =>
      ({ kind: 'block', key: '#2', part: { part: 'row', column }, x: 0, y: 0 }) as const;
    expect(on(row(2))).toMatchObject({ title: 'site_id', text: 'Where it stands' });
    expect(on(row(4))).toBeUndefined();
    expect(on(row(4), false)).toMatchObject({ title: 'height', detail: 'integer' });
  });

  it('says what a table is for, which the table itself does not', () => {
    const header = { kind: 'block', key: '#1', part: { part: 'header' }, x: 0, y: 0 } as const;
    expect(on(header)).toMatchObject({ text: 'A place with turbines' });
    const alone = { ...header, key: '#3' };
    expect(on(alone)).toBeUndefined();
    expect(on(alone, false)).toMatchObject({ title: 'alone' });
  });

  it('says which columns a relation joins, and that nothing enforces it', () => {
    const card = on({ kind: 'relation', key: '#7' });
    expect(card?.title).toBe('turbines.site_id → sites.id');
    expect(card?.facts.join()).toContain('Not enforced');
  });
});

describe('the painting', () => {
  // An icon's path, which no canvas of a test knows
  beforeAll(() => {
    vi.stubGlobal('Path2D', IconPath);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('draws less as the board is reduced', () => {
    expect([1, 0.56, 0.25, 0.16].map(detailAt)).toEqual(['full', 'full', 'far', 'far']);
  });

  it('paints every state at every zoom, no radius under zero, which a canvas refuses', () => {
    const calls: string[] = [];
    const brush = new Proxy(
      {},
      {
        get: (_, name) =>
          name === 'measureText'
            ? (text: string) => ({ width: text.length * 7 })
            : (...given: unknown[]) => {
                calls.push(String(name));
                const radius = name === 'arc' ? given[2] : name === 'roundRect' ? given[4] : 0;
                expect(Number(radius ?? 0)).toBeGreaterThanOrEqual(0);
              },
        set: () => true,
      },
    ) as Brush;
    const blocks = [...model.tables.values(), ...model.types.values()].flatMap(({ def }) =>
      (['inPlace', 'planned', 'remove'] as const).map((state) => ({ ...def, state })),
    );

    for (const def of blocks) {
      for (const scale of [0.01, 0.04, 0.1, 0.2, 0.45, 1, 4]) {
        for (const level of ['all', 'names'] as const) {
          const layout =
            def.kind === 'table' ? tableLayout(def, level, new Set()) : typeLayout(def, level);
          const painted = {
            def,
            layout,
            color: 0x2563eb,
            linked: undefined,
            ownOf: () => undefined,
          };
          paintBlock(brush, painted, scale, scale);
        }
      }
    }

    expect(calls).toContain('arc');
    expect(calls).toContain('fillText');
  });

  it('writes the name in a light ink on a dark page, what is in the card staying as it is', () => {
    const def = [...model.tables.values()][0]?.def;

    if (!def) {
      throw new Error('no table');
    }

    const inks = (onDark: boolean, level: 'all' | 'names' = 'all'): Map<string, string> => {
      const written = new Map<string, string>();
      const held: Record<string, unknown> = {
        measureText: (text: string) => ({ width: text.length * 7 }),
        fillText: (text: string) => written.set(text, String(held['fillStyle'])),
      };
      const brush = new Proxy(held, {
        get: (all, name) => all[String(name)] ?? (() => undefined),
      }) as unknown as Brush;
      const layout = tableLayout(def, level, new Set());
      const ownOf = (): undefined => undefined;
      paintBlock(brush, { def, layout, color: 0, linked: undefined, ownOf, onDark }, 1, 1);
      return written;
    };
    const [light, dark] = [inks(false), inks(true)];
    const column = def.columns[0]?.name ?? '';
    expect(light.get(def.name)).toBe('#1d2128');
    expect(dark.get(def.name)).toBe('#f3f4f6');
    expect(dark.get(column)).toBe(light.get(column));
    // Its name alone, it is in the card
    expect(inks(true, 'names').get(def.name)).toBe('#1d2128');
  });

  it('writes the name in the card from afar, at one size for all the cards of a width', () => {
    const lines = (name: string, width: number, height: number) => farName(name, width, height);
    expect(lines('users', 90, 60)).toEqual({ lines: ['users'], size: 11 });
    expect(lines('invoice_lines_archived', 90, 60)).toEqual({
      lines: ['invoice_lines_', 'archived'],
      size: 11,
    });
    // Narrower: smaller for every name of that width, the short as the long, which the painting cuts
    expect(lines('ab', 46, 60).size).toBe(lines('calibrations', 46, 60).size);
    expect(lines('calibrations', 46, 60).lines).toEqual(['calibrations']);
    // What has no room under is on the last line, and nothing is written in what is a few pixels
    expect(lines('order_line_history', 46, 28).lines).toEqual(['order_', 'line_history']);
    expect(lines('users', 12, 9).lines).toEqual([]);
  });

  it('cuts a line to its room', () => {
    const brush = {
      measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics,
    };
    expect(fitted(brush, 'short', 100)).toEqual(['short', 50]);
    const [cut, width] = fitted(brush, 'a line too long for it', 100);
    expect(cut).toMatch(/^a line.*…$/u);
    expect(width).toBeLessThanOrEqual(100);
    expect(fitted(brush, 'x'.repeat(9_000), 50)[0]).toBe('xxxx…');
  });
});
