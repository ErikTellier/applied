// Tests of scripts/stands.mjs: the pure parts, which decide a stand's ports, its state, and when
// it may be freed. No worktree is made here.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { envFor, isBranchName, standsOf, stateOf, whyNotFree } from './stands.mjs';

// A main checkout no test reads
const MAIN = path.resolve('/work/applied');

test('three stands, each with its own branch, folder and ports', () => {
  const stands = standsOf(MAIN);

  assert.deepEqual(
    stands.map((stand) => [
      stand.name,
      stand.branch,
      stand.ports.E2E_FIRST_PORT,
      stand.ports.API_PORT,
      stand.ports.WEB_PORT,
    ]),
    [
      ['stand-1', 'stand/1', 4450, 4510, 4511],
      ['stand-2', 'stand/2', 4460, 4520, 4521],
      ['stand-3', 'stand/3', 4470, 4530, 4531],
    ],
  );
  assert.equal(stands[0].path, path.join(MAIN, '.claude', 'worktrees', 'stand-1'));
});

test('the .env is the example with the stand ports, the comments kept', () => {
  const example =
    '# where the API listens\nAPI_PORT=4310\nWEB_PORT=4311\n\n# e2e\nE2E_FIRST_PORT=4340\n';
  const env = envFor(example, standsOf(MAIN)[1].ports);

  assert.equal(
    env,
    '# where the API listens\nAPI_PORT=4520\nWEB_PORT=4521\n\n# e2e\nE2E_FIRST_PORT=4460\n',
  );
});

test('a port missing from the example is added', () => {
  assert.equal(envFor('A=1\n', { API_PORT: 4510 }), 'A=1\nAPI_PORT=4510\n');
});

test('a stand is free only on its own branch with nothing uncommitted', () => {
  const [stand] = standsOf(MAIN);

  assert.equal(stateOf(stand, { exists: false, branch: '', changes: 0 }), 'missing');
  assert.equal(stateOf(stand, { exists: true, branch: 'stand/1', changes: 0 }), 'free');
  assert.equal(stateOf(stand, { exists: true, branch: 'stand/1', changes: 2 }), 'busy');
  assert.equal(stateOf(stand, { exists: true, branch: 'feature/x', changes: 0 }), 'busy');
});

test('a stand with uncommitted work is never freed', () => {
  const [stand] = standsOf(MAIN);
  const why = whyNotFree(stand, { exists: true, branch: 'feature/x', changes: 3, merged: true });

  assert.match(why, /3 uncommitted/u);
});

test('a stand on a branch dev does not hold is not freed', () => {
  const [stand] = standsOf(MAIN);
  const why = whyNotFree(stand, { exists: true, branch: 'feature/x', changes: 0, merged: false });

  assert.match(why, /not merged into dev/u);
});

test('a clean stand, merged or on its own branch, is freed', () => {
  const [stand] = standsOf(MAIN);

  assert.equal(
    whyNotFree(stand, { exists: true, branch: 'feature/x', changes: 0, merged: true }),
    null,
  );
  assert.equal(
    whyNotFree(stand, { exists: true, branch: 'stand/1', changes: 0, merged: false }),
    null,
  );
});

test('a piece takes a feature or fix branch, never dev, main or a stand', () => {
  assert.equal(isBranchName('feature/page-tree'), true);
  assert.equal(isBranchName('fix/vat-rounding'), true);

  for (const name of ['dev', 'main', 'stand/1', 'feature/', 'feature/X y', undefined]) {
    assert.equal(isBranchName(name), false, String(name));
  }
});
