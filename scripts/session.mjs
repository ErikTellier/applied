// `pnpm session` (docs/specs/session-recorder.md): what a session recorded says, in the terminal, for the
// developer and for a coding agent.
//
//   pnpm session [--against <recording>]            plays the journey three times, then its report
//   pnpm session report <recording> [--alone] [--against <other>] [--finding <n>] [--operation <name>] [--json]
//   pnpm session export <recording> [--to <address>] the recording for OpenTelemetry, written beside it, or
//                                                    sent to a collector: nothing is sent without an address
//
// A recording is its folder, its id, or `last`. One that is a play of a journey brings the others of its run.
// What is said is calculated in packages/contracts (session.*.ts), read here from the sources: nothing to
// build before reading a recording.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The contracts import one another as built (`./x.js`): read as sources, by Node itself, those are `./x.ts`
registerHooks({
  resolve(specifier, context, next) {
    const source =
      context.parentURL?.includes('/packages/contracts/') && /^\.\.?\/.*\.js$/u.test(specifier);
    return next(source ? specifier.replace(/\.js$/u, '.ts') : specifier, context);
  },
});

const { readLines, readRecording } = await import('../packages/contracts/src/session.recording.ts');
const { reportMarkdown, reportOf } = await import('../packages/contracts/src/session.report.ts');
const { frameMetrics, gathered, otlpFaults } =
  await import('../packages/contracts/src/session.otlp.ts');

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const E2E = join(ROOT, 'apps', 'e2e');

// Where recordings are kept: the journey's, then those of the development board
const KEPT = [join(E2E, 'boards', 'sessions'), join(ROOT, 'boards', 'sessions')];

// Under what a collector takes in one request (4 MB for some, 20 for OpenTelemetry's own)
const REQUEST_CHARACTERS = 1_000_000;
const TRIES = 4;
const RETRY_MS = 500;
const ANSWER_MS = 30_000;
// What OTLP says may be tried again
const BUSY = new Set([429, 502, 503, 504]);

class Refused extends Error {}

/**
 * findRecording
 *
 * Args:    name: a recording's folder, its id, or `last`; kept: the folders recordings are kept in
 * Returns: its folder; throws when there is none
 */
export function findRecording(name, kept = KEPT) {
  const folders = kept.filter((folder) => existsSync(folder));

  if (name === 'last') {
    // An id is the date it began: the last in order is the last made
    const last = folders
      .flatMap((folder) => recordingsIn(folder))
      .sort((a, b) => (basename(a) < basename(b) ? -1 : 1))
      .at(-1);

    if (last) {
      return last;
    }

    throw new Refused(`No recording is kept in ${kept.join(' nor in ')}.`);
  }

  const found = [resolve(name), ...folders.map((folder) => join(folder, name))].find(isRecording);

  if (!found) {
    throw new Refused(`No recording "${name}": give its folder, its id, or "last".`);
  }

  return found;
}

const FILES = ['session.json', 'traces.jsonl', 'metrics.jsonl', 'frames.bin'];
const isRecording = (folder) => FILES.some((file) => existsSync(join(folder, file)));
const recordingsIn = (folder) =>
  readdirSync(folder)
    .map((name) => join(folder, name))
    .filter(isRecording);

/**
 * openRecording
 *
 * Args:    folder: a recording's
 * Returns: it, read
 */
export function openRecording(folder) {
  const text = (file) => {
    const path = join(folder, file);
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  };
  const frames = join(folder, 'frames.bin');
  const recording = readRecording({
    session: text('session.json'),
    traces: text('traces.jsonl'),
    metrics: text('metrics.jsonl'),
    frames: existsSync(frames) ? readFileSync(frames) : undefined,
  });
  // Cut before its first line was whole, it still has its folder's name
  recording.info.id ||= basename(folder);
  return recording;
}

/**
 * playsOf
 *
 * Args:    folder: a recording's
 * Returns: the recordings of its run, in the order they were played, or it alone when it is no journey's
 */
export function playsOf(folder) {
  const one = openRecording(folder);
  const run = one.info.journey?.run;

  if (!run) {
    return [one];
  }

  // session.json alone tells the run: the others are not read whole for it
  const same = recordingsIn(dirname(folder)).filter((other) => runOf(other) === run);
  return same
    .map((other) => (other === folder ? one : openRecording(other)))
    .sort((a, b) => a.info.journey.play - b.info.journey.play);
}

