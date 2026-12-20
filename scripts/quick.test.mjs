// Tests of scripts/quick.mjs: the pure parts, which decide what runs and what is said of a
// failure. The tools themselves (tsc, vitest, cargo) are not run here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cargoTestCounts,
  changedFiles,
  classify,
  readCargo,
  readOxlint,
  readTsc,
  readVitest,
  steps,
} from './quick.mjs';

test('a change in the front concerns the front only, with related tests', () => {
  const sides = classify(['apps/web/src/board/snap.ts', 'docs/specs/x.md']);

  assert.equal(sides.web, true);
  assert.equal(sides.webAll, false);
  assert.equal(sides.server, false);
  assert.deepEqual(sides.lint, ['apps/web/src/board/snap.ts']);
});

test('a change in the shared contracts concerns both sides and every front test', () => {
  const sides = classify(['packages/contracts/src/board.ts']);

  assert.equal(sides.web && sides.webAll && sides.contracts && sides.server, true);
});

test('a change in the server concerns the server only', () => {
  const sides = classify(['crates/applied-server/src/lib.rs']);

  assert.equal(sides.server, true);
  assert.equal(sides.web, false);
  assert.deepEqual(steps(sides).length, 1);
});

test('documents alone run nothing', () => {
  assert.deepEqual(steps(classify(['docs/specs/x.md', 'CLAUDE.md'])), []);
});

test('a front config file runs every front test', () => {
  assert.equal(classify(['apps/web/vitest.config.ts']).webAll, true);
});

test('tsc errors are given from the repository root', () => {
  const out = "src/a.ts(3,5): error TS2322: Type 'x' is not assignable.\nFound 1 error.";

  assert.deepEqual(readTsc(out, 'apps/web'), [
    "apps/web/src/a.ts(3,5): error TS2322: Type 'x' is not assignable.",
  ]);
});

test('oxlint keeps its errors and drops its summary', () => {
  const out =
    'a/b.ts:2:3: Promises must be awaited. [Error/typescript(no-floating-promises)]\n\n1 problem';

  assert.equal(readOxlint(out).length, 1);
});

test('vitest failures give the file, the line, the test and the message', () => {
  const json = JSON.stringify({
    numTotalTests: 2,
    numPassedTests: 1,
    testResults: [
      {
        name: 'C:/x/apps/web/test/a.spec.ts',
        status: 'failed',
        assertionResults: [
          {
            status: 'failed',
            fullName: 'a does b',
            failureMessages: [
              'AssertionError: expected 1 to be 2\n    at C:/x/apps/web/test/a.spec.ts:12:5',
            ],
          },
          { status: 'passed', fullName: 'ok', failureMessages: [] },
        ],
      },
    ],
  });
  const read = readVitest(json);

  assert.equal(read.passed, 1);
  assert.deepEqual(read.failures, [
    'apps/web/test/a.spec.ts:12 a does b: AssertionError: expected 1 to be 2',
  ]);
});

test('cargo errors, panics and test counts are read', () => {
  const out = [
    'error[E0425]: cannot find value `x`',
    ' --> crates/applied-server/src/a.rs:3:5',
    "thread 'main' panicked at crates/applied-server/tests/b.rs:9:5:",
    'assertion failed: x',
    'test result: ok. 12 passed; 0 failed',
    'test result: ok. 30 passed; 0 failed',
  ].join('\n');

  assert.equal(readCargo(out).length, 2);
  assert.equal(cargoTestCounts(out), 42);
});

// A fake git: answers by the arguments it is given
const fakeGit =
  (answers) =>
  (...args) =>
    answers[args.join(' ')] ?? [];

test('by default the uncommitted changes are verified', () => {
  const git = fakeGit({ 'diff --name-only --diff-filter=d HEAD': ['package.json'] });

  assert.deepEqual(changedFiles(undefined, git), { files: ['package.json'], base: 'uncommitted' });
});

test('with nothing uncommitted the last commit is verified', () => {
  const git = fakeGit({ 'diff --name-only --diff-filter=d HEAD~1 HEAD': ['package.json'] });

  assert.deepEqual(changedFiles(undefined, git), { files: ['package.json'], base: 'last commit' });
});

test('--since compares the whole branch to the ref', () => {
  const git = fakeGit({
    'merge-base HEAD dev': ['abc'],
    'diff --name-only --diff-filter=d abc': ['package.json'],
  });

  assert.deepEqual(changedFiles('dev', git), { files: ['package.json'], base: 'since dev' });
});
