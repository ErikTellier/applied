// `pnpm quick`: the fast verdict after a change, in a few lines. It finds what changed (by
// default the uncommitted changes, staged or not, and untracked files; when there are none, the
// last commit; `--since dev` for the whole branch), runs only the sides concerned, side
// by side, and prints ONE line when all passes. On failure it prints only the first failures,
// with file and line, in about 2 KB at most; the whole output of every step is in a log file
// whose path it prints. It always says what it did not run (end-to-end tests, the bench), so a
// green line is never read as more than it is. Exit code 0 or 1.
//
// Why: an agent that changes code must learn within seconds, and in few tokens, whether it is
// right (docs/specs/faster-safer-development.md, item 6). `pnpm check` stays the gate before a
// commit; this is the loop between two edits.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Where the logs and the tests' reports go: inside node_modules, which git and Prettier ignore
const CACHE = join(ROOT, 'node_modules', '.cache', 'quick');

// The most a failure report prints, in characters: what an agent reads after a red run
const MAX_REPORT = 2000;

// The failures shown per step: the first ones are the cause, the others often follow from them
const MAX_FAILURES = 4;

// What ESLint lints, and so what oxlint reads (the same files as the hook, scripts/claude-format.mjs)
const LINTED = /^(apps\/(web|e2e)|packages\/contracts)\/.*\.(ts|tsx|mts|js|mjs)$/;

/**
 * classify
 *
 * Args:    files: the changed files, paths from the repository's root with forward slashes
 * Returns: which sides the change concerns and how: `web` (the front's types, lint and tests),
 *          `webAll` (every front test, not only those related to the files), `contracts`, `e2e`,
 *          `icons`, `server`, and `lint` (the files oxlint reads)
 * Purpose: runs only what the change can break; a change in the shared contracts concerns both
 *          the front and the server
 */
export function classify(files) {
  const inside = (prefix) => files.filter((file) => file.startsWith(prefix));
  const web = inside('apps/web/');
  const contracts = inside('packages/contracts/');
  const rootConfig = files.filter((file) =>
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.oxlintrc\.json|tsconfig.*\.json)$/.test(
      file,
    ),
  );
  const webSources = web.filter((file) => /^apps\/web\/(src|test)\//.test(file));

  return {
    web: web.length > 0 || contracts.length > 0 || rootConfig.length > 0,
    // A file outside src/ and test/ (a config, the package.json) or the shared contracts can
    // change any test: all of them run, which costs about as much as asking which are related
    webAll: web.length > webSources.length || contracts.length > 0 || rootConfig.length > 0,
    webSources,
    contracts: contracts.length > 0,
    e2e: inside('apps/e2e/').length > 0,
    icons: inside('packages/icons/').length > 0,
    server:
      inside('crates/').length > 0 ||
      contracts.length > 0 ||
      files.some((file) => /^(Cargo\.(toml|lock)|\.cargo\/|rust-toolchain)/.test(file)),
    lint: files.filter((file) => LINTED.test(file)),
  };
}

/**
 * firstLines
 *
 * Args:    text: the output of a tool
 *          pattern: the lines to keep, one failure each
 *          limit: how many to keep
 * Returns: the first matching lines, trimmed, each cut at 300 characters
 * Purpose: the shared part of the readers of tsc's and oxlint's output
 */
function firstLines(text, pattern, limit) {
  return text
    .split(/\r?\n/)
    .filter((line) => pattern.test(line))
    .slice(0, limit)
    .map((line) => line.trim().slice(0, 300));
}

/**
 * readTsc
 *
 * Args:    output: what `tsc --noEmit` printed
 *          folder: the package where it ran, to give paths from the repository's root
 * Returns: the first errors, one line each, `path(line,col): error TSxxxx: message`
 * Purpose: a type error is read as the line it points at, nothing else
 */
export function readTsc(output, folder) {
  return firstLines(output, /\(\d+,\d+\): error TS\d+/, MAX_FAILURES).map((line) =>
    `${folder}/${line}`.replaceAll('\\', '/'),
  );
}

/**
 * readOxlint
 *
 * Args:    output: what `oxlint --format=unix` printed
 * Returns: the first errors, one line each, `path:line:col: message [rule]`
 * Purpose: the lint's verdict without its summary and its help texts
 */