function runOf(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, 'session.json'), 'utf8')).journey?.run;
  } catch {
    return undefined;
  }
}

/**
 * sayReport
 *
 * Args:    plays, against: recordings; asked: { finding, operation, json, alone, name (of the recording, for the
 *          commands it gives) }
 * Returns: the report, in Markdown or in JSON
 */
export function sayReport(plays, against, { finding, operation, json, alone, name }) {
  const report = reportOf(plays, against);
  // The numbers of its findings are only right for the same plays
  const command = `pnpm session report ${name}${alone ? ' --alone' : ''}`;

  return json
    ? JSON.stringify(report, null, 2)
    : reportMarkdown(report, { finding, operation, command });
}

/**
 * exportRecording
 *
 * Args:    folder: a recording's; to: a collector's address, undefined to write the files
 * Returns: what was done, in words. Without an address the traces and the metrics are written in
 *          <recording>/otlp, the frames among the metrics. With one, they are sent to it.
 */
export async function exportRecording(folder, to) {
  const recording = openRecording(folder);
  const lines = (file) => {
    const path = join(folder, file);
    return existsSync(path) ? readLines(readFileSync(path, 'utf8')).lines : [];
  };
  const traces = lines('traces.jsonl');
  const metrics = [...lines('metrics.jsonl'), ...frameMetrics(recording)];
  const faults = [...traces, ...metrics].flatMap(otlpFaults);

  if (faults.length > 0) {
    throw new Refused(
      `Not OpenTelemetry's format, so nothing was exported. ${String(faults.length)} faults: ${faults.slice(0, 5).join('; ')}`,
    );
  }

  if (to === undefined) {
    const written = join(folder, 'otlp');
    mkdirSync(written, { recursive: true });

    for (const [file, requests] of [
      ['traces.jsonl', traces],
      ['metrics.jsonl', metrics],
    ]) {
      writeFileSync(
        join(written, file),
        requests.map((request) => `${JSON.stringify(request)}\n`).join(''),
      );
    }

    return `Written: ${written} (${String(traces.length)} lines of traces, ${String(metrics.length)} of metrics).`;
  }

  const address = collectorOf(to);
  const sent = { traces: 0, metrics: 0 };

  for (const [kind, requests] of [
    ['traces', traces],
    ['metrics', metrics],
  ]) {
    for (const request of gathered(requests, REQUEST_CHARACTERS)) {
      await send(`${address}/v1/${kind}`, request);
      sent[kind]++;
    }
  }

  return `Sent to ${address}: ${String(sent.traces)} requests of traces, ${String(sent.metrics)} of metrics.`;
}

// The address without the path of either, as people copy it from a collector's page
function collectorOf(to) {
  let url;

  try {
    url = new URL(to);
  } catch {
    throw new Refused(`Not an address: ${to}. For a collector on this PC: http://localhost:4318`);
  }

  if (!/^https?:$/u.test(url.protocol)) {
    throw new Refused(`Not an address of http nor https: ${to}`);
  }

  return `${url.origin}${url.pathname}`.replace(/\/(v1\/(traces|metrics)\/?)?$/u, '');
}

async function send(url, request) {
  for (let tried = 1; ; tried++) {
    let answer;

    try {
      answer = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(ANSWER_MS),
      });
    } catch (error) {
      throw new Refused(`${url} does not answer: ${error.cause?.code ?? error.message}`);
    }

    const said = await answer.text();

    if (answer.ok) {
      refusedPart(url, said);
      return;
    }

    if (!BUSY.has(answer.status) || tried === TRIES) {
      throw new Refused(`${url} answered ${String(answer.status)}: ${said.slice(0, 300)}`);
    }

    const after = Number(answer.headers.get('retry-after')) * 1000;
    await new Promise((resolve) => {
      setTimeout(resolve, after > 0 ? Math.min(after, ANSWER_MS) : RETRY_MS * 2 ** tried);
    });
  }
}

