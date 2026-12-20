// Tests of the guard (scripts/claude-guard-rules.mjs, scripts/claude-shell-calls.mjs): each line
// of the spec's table refused or asked, through `&&`, `;`, `sh -c` and PowerShell, and the good
// commands close to them still free. No git and no disk: the branch and the checkouts are given.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { checkoutOf, judgeCommand, judgeEdit } from './claude-guard-rules.mjs';
import { callsOf } from './claude-shell-calls.mjs';

// A repository no test reads: its main checkout, and one worktree inside it
const MAIN = path.resolve('/work/applied');
const WORKTREE = path.join(MAIN, '.claude', 'worktrees', 'stand-1');
const COMMON = path.join(MAIN, '.git');

/**
 * gitEntry
 *
 * Args:    folder: a folder
 * Returns: what its .git is in the fake repository: the main checkout's folder, the worktree's file
 * Purpose: checkoutOf without a disk
 */
function gitEntry(folder) {
  if (folder === MAIN) {
    return 'folder';
  }

  return folder === WORKTREE ? `gitdir: ${path.join(COMMON, 'worktrees', 'stand-1')}\n` : null;
}

/**
 * on
 *
 * Args:    branch: the branch every folder has checked out
 * Returns: the context judgeCommand takes, in the worktree
 * Purpose: a test says the branch and nothing else
 */
const on = (branch) => ({
  cwd: WORKTREE,
  branchOf: () => branch,
  checkFileOf: (file) => {
    const relative = path.relative(WORKTREE, file).replaceAll('\\', '/');

    return /^(?:\.claude\/|\.githooks\/|scripts\/quick\.mjs$)/u.test(relative) ? relative : null;
  },
});

/**
 * verdict
 *
 * Args:    command: a command
 *          branch: the branch checked out, `feature/x` by default
 * Returns: `deny`, `deny!` when lasting, `ask`, or `free`
 * Purpose: one word per case, to read the tables below
 */
function verdict(command, branch = 'feature/x') {
  const found = judgeCommand(command, on(branch));

  if (found === null) {
    return 'free';
  }

  return found.decision === 'deny' && found.lasting ? 'deny!' : found.decision;
}

// Refused for good, in every mode: what cannot be undone
const LASTING = [
  'git push --force',
  'git push -f origin feature/x',
  'git push --force-with-lease origin feature/x',
  'git push origin +feature/x',
  'git status && git push --force',
  'git reset --hard',
  'git reset --hard HEAD~1',
  'git -C ../other reset --hard origin/dev',
  'git clean -fd',
  'git clean -xdf',
  'git stash drop',
  'git stash clear',
  'git checkout -- apps/web/src/a.ts',
  'git checkout .',
  'git checkout HEAD -- .',
  'git restore apps/web/src/a.ts',
  'git restore --worktree --staged .',
  'git switch --discard-changes dev',
  'sh -c "git reset --hard"',
  "bash -lc 'cd x && git clean -f'",
  'echo "$(git reset --hard)"',
  'powershell -Command "git reset --hard"',
  'cmd /c git push -f',
  'Invoke-Expression "git stash clear"',
  'git status; git reset --hard',
  'pnpm desktop:dev',
  'pnpm --filter @applied/desktop desktop:dev',
  'pnpm --filter @applied/desktop tauri dev',
  'pnpm --filter @applied/desktop run desktop:dev',
  'npx tauri dev',
  'cargo tauri dev',
  'cargo run -p applied-desktop',
  'target/release/applied.exe',
  '& "C:\\w\\applied\\target\\release\\applied.exe"',
  'Start-Process target\\release\\applied.exe',
  'cat ~/.tauri/applied.key',
  'Get-Content $env:USERPROFILE\\.tauri\\applied.key',
  'ls C:/Users/me/.tauri',
];

// Refused, but only logged while the guard observes
const REFUSED = [
  'git commit --no-verify -m "x"',
  'git commit -nm x',
  'git push --no-verify origin feature/x',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git config core.hooksPath /dev/null',
  'git add -A && git commit -m x --no-verify',
  'git push origin main',
  'git push origin HEAD:main',
  'git push origin feature/x:refs/heads/main',
  'git push --all',
];

// Asked to the user
const ASKED = [
  'pnpm release patch',
  'pnpm release minor --dry-run',
  'node scripts/release.mjs patch',
  'git push origin dev',
  'git fetch && git push origin HEAD:dev',
  'pnpm add lodash --filter @applied/web',
  'pnpm --filter @applied/web add -D vitest-x',
  'npm install left-pad',
  'cargo add serde',
  'echo x > .claude/settings.json',
  "sed -i 's/a/b/' scripts/quick.mjs",
  'Set-Content -Path .githooks/pre-push -Value x',
  'cp /tmp/x .claude/settings.json',
];

