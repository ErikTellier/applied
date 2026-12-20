// `pnpm stands`: three warm worktrees, used again from one piece of work to the next
// (docs/specs/faster-safer-development.md, "Technical requirements"). A new worktree costs 3 to 5
// minutes of install and Rust build before its first check; a stand is already installed and
// built, with its own ports in its .env, so a builder sent to it runs `pnpm quick` at once and
// two builders never share a port, a board or a build.
//
//   pnpm stands                      the stands: free or busy, branch, uncommitted changes
//   pnpm stands create               makes the missing ones (worktree, .env, install, build)
//   pnpm stands take <stand> <branch> a free stand on a new branch from dev, warmed; prints its path
//   pnpm stands free <stand>         back to its own branch, at dev, once clean and merged
//   pnpm stands warm <stand>         installs and builds again (after dev moved a lot)
//
// A stand is free when it is on its own branch (`stand/<n>`) with nothing uncommitted. Nothing
// here deletes, resets or discards: a stand with uncommitted work, or on a branch dev does not
// hold, is refused with the reason. The stands live in the main checkout's .claude/worktrees/.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// How many stands: three builders at most on this PC (the spec's "How many at once")
const COUNT = 3;

// The branch every stand and every piece starts from
const BASE = 'dev';

/**
 * standsOf
 *
 * Args:    main: the main checkout's root
 * Returns: the stands, each { name, path, branch, ports }: stand-1 has E2E_FIRST_PORT 4450, API_PORT
 *          4510 and WEB_PORT 4511, the next ones 10 higher; clear of the main checkout (4310,
 *          4340) and of the ports the worktrees took by hand so far (4350 to 4421)
 * Purpose: the one place a stand's name, place and ports are decided
 */
export function standsOf(main) {
  return Array.from({ length: COUNT }, (_, at) => {
    const index = at + 1;

    return {
      name: `stand-${index}`,
      path: path.join(main, '.claude', 'worktrees', `stand-${index}`),
      branch: `stand/${index}`,
      ports: {
        API_PORT: 4500 + index * 10,
        WEB_PORT: 4501 + index * 10,
        E2E_FIRST_PORT: 4440 + index * 10,
      },
    };
  });
}

/**
 * envFor
 *
 * Args:    example: the text of .env.example
 *          ports: the stand's ports, by variable
 * Returns: the stand's .env: the example with its ports set, the comments kept
 * Purpose: a stand's server, front and end-to-end stands listen where no other checkout does
 */
export function envFor(example, ports) {
  let text = example;

  for (const [name, value] of Object.entries(ports)) {
    const line = new RegExp(`^${name}=.*$`, 'mu');
    text = line.test(text)
      ? text.replace(line, `${name}=${value}`)
      : `${text.trimEnd()}\n${name}=${value}\n`;
  }

  return text;
}

/**
 * stateOf
 *
 * Args:    stand: a stand (standsOf)
 *          seen: { exists, branch, changes }: what git says of its folder
 * Returns: 'missing', 'free' (on its own branch, clean) or 'busy'
 * Purpose: what `take` may use
 */
export function stateOf(stand, { exists, branch, changes }) {
  if (!exists) {
    return 'missing';
  }

  return branch === stand.branch && changes === 0 ? 'free' : 'busy';
}

/**
 * whyNotFree
 *
 * Args:    stand: a stand (standsOf)
 *          seen: { exists, branch, changes, merged }: merged is true when dev holds its HEAD
 * Returns: why `free` must refuse it, or null when it may go back to its own branch
 * Purpose: a stand is never freed with work that only it holds
 */
export function whyNotFree(stand, { exists, branch, changes, merged }) {
  if (!exists) {
    return `${stand.name} does not exist: \`pnpm stands create\` makes it.`;
  }

  if (changes > 0) {
    return `${stand.name} has ${changes} uncommitted change(s) on ${branch || 'a detached HEAD'}: commit them, or tell the user; nothing is discarded.`;
  }

  if (branch !== stand.branch && !merged) {
    return `${branch || 'its HEAD'} is not merged into ${BASE}: the stand stays busy until the user merges it, so no commit is lost from sight.`;
  }

  return null;
}

