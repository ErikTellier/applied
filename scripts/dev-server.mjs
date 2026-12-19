// The board's server for `pnpm dev`, kept up to date with its code: built (cargo's dev-server
// profile), the development board's diagram gallery seeded again when its code draws a new one
// (`applied-server gallery`, src/gallery.rs), then served. Every change to the Rust code, a
// migration or a Cargo file builds it again; a build that passes replaces the running server, one
// that fails leaves it running and says so. The page sees the board's new version and reloads
// itself, so the gallery shown is always the latest.
//
// The server runs from a copy of the binary: Windows keeps a running program's file locked, and
// the next build (or `pnpm seed`) must be able to write it.
import { spawn } from 'node:child_process';
import { copyFileSync, watch } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXE = process.platform === 'win32' ? '.exe' : '';
const BUILT = `${ROOT}target/dev-server/applied-server${EXE}`;
const RUNNING = `${ROOT}target/dev-server/applied-server-dev${EXE}`;
const BOARD = `${ROOT}boards/dev.db`;

// What a change must touch to build again (the gallery's drawings are in JSON), and the folders it
// never counts in
const WATCHED = /\.(rs|sql|toml)$|Cargo\.lock$|gallery-\w+\.json$/;
const IGNORED = /(^|[\\/])(target|node_modules)[\\/]/;

// The changes of one save gathered before a build, in ms
const SETTLE_MS = 300;

let server;
let building = false;
let again = false;
let timer;

// A command run to its end, its output shown; resolves with whether it passed
function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: 'inherit' });
    child.on('exit', (code) => {
      resolve(code === 0);
    });
    child.on('error', () => {
      resolve(false);
    });
  });
}

// The running server stopped, once it has gone
function stop() {
  const running = server;
  server = undefined;

  if (!running || running.exitCode !== null) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    running.once('exit', () => {
      resolve();
    });
    running.kill();
  });
}

// Built; when the build passes, the server replaced: stopped, its copy written, the gallery kept
// current, started again
async function rebuild() {
  if (building) {
    again = true;
    return;
  }

  building = true;
  const built = await run('cargo', ['build', '--profile', 'dev-server', '-p', 'applied-server']);

  if (built) {
    await stop();
    copyFileSync(BUILT, RUNNING);
    await run(RUNNING, ['gallery', '--db', BOARD]);
    server = spawn(RUNNING, ['serve', '--db', BOARD], { cwd: ROOT, stdio: 'inherit' });
  } else {
    console.error(
      server
        ? 'dev-server: the build failed, the server keeps its last version'
        : 'dev-server: the build failed, no server yet: fix the code to start it',
    );
  }

  building = false;

  if (again) {
    again = false;
    void rebuild();
  }
}

watch(`${ROOT}crates`, { recursive: true }, (_event, file) => {
  if (!file || !WATCHED.test(file) || IGNORED.test(file)) {
    return;
  }

  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`dev-server: ${file} changed, building again`);
    void rebuild();
  }, SETTLE_MS);
});

watch(ROOT, (_event, file) => {
  if (file === 'Cargo.lock' || file === 'Cargo.toml') {
    clearTimeout(timer);
    timer = setTimeout(() => void rebuild(), SETTLE_MS);
  }
});

// The server stopped with this script
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    server?.kill();
    process.exit(0);
  });
}

process.on('exit', () => {
  server?.kill();
});

void rebuild();
