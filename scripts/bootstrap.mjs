// Makes this checkout ready to run, test and measure, and does nothing more when it already is:
// the root .env copied from .env.example when missing. Run by `pnpm bootstrap`, and before
// `pnpm dev`, the tests and the bench. Nothing else to start: the board's server runs on SQLite
// files (docs/specs/tauri-rust-sqlite.md), with no database server and no Docker.
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV_FILE = `${ROOT}.env`;
const ENV_EXAMPLE = `${ROOT}.env.example`;

if (!existsSync(ENV_FILE)) {
  copyFileSync(ENV_EXAMPLE, ENV_FILE);
  console.log('bootstrap: .env created from .env.example');
}
