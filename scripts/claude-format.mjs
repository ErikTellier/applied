// Claude Code's PostToolUse hook on Edit and Write (.claude/settings.json): the file just written
// formatted by Prettier, as `pnpm format` would, so `pnpm check` never stops on formatting. Reads
// the hook's JSON on stdin; leaves alone a file outside the repository, one .prettierignore names,
// or one Prettier has no parser for. Never fails the edit: a file Prettier cannot parse is left
// as it is (typecheck and lint will say why).
//
// Then the fast lint: oxlint (.oxlintrc.json, type-aware, ~0.4 s) on a file of a linted package.
// Its errors go to stderr with exit code 2, the one code Claude Code shows to the model; the hook
// is silent otherwise, and any other failure of oxlint itself is ignored, never a broken hook.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// The packages ESLint lints, and the extensions oxlint reads: the same files the check lints
const LINTED = /^(apps[\\/](web|e2e)|packages[\\/]contracts)[\\/].*\.(ts|tsx|mts|js|mjs)$/;

/**
 * oxlintErrors
 *
 * Args:    inRepository: the edited file's path from the repository's root
 * Returns: oxlint's report when it found errors in the file, otherwise an empty string
 * Purpose: tells Claude at once of a mistake ESLint would report much later, in `pnpm check`
 */
function oxlintErrors(inRepository) {
  if (!LINTED.test(inRepository)) {
    return '';
  }

  const bin = resolve(ROOT, 'node_modules/oxlint/bin/oxlint');
  const run = spawnSync(process.execPath, [bin, '--type-aware', '--format=unix', inRepository], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 10_000,
  });

  // Status 1 is "errors found"; a crash or a timeout is not the file's fault
  return run.status === 1 ? run.stdout.trim() : '';
}

let input = '';

for await (const chunk of process.stdin) {
  input += chunk;
}

const hook = JSON.parse(input || '{}');
const path = hook.tool_response?.filePath ?? hook.tool_input?.file_path;

if (typeof path !== 'string') {
  process.exit(0);
}

const file = resolve(path);
const inRepository = relative(ROOT, file);

if (inRepository.startsWith('..') || resolve(ROOT, inRepository) !== file) {
  process.exit(0);
}

try {
  const info = await prettier.getFileInfo(file, {
    ignorePath: resolve(ROOT, '.prettierignore'),
    resolveConfig: true,
  });

  if (info.ignored || info.inferredParser === null) {
    process.exit(0);
  }

  const options = (await prettier.resolveConfig(file)) ?? {};
  const source = readFileSync(file, 'utf8');
  const formatted = await prettier.format(source, { ...options, filepath: file });

  if (formatted !== source) {
    writeFileSync(file, formatted);
  }
} catch {
  // A syntax error: left to the compiler and the linter
}

const errors = oxlintErrors(inRepository);

if (errors !== '') {
  process.stderr.write(`oxlint found errors in ${inRepository}:\n${errors}\n`);
  process.exit(2);
}
