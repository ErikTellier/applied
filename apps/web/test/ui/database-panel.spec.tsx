// @vitest-environment jsdom
// A Database page's side panel and selection tabs (docs/specs/database-editor.md, items 12, 18 and
// 19), driven through a fake DatabaseEditing: a column's type picked from the combobox, its
// parameters, its switches and its name refused when taken; columns and enum values reordered by
// their handles; a relation's cardinality, actions, swap and constraint; an enum's values added
// by Enter and removed by Backspace; every change one edit (one undo step).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import {
  isIntegerType,
  parseType,
  typeOptions,
  writeType,
} from '../../src/ui/database-panel/column-type.js';
import { databaseTabName } from '../../src/ui/database-panel/database-actions.js';
import {
  DatabasePanel,
  NOTHING_SELECTED,
  type ColumnFocus,
} from '../../src/ui/database-panel/database-panel.js';
import { fakeDatabase, type FakeDatabase } from '../../src/ui/database-panel/fake-database.js';
import { DatabaseTabPanel } from '../../src/ui/database-tab.js';
import type { PageChecked } from '../../src/api/notebook.js';
import { checksOf } from '../../src/diagrams/database-checks.js';

afterEach(() => {
  cleanup();
});

// The panel on a fake page, on its selection tab
function Panel({
  db,
  problems = [],
  focusColumn,
  onClose = () => undefined,
}: {
  db: FakeDatabase;
  problems?: PageChecked['problems'];
  focusColumn?: ColumnFocus;
  onClose?: () => void;
}): ReactElement {
  return (
    <DatabasePanel
      editing={db.editing}
      actions={db.actions}
      checked={{
        problems,
        ignored: [],
        counts: { error: problems.length, warning: 0, hint: 0, ignored: 0 },
      }}
      checks={checksOf(undefined)}
      onChecks={() => undefined}
      onPickProblem={() => undefined}
      tab="selection"
      onTab={() => undefined}
      onClose={onClose}
      focusColumn={focusColumn}
    />
  );
}

// A table's column by name, from the fake page
const columnOf = (db: FakeDatabase, table: string, name: string) =>
  db.editing.table(table)?.columns.find((column) => column.name === name);

// A drag from a handle onto a row, its upper half (jsdom's boxes are empty: the top)
const dataTransfer = { setData: () => undefined, effectAllowed: 'move' };
function drag(handle: Element, onto: Element): void {
  fireEvent.dragStart(handle, { dataTransfer });
  fireEvent.dragOver(onto, { dataTransfer, clientY: -1 });
  fireEvent.drop(onto, { dataTransfer });
}

describe('column types', () => {
  it('reads and writes a type with its parameters and array', () => {
    expect(parseType('varchar(80)')).toEqual({
      base: 'varchar',
      length: '80',
      precision: '',
      scale: '',
      array: false,
    });
    expect(parseType('numeric(10, 2)[]')).toMatchObject({
      base: 'numeric',
      precision: '10',
      scale: '2',
      array: true,
    });
    expect(
      writeType({ base: 'numeric', length: '', precision: '10', scale: '2', array: false }),
    ).toBe('numeric(10,2)');
    expect(writeType({ base: 'text', length: '', precision: '', scale: '', array: true })).toBe(
      'text[]',
    );
  });

  it('knows the integer types', () => {
    expect(isIntegerType('bigint')).toBe(true);
    expect(isIntegerType('uuid')).toBe(false);
    expect(isIntegerType('int[]')).toBe(false);
  });

  it('offers the SQL types and the enums, those starting with the text first', () => {
    const enums = [{ key: '#4', name: 'order_status' }];
    const names = (typed: string): string[] =>
      typeOptions(enums, typed).map((option) => option.name);

    expect(names('te')[0]).toBe('text');
    expect(names('te')).toContain('integer');
    expect(names('int').slice(0, 3)).toEqual(['int', 'integer', 'interval']);
    expect(names('stat')).toEqual(['order_status']);
    expect(typeOptions(enums, 'order')[0]?.enumKey).toBe('#4');
  });

  it('names the ribbon tab of each selection', () => {
    expect(databaseTabName({ kind: 'none' })).toBeUndefined();
    expect(databaseTabName({ kind: 'tables', keys: ['#1'] })).toBe('Table');
    expect(databaseTabName({ kind: 'tables', keys: ['#1', '#2'] })).toBe('Selection');
    expect(databaseTabName({ kind: 'columns', table: '#1', ids: [2] })).toBe('Column');
    expect(databaseTabName({ kind: 'mixed', count: 3 })).toBe('Selection');
  });
});

