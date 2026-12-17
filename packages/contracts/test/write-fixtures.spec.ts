// The script that writes the shared fixtures (scripts/write-fixtures.mjs) gives what is committed:
// a case added to a file by hand, which its next run would drop, fails here.
import { readFileSync } from 'node:fs';
import { FIXTURE_CASES } from '../scripts/write-fixtures.mjs';

describe('write-fixtures', () => {
  it.each(Object.keys(FIXTURE_CASES))('writes %s.json as it is committed', (name) => {
    const committed: unknown = JSON.parse(
      readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'),
    );

    // Through JSON, as the file went: no undefined, no -0
    expect(JSON.parse(JSON.stringify(FIXTURE_CASES[name]))).toEqual(committed);
  });
});
