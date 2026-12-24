// @vitest-environment jsdom
// The panels of what a database does and of who may touch it (docs/specs/database-behaviour.md, step BE3) over a real
// desk: a table's triggers, its access, its rows and its key; a view; the page's roles, functions, schemas and
// extensions; from a function to its triggers and back. Each change is one step of the history, and one that
// cannot be shows what was.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { PageDef, TableDef } from '@applied/contracts/database';
import {
  addFunction,
  addPolicy,
  addRole,
  addTrigger,
  grant,
  newView,
} from '../../src/database/behaviour-edits.js';
import type { DatabaseDraft } from '../../src/database/draft.js';
import { addColumn, changeColumn, newTable, setIndex } from '../../src/database/table-edits.js';
import { calledAs, listedFunctions, roleSays } from '../../src/ui/inspector/database/behaviour.js';
import type { OpenDesk } from '../database/open-desk.js';
import { press, shown, write } from './open-panel.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const loans = (): TableDef => {
  const table = addColumn(newTable('loan'), { name: 'due_on', type: 'date' })?.table;
  return addColumn(table ?? newTable('loan'), { name: 'back_at' })?.table ?? newTable('loan');
};

// A page with two roles and a function, its table selected
const withPage = (
  make: (draft: DatabaseDraft) => string | undefined,
): ((draft: DatabaseDraft) => string | undefined) => {
  return (draft) => {
    let page = addRole(draft.page, { name: 'desk' })?.page ?? draft.page;
    page = addRole(page, { name: 'report' })?.page ?? page;
    draft.setPage(addFunction(page, { name: 'refuse' })?.page ?? page);
    return make(draft);
  };
};
const loanPage = withPage((draft) => draft.addTable(loans(), { x: 0, y: 0 }));

const steps = async (page: OpenDesk, count: number, make: () => void): Promise<void> => {
  const before = page.history.undoCount;
  make();
  await waitFor(() => {
    expect(page.history.undoCount).toBe(before + count);
  });
};
const pageOf = (page: OpenDesk): PageDef => page.tables.model.page;