describe('DatabasePanel', () => {
  it('says what to select when nothing is, and closes by its ×', () => {
    const db = fakeDatabase();
    const onClose = vi.fn();
    render(<Panel db={db} onClose={onClose} />);

    expect(screen.getByText(NOTHING_SELECTED)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close the panel (Ctrl+.)' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows a table: its name refused when another table has it, its colour and icon', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#2'] });
    });
    render(<Panel db={db} />);
    const name = screen.getByRole('textbox', { name: 'Name' });

    fireEvent.change(name, { target: { value: 'customers' } });
    expect(screen.getByRole('alert').textContent).toBe('A table named customers exists');
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(db.edits).toEqual([]);

    fireEvent.change(name, { target: { value: 'purchases' } });
    fireEvent.blur(name);
    expect(db.editing.table('#2')?.name).toBe('purchases');

    fireEvent.click(screen.getByRole('button', { name: 'Green' }));
    expect(db.editing.colorOf('#2')).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'Icon: Tag' }));
    expect(db.editing.table('#2')?.icon).toBe('tag');
    expect(db.edits).toEqual(['setTable #2', 'setColor #2', 'setTable #2']);
  });

  it('lists the columns, opens one by a click, and adds one with its name selected', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#2'] });
    });
    render(<Panel db={db} />);
    const list = screen.getByRole('list', { name: 'Columns' });

    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(within(list).getByRole('button', { name: /^total/ }));
    expect(db.editing.selection()).toEqual({ kind: 'columns', table: '#2', ids: [4] });
    expect(screen.getByRole('group', { name: 'Column total' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ Add column' }));
    expect(columnOf(db, '#2', 'column_1')?.id).toBe(5);
    const name = within(screen.getByRole('group', { name: 'Column column_1' })).getByRole(
      'textbox',
      { name: 'Name' },
    );
    expect(document.activeElement).toBe(name);
  });

  it('picks a type from the combobox, filtered as it is typed, with the arrows and Enter', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#2', ids: [2] });
    });
    render(<Panel db={db} />);
    const column = screen.getByRole('group', { name: 'Column customer_id' });
    const type = within(column).getByRole('combobox', { name: 'Type' });

    fireEvent.focus(type);
    fireEvent.change(type, { target: { value: 'var' } });
    const options = within(screen.getByRole('listbox', { name: 'Types' })).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['varchar', 'varbinary']);
    fireEvent.keyDown(type, { key: 'Enter' });
    expect(columnOf(db, '#2', 'customer_id')?.type).toBe('varchar');

    // Its length, under it
    const length = screen.getByRole('textbox', { name: 'Length' });
    fireEvent.change(length, { target: { value: '80' } });
    fireEvent.keyDown(length, { key: 'Enter' });
    expect(columnOf(db, '#2', 'customer_id')?.type).toBe('varchar(80)');

    // An enum of the page, picked by ↓ among those containing the text
    fireEvent.focus(type);
    fireEvent.change(type, { target: { value: 'stat' } });
    expect(
      within(screen.getByRole('listbox', { name: 'Types' })).getByRole('option').textContent,
    ).toBe('order_statusenum');
    fireEvent.keyDown(type, { key: 'ArrowDown' });
    fireEvent.keyDown(type, { key: 'Enter' });
    expect(columnOf(db, '#2', 'customer_id')?.type).toBe('order_status');
    expect(screen.getByLabelText('Values of order_status').textContent).toBe('pendingpaidshipped');
    expect(db.edits).toEqual(['setTable #2', 'setTable #2', 'setTable #2']);
  });

  it('sets a column precision and scale, and refuses a name its table has', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#2', ids: [4] });
    });
    render(<Panel db={db} />);

    const column = screen.getByRole('group', { name: 'Column total' });
    expect(within(column).getByRole<HTMLInputElement>('textbox', { name: 'Precision' }).value).toBe(
      '10',
    );
    const scale = screen.getByRole('textbox', { name: 'Scale' });
    fireEvent.change(scale, { target: { value: '4' } });
    fireEvent.blur(scale);
    expect(columnOf(db, '#2', 'total')?.type).toBe('numeric(10,4)');

    const name = within(column).getByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'status' } });
    expect(screen.getByRole('alert').textContent).toBe('A column named status exists');
    fireEvent.blur(name);
    expect(columnOf(db, '#2', 'total')).toBeDefined();
    expect(db.edits).toEqual(['setTable #2']);
  });

  it('sets the switches: a key is not null, auto-increment is for integers alone', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#2', ids: [2] });
    });
    render(<Panel db={db} />);
    const modifiers = screen.getByRole('group', { name: 'Modifiers' });
    const button = (name: string) => within(modifiers).getByRole('button', { name });

    fireEvent.click(button('Unique'));
    expect(columnOf(db, '#2', 'customer_id')?.unique).toBe(true);
    fireEvent.click(button('Key'));
    expect(columnOf(db, '#2', 'customer_id')).toMatchObject({ pk: true, notNull: true });
    expect((button('Not null') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('Array'));
    expect(columnOf(db, '#2', 'customer_id')?.type).toBe('uuid[]');

    const increment = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Auto-increment' });
    expect(increment.disabled).toBe(true);
    expect(increment.value).toBe('');
    expect(increment.textContent).toBe('Integer types only');
    expect(db.edits).toHaveLength(3);
  });

  it('sets an integer column auto-increment, which takes the default off', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#3', ids: [3] });
    });
    render(<Panel db={db} />);

    const fallback = screen.getByRole('textbox', { name: 'Default' });
    fireEvent.change(fallback, { target: { value: '1' } });
    fireEvent.blur(fallback);
    expect(columnOf(db, '#3', 'quantity')?.default).toBe('1');

    fireEvent.change(screen.getByRole('combobox', { name: 'Auto-increment' }), {
      target: { value: 'serial' },
    });
    expect(columnOf(db, '#3', 'quantity')).toMatchObject({ increment: 'serial', default: null });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Default' }).disabled).toBe(true);
  });

  it('opens the column the engine asks for, its name selected, and folds it by Escape', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#1', ids: [3] });
    });
    const { rerender } = render(<Panel db={db} />);

    rerender(<Panel db={db} focusColumn={{ table: '#1', id: 3 }} />);
    const name = within(
      screen.getByRole('group', { name: 'Column name' }),
    ).getByRole<HTMLInputElement>('textbox', {
      name: 'Name',
    });
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe('name');

    fireEvent.keyDown(name, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Column name' })).toBeNull();
    expect(db.editing.selection()).toEqual({ kind: 'columns', table: '#1', ids: [3] });
  });

  it('reorders the columns by their handles, and by Alt+↑', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#2'] });
    });
    render(<Panel db={db} />);
    const rows = () =>
      within(screen.getByRole('list', { name: 'Columns' })).getAllByRole('listitem');
    const order = () => db.editing.table('#2')?.columns.map((column) => column.name);

    drag(screen.getByRole('button', { name: /^Move total/ }), rows()[1] as Element);
    expect(order()).toEqual(['id', 'total', 'customer_id', 'status']);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Move status/ }), {
      key: 'ArrowUp',
      altKey: true,
    });
    expect(order()).toEqual(['id', 'total', 'status', 'customer_id']);
    expect(db.edits).toEqual(['setTable #2', 'setTable #2']);
  });

  it('edits a relation: cardinality, actions, constraint name, swap and its ends', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'relation', key: '#6' });
    });
    render(<Panel db={db} />);

    expect(screen.getByText('orders.customer_id → customers.id')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1:1' }));
    expect(db.editing.relationEnds('#6')?.cardinality).toBe('1:1');

    fireEvent.change(screen.getByRole('combobox', { name: 'On delete' }), {
      target: { value: 'cascade' },
    });
    expect(db.editing.relation('#6')?.onDelete).toBe('cascade');

    const constraint = screen.getByRole('textbox', { name: 'Constraint name' });
    fireEvent.change(constraint, { target: { value: 'orders_customer_fk' } });
    fireEvent.keyDown(constraint, { key: 'Enter' });
    expect(db.editing.relation('#6')?.name).toBe('orders_customer_fk');

    fireEvent.change(screen.getByRole('combobox', { name: 'From: orders' }), {
      target: { value: '3' },
    });
    expect(db.editing.relation('#6')?.from).toBe(3);

    fireEvent.click(screen.getByRole('button', { name: '⇄ Swap direction' }));
    expect(db.editing.relationEnds('#6')).toMatchObject({ from: '#1', to: '#2' });
    expect(db.edits).toEqual([
      'setRelation #6',
      'setRelation #6',
      'setRelation #6',
      'setRelation #6',
      'swapRelation #6',
    ]);
  });

  it('offers a join table for a many-to-many, and deletes a relation', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'relation', key: '#6' });
    });
    render(<Panel db={db} />);

    fireEvent.click(screen.getByRole('button', { name: 'N:N' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make a join table' }));
    expect(db.edits.at(-1)).toBe('makeJoinTable #6');
    fireEvent.click(screen.getByRole('button', { name: 'Delete relation' }));
    expect(db.editing.relation('#6')).toBeUndefined();
  });

  it("edits an enum's values: Enter adds one, Backspace in an empty one removes it", () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'enum', key: '#4' });
    });
    render(<Panel db={db} />);
    const values = () => db.editing.enumeration('#4')?.values.map((value) => value.name);

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Value 1' }), { key: 'Enter' });
    expect(values()).toEqual(['pending', 'value_1', 'paid', 'shipped']);
    const added = screen.getByRole<HTMLInputElement>('textbox', { name: 'Value 2' });
    expect(document.activeElement).toBe(added);

    fireEvent.change(added, { target: { value: 'checked' } });
    fireEvent.blur(added);
    expect(values()).toEqual(['pending', 'checked', 'paid', 'shipped']);

    const third = screen.getByRole('textbox', { name: 'Value 3' });
    fireEvent.change(third, { target: { value: '' } });
    fireEvent.keyDown(third, { key: 'Backspace' });
    expect(values()).toEqual(['pending', 'checked', 'shipped']);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Value 2' }));

    const note = screen.getByRole('textbox', { name: 'Note of shipped' });
    fireEvent.change(note, { target: { value: 'On its way' } });
    fireEvent.blur(note);
    expect(db.editing.enumeration('#4')?.values[2]).toEqual({
      name: 'shipped',
      note: 'On its way',
    });
    expect(db.edits).toEqual(['setEnum #4', 'setEnum #4', 'setEnum #4', 'setEnum #4']);
  });

  it("reorders an enum's values and lists the columns typed with it", () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'enum', key: '#4' });
    });
    render(<Panel db={db} />);
    const rows = within(screen.getByRole('list', { name: 'Values' })).getAllByRole('listitem');
    drag(rows[2]?.querySelector('.dbp-handle') ?? document.body, rows[0] ?? document.body);
    expect(db.editing.enumeration('#4')?.values.map((value) => value.name)).toEqual([
      'shipped',
      'pending',
      'paid',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'orders.status' }));
    expect(db.editing.selection()).toEqual({ kind: 'columns', table: '#2', ids: [3] });
  });

  it('shows a group: its name, its tables taken out, Ungroup', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'group', key: '#5' });
    });
    render(<Panel db={db} />);

    const name = screen.getByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'Sales' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(db.actions.groupName?.('#5')).toBe('Sales');

    fireEvent.click(screen.getByRole('button', { name: 'Take order_lines out of the group' }));
    expect(db.actions.groupTables?.('#5')).toEqual(['#2']);
    fireEvent.click(screen.getByRole('button', { name: 'Ungroup' }));
    expect(db.edits.at(-1)).toBe('ungroup #5');
  });

  it('shows several tables: their count and their colour set together', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#1', '#3'] });
    });
    render(<Panel db={db} />);

    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Amber' }));
    expect([db.editing.colorOf('#1'), db.editing.colorOf('#3')]).toEqual([4, 4]);
  });
});

