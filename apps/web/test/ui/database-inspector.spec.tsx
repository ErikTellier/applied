// @vitest-environment jsdom
// The inspector of a database page (docs/specs/database-diagram.md, item 8) over a real desk: the panels of
// a table, a column, an enum, a named type and a relation in the place of the whiteboard's sections, each
// text one step of the history once it is left, Escape giving back what it said.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { EditChange } from '../../src/board/board-editor.js';
import { newBrick } from '../../src/board/creation.js';
import type { ShownInspector } from '../../src/board/inspector-state.js';
import type { DatabaseDraft } from '../../src/database/draft.js';
import {
  addColumn,
  changeColumn,
  changeValue,
  newEnum,
  newNamedType,
  newTable,
} from '../../src/database/table-edits.js';
import { DatabasePageSections } from '../../src/ui/inspector/database/page.js';
import { InspectorPanel } from '../../src/ui/shell/inspector-panel.js';
import { opened } from '../database/open-desk.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ONE = { count: 1, locked: false } as unknown as ShownInspector;

// A page made by a draft, one of its objects selected, and its panel
async function shown(
  make: ((draft: DatabaseDraft) => string | undefined) | EditChange,
  selection = ONE,
) {
  const page = await opened();
  let key: string | undefined;

  if (typeof make === 'function') {
    page.desk.edit((draft) => {
      key = make(draft);
      return true;
    });
  } else {
    page.history.apply([make]);
    key = 'ref' in make ? make.ref : undefined;
  }

  page.selection.selectOnly(key === undefined ? [] : [key]);
  render(
    <InspectorPanel
      selection={selection}
      desk={page.desk}
      page={undefined}
      notebook={{ sections: [], pages: [] }}
      onEdit={vi.fn()}
      onMoveToPage={vi.fn()}
      onDelete={vi.fn()}
      onOrder={vi.fn()}
      orderable={() => ({ front: true, forward: true, backward: true, back: true })}
      onDone={vi.fn()}
    />,
  );
  await screen.findByRole('heading', { level: 2 });

  return page;
}

const write = (name: string, text: string, key = 'Enter'): void => {
  const field = screen.getByRole<HTMLInputElement>('textbox', { name });
  act(() => {
    field.focus();
  });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key });
};
const press = (role: string, name: string | RegExp): void => {
  fireEvent.click(screen.getByRole(role, { name }));
};

const orders = (): ReturnType<typeof newTable> =>
  addColumn(newTable('orders'), { name: 'placed_on', type: 'date' })?.table ?? newTable('orders');

