// The boards the journey is played on (docs/specs/session-recorder.md, item 6): the example, a page of a
// thousand objects and an empty one, baked before anything is recorded, then copied once a play, so that
// every play of every version begins on the same project.
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BOARDS = fileURLToPath(new URL('../apps/e2e/boards/', import.meta.url));
const SERVER = fileURLToPath(
  new URL(
    `../target/release/applied-server${process.platform === 'win32' ? '.exe' : ''}`,
    import.meta.url,
  ),
);

/** The titles of the journey's own pages, by which it finds them (session/example.journey.ts). */
const THOUSAND_PAGE = 'Journey: a thousand objects';
const EMPTY_PAGE = 'Journey: an empty page';

const PLAYS = 3;
const COLUMNS = 40;
const ROWS = 25;
const STEP_X = 140;
const STEP_Y = 80;
// The most changes a request may hold (MAX_BATCH, @applied/contracts/change)
const BATCH = 500;
const READY_MS = 60_000;
const POLL_MS = 200;

const wait = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// A board's file and what SQLite keeps beside it
const files = (name) => ['', '-wal', '-shm'].map((end) => `${BOARDS}${name}.db${end}`);

/**
 * makeJourneyBoards
 *
 * Args:    port: a free port, for the server that prepares them; originOf: where a page's region begins
 *          (insideOrigin)
 * Returns: once boards/journey-1.db to journey-3.db are the same project, baked, none of them open
 */
export async function makeJourneyBoards(port, originOf) {
  mkdirSync(BOARDS, { recursive: true });

  for (const name of ['journey', ...plays().map((play) => `journey-${play}`)]) {
    for (const file of files(name)) {
      rmSync(file, { force: true });
    }
  }

  const [board] = files('journey');
  execFileSync(SERVER, ['seed', '--db', board, '--kind', 'diagrams'], { stdio: 'ignore' });
  const server = spawn(SERVER, ['serve', '--db', board, '--port', String(port)], {
    stdio: 'ignore',
    windowsHide: true,
  });

  try {
    await fill(`http://127.0.0.1:${port}`, originOf);
  } finally {
    const gone = new Promise((resolve) => {
      server.once('exit', resolve);
    });
    server.kill();
    await gone;
  }

  for (const play of plays()) {
    const copies = files(`journey-${play}`);
    // The log too: the server was stopped at once, and may have left its last writes there
    files('journey')
      .slice(0, 2)
      .forEach((file, i) => {
        if (existsSync(file)) {
          copyFileSync(file, copies[i]);
        }
      });
  }
}

const plays = () => Array.from({ length: PLAYS }, (_, i) => String(i + 1));

async function fill(url, originOf) {
  const api = async (method, path, body) => {
    const answer = await fetch(`${url}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    if (!answer.ok) {
      throw new Error(`${method} ${path}: ${String(answer.status)} ${await answer.text()}`);
    }

    return answer.json();
  };
  const board = await until('the server', () => api('GET', '/v1/board').catch(() => undefined));
  const section = board.notebook.sections.at(-1).id;
  const { id } = await api('POST', '/v1/pages', { section, title: THOUSAND_PAGE });
  await api('POST', '/v1/pages', { section, title: EMPTY_PAGE });
  const { notebook } = await api('GET', '/v1/board');
  const origin = originOf(notebook.pages.find((page) => page.id === id).region);
  const changes = Array.from({ length: COLUMNS * ROWS }, (_, i) => ({
    op: 'create',
    ref: `journey-${String(i)}`,
    brick: {
      x: origin.x + (i % COLUMNS) * STEP_X,
      y: origin.y + Math.floor(i / COLUMNS) * STEP_Y,
      width: 120,
      height: 60,
      fill: i % 6,
      border: 2,
      dashed: false,
      text: `Object ${String(i + 1)}`,
      textSize: 1,
      align: 0,
    },
  }));

  for (let from = 0; from < changes.length; from += BATCH) {
    await api('POST', `/v1/board/${String(board.version)}/changes`, {
      changes: changes.slice(from, from + BATCH),
    });
  }

  // Baked, so that no play pays for what was made here
  await until('the bake', async () => {
    const { seq, baked, live } = await api('GET', '/v1/board');
    return baked >= seq || live?.length === 0;
  });
}

async function until(what, ready) {
  for (const end = Date.now() + READY_MS; Date.now() < end; await wait(POLL_MS)) {
    const found = await ready();

    if (found) {
      return found;
    }
  }

  throw new Error(`The journey's boards: ${what} was not ready in ${String(READY_MS / 1000)} s.`);
}