describe('DatabaseTabPanel', () => {
  // The ribbon's tab on a fake page
  function tab(db: FakeDatabase) {
    const onFocus = vi.fn();
    const onOpenColumn = vi.fn();
    render(
      <DatabaseTabPanel
        editing={db.editing}
        actions={db.actions}
        onFocus={onFocus}
        onOpenColumn={onOpenColumn}
        onDone={() => undefined}
      />,
    );

    return { onFocus, onOpenColumn };
  }

  it("toggles the columns' modifiers and moves them", () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'columns', table: '#1', ids: [2, 3] });
    });
    const { onOpenColumn } = tab(db);
    const key = screen.getByRole('button', { name: 'Primary key (K)' });

    expect(key.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(key);
    expect(columnOf(db, '#1', 'email')?.pk && columnOf(db, '#1', 'name')?.pk).toBe(true);
    expect(key.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Unique (U)' }));
    expect(columnOf(db, '#1', 'name')?.unique).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Move up (Alt+↑)' }));
    expect(db.editing.table('#1')?.columns.map((column) => column.name)).toEqual([
      'email',
      'name',
      'id',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit (Enter)' }));
    expect(onOpenColumn).toHaveBeenCalledWith({ table: '#1', id: 2 });
    expect(db.edits).toEqual(['setTable #1', 'setTable #1', 'setTable #1']);
  });

  it('adds a column to a table, opened in the panel', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#1'] });
    });
    const { onOpenColumn } = tab(db);

    fireEvent.click(screen.getByRole('button', { name: 'Add column (Enter)' }));
    expect(columnOf(db, '#1', 'column_1')?.id).toBe(4);
    expect(onOpenColumn).toHaveBeenCalledWith({ table: '#1', id: 4 });
    expect(db.editing.selection()).toEqual({ kind: 'columns', table: '#1', ids: [4] });
  });

  it('names its buttons with their keys, and sets a table name through the panel', () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'tables', keys: ['#1'] });
    });
    const { onFocus } = tab(db);

    fireEvent.click(screen.getByRole('button', { name: 'Name (F2)' }));
    expect(onFocus).toHaveBeenCalledWith('name');
    expect(
      screen.getByRole('button', { name: 'Colour: Violet' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: 'Delete table (Delete)' })).toBeTruthy();
  });

  it("sets a relation's cardinality and its On delete from the menu", () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'relation', key: '#7' });
    });
    tab(db);

    fireEvent.click(screen.getByRole('button', { name: '1:N' }));
    expect(db.editing.relationEnds('#7')?.cardinality).toBe('1:N');
    fireEvent.click(screen.getByRole('button', { name: 'On delete' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restrict' }));
    expect(db.editing.relation('#7')?.onDelete).toBe('restrict');
    fireEvent.click(screen.getByRole('button', { name: 'Swap direction' }));
    expect(db.editing.relationEnds('#7')).toMatchObject({ from: '#2', to: '#3' });
  });

  it("adds an enum's value and asks the panel to select it", () => {
    const db = fakeDatabase();
    act(() => {
      db.select({ kind: 'enum', key: '#4' });
    });
    const { onFocus } = tab(db);

    fireEvent.click(screen.getByRole('button', { name: 'Add value' }));
    expect(db.editing.enumeration('#4')?.values.at(-1)?.name).toBe('value_1');
    expect(onFocus).toHaveBeenCalledWith('lastValue');
  });
});
