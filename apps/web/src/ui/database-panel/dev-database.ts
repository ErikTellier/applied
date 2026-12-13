// The fake Database page shown by the running app in development with `?fake-database` in its
// address (docs/specs/database-editor.md, "Built in parallel"): the side panel and the ribbon's
// tabs can be looked at and used before the engine offers its own DatabaseEditing. It is kept on
// `window.fakeDatabase`, so a selection is made from the console
// (`fakeDatabase.select({ kind: 'tables', keys: ['#2'] })`). In a build it is never made.
import { fakeDatabase, type FakeDatabase } from './fake-database.js';

let fake: FakeDatabase | undefined;

/**
 * devDatabase
 *
 * Returns: the fake page in development when the address asks for it (made once), else undefined
 */
export function devDatabase(): FakeDatabase | undefined {
  if (!import.meta.env.DEV || !new URLSearchParams(window.location.search).has('fake-database')) {
    return undefined;
  }

  if (fake === undefined) {
    fake = fakeDatabase();
    (window as unknown as { fakeDatabase: FakeDatabase }).fakeDatabase = fake;
  }

  return fake;
}
