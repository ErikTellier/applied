// What a page holds that is no block, written by several at once (src/database/page-merge.ts,
// page-definition.ts): the changes of each are kept, an undo gives back what its step changed and nothing else,
// and a server that does not answer, or refuses, leaves the page as it should be.
import { NO_PAGE, readPageDef, writePageDef, type PageDef } from '@applied/contracts/database';
import {
  addFunction,
  addRole,
  changeRole,
  deleteRole,
  grantFunction,
  setExtensions,
} from '../../src/database/behaviour-edits.js';
import { PageDefinition, type PageRoutes } from '../../src/database/page-definition.js';
import { mergedPage } from '../../src/database/page-merge.js';

const withRole = (page: PageDef, name: string): PageDef => addRole(page, { name })?.page ?? page;
const names = ({ roles }: PageDef): string[] => roles.map(({ name }) => name);
const base = withRole(withRole(NO_PAGE, 'desk'), 'manager');

describe('mergedPage', () => {
  it('keeps what both changed, thing by thing and field by field', () => {
    const mine = changeRole(withRole(base, 'report'), 1, { purpose: 'Serves' });
    const theirs = deleteRole(
      changeRole(withRole(base, 'auditor'), 1, { name: 'counter', state: 'planned' }),
      2,
    );
    const merged = mergedPage(base, mine, theirs);
    expect(names(merged)).toEqual(['counter', 'report', 'auditor']);
    expect(merged.roles[0]).toMatchObject({ purpose: 'Serves', state: 'planned' });
    // Both gave the number 3: one took another
    expect(merged.roles.map(({ id }) => id)).toEqual([1, 4, 3]);
    expect(readPageDef(writePageDef(merged))).toEqual(merged);
  });

  it('makes one of what both made under one name', () => {
    const merged = mergedPage(base, withRole(base, 'report'), withRole(base, 'Report'));
    expect(names(merged)).toEqual(['desk', 'manager', 'Report']);
  });

  it('gives the rights of both numbers of their own', () => {
    const made = addFunction(base, { name: 'touch' })?.page ?? base;
    const mine = grantFunction(made, 3, 'desk', 'given');
    const merged = mergedPage(made, mine, withRole(made, 'report'));
    expect(merged.functions[0]?.rights[0]?.id).toBe(5);
    expect(readPageDef(writePageDef(merged))).toEqual(merged);
  });

  it('undoes a step alone, what went back in its place', () => {
    const gone = deleteRole(base, 1);
    const since = setExtensions(withRole(gone, 'auditor'), ['pgcrypto']);
    const undone = mergedPage(gone, base, since);
    expect(names(undone)).toEqual(['desk', 'manager', 'auditor']);
    expect(undone.extensions).toEqual(['pgcrypto']);
    expect(names(mergedPage(base, gone, undone))).toEqual(['manager', 'auditor']);
  });
});

// A server that holds a page, as the real one: it refuses to write over what it was not told of
function server(text = '') {
  const held = { text, rev: 0, writes: 0, down: false, refuses: false };
  const routes: PageRoutes = {
    write: (next, rev) => {
      held.writes += 1;

      if (held.down) {
        held.down = false;
        return Promise.reject(new Error('down'));
      }

      if (held.refuses) {
        return Promise.resolve('refused');
      }

      if (rev !== held.rev) {
        return Promise.resolve('changed');
      }

      Object.assign(held, { text: next, rev: rev + 1 });
      return Promise.resolve(held.rev);
    },
    read: () => Promise.resolve({ text: held.text, rev: held.rev }),
  };
  const definition = new PageDefinition(
    routes,
    () => undefined,
    () => Promise.resolve(),
  );
  definition.told(held);

  return { held, definition };
}

describe('PageDefinition', () => {
  it('writes what changed at once, one writing at a time, the last of them kept', async () => {
    const { held, definition } = server();
    definition.set(withRole(definition.def, 'a'));
    definition.set(withRole(definition.def, 'b'));
    definition.set(withRole(definition.def, 'c'));
    expect(names(definition.def)).toEqual(['a', 'b', 'c']);
    await definition.settled();
    expect(names(readPageDef(held.text) ?? NO_PAGE)).toEqual(['a', 'b', 'c']);
    expect(held.writes).toBe(2);
    expect(definition.rev).toBe(2);
  });

  it('puts its change on what another wrote meanwhile', async () => {
    const { held, definition } = server();
    Object.assign(held, { text: writePageDef(withRole(NO_PAGE, 'agent')), rev: 1 });
    definition.set(withRole(definition.def, 'mine'));
    await definition.settled();
    expect(names(definition.def)).toEqual(['mine', 'agent']);
    expect(held.text).toBe(writePageDef(definition.def));
  });

  it('sends again when the server was not there, and comes back to it when it refuses', async () => {
    const { held, definition } = server();
    held.down = true;
    definition.set(withRole(definition.def, 'a'));
    await definition.settled();
    expect(held.rev).toBe(1);
    held.refuses = true;
    definition.set(withRole(definition.def, 'b'));
    await definition.settled();
    expect(names(definition.def)).toEqual(['a']);
  });

  it('takes what is newer, never what is older', () => {
    const { definition } = server();
    definition.told({ text: writePageDef(base), rev: 4 });
    definition.told({ text: '', rev: 3 });
    expect(names(definition.def)).toEqual(['desk', 'manager']);
  });
});