// A collector may take a request and leave out a part of it: 200, with how many it refused
function refusedPart(url, said) {
  let partial;

  try {
    partial = JSON.parse(said).partialSuccess;
  } catch {
    return;
  }

  const refused = Number(partial?.rejectedSpans ?? partial?.rejectedDataPoints ?? 0);

  if (refused > 0) {
    throw new Refused(`${url} refused ${String(refused)} of them: ${partial.errorMessage ?? ''}`);
  }
}

// The app built as it is, its boards made, the journey played; the folder of its last play
async function playJourney() {
  const { insideOrigin } = await import('../packages/contracts/src/board.brick.ts');
  const { makeJourneyBoards } = await import('./journey-boards.mjs');
  const run = new Date().toISOString().replace(/[:.]/gu, '-').replace('Z', '');
  await import('./bootstrap.mjs');
  process.loadEnvFile(join(ROOT, '.env'));

  console.log('session: the app is built');
  shell('pnpm exec turbo run build --filter=@applied/e2e^... --output-logs=errors-only', ROOT);
  console.log('session: the boards are made');
  await makeJourneyBoards(Number(process.env.E2E_FIRST_PORT ?? 4340) + 6, insideOrigin);
  console.log('session: the journey is played three times, in a window of its own');
  shell('pnpm exec playwright test --config playwright.session.config.ts', E2E, {
    SESSION_RUN: run,
  });

  const kept = join(E2E, 'test-results', 'session-recordings', `${run}-1.json`);
  return JSON.parse(readFileSync(kept, 'utf8')).folder;
}

function shell(command, cwd, env = {}) {
  const { status } = spawnSync(command, {
    cwd,
    shell: true,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
  });

  if (status !== 0) {
    throw new Refused(`This failed: ${command}`);
  }
}

const OPTIONS = {
  play: ['against'],
  report: ['alone', 'against', 'finding', 'operation', 'json'],
  export: ['to'],
};

/**
 * readArguments
 *
 * Args:    args: the command's words
 * Returns: { task: play, report or export; recording; and its options }; throws for one it does not know
 */
export function readArguments(args) {
  const task = Object.hasOwn(OPTIONS, args[0] ?? '') && args[0] !== 'play' ? args[0] : 'play';
  const rest = task === 'play' ? [...args] : args.slice(1);
  const read = { task };

  while (rest.length > 0) {
    const word = rest.shift();
    const option = word.startsWith('--') ? word.slice(2) : undefined;

    if (option === undefined && task !== 'play' && read.recording === undefined) {
      read.recording = word;
    } else if (option === undefined || !OPTIONS[task].includes(option)) {
      throw new Refused(`"${word}" is not known here. ${USAGE}`);
    } else if (option === 'json' || option === 'alone') {
      read[option] = true;
    } else {
      const value = rest.shift();

      if (value === undefined || value.startsWith('--')) {
        throw new Refused(`--${option} needs a value. ${USAGE}`);
      }

      read[option] = option === 'finding' ? Number(value) : value;
    }
  }

  if (task !== 'play' && read.recording === undefined) {
    throw new Refused(`Which recording? ${USAGE}`);
  }

  return read;
}

const USAGE =
  'Usage: pnpm session [--against <recording>] | report <recording> [--alone] [--against <other>] [--finding <n>] ' +
  '[--operation <name>] [--json] | export <recording> [--to <address>]; a recording is its folder, its id, ' +
  'or "last"';

async function main(args) {
  const asked = readArguments(args);
  // Found before a minute is spent playing
  const against = asked.against === undefined ? undefined : playsOf(findRecording(asked.against));

  if (asked.task === 'export') {
    console.log(await exportRecording(findRecording(asked.recording), asked.to));
    return;
  }

  const folder = asked.task === 'play' ? await playJourney() : findRecording(asked.recording);
  const name = asked.task === 'play' ? basename(folder) : asked.recording;
  console.log(
    sayReport(asked.alone ? [openRecording(folder)] : playsOf(folder), against, { ...asked, name }),
  );

  if (asked.task === 'play') {
    console.log(`Kept: ${folder}\nTo compare with it later: pnpm session --against ${name}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    // What the person can do something about is said alone, a fault of ours with where it is
    const known = error instanceof Refused || error instanceof RangeError;
    console.error(known ? `session: ${error.message}` : error);
    process.exitCode = 1;
  });
}