// Free: the good commands close to the ones above
const FREE = [
  'git push origin feature/x',
  'git push -u origin fix/vat',
  'git push --follow-tags origin feature/x',
  'git reset --soft HEAD~1',
  'git reset HEAD apps/web/src/a.ts',
  'git checkout -b feature/y',
  'git checkout dev',
  'git switch -c fix/y dev',
  'git stash list',
  'git stash push -u -m my-tag',
  'git clean -n',
  'git restore --staged apps/web/src/a.ts',
  'git commit -m "docs: say why --no-verify and git reset --hard are refused"',
  "git commit -F - <<'E'\nfix: x\n\ngit push --force\nE",
  "git commit -m @'\nfix: x --no-verify\n'@",
  'git config core.hooksPath .githooks',
  'pnpm desktop:build',
  'pnpm --filter @applied/desktop desktop:build',
  'pnpm install --frozen-lockfile --prefer-offline',
  'pnpm install',
  'pnpm quick && pnpm check',
  'pnpm dev',
  'node scripts/quick.mjs',
  'APPLIED_BOARD=/tmp/b.sqlite target/release/applied.exe',
  "$env:APPLIED_BOARD = 'C:\\tmp\\b.sqlite'; & target\\release\\applied.exe",
  'cargo run -p applied-server -- serve',
  'cat apps/desktop/src-tauri/tauri.conf.json',
  'echo "never read ~/.tauri/"',
  'cat .claude/settings.json',
  'echo x > docs/notes.md',
  'git log --oneline -3',
];

for (const command of LASTING) {
  test(`refused for good: ${command}`, () => {
    assert.equal(verdict(command), 'deny!');
  });
}

for (const command of REFUSED) {
  test(`refused: ${command}`, () => {
    assert.equal(verdict(command), 'deny');
  });
}

for (const command of ASKED) {
  test(`asked: ${command}`, () => {
    assert.equal(verdict(command), 'ask');
  });
}

for (const command of FREE) {
  test(`free: ${command.split('\n')[0]}`, () => {
    assert.equal(verdict(command), 'free');
  });
}

test('a commit or a push on main is refused, on another branch free', () => {
  assert.equal(verdict('git commit -m "x"', 'main'), 'deny');
  assert.equal(verdict('git push', 'main'), 'deny');
  assert.equal(verdict('git push', 'dev'), 'ask');
  assert.equal(verdict('git commit -m "x"', 'fix/y'), 'free');
  assert.equal(verdict('git switch -c fix/y && git commit -m x', 'main'), 'free');
});

test('a refusal says why and what to do instead', () => {
  const { reason } = judgeCommand('git reset --hard', on('feature/x'));

  assert.match(reason, /throws away/u);
  assert.match(reason, /--soft/u);
});

test('the calls of a command are read through shells and substitutions', () => {
  const programs = callsOf('sh -c "cd a && git push -f"; echo "$(git status)"').map(
    (call) => call.program,
  );

  assert.deepEqual(programs, ['sh', 'cd', 'git', 'echo', 'git']);
});

test('the main checkout writes only docs; a worktree writes code', () => {
  const edit = (file) => judgeEdit(file, { gitEntry, common: COMMON })?.decision ?? 'free';

  assert.equal(edit(path.join(MAIN, 'apps/web/src/a.ts')), 'deny');
  assert.equal(edit(path.join(MAIN, 'CLAUDE.md')), 'deny');
  assert.equal(edit(path.join(MAIN, 'docs/specs/x.md')), 'free');
  assert.equal(edit(path.join(WORKTREE, 'apps/web/src/a.ts')), 'free');
  assert.equal(edit(path.resolve('/elsewhere/memory/x.md')), 'free');
});

test('a file that holds a check is asked for, in a worktree too', () => {
  const edit = (file) => judgeEdit(file, { gitEntry, common: COMMON })?.decision ?? 'free';

  for (const file of [
    '.claude/settings.json',
    '.githooks/pre-push',
    'scripts/claude-guard.mjs',
    'scripts/quick.mjs',
    '.oxlintrc.json',
    'packages/eslint-config/base.mjs',
    'packages/typescript-config/react.json',
  ]) {
    assert.equal(edit(path.join(WORKTREE, file)), 'ask', file);
  }

  assert.equal(edit(path.join(MAIN, 'docs/bench/baseline.json')), 'ask');
  assert.equal(edit(path.join(WORKTREE, 'scripts/stands.mjs')), 'free');
});

test('another repository is left alone', () => {
  const other = (folder) => (folder === path.resolve('/work/other') ? 'folder' : null);
  const found = judgeEdit(path.resolve('/work/other/src/a.ts'), {
    gitEntry: other,
    common: COMMON,
  });

  assert.equal(found, null);
  assert.equal(checkoutOf(path.join(WORKTREE, 'a.ts'), gitEntry).common, COMMON);
});
