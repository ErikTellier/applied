// What Claude is refused, or asked to the user first, before a command or an edit runs
// (docs/specs/faster-safer-development.md, items 1 and 5). Pure: the hook
// (scripts/claude-guard.mjs) gives it the git branch and the checkouts, and decides from the mode
// whether a verdict blocks or is only logged. It stops a drift, not an attack: a script can
// still do what a command line spelled differently would be refused.
//
// The test for a rule: if Claude gets it wrong once, can it be taken back? What cannot (work
// thrown away, a rewritten history, the user's own board, the signing key) is `lasting`: refused
// even while the guard only observes.
import path from 'node:path';
import { callsOf, programName } from './claude-shell-calls.mjs';

// The git options followed by their value, before the command
const GIT_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree']);

// The pnpm options followed by their value, before the command
const PNPM_VALUED = new Set(['--filter', '-F', '--dir', '-C', '--workspace-root']);

// The commands that change the folder the next calls run in, in Git Bash and PowerShell
const CHANGES_FOLDER = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location']);

// The PowerShell commands that start a program named by their first argument or -FilePath
const STARTERS = new Set(['start-process', 'saps', 'start']);

// The variable that points the desktop app at a board of its own (apps/desktop/src-tauri/src/main.rs)
const BOARD_VARIABLE = 'APPLIED_BOARD';

// The updater's signing key's folder (docs/specs/releases.md): ~/.tauri, not the project's src-tauri
const SIGNING_KEY = /(?:^|[\\/~])\.tauri(?:[\\/]|$)/iu;

// The files that hold a check, from a checkout's root: a change could bend the check to the code
const CHECK_FILES = [
  /^\.claude\//u,
  /^\.githooks\//u,
  /^scripts\/(?:claude-[^/]+|quick|pre-push)\.mjs$/u,
  /^\.oxlintrc\.json$/u,
  /^packages\/(?:eslint|typescript)-config\//u,
  /^docs\/bench\/baseline\.json$/u,
];

// The PowerShell commands that write the file their -Path or first argument names
const PS_WRITERS = new Set(['set-content', 'add-content', 'out-file', 'sc', 'ac', 'new-item']);

// The commands whose last argument is the file they write
const COPIERS = new Set(['cp', 'mv', 'copy-item', 'move-item', 'copy', 'move', 'cpi', 'mi']);

/**
 * deny
 *
 * Args:    reason: why, and what to do instead
 *          lasting: true when what it stops cannot be undone, so it is refused in every mode
 * Returns: a verdict
 * Purpose: one shape for every refusal
 */
const deny = (reason, lasting) => ({ decision: 'deny', reason, lasting });

/**
 * ask
 *
 * Args:    reason: what the user is asked to agree to
 * Returns: a verdict
 * Purpose: one shape for every question
 */
const ask = (reason) => ({ decision: 'ask', reason, lasting: false });

/**
 * gitCall
 *
 * Args:    call: a call of git
 * Returns: { command, args, configs, folder }: `commit`, its arguments, the `-c` settings, the `-C`
 * Purpose: finds the command behind git's own options
 */
function gitCall({ args }) {
  const configs = [];
  let folder = null;
  let at = 0;

  while (args[at]?.startsWith('-')) {
    const option = args[at];

    if (option === '-c') {
      configs.push(args[at + 1] ?? '');
    } else if (option === '-C') {
      folder = args[at + 1] ?? null;
    }

    at += GIT_VALUED.has(option) ? 2 : 1;
  }

  return { command: args[at] ?? '', args: args.slice(at + 1), configs, folder };
}

/**
 * skipsHooks
 *
 * Args:    git: a git call (gitCall)
 * Returns: true when git's hooks would not run, for this call or from now on
 * Purpose: `--no-verify` and its short forms (git takes any clear start of it), `commit -n`, a
 *          hooks folder moved elsewhere
 */
function skipsHooks({ command, args, configs }) {
  const isConfigured = configs.some((config) => /^core\.hookspath/iu.test(config));
  const at = args.findIndex((arg) => /^core\.hookspath$/iu.test(arg));
  const isUnset = args.some((arg) => arg.startsWith('--unset') || arg === 'unset');
  const hasNewPath = args[at + 1] !== undefined && args[at + 1] !== '.githooks';

  if (isConfigured || (command === 'config' && at !== -1 && (isUnset || hasNewPath))) {
    return true;
  }

  return args.some(
    (arg) =>
      /^--no-veri?f?y?$/u.test(arg) || (command === 'commit' && /^-[aeiopqsvz]*n/u.test(arg)),
  );
}

