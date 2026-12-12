// Makes this checkout ready to run, test and measure, and does nothing more when it already is:
// the root .env copied from .env.example when missing, and git's hooks taken from .githooks (the
// checks before a push, docs/specs/releases.md). Run by `pnpm bootstrap`, and before
// `pnpm dev`, the tests and the bench. Nothing else to start: the board's server runs on SQLite
// files (docs/specs/tauri-rust-sqlite.md), with no database server and no Docker.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV_FILE = `${ROOT}.env`;
const ENV_EXAMPLE = `${ROOT}.env.example`;

if (!existsSync(ENV_FILE)) {
  copyFileSync(ENV_EXAMPLE, ENV_FILE);
  console.log('bootstrap: .env created from .env.example');
}

// The hooks of this checkout, set once; outside a git checkout (a copy of the files) nothing
try {
  const hooks = execFileSync('git', ['config', '--get', 'core.hooksPath'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

  if (hooks !== '.githooks') {
    throw new Error('not set');
  }
} catch {
  try {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: ROOT, stdio: 'ignore' });
    console.log('bootstrap: git hooks taken from .githooks (the checks before a push)');
  } catch {
    // Not a git checkout
  }
}
