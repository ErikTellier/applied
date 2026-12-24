// What a database page shows apart (src/database/): the things of one state alone (states.ts), the words that
// may be a slip (slips.ts), and its relations each in a lane of its own (lanes.ts).
import { NO_PAGE, readDefinition, type Definition } from '@applied/contracts/database';
import type { PageMark } from '../../src/api/database.js';
import { Lanes, LANE_GAP } from '../../src/database/lanes.js';
import type { DatabaseModel } from '../../src/database/model.js';
import { placeOfMark, slipsOf } from '../../src/database/slips.js';
import { inState } from '../../src/database/states.js';

type TableDef = Extract<Definition, { kind: 'table' }>;
type TypeDef = Extract<Definition, { kind: 'enum' | 'type' }>;
const read = (definition: object): Definition => {
  const def = readDefinition(JSON.stringify(definition));

  if (!def) {
    throw new Error('not a definition');
  }

  return def;
};
const place = { x: 0, y: 0, width: 200, height: 200, color: 0, locked: false };
const table = (key: string, more: object, parent?: string) => ({
  ...place,
  key,
  parent,
  def: read({ kind: 'table', next: 9, ...more }) as TableDef,
});
const column = (id: number, type: string, more: object = {}) => ({
  id,
  name: `c${String(id)}`,
  type,
  ...more,
});

// old, to remove, that lines points at; lines with a planned column; sites, of a planned group; alone
const model: DatabaseModel = {
  level: 'all',
  tables: new Map([
    ['#1', table('#1', { name: 'old', state: 'remove', columns: [column(1, 'uuid')] })],
    [
      '#2',
      table('#2', {
        name: 'lines',
        columns: [column(1, 'bigint'), column(2, 'text', { state: 'planned' })],
      }),
    ],
    ['#3', table('#3', { name: 'sites', columns: [column(1, '')] }, '#8')],
    ['#4', table('#4', { name: 'alone', columns: [] })],
  ]),
  types: new Map([
    [
      '#6',
      { ...place, key: '#6', parent: '#8', def: read({ kind: 'enum', name: 'kinds' }) as TypeDef },
    ],
  ]),
  views: new Map(),
  page: NO_PAGE,
  groups: new Map([
    [
      '#8',
      {
        ...place,
        key: '#8',
        parent: undefined,
        name: 'Later',
        def: read({ kind: 'group', state: 'planned' }) as Extract<Definition, { kind: 'group' }>,
      },
    ],
  ]),
  relations: new Map([
    [
      'a#7',
      {
        key: 'a#7',
        from: '#2',
        to: '#1',
        locked: false,
        def: read({
          kind: 'relation',
          pairs: [[1, 1]],
          fromEnd: 'many',
          toEnd: 'one',
        }) as Extract<Definition, { kind: 'relation' }>,
      },
    ],
  ]),
};
const idOf = (key: string): number | undefined => (key === 'a#7' ? 7 : undefined);

describe('inState', () => {
  it('has the tables, the columns and the tables of a group of that state, each counted once', () => {
    const planned = inState(model, 'planned');
    expect([...planned.blocks]).toEqual(['#2', '#3', '#6']);
    expect(planned.rows).toEqual([{ key: '#2', column: 2 }]);
    // The group and the column: the table of the group says nothing itself
    expect(planned.count).toBe(2);
  });

  it('takes the relations of a table of that state with it', () => {
    const remove = inState(model, 'remove');
    expect([...remove.blocks]).toEqual(['#1']);
    expect([...remove.relations]).toEqual(['a#7']);
    expect(remove.count).toBe(1);
  });
});

describe('the marks', () => {
  const mark = (more: Partial<PageMark>): PageMark => ({
    rule: 'noKey',
    text: '',
    underlined: true,
    ...more,
  });

  it('underline the name, a column without a type, or both types that differ', () => {
    const slips = slipsOf(
      [
        mark({ brick: 1 }),
        mark({ rule: 'noType', brick: 3, column: 1 }),
        mark({ rule: 'typesDiffer', arrow: 7 }),
        mark({ rule: 'noPurpose', brick: 4, underlined: false }),
        // Deleted since
        mark({ brick: 99 }),
      ],
      model,
      idOf,
    );
    expect(Object.fromEntries([...slips].map(([key, words]) => [key, [...words]]))).toEqual({
      '#1': ['name', 't1'],
      '#2': ['t1'],
      '#3': ['c1'],
    });
  });

  it('lead to their table, their column or their relation, nowhere once it is gone', () => {
    expect(placeOfMark(mark({ brick: 3, column: 1 }), model, idOf)).toEqual({
      key: '#3',
      column: 1,
    });
    expect(placeOfMark(mark({ arrow: 7 }), model, idOf)).toEqual({ key: 'a#7' });
    expect(placeOfMark(mark({ brick: 3, column: 5 }), model, idOf)).toBeUndefined();
    expect(placeOfMark(mark({ arrow: 70 }), model, idOf)).toBeUndefined();
  });
});

describe('Lanes', () => {
  // From the left at `y`, down the channel at 100, to the right
  const route = (y: number, down = 200): Float64Array =>
    new Float64Array([0, y, 100, y, 100, y + down, 200, y + down]);

  it('moves apart the lines that would lie on each other, their ends staying', () => {
    const lanes = new Lanes();
    const [one, two, three] = [route(0), route(20), route(40)];
    lanes.place(0, one, 4, undefined, 0);
    lanes.place(1, two, 4, undefined, 0);
    lanes.place(2, three, 4, undefined, 0);
    const across = [one, two, three].map((points) => points[2]);
    expect(across[0]).toBe(100);
    expect(new Set(across).size).toBe(3);

    for (const points of [two, three]) {
      expect(points[2]).toBe(points[4]);
      expect(Math.abs((points[2] ?? 0) - 100) % LANE_GAP).toBe(0);
      expect([points[0], points[6]]).toEqual([0, 200]);
    }
  });

  it('leaves alone lines of a same channel that never run side by side', () => {
    const lanes = new Lanes();
    const below = route(1_000);
    lanes.place(0, route(0), 4, undefined, 0);
    lanes.place(1, below, 4, undefined, 0);
    expect(below[2]).toBe(100);
  });

  it('gives a lane back once its relation is none, and never goes into a table', () => {
    const lanes = new Lanes();
    lanes.place(0, route(0), 4, undefined, 0);
    lanes.remove(0);
    const next = route(0);
    lanes.place(1, next, 4, undefined, 0);
    expect(next[2]).toBe(100);

    // A table on the right of the channel: the lane is on the left
    const boxed = route(0);
    lanes.place(2, boxed, 4, new Float64Array([95, 40, 180, 160]), 1);
    expect(boxed[2]).toBeLessThan(100);
  });
});