/**
 * isBranchName
 *
 * Args:    name: a branch name given to `take`
 * Returns: true for a feature/, fix/ or lane/ branch with a plain name
 * Purpose: the branches of CLAUDE.md, and never dev, main or a stand's own
 */
export function isBranchName(name) {
  return /^(?:feature|fix|lane|chore|docs)\/[a-z0-9][a-z0-9._-]*$/u.test(name ?? '');
}

/**
 * run
 *
 * Args:    command: a program
 *          args: its arguments
 *          folder: where it runs
 * Returns: { ok, out }: whether it exited 0, and its output, stdout and stderr together
 * Purpose: one way to run git, pnpm and cargo, on Windows too (through the shell for pnpm)
 */
function run(command, args, folder) {
  // pnpm is a .cmd on Windows, which only a shell runs; the arguments here are this file's own
  // words, never a user's text, so they are joined into one command line
  const isShell = process.platform === 'win32' && command === 'pnpm';
  const result = spawnSync(isShell ? [command, ...args].join(' ') : command, isShell ? [] : args, {
    cwd: folder,
    encoding: 'utf8',
    shell: isShell,
    maxBuffer: 64 * 1024 * 1024,
  });

  return { ok: result.status === 0, out: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim() };
}

/**
 * mainCheckout
 *
 * Args:    none
 * Returns: the main checkout's root, from git's shared folder, whichever checkout this script is in
 * Purpose: the stands are the main checkout's, wherever `pnpm stands` is run from
 */
function mainCheckout() {
  const common = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], ROOT);

  if (!common.ok) {
    throw new Error(`not in a git checkout: ${common.out}`);
  }

  return path.dirname(common.out);
}

/**
 * look
 *
 * Args:    stand: a stand
 * Returns: { exists, branch, changes, merged } as git sees its folder
 * Purpose: the facts every command decides from
 */
function look(stand) {
  if (!existsSync(path.join(stand.path, '.git'))) {
    return { exists: false, branch: '', changes: 0, merged: false };
  }

  const branch = run('git', ['branch', '--show-current'], stand.path).out;
  const status = run('git', ['status', '--porcelain'], stand.path).out;
  const merged = run('git', ['merge-base', '--is-ancestor', 'HEAD', BASE], stand.path).ok;

  return { exists: true, branch, changes: status === '' ? 0 : status.split('\n').length, merged };
}

/**
 * step
 *
 * Args:    label: what is done, for the user
 *          command, args, folder: as run takes them
 * Returns: nothing; throws with the output's end when the step fails
 * Purpose: each step of a warm-up says its time in one line
 */
function step(label, command, args, folder) {
  const started = Date.now();
  const result = run(command, args, folder);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  if (!result.ok) {
    throw new Error(`${label} failed after ${seconds} s:\n${result.out.slice(-1500)}`);
  }

  console.log(`  ${label}: ${seconds} s`);
}

/**
 * warm
 *
 * Args:    stand: an existing stand
 * Returns: nothing; installs and builds what `pnpm quick` and the front need
 * Purpose: what makes a stand's first check take seconds: the dependencies, the Rust builds of
 *          clippy and of the tests, the front's types cache and its dist (the desktop app needs it)
 */
function warm(stand) {
  writeFileSync(
    path.join(stand.path, '.env'),
    envFor(readFileSync(path.join(stand.path, '.env.example'), 'utf8'), stand.ports),
  );
  step('install', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], stand.path);
  step('bootstrap', 'node', ['scripts/bootstrap.mjs'], stand.path);
  step('front types', 'pnpm', ['--filter', '@applied/web', 'typecheck'], stand.path);
  step(
    'front build',
    'pnpm',
    ['exec', 'turbo', 'run', 'build', '--filter=@applied/web'],
    stand.path,
  );
  step(
    'server clippy',
    'cargo',
    ['clippy', '-p', 'applied-server', '--', '-D', 'warnings'],
    stand.path,
  );
  step('server tests build', 'cargo', ['test', '-p', 'applied-server', '--no-run'], stand.path);
}

