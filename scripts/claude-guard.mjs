// Claude Code's PreToolUse hook on Edit, Write, NotebookEdit, Bash and PowerShell
// (.claude/settings.json; docs/specs/faster-safer-development.md, items 1 and 5). It reads the
// hook's JSON on stdin, asks scripts/claude-guard-rules.mjs for a verdict, and answers:
//
// - `enforce`: a refusal is a `deny`, a question an `ask` (the user's permission prompt);
// - `observe` (the default): the verdict is appended to .claude/guard.log, one JSON line, and the
//   call goes on as if the hook were not there. Only what cannot be undone (a lasting verdict:
//   `git reset --hard`, a forced push, the user's real board...) is refused even then;
// - `off`: nothing at all.
//
// The mode is `mode` in .claude/guard.json ("off" | "observe" | "enforce"); the variable
// APPLIED_GUARD_MODE wins over it, for a test. A new gate observes before it blocks: the log says
// what it would have refused, wrongly or not. The hook never fails a call by crashing: any error
// of its own lets the call through.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFile, checkoutOf, judgeCommand, judgeEdit } from './claude-guard-rules.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Where the mode is set, and where observe writes (git-ignored: *.log)
const SETTING = path.join(ROOT, '.claude', 'guard.json');
const LOG = path.join(ROOT, '.claude', 'guard.log');

// The modes, the default first
const MODES = ['observe', 'enforce', 'off'];

/**
 * gitEntry
 *
 * Args:    folder: a folder
 * Returns: 'folder' when its .git is a folder (a main checkout), the text of its .git file (a
 *          worktree), or null when it has none
 * Purpose: the disk, as checkoutOf reads it
 */
function gitEntry(folder) {
  const entry = path.join(folder, '.git');

  try {
    return statSync(entry).isDirectory() ? 'folder' : readFileSync(entry, 'utf8');
  } catch {
    return null;
  }
}

/**
 * modeOf
 *
 * Args:    none
 * Returns: the guard's mode: the variable, else .claude/guard.json, else `observe`
 * Purpose: one switch for both gates
 */
function modeOf() {
  const fromEnv = process.env.APPLIED_GUARD_MODE;

  if (MODES.includes(fromEnv)) {
    return fromEnv;
  }

  try {
    const { mode } = JSON.parse(readFileSync(SETTING, 'utf8'));

    return MODES.includes(mode) ? mode : MODES[0];
  } catch {
    return MODES[0];
  }
}

/**
 * branchOf
 *
 * Args:    folder: where a git command runs
 * Returns: the branch checked out there; null in another repository, a detached HEAD, or while a
 *          merge is being finished (merging into main is the release's own step)
 * Purpose: a commit or a push without a branch named lands on this one
 */
function branchOf(folder) {
  const git = (...args) =>
    spawnSync('git', ['-C', folder, ...args], { encoding: 'utf8', timeout: 5000 });

  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  const own = checkoutOf(path.join(ROOT, 'package.json'), gitEntry);

  if (common.status !== 0 || own === null) {
    return null;
  }

  if (path.resolve(common.stdout.trim()) !== path.resolve(own.common)) {
    return null;
  }

  if (git('rev-parse', '--verify', '--quiet', 'MERGE_HEAD').status === 0) {
    return null;
  }

  return git('branch', '--show-current').stdout.trim() || null;
}

/**
 * checkFileOf
 *
 * Args:    file: an absolute path a command writes
 * Returns: its path from its checkout when it holds a check of this repository, or null
 * Purpose: the same files as an edit, for a shell
 */
function checkFileOf(file) {
  const checkout = checkoutOf(file, gitEntry);
  const own = checkoutOf(path.join(ROOT, 'package.json'), gitEntry);

  if (
    checkout === null ||
    own === null ||
    path.resolve(checkout.common) !== path.resolve(own.common)
  ) {
    return null;
  }

  return checkFile(file, checkout);
}

/**
 * verdictOf
 *
 * Args:    input: the hook's JSON: tool_name, tool_input, cwd
 * Returns: the verdict of the rules, or null
 * Purpose: one entry for the edits and the commands
 */
function verdictOf({ tool_name: tool, tool_input: given, cwd }) {
  const command = given?.command;

  if ((tool === 'Bash' || tool === 'PowerShell') && typeof command === 'string') {
    return judgeCommand(command, { cwd: cwd ?? process.cwd(), branchOf, checkFileOf });
  }

  const file = given?.file_path ?? given?.notebook_path;
  const own = checkoutOf(path.join(ROOT, 'package.json'), gitEntry);

  if (typeof file !== 'string' || own === null) {
    return null;
  }

  return judgeEdit(path.resolve(cwd ?? process.cwd(), file), { gitEntry, common: own.common });
}

/**
 * main
 *
 * Args:    none; reads the hook's JSON on stdin
 * Returns: nothing; writes the decision on stdout, or nothing when the call may go on
 * Purpose: the guard speaks before the action, not after
 */
function main() {
  const mode = modeOf();

  if (mode === 'off') {
    return;
  }

  const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  const verdict = verdictOf(input);

  if (verdict === null) {
    return;
  }

  const blocks = mode === 'enforce' || verdict.lasting;

  if (!blocks) {
    const given = input.tool_input ?? {};
    const line = {
      at: new Date().toISOString(),
      decision: verdict.decision,
      tool: input.tool_name,
      target: given.command ?? given.file_path ?? given.notebook_path,
      cwd: input.cwd,
      agent: input.agent_type ?? null,
      reason: verdict.reason,
    };

    appendFileSync(LOG, `${JSON.stringify(line)}\n`);

    return;
  }

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: verdict.decision,
        permissionDecisionReason: verdict.reason,
      },
    }),
  );
}

try {
  main();
} catch (cause) {
  // A guard that crashes must not stop the work: say so, and let the call through
  process.stderr.write(`claude-guard: ${cause instanceof Error ? cause.message : String(cause)}\n`);
}