describe('the panel of a table', () => {
  it('adds a trigger by its name, open, and edits it a step at a time', async () => {
    const page = await shown(loanPage);
    const trigger = () => page.table('loan')?.def.triggers[0];
    await steps(page, 1, () => {
      press('button', 'Add a trigger');
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'New trigger' }));
      write('New trigger', 'no_delete');
    });
    expect(screen.queryByRole('textbox', { name: 'New trigger' })).toBeNull();
    expect(trigger()).toMatchObject({ name: 'no_delete', events: ['insert'], after: false });

    await steps(page, 5, () => {
      write('Description of trigger no_delete', 'A loan is never deleted');
      press('button', 'Deleted');
      press('button', 'Added');
      press('button', 'After the change');
      write('Only when of trigger no_delete', 'back_at is null');
    });
    expect(trigger()).toMatchObject({
      purpose: 'A loan is never deleted',
      events: ['delete'],
      after: true,
      condition: 'back_at is null',
    });

    // The last change that sets it off stays: a trigger set off by nothing is none
    await steps(page, 0, () => {
      press('button', 'Deleted');
    });
    expect(screen.getByRole('button', { name: 'Deleted' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // Columns are said of a change alone
    expect(screen.queryByRole('button', { name: /^Columns:/u })).toBeNull();
    press('button', 'Changed');
    press('button', 'Columns: Any');
    fireEvent.click(
      screen.getAllByRole('button', { name: 'due_on' }).at(-1) ?? document.createElement('i'),
    );
    expect(trigger()?.columns).toEqual([2]);
    expect(screen.getByRole('button', { name: 'Columns: due_on' })).toBeTruthy();

    press('button', 'Function: None yet');
    press('menuitemradio', 'refuse');
    expect(trigger()?.function).toBe('refuse');
    // Its function is the page's: nothing is selected any more
    press('button', 'Go to the function refuse');
    expect(page.desk.get().target).toBeUndefined();
    expect(screen.getByRole('textbox', { name: 'Name of function refuse' })).toBeTruthy();
    act(() => {
      page.selection.selectOnly([page.table('loan')?.key ?? '']);
    });
    press('button', 'trigger no_delete');
    act(() => {
      page.undo();
    });
    expect(screen.getByRole('button', { name: 'Function: None yet' })).toBeTruthy();
    press('button', 'Delete trigger no_delete');
    expect(page.table('loan')?.def.triggers).toEqual([]);
  });

  it('shows the old name again for one another trigger has, and makes a function with its trigger', async () => {
    const page = await shown(
      withPage((draft) => {
        const one = addTrigger(loans(), { name: 'touch' })?.table ?? loans();
        return draft.addTable(addTrigger(one, { name: 'limit' })?.table ?? one, { x: 0, y: 0 });
      }),
    );
    press('button', 'trigger limit');
    await steps(page, 0, () => {
      write('Name of trigger limit', 'touch');
    });
    expect(
      screen.getByRole<HTMLInputElement>('textbox', { name: 'Name of trigger limit' }).value,
    ).toBe('limit');

    await steps(page, 1, () => {
      press('button', /^Function: /u);
      press('menuitemradio', 'New function');
      write('New function', 'check_limit');
    });
    expect(pageOf(page).functions.map(({ name }) => name)).toEqual(['refuse', 'check_limit']);
    expect(page.table('loan')?.def.triggers[1]?.function).toBe('check_limit');
  });

  it('gives, takes and narrows what a role may do', async () => {
    const page = await shown(loanPage);
    const rights = () => page.table('loan')?.def.rights;
    press('button', 'Add a role');
    press('menuitemradio', 'desk');
    press('button', 'desk: Change');
    expect(rights()).toMatchObject([{ role: 'desk', given: ['select', 'update'] }]);

    // On two columns alone: a dot, and which
    press('button', 'rights of desk');
    press('button', 'Change, which columns');
    expect(screen.getByText('desk changes every column')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Columns desk changes' });
    fireEvent.click(group.querySelector('button') ?? group);
    expect(rights()).toMatchObject([{ partly: [{ action: 'update', columns: [2, 3] }] }]);
    expect(screen.getByRole('button', { name: 'desk: Change' }).title).toBe('Change, some columns');
    write('Description of the rights of desk', 'Lends and takes back');

    fireEvent.click(
      screen.getByRole('group', { name: 'Taken back' }).querySelectorAll('button')[3] ??
        document.body,
    );
    press('switch', 'Empty it whole');
    expect(rights()).toMatchObject([
      { purpose: 'Lends and takes back', given: ['select', 'truncate'], taken: ['delete'] },
    ]);

    // A role that is not there yet is made in the same step
    await steps(page, 1, () => {
      press('button', 'Add a role');
      press('menuitemradio', 'New role');
      write('New role', 'auditor');
    });
    expect(pageOf(page).roles.map(({ name }) => name)).toEqual(['desk', 'report', 'auditor']);
    expect(rights()?.[1]).toMatchObject({ role: 'auditor', given: ['select'] });
    press('button', 'auditor: Read');
    expect(rights()).toHaveLength(1);
  });

  it('shows what is seldom said where it is, and a revoke beside what is given on some columns', async () => {
    const page = await shown(
      withPage((draft) => {
        const seldom = grant(loans(), 'desk', 'references', 'given');
        const more = grant(seldom, 'report', 'update', { columns: [2] });
        return draft.addTable(grant(more, 'report', 'update', 'taken'), { x: 0, y: 0 });
      }),
    );
    const rights = () => page.table('loan')?.def.rights;
    const says = (name: string) => screen.getByRole('button', { name }).title;
    expect(says('desk: Point at it')).toBe('Point at it');
    expect(screen.queryByRole('button', { name: 'report: Point at it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'desk: Add triggers' })).toBeNull();
    expect(says('report: Change')).toBe('Change, some columns, taken back on the whole');

    // Each goes without the other
    press('button', 'report: Change');
    expect(rights()?.[1]).toMatchObject({ partly: [], taken: ['update'] });
    expect(says('report: Change')).toBe('Change, taken back');
    press('button', 'desk: Point at it');
    expect(rights()).toHaveLength(1);
  });

  it('filters its rows by role, by rules', async () => {
    const page = await shown(loanPage);
    const table = () => page.table('loan')?.def;
    expect(screen.queryByRole('switch', { name: 'The owner too' })).toBeNull();
    press('switch', 'Filtered by role');
    press('switch', 'The owner too');
    expect(table()).toMatchObject({ filtered: true, forced: true });
    press('button', 'Add a rule on the rows');
    write('New rule on the rows', 'own_branch');
    write('Only when of row rule own_branch', 'branch_id = mine()');
    press('button', 'Roles: Everyone');
    press('button', 'report');
    fireEvent.click(
      screen.getByRole('group', { name: 'To' }).querySelectorAll('button')[3] ?? document.body,
    );
    expect(table()?.policies).toMatchObject([
      {
        name: 'own_branch',
        using: 'branch_id = mine()',
        roles: ['report'],
        actions: ['select', 'insert', 'update'],
      },
    ]);
    press('button', 'Delete row rule own_branch');
    expect(table()?.policies).toEqual([]);
  });

  it('orders a key of several columns, and tells a constraint from an index', async () => {
    const page = await shown((draft) => {
      const table = changeColumn(loans(), 2, { key: true });
      const index = {
        name: '',
        unique: true,
        constraint: false,
        columns: [3],
        descending: [],
        condition: '',
        purpose: '',
      };
      return draft.addTable(setIndex(table, 0, index), { x: 0, y: 0 });
    });
    press('button', 'Move due_on up in the key');
    expect(page.table('loan')?.def.keyOrder).toEqual([2, 1]);
    press('button', 'index on back_at');
    press('switch', 'Constraint');
    expect(page.table('loan')?.def.indexes[0]?.constraint).toBe(true);
    // One that holds some rows alone is an index, no more
    write('Rows', 'back_at is null');
    expect(page.table('loan')?.def.indexes[0]?.constraint).toBe(false);
    expect(screen.queryByRole('switch', { name: 'Constraint' })).toBeNull();
  });
});

describe('the panel of a view', () => {
  it('says what it reads, its condition, its columns and whose rights it reads with', async () => {
    const page = await shown(
      withPage((draft) => {
        draft.addTable(loans(), { x: 0, y: 0 });
        draft.addTable(newTable('member'), { x: 400, y: 0 });
        return draft.addView(newView('loan_open', [], ['loan']), { x: 0, y: 400 });
      }),
    );
    const view = () => [...page.tables.model.views.values()][0]?.def;
    press('button', 'Add what it reads');
    press('menuitemradio', 'member');
    expect(view()?.reads).toEqual(['loan', 'member']);
    press('button', 'Read member no more');
    write('Only when', 'back_at is null');
    press('switch', 'Rights of who asks');
    expect(view()).toMatchObject({ reads: ['loan'], condition: 'back_at is null', caller: true });

    press('button', 'Columns: All those of loan');
    press('menuitemradio', 'Its own');
    write('New column', 'days');
    press('button', 'column days');
    write('Description of column days', 'Since it was due');
    press('switch', 'May be empty');
    expect(view()?.columns).toMatchObject([
      { name: 'days', purpose: 'Since it was due', empty: true },
    ]);
    press('button', 'Columns: Its own');
    await steps(page, 1, () => {
      press('menuitemradio', 'All those of loan');
    });
    expect(view()?.columns).toEqual([]);

    press('button', 'Add a role');
    press('menuitemradio', /^public/u);
    expect(view()?.rights).toMatchObject([{ role: 'public', given: ['select'] }]);
  });
});

describe('the triggers of a view', () => {
  it('act instead of the change, and lead to their function and back', async () => {
    const page = await shown(
      withPage((draft) => draft.addView(newView('loan_open', [], ['loan']), { x: 0, y: 0 })),
    );
    const trigger = () => [...page.tables.model.views.values()][0]?.def.triggers[0];
    await steps(page, 1, () => {
      press('button', 'Add a trigger');
      write('New trigger', 'write');
    });
    expect(trigger()).toMatchObject({ name: 'write', instead: true, after: false });
    expect(
      screen.getByRole('button', { name: 'Instead of the change' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByRole('switch', { name: 'When the table is emptied' })).toBeNull();
    press('button', 'After the change');
    expect(trigger()).toMatchObject({ instead: false, after: true });

    await steps(page, 1, () => {
      press('button', 'Function: None yet');
      press('menuitemradio', 'New function');
      write('New function', 'lend');
    });
    expect(trigger()?.function).toBe('lend');
    press('button', 'Go to the function lend');
    expect(screen.getByRole('button', { name: 'Go to write of loan_open' })).toBeTruthy();
    act(() => {
      page.selection.selectOnly([[...page.tables.model.views.keys()][0] ?? '']);
    });
    press('button', 'trigger write');
    press('button', 'Delete trigger write');
    expect(trigger()).toBeUndefined();
  });
});

describe('the panel of a relation', () => {
  it("has its foreign key's name", async () => {
    const page = await shown((draft) => {
      const from = draft.addTable(loans(), { x: 400, y: 0 });
      return draft.relate(
        { table: from },
        { table: draft.addTable(newTable('member'), { x: 0, y: 0 }) },
      );
    });
    write('Name', 'loan_member_fk');
    expect([...page.tables.model.relations.values()][0]?.def.name).toBe('loan_member_fk');
  });
});

// The page's own panel, nothing selected
const pagePanel = (make: (draft: DatabaseDraft) => unknown): Promise<OpenDesk> =>
  shown(
    withPage((draft) => {
      make(draft);
      return undefined;
    }),
  );

describe('the panel of the page', () => {
  const guarded = (draft: DatabaseDraft): void => {
    const one = addTrigger(loans(), { name: 'no_delete', function: 'refuse' })?.table ?? loans();
    draft.addTable({ ...grant(one, 'desk', 'select', 'given'), schema: 'lending' }, { x: 0, y: 0 });
  };

  it('opens a role, lights its tables, and renames it wherever it is named', async () => {
    const page = await pagePanel(guarded);
    const role = await screen.findByRole('button', { name: 'role desk' });
    expect(role.textContent).toBe('desk1 table');
    fireEvent.click(role);
    expect(page.desk.get().lighting).toEqual({ kind: 'role', role: 'desk' });
    await steps(page, 1, () => {
      write('Name of role desk', 'counter');
    });
    expect(page.table('loan')?.def.rights[0]?.role).toBe('counter');
    expect(page.desk.get().lighting).toEqual({ kind: 'role', role: 'counter' });
    await steps(page, 0, () => {
      write('Name of role counter', 'report');
    });
    fireEvent.click(screen.getByRole('button', { name: 'role counter' }));
    expect(page.desk.get().lighting).toBeUndefined();

    press('button', 'Add a role');
    write('New role', 'auditor');
    press('button', 'role auditor');
    press('button', 'Delete role auditor');
    expect(pageOf(page).roles.map(({ name }) => name)).toEqual(['counter', 'report']);
  });

  it('goes from a function to its trigger, and back', async () => {
    const page = await pagePanel(guarded);
    vi.spyOn(page.desk, 'goTo').mockImplementation(({ key }) => {
      page.selection.selectOnly([key]);
    });
    const line = await screen.findByRole('button', { name: 'function refuse()' });
    expect(line.textContent).toBe('refuse1 trigger');
    fireEvent.click(line);
    expect(page.desk.get().lighting?.kind).toBe('function');
    write('Takes', 'loan uuid');
    // What names it follows it
    expect(page.table('loan')?.def.triggers[0]?.function).toMatch(/^refuse/u);
    act(() => {
      press('button', 'Go to no_delete of loan');
    });
    expect(page.desk.get().target?.kind).toBe('table');
    expect(page.desk.get().lighting).toBeUndefined();
    expect(screen.getByRole('textbox', { name: 'Name of trigger no_delete' })).toBeTruthy();
    press('button', 'Go to the function refuse');
    expect(page.desk.get().lighting?.kind).toBe('function');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Takes' }).value).toBe(
      'loan uuid',
    );
  });

  it('gives rights on a schema and on a function, and has its extensions', async () => {
    const page = await pagePanel(guarded);
    fireEvent.click(await screen.findByRole('button', { name: 'schema lending' }));
    const add = (): void => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Add a role' }).at(-1) ?? document.body,
      );
    };
    add();
    press('menuitemradio', 'desk');
    press('button', 'desk: Make things');
    expect(pageOf(page).schemas).toMatchObject([
      { name: 'lending', rights: [{ role: 'desk', given: ['usage', 'create'] }] },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'function refuse()' }));
    add();
    press('menuitemradio', 'report');
    expect(pageOf(page).functions[0]?.rights).toMatchObject([{ role: 'report' }]);

    press('button', 'Add an extension');
    write('New extension', 'citext');
    press('button', 'extensions');
    press('button', 'Remove citext');
    expect(pageOf(page).extensions).toEqual([]);
  });

  it('keeps a long list short, the one open in it', async () => {
    await pagePanel((draft) => {
      draft.setPage(
        Array.from({ length: 30 }).reduce<PageDef>(
          (page, _, at) =>
            addFunction(page, { name: `guard_${String.fromCharCode(97 + at)}` })?.page ?? page,
          draft.page,
        ),
      );
    });
    const listed = () => screen.getAllByRole('button', { name: /^function /u }).length;
    const more = await screen.findByRole('button', { name: 'All 31 functions' });
    expect(listed()).toBe(10);
    expect(more.textContent).toBe('21 more');
    fireEvent.click(more);
    expect(listed()).toBe(31);
    fireEvent.click(screen.getAllByRole('button', { name: /^function /u }).at(-1) ?? more);
    press('button', 'Fewer functions');
    expect(listed()).toBe(11);
  });
});

describe('what a line of the page says', () => {
  it('counts what a role may touch, not what was taken back, and tells two functions apart', async () => {
    const page = await pagePanel((draft) => {
      draft.addTable(grant(loans(), 'desk', 'select', 'taken'), { x: 0, y: 0 });
      const view = grant(newView('open', [], ['loan']), 'desk', 'select', 'given');
      draft.addView(view, { x: 0, y: 400 });
      draft.addTable(addPolicy(newTable('desk_note'))?.table ?? newTable('desk_note'), {
        x: 0,
        y: 800,
      });
      const two = addFunction(draft.page, { name: 'refuse', takes: 'id uuid' })?.page;
      draft.setPage(two ?? draft.page);
    });
    const { model } = page.tables;
    expect(roleSays(model, 'desk')).toBe('1 view');
    expect(roleSays(model, 'report')).toBe('');
    expect(listedFunctions(model).map(({ one }) => calledAs(model.page.functions, one))).toEqual([
      'refuse()',
      'refuse(id uuid)',
    ]);
  });
});