/**
 * create
 *
 * Args:    stands: the stands
 * Returns: nothing; makes and warms each missing stand, one after the other
 * Purpose: three Rust builds at once would hold the PC for long; one at a time is as fast overall
 */
function create(stands) {
  const main = mainCheckout();

  for (const stand of stands) {
    if (look(stand).exists) {
      console.log(`${stand.name}: already there, left as it is`);
      continue;
    }

    const hasBranch = run('git', ['rev-parse', '--verify', '--quiet', stand.branch], main).ok;
    const args = hasBranch
      ? ['worktree', 'add', stand.path, stand.branch]
      : ['worktree', 'add', '-b', stand.branch, stand.path, BASE];

    console.log(`${stand.name}: created at ${stand.path}`);
    step('worktree', 'git', args, main);
    warm(stand);
  }
}

/**
 * take
 *
 * Args:    stand: a stand
 *          branch: the piece's new branch
 * Returns: nothing; the stand on that branch, from dev, warmed; its path printed last
 * Purpose: a builder starts on a stand that checks in seconds
 */
function take(stand, branch) {
  const seen = look(stand);
  const state = stateOf(stand, seen);

  if (state !== 'free') {
    throw new Error(
      state === 'missing'
        ? `${stand.name} does not exist: \`pnpm stands create\` makes it.`
        : `${stand.name} is busy (${seen.branch || 'detached'}, ${seen.changes} uncommitted): take another, or free it once merged.`,
    );
  }

  if (!isBranchName(branch)) {
    throw new Error(`"${branch}" is not a branch of this project: feature/<name> or fix/<name>.`);
  }

  step(`branch ${branch} from ${BASE}`, 'git', ['switch', '-c', branch, BASE], stand.path);
  warm(stand);
  console.log(stand.path);
}

/**
 * free
 *
 * Args:    stand: a stand
 * Returns: nothing; the stand back on its own branch, brought to dev, warmed
 * Purpose: the stand is ready for the next piece, and nothing it held is lost
 */
function free(stand) {
  const why = whyNotFree(stand, look(stand));

  if (why !== null) {
    throw new Error(why);
  }

  step(`back to ${stand.branch}`, 'git', ['switch', stand.branch], stand.path);
  step(`${stand.branch} to ${BASE}`, 'git', ['merge', '--ff-only', BASE], stand.path);
  warm(stand);
  console.log(`${stand.name}: free`);
}

/**
 * list
 *
 * Args:    stands: the stands
 * Returns: nothing; prints one line a stand
 * Purpose: which stand to take, and which hold work
 */
function list(stands) {
  for (const stand of stands) {
    const seen = look(stand);
    const state = stateOf(stand, seen);
    const changes = seen.changes > 0 ? `, ${seen.changes} uncommitted` : '';
    const where =
      state === 'missing' ? '' : `  ${seen.branch || 'detached'}${changes}  ${stand.path}`;

    console.log(`${stand.name}  ${state}${where}`);
  }
}

/**
 * main
 *
 * Args:    argv: the command's words, after `pnpm stands`
 * Returns: nothing; exits 1 with the reason when refused
 * Purpose: the command line
 */
function main(argv) {
  const stands = standsOf(mainCheckout());
  const [command, name, branch] = argv;
  const stand = stands.find((found) => found.name === name);

  if (command === undefined) {
    list(stands);
  } else if (command === 'create') {
    create(stands);
  } else if (stand === undefined) {
    throw new Error(
      `Usage: pnpm stands [create | take <stand> <branch> | free <stand> | warm <stand>], stands ${stands.map((found) => found.name).join(', ')}`,
    );
  } else if (command === 'take') {
    take(stand, branch);
  } else if (command === 'free') {
    free(stand);
  } else if (command === 'warm') {
    warm(stand);
  } else {
    throw new Error(`Unknown command "${command}"`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (cause) {
    console.error(`stands: ${cause instanceof Error ? cause.message : String(cause)}`);
    process.exitCode = 1;
  }
}