describe('the inspector of a database page', () => {
  it("shows a table's own sections, each text a step once it is left", async () => {
    const { table, history, desk } = await shown((draft) =>
      draft.addTable(orders(), { x: 0, y: 0 }),
    );
    expect(screen.getByRole('heading', { name: 'orders' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Fill' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Text' })).toBeNull();

    const steps = history.undoCount;
    write('Description', 'What was bought');
    expect(table('orders')?.def.purpose).toBe('What was bought');
    expect(history.undoCount).toBe(steps + 1);
    write('Schema', 'shop', 'Escape');
    expect(table('orders')?.def.schema).toBe('');
    write('Schema', 'shop');
    press('button', 'Planned');
    press('button', 'Colour Green');
    press('button', 'Keys and links');
    expect(table('orders')).toMatchObject({
      color: 3,
      def: { schema: 'shop', state: 'planned', level: 'keys' },
    });
    press('button', 'Shown as the page');
    expect(table('orders')?.def.level).toBeNull();
    // A press on a column of the list selects it on the board
    press('button', /^placed_on/);
    expect(desk.get().column).toBe(2);
    expect(screen.getByText('Column of orders')).toBeTruthy();
  });

  it('gives a table its indexes, their condition, and its rules', async () => {
    const { table } = await shown((draft) => draft.addTable(orders(), { x: 0, y: 0 }));
    press('button', 'Add an index');
    press('button', 'id');
    press('switch', 'Unique');
    write('Rows', 'placed_on is not null');
    press('button', 'placed_on descending');
    write('Description of the index', 'The last orders first');
    expect(table('orders')?.def.indexes).toEqual([
      {
        name: '',
        unique: true,
        constraint: false,
        columns: [2, 1],
        descending: [2],
        condition: 'placed_on is not null',
        purpose: 'The last orders first',
      },
    ]);
    // A rule that says nothing is not one yet
    press('button', 'index on placed_on, id');
    press('button', 'Add a rule');
    expect(table('orders')?.def.rules).toEqual([]);
    write('New rule', 'a sent order has a date');
    press('button', 'rule a sent order has a date');
    write('Name', 'sent');
    expect(table('orders')?.def.rules).toEqual([
      { name: 'sent', check: 'a sent order has a date', purpose: '' },
    ]);
    press('button', 'Delete rule sent');
    expect(table('orders')?.def.rules).toEqual([]);
  });

  it('shows the column selected in its table', async () => {
    const {
      table,
      desk,
      press: hold,
      key,
    } = await shown((draft) => draft.addTable(orders(), { x: 0, y: 0 }));
    expect(hold(60, 10)).toBe(false);
    act(() => {
      desk.open({ of: 'column', key: desk.get().target?.key ?? '', column: 2 });
      desk.giveUp();
    });
    expect(screen.getByRole('heading', { name: 'placed_on' })).toBeTruthy();
    expect(screen.getByText('Column of orders')).toBeTruthy();
    write('Default', 'today');
    write('Check', 'not in the future');
    press('button', 'May be empty');
    press('button', /^Type/);
    press('menuitemradio', 'timestamptz');
    expect(table('orders')?.def.columns[1]).toMatchObject({
      default: 'today',
      check: 'not in the future',
      empty: true,
      type: 'timestamptz',
    });
    press('button', 'Move up (Alt+Up)');
    expect(table('orders')?.def.columns.map(({ id }) => id)).toEqual([2, 1]);
    act(() => {
      key('Escape');
    });
    expect(screen.getByRole('heading', { name: 'orders' })).toBeTruthy();
  });

  it("keeps what an enum's value means when it is named again", async () => {
    const { tables } = await shown((draft) =>
      draft.addType(changeValue(newEnum('state'), 0, { name: 'open' }), { x: 0, y: 0 }),
    );
    press('button', 'value open');
    write('Description of value open', 'Nobody deals with it');
    write('Name', 'new');
    press('button', 'Add a value');
    write('New value', 'closed');
    expect([...tables.model.types.values()][0]?.def).toMatchObject({
      values: [
        { name: 'new', purpose: 'Nobody deals with it' },
        { name: 'closed', purpose: '' },
      ],
    });
  });

  it('says what a named type is made of', async () => {
    const { tables } = await shown((draft) => draft.addType(newNamedType('email'), { x: 0, y: 0 }));
    press('button', /^Type/);
    press('menuitemradio', 'varchar');
    write('Size', '254');
    write('Rule', 'has an @');
    expect([...tables.model.types.values()][0]?.def).toMatchObject({
      type: 'varchar',
      size: '254',
      check: 'has an @',
    });
  });

  it('says how a relation joins two tables', async () => {
    const { tables } = await shown((draft) => {
      const from = draft.addTable(orders(), { x: 400, y: 0 });
      const to = draft.addTable(newTable('customers'), { x: 0, y: 0 });
      return draft.relate({ table: from }, { table: to });
    });
    const relation = () => [...tables.model.relations.values()][0]?.def;
    expect(screen.getByRole('heading', { name: 'orders to customers' })).toBeTruthy();
    press('button', /^On delete/);
    press('menuitemradio', 'Empties the column');
    expect(relation()?.onDelete).toBe('setNull');
    // Nothing guarantees it: a deletion does nothing there
    press('switch', 'Enforced');
    expect(relation()).toMatchObject({ unenforced: true, onDelete: '' });
    press('button', 'One to one');
    expect(relation()?.fromEnd).toBe('one');
    press('button', /^Column of orders/);
    press('menuitemradio', 'placed_on');
    expect(relation()?.pairs).toEqual([[2, 1]]);
  });

  it("shows a group's own sections in the place of a frame's, each change a step", async () => {
    const { tables, history, desk } = await shown({
      op: 'create',
      ref: 'g1',
      brick: {
        ...newBrick({ x: 0, y: 0 }, { x: 400, y: 300 }, true, SHAPE_FRAME),
        text: 'Sales',
        definition: '{"kind":"group"}',
      },
    });
    expect(screen.getByRole('heading', { name: 'Sales' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Fill' })).toBeNull();
    const group = () => [...tables.model.groups.values()][0];
    const steps = history.undoCount;
    write('Name', 'Shop');
    write('Description', 'What is sold');
    press('button', 'Planned');
    expect(group()).toMatchObject({
      name: 'Shop',
      def: { purpose: 'What is sold', state: 'planned' },
    });
    expect(history.undoCount).toBe(steps + 3);
    // An enum it holds is listed with it, as its tables are
    act(() => {
      desk.edit((draft) => draft.addType(newEnum('states'), { x: 40, y: 60 }) !== '');
    });
    expect(await screen.findByRole('region', { name: 'Types' })).toBeTruthy();
    // Its keys are the board's: a letter typed is no column's
    expect(desk.get().target?.kind).toBe('group');
  });

  it('sends the relation of a column to another table, and removes it', async () => {
    const { tables, desk } = await shown((draft) => {
      const from = draft.addTable(orders(), { x: 400, y: 0 });
      const to = draft.addTable(newTable('customers'), { x: 0, y: 0 });
      draft.addTable(newTable('sites'), { x: 0, y: 400 });
      draft.relate({ table: from }, { table: to }, { onDelete: 'cascade', purpose: 'Who paid' });
      return from;
    });
    const relations = () => [...tables.model.relations.values()].map(({ def }) => def);
    const pointing = relations()[0]?.pairs[0]?.[0] ?? 0;
    act(() => {
      desk.selectColumn(pointing);
    });
    press('button', /^Goes to/);
    press('menuitemradio', 'sites.id');
    // What was said of it is kept
    expect(relations()).toMatchObject([
      { pairs: [[pointing, 1]], onDelete: 'cascade', purpose: 'Who paid' },
    ]);
    const to = [...tables.model.relations.values()][0]?.to ?? '';
    expect(tables.model.tables.get(to)?.def.name).toBe('sites');
    press('button', 'Remove the relation');
    expect(relations()).toEqual([]);
  });
});

describe('the panel of the page', () => {
  it('chooses what is shown of the tables, arranges them, and goes to what is to check', async () => {
    const { desk, tables } = await opened();
    desk.edit((draft) => {
      const keyless = changeColumn(newTable('events'), 1, { key: false });
      draft.addTable({ ...keyless, state: 'planned' }, { x: 0, y: 0 });
      return true;
    });
    const mark = { rule: 'noKey', text: 'events has no key', underlined: true, brick: 1 };
    const more = {
      rule: 'noPurpose',
      text: 'events is not described',
      underlined: false,
      brick: 1,
    };
    const [setLevel, showOnly, arrange, goToMark] = [
      vi.spyOn(desk, 'setLevel').mockReturnValue(undefined),
      vi.spyOn(desk, 'showOnly').mockReturnValue(undefined),
      vi.spyOn(desk, 'arrange').mockResolvedValue(undefined),
      vi.spyOn(desk, 'goToMark').mockReturnValue(undefined),
    ];
    vi.spyOn(desk, 'nameOfMark').mockReturnValue('events');
    const state = {
      ...desk.get(),
      model: tables.model,
      marks: [mark, more],
      states: { planned: 1, remove: 0 },
    };
    render(<DatabasePageSections desk={desk} state={state} />);

    press('button', 'Keys and links');
    expect(setLevel).toHaveBeenCalledWith('keys');
    press('button', 'What is planned');
    expect(showOnly).toHaveBeenCalledWith('planned');
    press('button', 'All of them');
    expect(showOnly).toHaveBeenLastCalledWith(undefined);
    press('button', 'Arrange');
    expect(arrange).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Arrange' }).disabled).toBe(
        false,
      );
    });

    // The slip in a line of its own, in a word; what is only not described is folded, counted
    const line = screen.getByRole('button', { name: 'events has no key' });
    expect(line.textContent).toBe('eventsno key');
    fireEvent.click(line);
    expect(goToMark).toHaveBeenCalledWith(mark);
    expect(screen.queryByRole('button', { name: 'events is not described' })).toBeNull();
    press('button', /^Not described/);
    press('button', 'events is not described');
    expect(goToMark).toHaveBeenLastCalledWith(more);
  });

  it('leaves out what a page has nothing of', async () => {
    const { desk } = await opened();
    render(<DatabasePageSections desk={desk} state={desk.get()} />);
    expect(screen.getByRole('region', { name: 'Tables' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'To check' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'What is planned' })).toBeNull();
  });
});
