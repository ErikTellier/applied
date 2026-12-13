// @vitest-environment jsdom
// A Database page's Problems tab with its design checks (docs/specs/database-design-checks.md):
// a quick fix made as one edit, a problem ignored on its object (kept in its definition) and
// brought back, a check turned off for the page, the hints under their own heading, folded past
// 20, and the page's checks read with their defaults.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PageChecked, PageProblem } from '../../src/api/notebook.js';
import { checksOf, type PageChecks } from '../../src/diagrams/database-checks.js';
import { DatabaseProblems } from '../../src/ui/database-panel/database-problems.js';
import { fakeDatabase, type FakeDatabase } from '../../src/ui/database-panel/fake-database.js';
import { applyFix, ownerName, setIgnored } from '../../src/ui/database-panel/problem-fixes.js';

afterEach(() => {
  cleanup();
});

// The problems as the API gives them, counted
function checkedOf(problems: PageProblem[], ignored: PageProblem[] = []): PageChecked {
  const count = (severity: PageProblem['severity']): number =>
    problems.filter((problem) => problem.severity === severity).length;

  return {
    problems,
    ignored,
    counts: {
      error: count('error'),
      warning: count('warning'),
      hint: count('hint'),
      ignored: ignored.length,
    },
  };
}

const reserved: PageProblem = {
  rule: 'reserved-word',
  severity: 'warning',
  message: 'status in orders is a reserved word in SQL: it must be quoted in every query',
  bricks: [2],
  arrows: [],
  owner: { brick: 2, column: 3 },
  fixes: [],
};

const naming: PageProblem = {
  rule: 'naming',
  severity: 'hint',
  message: 'orders.total is not camelCase',
  bricks: [2],
  arrows: [],
  owner: { brick: 2, column: 4 },
  fixes: [
    { label: 'Rename to amount', kind: 'rename', brick: 2, column: 4, to: 'amount' },
    {
      label: 'Make orders.total unique',
      kind: 'set_column',
      brick: 2,
      column: 4,
      patch: { unique: true },
    },
  ],
};

function show(
  db: FakeDatabase,
  checked: PageChecked,
  onChecks: (checks: PageChecks) => void = () => undefined,
): void {
  render(
    <DatabaseProblems
      checked={checked}
      editing={db.editing}
      onPick={() => undefined}
      checks={checksOf(undefined)}
      onChecks={onChecks}
    />,
  );
}

describe('quick fixes and ignores', () => {
  it('makes a fix as one edit', () => {
    const db = fakeDatabase();
    show(db, checkedOf([naming]));

    fireEvent.click(screen.getByRole('button', { name: 'Rename to amount' }));

    expect(db.edits).toEqual(['setTable #2']);
    expect(db.editing.table('#2')?.columns[3]?.name).toBe('amount');
  });

  it('makes the other fixes from the menu, and relations by their arrows', () => {
    const db = fakeDatabase();
    const unique = naming.fixes?.[1];
    if (!unique) throw new Error('the naming problem has two fixes');
    expect(applyFix(db.editing, unique)).toBe(true);
    expect(db.editing.table('#2')?.columns[3]?.unique).toBe(true);

    applyFix(db.editing, {
      label: 'Make it one to one',
      kind: 'set_relation',
      arrow: 6,
      patch: { cardinality: '1:1', onDelete: 'no action' },
    });
    expect(db.editing.relationEnds('#6')?.cardinality).toBe('1:1');
    expect(db.editing.relation('#6')?.onDelete).toBe('no action');

    applyFix(db.editing, { label: 'Delete the copy', kind: 'delete_relation', arrow: 7 });
    expect(db.editing.relation('#7')).toBeUndefined();
    expect(db.edits).toEqual(['setTable #2', 'setRelation #6', 'deleteRelation #7']);

    // Nothing named any more: nothing made
    expect(applyFix(db.editing, { label: 'x', kind: 'delete_relation', arrow: 99 })).toBe(false);
  });

  it('ignores a problem on its object, in its definition, and brings it back', () => {
    const db = fakeDatabase();
    show(db, checkedOf([reserved]));

    fireEvent.click(screen.getByRole('button', { name: 'More for this problem' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ignore for orders.status' }));

    expect(db.editing.table('#2')?.columns[2]?.ignore).toEqual(['reserved-word']);
    expect(db.edits).toEqual(['setTable #2']);

    cleanup();
    show(db, checkedOf([], [reserved]));
    fireEvent.click(screen.getByRole('button', { name: '1 ignored' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop ignoring' }));
    expect(db.editing.table('#2')?.columns[2]?.ignore).toBeUndefined();
  });

  it('ignores on a table, an enum and a relation, and names them', () => {
    const db = fakeDatabase();

    setIgnored(db.editing, { brick: 1 }, 'lone-table', true);
    setIgnored(db.editing, { brick: 4 }, 'unused-enum', true);
    setIgnored(db.editing, { arrow: 6 }, 'fk-cycle', true);

    expect(db.editing.table('#1')?.ignore).toEqual(['lone-table']);
    expect(db.editing.enumeration('#4')?.ignore).toEqual(['unused-enum']);
    expect(db.editing.relation('#6')?.ignore).toEqual(['fk-cycle']);
    expect(ownerName(db.editing, { arrow: 6 })).toBe('orders.customer_id → customers.id');
    expect(ownerName(db.editing, { brick: 4 })).toBe('order_status');
  });

  it('never offers to ignore an error', () => {
    const db = fakeDatabase();
    show(
      db,
      checkedOf([
        {
          ...reserved,
          rule: 'no-primary-key',
          severity: 'error',
          message: 'orders has no primary key',
        },
      ]),
    );

    expect(screen.queryByRole('button', { name: 'More for this problem' })).toBeNull();
  });
});

describe('the hints and the checks', () => {
  it('lists the hints apart, folded past 20', () => {
    const db = fakeDatabase();
    const hints = Array.from({ length: 21 }, (_, index) => ({
      ...naming,
      message: `hint ${String(index)}`,
    }));
    show(db, checkedOf([reserved, ...hints]));

    expect(screen.getByText(/1 to look at · 21 hints/)).toBeTruthy();
    expect(screen.queryByText('hint 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hints/ }));
    expect(screen.getByText('hint 20')).toBeTruthy();
  });

  it('turns a check off for the page from a problem, and from the Checks', () => {
    const db = fakeDatabase();
    const asked: PageChecks[] = [];
    show(db, checkedOf([reserved]), (checks) => asked.push(checks));

    fireEvent.click(screen.getByRole('button', { name: 'More for this problem' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Turn Reserved words off for this page' }),
    );
    expect(asked[0]?.off).toEqual(['reserved-word']);

    fireEvent.click(screen.getByRole('button', { name: 'Checks' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lone tables' }));
    expect(asked[1]?.off).toEqual(['lone-table']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Tables' }), {
      target: { value: 'PascalCase' },
    });
    expect(asked[2]?.naming.tables).toBe('PascalCase');
  });

  it('reads the page checks with their defaults', () => {
    expect(checksOf(undefined)).toEqual({
      off: [],
      naming: { tables: 'consistent', columns: 'consistent', number: 'any', fkSuffix: false },
    });
    expect(
      checksOf({
        checks: { off: ['naming', 'nonsense'], naming: { columns: 'camelCase', fkSuffix: true } },
      }),
    ).toEqual({
      off: ['naming'],
      naming: { tables: 'consistent', columns: 'camelCase', number: 'any', fkSuffix: true },
    });
  });
});
