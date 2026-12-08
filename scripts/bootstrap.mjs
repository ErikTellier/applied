// Makes this checkout ready to run, test and measure, and does nothing more when it already is:
// the root .env copied from .env.example when missing, then PostgreSQL reached, started through
// Docker Compose when it does not answer. Run by `pnpm bootstrap`, and before `pnpm dev` and
// `pnpm check:full`, so none of them stops on a missing database. Every failure says what to do.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV_FILE = `${ROOT}.env`;
const ENV_EXAMPLE = `${ROOT}.env.example`;

// How long a TCP connection to PostgreSQL may take before it counts as down
const PROBE_TIMEOUT_MS = 1_000;

/**
 * fail
 *
 * Args:    message: what went wrong and what to do
 * Returns: never; the process exits with 1
 */
function fail(message) {
  console.error(`bootstrap: ${message}`);
  process.exit(1);
}

/**
 * reachable
 *
 * Args:    host, port: where PostgreSQL listens
 * Returns: whether a TCP connection opens there within PROBE_TIMEOUT_MS
 */
function reachable(host, port) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(PROBE_TIMEOUT_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

if (!existsSync(ENV_FILE)) {
  copyFileSync(ENV_EXAMPLE, ENV_FILE);
  console.log('bootstrap: .env created from .env.example');
}

// The shell's variables win over the file, as everywhere else
process.loadEnvFile(ENV_FILE);

const host = process.env['POSTGRES_HOST'] ?? 'localhost';
const port = Number(process.env['POSTGRES_PORT'] ?? 5432);

if (await reachable(host, port)) {
  console.log(`bootstrap: PostgreSQL answers on ${host}:${String(port)}`);
  process.exit(0);
}

console.log(`bootstrap: PostgreSQL does not answer on ${host}:${String(port)}, starting it`);

try {
  execFileSync('docker', ['info'], { stdio: 'ignore' });
} catch {
  fail('Docker is not running: start Docker Desktop, then run `pnpm bootstrap` again');
}

try {
  execFileSync('docker', ['compose', 'up', '-d', '--wait'], { cwd: ROOT, stdio: 'inherit' });
} catch {
  fail('`docker compose up` failed (see above); `docker compose logs postgres` tells why');
}

if (!(await reachable(host, port))) {
  fail(`PostgreSQL started but does not answer on ${host}:${String(port)}: check POSTGRES_PORT`);
}

console.log('bootstrap: PostgreSQL ready');
