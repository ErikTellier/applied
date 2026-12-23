// A page's database on the board's own editor and history (src/database/board-database.ts), the server
// answered for: what the page holds follows the bricks whoever changes them, each edit is one step, and
// a table deleted takes its relations and gets them back.
import { writeDefinition } from '@applied/contracts/database';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { BoardDatabase } from '../../src/database/board-database.js';
import type { DatabaseModel } from '../../src/database/model.js';
import { changeColumn, newTable } from '../../src/database/table-edits.js';

const read = (tables: object[] = []) => ({
  seq: 0,
  level: 'all',
  tables,
  types: [],
  groups: [],
  relations: [],
  marks: [],
});

function shown(tables?: object[]) {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(read(tables))));
  const live = new LiveLayer();
  const editor = new BoardEditor(live, () => new Promise(() => undefined));
  const history = new History(editor);
  let made = 0;
  const ref = (): string => `n${String((made += 1))}`;
  const reached: string[] = [];
  const database = new BoardDatabase({
    editor,
    live,
    apply: (changes) => {
      history.apply(changes);
    },
    ref,
    reach: (key) => {
      reached.push(key);
      return Promise.resolve(false);
    },
    redraw: () => undefined,
    setLevel: () => undefined,
    saved: () => Promise.resolve(),
    go: () => undefined,
  });
  editor.onChange = () => {
    database.changed();
  };
  const revert = (which: 'undo' | 'redo'): void => {
    editor.apply(history[which](ref)?.changes ?? [], true);
  };
  database.show({ id: 1, region: 0 });

  return { editor, history, database, revert, reached };
}

const names = ({ tables }: DatabaseModel): string[] =>
  [...tables.values()].map(({ def }) => def.name).sort();

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BoardDatabase', () => {
  it('makes tables and a relation in one step, undone and redone whole', async () => {
    const { database, history, revert } = shown();
    await database.ready;
    const done = await database.edit((draft) => {
      const customers = draft.addTable(newTable('customers'), { x: 0, y: 0 });
      const orders = draft.addTable(newTable('orders'), { x: 400, y: 0 });
      return draft.relate({ table: orders }, { table: customers }) !== undefined;
    });
    expect(done).toBe(true);
    expect(history.undoCount).toBe(1);
    expect(names(database.model)).toEqual(['customers', 'orders']);
    expect(database.model.relations.size).toBe(1);

    revert('undo');
    expect(names(database.model)).toEqual([]);
    expect(database.model.relations.size).toBe(0);
    revert('redo');
    expect(names(database.model)).toEqual(['customers', 'orders']);
    const [relation] = database.model.relations.values();
    expect(database.model.tables.get(relation?.from ?? '')?.def.name).toBe('orders');
  });

  it('deletes the relations of a table deleted by any means, and gives them back', async () => {
    const { database, editor, history, revert } = shown();
    await database.ready;
    await database.edit((draft) => {
      const customers = draft.addTable(newTable('customers'), { x: 0, y: 0 });
      const orders = draft.addTable(newTable('orders'), { x: 400, y: 0 });
      draft.relate({ table: orders }, { table: customers });
      return true;
    });
    const [customers] = database.model.tables.keys();
    // As the Delete key does it, knowing nothing of tables
    history.apply([{ op: 'delete', id: customers ?? '' }]);
    expect(names(database.model)).toEqual(['orders']);
    expect(editor.arrows.relationKeys()).toEqual([]);

    revert('undo');
    expect(names(database.model)).toEqual(['customers', 'orders']);
    const [relation] = database.model.relations.values();
    expect(database.model.tables.get(relation?.to ?? '')?.def.name).toBe('customers');
  });

  it('leaves to its table a relation put back with it, once undone or redone', async () => {
    const { database, history } = shown();
    await database.ready;
    const made: string[] = [];
    await database.edit((draft) => {
      const customers = draft.addTable(newTable('customers'), { x: 0, y: 0 });
      made.push(customers, draft.addTable(newTable('orders'), { x: 400, y: 0 }));
      return true;
    });
    const [customers = '', orders = ''] = made;
    await database.edit(
      (draft) => draft.relate({ table: orders }, { table: customers }) !== undefined,
    );
    expect(history.undoCount).toBe(2);
    const [relation = ''] = database.model.relations.keys();
    // The column it made is its table's: the table alone is then selected, with its panel
    expect(database.reverted([orders, relation])).toEqual([orders]);
    expect(database.reverted([relation])).toEqual([relation]);
  });

  it('knows the tables the page does not hold, and asks for one before it changes it', async () => {
    const def = newTable('customers');
    const { database, reached } = shown([
      {
        id: 7,
        x: 9000,
        y: 0,
        width: 236,
        height: 88,
        color: 2,
        parent: null,
        locked: false,
        definition: writeDefinition(def),
      },
    ]);
    await database.ready;
    expect(names(database.model)).toEqual(['customers']);
    const copy = { x: 0, y: 0, definition: writeDefinition(def) };
    const landed = database.land([{ op: 'create', ref: 'c', brick: copy as never }]);
    expect(landed[0]).toMatchObject({
      brick: { definition: writeDefinition(newTable('x', [])).replace('"x"', '"customers_2"') },
    });

    const done = await database.edit((draft) => {
      draft.setTable('#7', changeColumn(def, 1, { name: 'number' }));
      return true;
    });
    expect([done, reached]).toEqual([false, ['#7']]);
  });

  it('gives up an edit that says so, or that the board refuses', async () => {
    const { database, history } = shown();
    await database.ready;
    expect(await database.edit(() => false)).toBe(false);
    const huge = { ...newTable('a'), purpose: 'x'.repeat(200_000) };
    expect(await database.edit((draft) => draft.addTable(huge, { x: 0, y: 0 }) !== '')).toBe(false);
    expect(history.undoCount).toBe(0);
  });
});

describe('a page changed elsewhere', () => {
  const stored = (id: number, name: string): object => ({
    id,
    x: 0,
    y: 0,
    width: 236,
    height: 88,
    color: 0,
    parent: null,
    locked: false,
    definition: writeDefinition(newTable(name)),
  });
  const answer = (seq: number, tables: object[]): void => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ ...read(tables), seq })));
  };

  it('is read again once baked, what is gone dropped, an older answer left aside', async () => {
    const { database } = shown([stored(7, 'customers')]);
    await database.ready;
    answer(4, [stored(8, 'orders')]);
    database.described(5);
    await new Promise((resolve) => setTimeout(resolve));
    expect(names(database.model)).toEqual(['customers']);

    answer(5, [stored(8, 'orders')]);
    database.described(5);
    await vi.waitFor(() => {
      expect(names(database.model)).toEqual(['orders']);
    });
    // Nothing baked since: not read again
    answer(6, []);
    database.described(5);
    await new Promise((resolve) => setTimeout(resolve));
    expect(names(database.model)).toEqual(['orders']);
  });
});