/**
 * discardsWork
 *
 * Args:    git: a git call (gitCall)
 * Returns: why it throws away work that no commit holds, or null
 * Purpose: the git commands whose loss nothing brings back
 */
function discardsWork({ command, args }) {
  const has = (pattern) => args.some((arg) => pattern.test(arg));

  if (command === 'reset' && has(/^--hard$/u)) {
    return '`git reset --hard` throws away uncommitted work for good. Commit it on a branch, or `git reset --soft` / `--mixed`.';
  }

  if (command === 'clean' && !has(/^(?:-n|--dry-run)$/u)) {
    return '`git clean` deletes untracked files for good. List them with `git clean -n` and remove by name what is surely yours.';
  }

  if (command === 'stash' && /^(?:drop|clear)$/u.test(args[0] ?? '')) {
    return "`git stash drop/clear` loses a stash, maybe another session's (the stack is shared by every worktree). Leave it; the user cleans the stack.";
  }

  if (command === 'checkout' && (has(/^(?:--|\.|-f|--force)$/u) || has(/^--(?:ours|theirs)$/u))) {
    return '`git checkout -- <file>` / `git checkout .` overwrites uncommitted changes. Commit them first, or undo your own edit with the Edit tool.';
  }

  if (command === 'switch' && has(/^(?:-f|--force|--discard-changes)$/u)) {
    return '`git switch --discard-changes` overwrites uncommitted changes. Commit them first.';
  }

  const isStagedOnly = has(/^(?:--staged|-S)$/u) && !has(/^(?:--worktree|-W)$/u);

  return command === 'restore' && !isStagedOnly
    ? '`git restore` of the working tree overwrites uncommitted changes. `git restore --staged` only unstages; undo your own edit with the Edit tool.'
    : null;
}

/**
 * forcesPush
 *
 * Args:    git: a git call (gitCall)
 * Returns: true when the push may rewrite what others have pulled
 * Purpose: `--force` and its variants (`--force-with-lease`), `-f`, `--mirror`, a `+branch`
 */
function forcesPush({ command, args }) {
  return command === 'push' && args.some((arg) => /^(?:--force|--mirror|-[a-z]*f|\+\S)/u.test(arg));
}

/**
 * pushedBranches
 *
 * Args:    git: a push (gitCall)
 *          current: the branch checked out where it runs, or null
 * Returns: the branches it updates on the remote, `*` for all of them
 * Purpose: `git push`, `git push origin HEAD:main`, `git push origin dev` each name theirs
 */