export function readOxlint(output) {
  return firstLines(output, /^\S+:\d+:\d+: .*\[(Error|Warning)\//, MAX_FAILURES);
}

/**
 * readVitest
 *
 * Args:    json: the text of vitest's json report
 * Returns: `{ total, passed, failures }`: the counts and the first failed tests, one line each,
 *          `file:line test name: first line of the message`; a file that did not load counts too
 * Purpose: the json report keeps the failed test, its message and its line apart, where the
 *          console report spreads them over a screen
 */
export function readVitest(json) {
  const report = JSON.parse(json);
  const failures = [];

  for (const file of report.testResults ?? []) {
    const name = file.name.replaceAll('\\', '/').replace(/^.*?\/((apps|packages)\/)/, '$1');
    const failed = (file.assertionResults ?? []).filter((test) => test.status === 'failed');

    for (const test of failed) {
      const message = (test.failureMessages?.[0] ?? '').split(/\r?\n/)[0];
      const stack = (test.failureMessages?.[0] ?? '').match(
        /[\\/](test|src)[\\/][^\s:()]+:(\d+):\d+/,
      );
      const where = stack ? `${name}:${stack[2]}` : name;

      failures.push(`${where} ${test.fullName}: ${message}`.slice(0, 300));
    }

    if (failed.length === 0 && file.status === 'failed') {
      failures.push(`${name} did not run: ${(file.message ?? '').split(/\r?\n/)[0]}`.slice(0, 300));
    }
  }

  return { total: report.numTotalTests ?? 0, passed: report.numPassedTests ?? 0, failures };
}

/**
 * readCargo
 *
 * Args:    output: what cargo printed (stdout and stderr together)
 * Returns: the first failures, one or two lines each: a compile error with its `file:line`, a
 *          panic with its message, a failed formatting with the file
 * Purpose: `cargo test` prints about 40 KB even when it all passes; here only what failed
 */
export function readCargo(output) {
  const lines = output.split(/\r?\n/);
  const failures = [];

  lines.forEach((line, index) => {
    if (
      /^(error(\[E\d+\])?|warning): /.test(line) &&
      !/^error: (could not compile|aborting)/.test(line)
    ) {
      const arrow = lines.slice(index + 1, index + 4).find((next) => /^\s*--> /.test(next));

      failures.push(`${line}${arrow ? ` ${arrow.trim().slice(4)}` : ''}`);
    }

    const panic = line.match(/panicked at (.+:\d+):\d+:?$/);

    if (panic) {
      failures.push(`panic ${panic[1]}: ${lines[index + 1] ?? ''}`.trim());
    }

    if (/^Diff in /.test(line)) {
      failures.push(line.replace(/:\s*$/, ''));
    }
  });

  return failures.slice(0, MAX_FAILURES).map((failure) => failure.slice(0, 300));
}

/**
 * cargoTestCounts
 *
 * Args:    output: what `cargo test` printed
 * Returns: how many tests passed, summed over every test program
 * Purpose: the one line says how much ran
 */
export function cargoTestCounts(output) {
  let passed = 0;

  for (const match of output.matchAll(/test result: \w+\. (\d+) passed/g)) {
    passed += Number(match[1]);
  }

  return passed;
}

/**
 * run
 *
 * Args:    command: the program
 *          args: its arguments
 *          folder: where it runs
 * Returns: a promise of `{ code, output, ms }`, the output being stdout and stderr together
 * Purpose: every step runs the same way, so the steps can run side by side
 */
function run(command, args, folder) {
  const started = Date.now();

  return new Promise((done) => {
    const child = spawn(command, args, { cwd: folder, windowsHide: true });
    let output = '';

    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (cause) => done({ code: 1, output: `${output}${cause.message}`, ms: 0 }));
    child.on('close', (code) => done({ code: code ?? 1, output, ms: Date.now() - started }));
  });
}

/**
 * changedFiles
 *
 * Args:    since: a ref to compare the whole branch to (`--since dev`), or undefined for the loop
 *          between edits
 *          git: runs git and returns the lines it printed (a parameter so a test can fake it)
 * Returns: `{ files, base }`: the changed files that still exist, and a word saying what they were
 *          compared to. By default the uncommitted changes (staged, unstaged, untracked), and
 *          when there are none the last commit; with `since`, everything since the branch left it
 * Purpose: an agent commits as it goes, so the usual change to verify is the last edit or the
 *          last commit, not the whole branch
 */
export function changedFiles(since, git) {
  const exists = (file) => existsSync(join(ROOT, file));

  if (since !== undefined) {
    const base = git('merge-base', 'HEAD', since)[0] ?? since;
    const files = new Set([
      ...git('diff', '--name-only', '--diff-filter=d', base),
      ...git('ls-files', '--others', '--exclude-standard'),
    ]);

    return { files: [...files].filter(exists), base: `since ${since}` };
  }

  const working = new Set([
    ...git('diff', '--name-only', '--diff-filter=d', 'HEAD'),
    ...git('ls-files', '--others', '--exclude-standard'),
  ]);

  if (working.size > 0) {
    return { files: [...working].filter(exists), base: 'uncommitted' };
  }

  return {
    files: git('diff', '--name-only', '--diff-filter=d', 'HEAD~1', 'HEAD').filter(exists),
    base: 'last commit',
  };
}

/**
 * gitLines
 *
 * Args:    args: the arguments of a git command
 * Returns: the lines it printed, without the empty ones
 * Purpose: the real `git` of changedFiles
 */
function gitLines(...args) {
  return spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' })
    .stdout.split(/\r?\n/)
    .filter(Boolean);
}

/**
 * node
 *
 * Args:    folder: the package whose dependency is run
 *          bin: the file of the dependency, from the package's node_modules
 * Returns: the program and arguments prefix that run it with the current Node, no shell
 * Purpose: starts tsc and vitest without pnpm's or npx's seconds of startup
 */
function node(folder, bin) {
  return [process.execPath, resolve(ROOT, folder, 'node_modules', bin)];
}

/**
 * steps
 *
 * Args:    sides: what `classify` returned
 * Returns: the steps to run, as `{ name, chain }`: a chain is commands run one after the other,
 *          each `{ label, command, args, folder, read }`; chains run side by side
 * Purpose: the plan of the run, apart from its execution so it can be tested
 */
export function steps(sides) {
  const chains = [];
  const tsc = (folder) => {
    const [command, bin] = node(folder, 'typescript/bin/tsc');

    return { label: `types ${folder}`, command, args: [bin, '--noEmit'], folder, read: 'tsc' };
  };

  if (sides.web) {
    chains.push([tsc('apps/web')]);
  }

  if (sides.contracts) {
    chains.push([tsc('packages/contracts')]);
  }

  if (sides.e2e) {
    chains.push([tsc('apps/e2e')]);
  }

  if (sides.lint.length > 0) {
    const [command, bin] = [process.execPath, resolve(ROOT, 'node_modules/oxlint/bin/oxlint')];

    chains.push([
      {
        label: `lint ${sides.lint.length} files`,
        command,
        args: [bin, '--type-aware', '--format=unix', ...sides.lint],
        folder: ROOT,
        read: 'oxlint',
      },
    ]);
  }

  if (sides.web) {
    const [command, bin] = node('apps/web', 'vitest/vitest.mjs');
    const related = sides.webAll
      ? []
      : ['related', ...sides.webSources.map((file) => resolve(ROOT, file))];

    // No related test is not a failure: a file no test imports has nothing to run
    chains.push([
      {
        label: sides.webAll ? 'front tests' : 'front tests related',
        command,
        args: [
          bin,
          ...(related.length > 0 ? related : ['run']),
          '--run',
          '--passWithNoTests',
          '--reporter=json',
          `--outputFile.json=${resolve(CACHE, 'front-tests.json')}`,
        ],
        folder: resolve(ROOT, 'apps/web'),
        read: 'vitest',
        report: resolve(CACHE, 'front-tests.json'),
      },
    ]);
  }

  if (sides.contracts) {
    const [command, bin] = node('packages/contracts', 'vitest/vitest.mjs');

    chains.push([
      {
        label: 'contracts tests',
        command,
        args: [
          bin,
          'run',
          '--reporter=json',
          `--outputFile.json=${resolve(CACHE, 'contracts-tests.json')}`,
        ],
        folder: resolve(ROOT, 'packages/contracts'),
        read: 'vitest',
        report: resolve(CACHE, 'contracts-tests.json'),
      },
    ]);
  }

  if (sides.icons) {
    chains.push([
      {
        label: 'icons tests',
        command: process.execPath,
        args: ['--test', 'scripts/icon-sets.test.mjs'],
        folder: resolve(ROOT, 'packages/icons'),
        read: 'plain',
      },
    ]);
  }

  if (sides.server) {
    chains.push([
      {
        label: 'rust format',
        command: 'cargo',
        args: ['fmt', '-p', 'applied-server', '--check'],
        folder: ROOT,
        read: 'cargo',
      },
      {
        label: 'rust clippy',
        command: 'cargo',
        args: ['clippy', '-p', 'applied-server', '--', '-D', 'warnings'],
        folder: ROOT,
        read: 'cargo',
      },
      {
        label: 'rust tests',
        command: 'cargo',
        args: ['test', '-p', 'applied-server'],
        folder: ROOT,
        read: 'cargo',
      },
    ]);
  }

  return chains;
}

/**
 * runChain
 *
 * Args:    chain: commands run one after the other, stopping at the first failure
 * Returns: a promise of the results, `{ label, code, output, ms, read }` of each command run
 * Purpose: clippy's errors make the tests' build pointless
 */
async function runChain(chain) {
  const results = [];

  for (const step of chain) {
    const result = await run(step.command, step.args, step.folder);

    results.push({ ...step, ...result });

    if (result.code !== 0) {
      break;
    }
  }

  return results;
}

/**
 * describe
 *
 * Args:    result: a step's result
 * Returns: `{ ok, summary, failures }`: a short word for the one line, and the failures to print
 * Purpose: turns each tool's output into the same small shape
 */
function describe(result) {
  const ok = result.code === 0;
  const output = result.output;

  if (result.read === 'tsc') {
    return { ok, summary: result.label, failures: readTsc(output, result.label.slice(6)) };
  }

  if (result.read === 'oxlint') {
    return { ok, summary: result.label, failures: readOxlint(output) };
  }

  if (result.read === 'vitest') {
    const json = readFileSync(result.report, 'utf8');

    try {
      const counts = readVitest(json);

      return {
        ok,
        summary: `${result.label} ${counts.passed}/${counts.total}`,
        failures: counts.failures,
      };
    } catch {
      return {
        ok,
        summary: result.label,
        failures: [output.trim().split(/\r?\n/).slice(-5).join(' | ').slice(0, 300)],
      };
    }
  }

  if (result.read === 'cargo') {
    const counts = result.label === 'rust tests' ? ` ${cargoTestCounts(output)}` : '';

    return { ok, summary: `${result.label}${counts}`, failures: readCargo(output) };
  }

  return { ok, summary: result.label, failures: output.trim().split(/\r?\n/).slice(-4) };
}

/**
 * main
 *
 * Returns: a promise of the exit code: 0 when everything run passed, otherwise 1
 * Purpose: the whole run: what changed, what to run, the verdict in a few lines
 */
async function main() {
  const started = Date.now();
  const at = process.argv.indexOf('--since');
  const { files, base } = changedFiles(
    at === -1 ? undefined : (process.argv[at + 1] ?? 'dev'),
    gitLines,
  );
  const sides = classify(files);
  const chains = steps(sides);
  const notRun = 'not run: e2e, bench (pnpm check:full, pnpm bench:quick)';

  if (chains.length === 0) {
    console.log(
      `quick [${base}]: nothing to run, ${files.length === 0 ? 'nothing changed' : `${files.length} changed files, none in the front or the server`} | ${notRun}`,
    );

    return 0;
  }

  const results = (await Promise.all(chains.map(runChain))).flat();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const described = results.map((result) => ({ ...describe(result), result }));
  const failed = described.filter((entry) => !entry.ok);
  const log = join(CACHE, 'quick.log');

  writeFileSync(
    log,
    results
      .map(
        (result) => `=== ${result.label} (exit ${result.code}, ${result.ms} ms)\n${result.output}`,
      )
      .join('\n'),
  );

  if (failed.length === 0) {
    console.log(
      `quick ok ${seconds}s [${base}]: ${described.map((entry) => entry.summary).join(', ')} | ${notRun}`,
    );

    return 0;
  }

  const report = failed
    .flatMap((entry) => [
      `FAIL ${entry.summary}`,
      ...entry.failures.map((failure) => `  ${failure}`),
    ])
    .join('\n');
  const clipped = report.length > MAX_REPORT ? `${report.slice(0, MAX_REPORT)}\n  ...` : report;

  console.log(`quick FAILED ${seconds}s [${base}]\n${clipped}\nfull output: ${log}\n${notRun}`);

  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