function pushedBranches({ args }, current) {
  if (args.some((arg) => arg === '--all' || arg === '--tags')) {
    return args.includes('--all') ? ['*'] : [];
  }

  const words = args.filter((arg) => !arg.startsWith('-'));
  const refspecs = words.slice(1);

  if (refspecs.length === 0) {
    return current === null ? [] : [current];
  }

  return refspecs.map((refspec) => {
    const target = refspec.replace(/^\+/u, '').split(':').at(-1) ?? '';
    const branch = target.replace(/^refs\/heads\//u, '');

    return branch === 'HEAD' || branch === '' ? (current ?? '') : branch;
  });
}

/**
 * branchAfter
 *
 * Args:    git: a git call (gitCall)
 * Returns: the branch it goes to, or null when it changes none
 * Purpose: `git switch -c fix/x && git commit` commits on fix/x
 */
function branchAfter({ command, args }) {
  const target = args.find((arg) => !arg.startsWith('-')) ?? null;
  const isCreated = args.some((arg) => /^-[bBcC]$/u.test(arg));

  if (command === 'switch' || (command === 'checkout' && isCreated)) {
    return target;
  }

  // Without -b, checkout may name a file: only main is taken for a branch
  return command === 'checkout' && target === 'main' ? target : null;
}

/**
 * judgeGit
 *
 * Args:    git: a git call (gitCall)
 *          branch: the branch checked out where it runs, or null
 * Returns: a verdict, or null
 * Purpose: the git lines of the guard's table
 */
function judgeGit(git, branch) {
  if (skipsHooks(git)) {
    return deny(
      'The git hooks are not skipped: fix what they refuse. If a check is wrong, say which to the user.',
      false,
    );
  }

  if (forcesPush(git)) {
    return deny(
      'A push is never forced: it rewrites what others have pulled. Push a new branch instead, or ask the user.',
      true,
    );
  }

  const discarded = discardsWork(git);

  if (discarded !== null) {
    return deny(discarded, true);
  }

  if (git.command === 'commit' && branch === 'main') {
    return deny(
      '`main` holds only what is released: commit on a feature/ or fix/ branch from dev.',
      false,
    );
  }

  if (git.command !== 'push') {
    return null;
  }

  const pushed = pushedBranches(git, branch);

  if (pushed.includes('main') || pushed.includes('*')) {
    return deny(
      "`main` only receives a release, on the user's word: push your own branch (git push origin <branch>).",
      false,
    );
  }

  return pushed.includes('dev')
    ? ask('A push to `dev`: the user agrees to each merge into dev.')
    : null;
}

/**
 * pnpmCommand
 *
 * Args:    args: the arguments of pnpm, npm or yarn
 * Returns: { name, rest }: the script or command it runs (`release`, `add`, `desktop:dev`), and
 *          what follows it
 * Purpose: `pnpm --filter @applied/desktop run desktop:dev` runs desktop:dev
 */
function pnpmCommand(args) {
  let at = 0;

  while (args[at]?.startsWith('-')) {
    at += PNPM_VALUED.has(args[at]) ? 2 : 1;
  }

  const isRun = args[at] === 'run' || args[at] === 'run-script';
  const name = args[isRun ? at + 1 : at] ?? '';

  return { name, rest: args.slice((isRun ? at + 1 : at) + 1) };
}

/**
 * startsTauriDev
 *
 * Args:    name: the command, script or binary run
 *          rest: what follows it
 * Returns: true when it starts the desktop app in development, on the user's real board
 * Purpose: `tauri dev` opens %APPDATA%\applied\board.sqlite, the user's own work
 */
const startsTauriDev = (name, rest) =>
  name === 'desktop:dev' || (name === 'tauri' && rest[0] === 'dev');

// The refusal of a desktop app on the user's board, the same for each way of starting it
const REAL_BOARD = deny(
  "The desktop app opens the user's real board (%APPDATA%\\applied\\board.sqlite). Run the web app (`pnpm dev`), or the built app with APPLIED_BOARD=<a file of your own> (.claude/skills/run/SKILL.md).",
  true,
);

/**
 * judgePackages
 *
 * Args:    call: a call of pnpm, npm, npx, yarn, cargo or tauri
 * Returns: a verdict, or null
 * Purpose: a release, a new dependency, the desktop app in development
 */
function judgePackages({ program, args }) {
  const { name, rest } = pnpmCommand(args);
  const isPackageManager = ['pnpm', 'npm', 'yarn'].includes(program);

  if (program === 'tauri' ? args[0] === 'dev' : startsTauriDev(name, rest)) {
    return REAL_BOARD;
  }

  if (isPackageManager && name === 'release') {
    return ask(
      'A release publishes a version that installed apps download: only when the user asks.',
    );
  }

  const isInstallOf = ['install', 'i'].includes(name) && rest.some((arg) => !arg.startsWith('-'));

  if (
    (isPackageManager && (name === 'add' || isInstallOf)) ||
    (program === 'cargo' && name === 'add')
  ) {
    return ask('A new dependency: the user agrees to each one (its size, its upkeep, its audit).');
  }

  const isDesktopRun =
    program === 'cargo' &&
    args[0] === 'run' &&
    args.some((arg) => arg === 'applied-desktop' || arg === 'applied' || arg.includes('src-tauri'));

  return isDesktopRun ? REAL_BOARD : null;
}

/**
 * startedProgram
 *
 * Args:    call: a call
 * Returns: the call itself, or, for `Start-Process <file>`, the program it starts
 * Purpose: `Start-Process target\release\applied.exe` starts applied
 */
function startedProgram(call) {
  if (!STARTERS.has(call.program)) {
    return call;
  }

  const at = call.args.findIndex((arg) => /^-(?:filepath|f)$/iu.test(arg));
  const file = at === -1 ? call.args.find((arg) => !arg.startsWith('-')) : call.args[at + 1];

  return { ...call, program: programName(file ?? '') };
}

/**
 * setVariable
 *
 * Args:    call: a call
 * Returns: the variable a call sets for the rest of the command (`export X=1`, `$env:X = 1`,
 *          `set X=1`), or null
 * Purpose: `$env:APPLIED_BOARD = 'x'; applied.exe` runs on its own board
 */
function setVariable({ program, args }) {
  const powershell = /^\$env:(\w+)(?:=.*)?$/iu.exec(program);

  if (powershell !== null) {
    return powershell[1].toUpperCase();
  }

  if (program === 'export' || program === 'set' || program === 'set-item') {
    const found = args.map((arg) => /^(?:env:)?(\w+)(?:=|$)/iu.exec(arg)).find((match) => match);

    return found ? found[1].toUpperCase() : null;
  }

  return null;
}

/**
 * writtenFiles
 *
 * Args:    call: a call
 * Returns: the files it surely writes: `> x`, `sed -i x`, the end of a `cp`, `Set-Content x`
 * Purpose: a shell changes a check's file as well as the Edit tool does
 */
function writtenFiles({ program, args }) {
  const redirected = args.flatMap((arg, at) => {
    const target = /^\d*>{1,2}(.*)$/u.exec(arg)?.[1];

    if (target === undefined || target.startsWith('&')) {
      return [];
    }

    return [target === '' ? (args[at + 1] ?? '') : target];
  });

  const files = args.filter((arg) => !arg.startsWith('-'));

  if (program === 'sed' && args.some((arg) => /^(?:-[a-z]*i|--in-place)/u.test(arg))) {
    return [...redirected, ...files.slice(1)];
  }

  if (COPIERS.has(program) || program === 'tee') {
    return [...redirected, ...(program === 'tee' ? files : files.slice(-1))];
  }

  if (PS_WRITERS.has(program)) {
    const at = args.findIndex((arg) => /^-(?:path|filepath|literalpath)$/iu.test(arg));

    return [...redirected, at === -1 ? (files[0] ?? '') : (args[at + 1] ?? '')];
  }

  return redirected;
}

/**
 * folderAfter
 *
 * Args:    folder: where the shell is
 *          target: the argument of a `cd`, or a path
 * Returns: where it leads
 * Purpose: follows `cd`, Git Bash's `/c/Users` included
 */
export function folderAfter(folder, target) {
  const native = target.replace(/^\/([a-z])(?=\/|$)/iu, '$1:');

  return path.resolve(folder, native);
}

/**
 * judgeCall
 *
 * Args:    call: one call, its program already resolved (startedProgram)
 *          context: { folder, branch, variables, checkFileOf }
 * Returns: a verdict, or null
 * Purpose: one call, against every line of the table
 */
function judgeCall(call, { folder, branch, variables, checkFileOf }) {
  if (call.program === 'git') {
    return judgeGit(gitCall(call), branch);
  }

  if (['pnpm', 'npm', 'npx', 'yarn', 'cargo', 'tauri'].includes(call.program)) {
    const verdict = judgePackages(call.program === 'npx' ? { ...call, program: 'pnpm' } : call);

    if (verdict !== null) {
      return verdict;
    }
  }

  if (
    call.program === 'applied' &&
    call.env[BOARD_VARIABLE] === undefined &&
    !variables.has(BOARD_VARIABLE)
  ) {
    return REAL_BOARD;
  }

  if (call.program === 'node' && /(?:^|[\\/])scripts[\\/]release\.mjs$/u.test(call.args[0] ?? '')) {
    return ask(
      'A release publishes a version that installed apps download: only when the user asks.',
    );
  }

  const isMessage = ['echo', 'printf', 'write-output', 'write-host'].includes(call.program);

  if (!isMessage && [call.program, ...call.args].some((word) => SIGNING_KEY.test(word))) {
    return deny(
      "The updater's signing key (~/.tauri) is never read: it signs what every installed app trusts. Only the release workflow uses it.",
      true,
    );
  }

  const checks = writtenFiles(call).flatMap((file) => {
    const found = file === '' ? null : checkFileOf(folderAfter(folder, file));

    return found === null ? [] : [found];
  });

  return checks.length > 0
    ? ask(`Changes a file that holds a check (${checks.join(', ')}): say why to the user first.`)
    : null;
}

/**
 * judgeCommand
 *
 * Args:    command: a shell command, Git Bash or PowerShell
 *          context.cwd: where it starts
 *          context.branchOf: gives the branch checked out in a folder, or null when that folder is
 *          not this repository's, or while a merge is being finished
 *          context.checkFileOf: gives a file's path from its checkout when it holds a check, or null
 * Returns: the first refusal, else the first question, else null
 * Purpose: what the guard says of a command, before it runs
 */
export function judgeCommand(command, { cwd, branchOf, checkFileOf }) {
  const variables = new Set();
  let folder = cwd;
  let switched = null;
  let question = null;

  for (const written of callsOf(command)) {
    const call = startedProgram(written);

    if (CHANGES_FOLDER.has(call.program) && call.args[0] !== undefined) {
      folder = folderAfter(folder, call.args.find((arg) => !arg.startsWith('-')) ?? call.args[0]);
      switched = null;
    }

    const variable = setVariable(call);

    if (variable !== null) {
      variables.add(variable);
    }

    const git = call.program === 'git' ? gitCall(call) : null;
    const at = git?.folder ? folderAfter(folder, git.folder) : folder;
    const needsBranch = git !== null && (git.command === 'commit' || git.command === 'push');
    const branch = needsBranch ? (switched ?? branchOf(at)) : null;
    switched = (git && branchAfter(git)) ?? switched;
    const verdict = judgeCall(call, { folder, branch, variables, checkFileOf });

    if (verdict?.decision === 'deny') {
      return verdict;
    }

    question ??= verdict;
  }

  return question;
}

/**
 * checkoutOf
 *
 * Args:    file: an absolute path
 *          gitEntry: gives what `<folder>/.git` is: 'folder', the text of the file, or null
 * Returns: { root, isMain, common }: the checkout holding the file, whether it is the main one
 *          (its .git a folder) or a worktree (a file), and the repository's shared .git; or null
 *          outside any repository
 * Purpose: the rule of item 1 needs no one's identity, only where the file is
 */
export function checkoutOf(file, gitEntry) {
  let folder = path.dirname(path.resolve(file));

  for (;;) {
    const entry = gitEntry(folder);

    if (entry === 'folder') {
      return { root: folder, isMain: true, common: path.join(folder, '.git') };
    }

    if (entry !== null) {
      const pointer = /^gitdir:\s*(.+)$/mu.exec(entry)?.[1].trim() ?? '';
      const gitdir = path.resolve(folder, pointer);

      return { root: folder, isMain: false, common: path.dirname(path.dirname(gitdir)) };
    }

    const parent = path.dirname(folder);

    if (parent === folder) {
      return null;
    }

    folder = parent;
  }
}

/**
 * checkFile
 *
 * Args:    file: an absolute path
 *          checkout: its checkout (checkoutOf)
 * Returns: its path from the checkout's root when it holds a check, or null
 * Purpose: the files a change may not bend without the user knowing
 */
export function checkFile(file, checkout) {
  const relative = path.relative(checkout.root, path.resolve(file)).replaceAll('\\', '/');

  return CHECK_FILES.some((pattern) => pattern.test(relative)) ? relative : null;
}

/**
 * judgeEdit
 *
 * Args:    file: the absolute path an Edit, Write or NotebookEdit changes
 *          context.gitEntry: as checkoutOf takes it
 *          context.common: this repository's shared .git, to leave other repositories alone
 * Returns: a verdict, or null
 * Purpose: the main checkout writes only docs; a check's file is changed with the user's word
 */
export function judgeEdit(file, { gitEntry, common }) {
  const checkout = checkoutOf(file, gitEntry);

  if (checkout === null || path.resolve(checkout.common) !== path.resolve(common)) {
    return null;
  }

  const relative = path.relative(checkout.root, path.resolve(file)).replaceAll('\\', '/');

  if (checkout.isMain && !relative.startsWith('docs/')) {
    return deny(
      `Code is written in a worktree, by a builder: the main checkout only writes docs/ (${relative}). Hand the change to a builder in a worktree (\`pnpm stands take <stand> <branch>\`), or write it under docs/.`,
      false,
    );
  }

  const check = checkFile(file, checkout);

  return check === null
    ? null
    : ask(`Changes a file that holds a check (${check}): say why to the user first.`);
}
