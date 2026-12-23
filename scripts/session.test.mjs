// Tests of scripts/session.mjs: a recording found, its plays gathered, its report asked for by the command
// itself, and its export received whole by a collector of ours, which holds what it is sent to the rules of
// OTLP. The journey itself, which needs a screen, is not played here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportRecording, findRecording, playsOf, readArguments } from './session.mjs';

// After session.mjs, which lets Node read the contracts' sources
const { makeRecording } = await import('../packages/contracts/test/session-generator.ts');
const { otlpFaults } = await import('../packages/contracts/src/session.otlp.ts');

const SCRIPT = fileURLToPath(new URL('session.mjs', import.meta.url));
const kept = mkdtempSync(join(tmpdir(), 'applied-session-'));

after(() => {
  rmSync(kept, { recursive: true, force: true });
});

// A made-up recording written as the recorder does; its folder
function write(name, making, session = {}) {
  const files = makeRecording({ seconds: 6, ...making });
  const folder = join(kept, name);
  mkdirSync(folder);
  writeFileSync(
    join(folder, 'session.json'),
    JSON.stringify({ ...JSON.parse(files.session), id: name, ...session }),
  );
  writeFileSync(join(folder, 'traces.jsonl'), files.traces);
  writeFileSync(join(folder, 'metrics.jsonl'), files.metrics);
  writeFileSync(join(folder, 'frames.bin'), files.frames);
  return folder;
}

const run = { name: 'example', run: 'r1' };
const plays = [2, 1, 3].map((play) =>
  write(`2026-12-23T10-0${play}`, { seed: play, texts: 50 }, { journey: { ...run, play } }),
);
const alone = write('2026-12-24T09-00', {}, { journey: undefined });

const said = (...args) => {
  const { stdout, stderr, status } = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
  });
  return { stdout, stderr, status };
};

test('a recording is found by its folder, its id or as the last', () => {
  assert.equal(findRecording(plays[0]), plays[0]);
  assert.equal(findRecording('2026-12-23T10-02', [kept]), plays[0]);
  assert.equal(findRecording('last', [kept]), alone);
  assert.throws(() => findRecording('nowhere', [kept]), /No recording "nowhere"/);
  assert.throws(() => findRecording('last', [join(kept, 'none')]), /No recording is kept/);
});

test('a play brings the others of its run, in order; a session of a person is alone', () => {
  assert.deepEqual(
    playsOf(plays[0]).map(({ info }) => info.journey.play),
    [1, 2, 3],
  );
  assert.equal(playsOf(alone).length, 1);
});

test('the command prints the report, a finding, and the same as data', () => {
  const report = said('report', plays[0], '--against', alone);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /# Session report/);
  assert.match(report.stdout, /3 play\(s\)/);
  assert.match(report.stdout, /1\. late frames during "type": laying out the texts/);
  assert.match(report.stdout, /## Against the other recording/);
  assert.match(said('report', plays[0], '--finding', '1').stdout, /What its worst time went to/);

  const data = JSON.parse(said('report', plays[0], '--json').stdout);
  assert.equal(data.findings[0].parts[0].made, 'texts');
  assert.deepEqual(Object.keys(data).slice(0, 4), ['session', 'recordings', 'figures', 'findings']);
});

test('one play of a run is told alone when asked, as the window shows it', () => {
  const { stdout } = said('report', plays[0], '--alone');
  assert.match(stdout, /1 play\(s\)/);
  assert.match(stdout, /--alone --finding <number>/);
});

test('the same recording against itself says that nothing changed', () => {
  assert.match(
    said('report', plays[0], '--against', plays[1]).stdout,
    /\*\*Nothing changed:\*\* the \d+ figures compared are within the noise/,
  );
});

test('a mistake is said in words, without a stack', () => {
  for (const [args, words] of [
    [['report'], /Which recording\?/],
    [['report', 'nowhere'], /No recording "nowhere"/],
    [['report', alone, '--finding', '9'], /No finding 9/],
    [['export', alone, '--to', 'grafana'], /Not an address/],
    [['export', alone, '--to', 'ftp:\/\/x'], /Not an address of http/],
    [['--agianst', 'x'], /"--agianst" is not known here/],
  ]) {
    const { stderr, status } = said(...args);
    assert.equal(status, 1);
    assert.match(stderr, words);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test('the arguments are read', () => {
  assert.deepEqual(readArguments([]), { task: 'play' });
  assert.deepEqual(readArguments(['--against', 'last']), { task: 'play', against: 'last' });
  assert.deepEqual(readArguments(['report', 'x', '--finding', '3', '--json']), {
    task: 'report',
    recording: 'x',
    finding: 3,
    json: true,
  });
  assert.throws(() => readArguments(['export', 'x', '--to']), /--to needs a value/);
});

test('without an address the files are written beside the recording, and nothing is sent', async () => {
  const sent = globalThis.fetch;
  globalThis.fetch = () => assert.fail('nothing may be sent');

  try {
    assert.match(await exportRecording(alone), /^Written: /);
  } finally {
    globalThis.fetch = sent;
  }

  const lines = (file) =>
    readFileSync(join(alone, 'otlp', file), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  assert.equal(
    readFileSync(join(alone, 'otlp', 'traces.jsonl'), 'utf8'),
    readFileSync(join(alone, 'traces.jsonl'), 'utf8'),
  );
  assert.ok(lines('metrics.jsonl').length > 4);
  assert.deepEqual(lines('metrics.jsonl').flatMap(otlpFaults), []);
});

// A collector: what it was sent, and what it answers
async function collector(answer = () => ({ status: 200, body: '{}' })) {
  const received = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (piece) => {
      body += piece;
    });
    request.on('end', () => {
      received.push({
        url: request.url,
        type: request.headers['content-type'],
        body: JSON.parse(body),
      });
      const { status, body: back, headers } = answer(received.length);
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      response.end(back);
    });
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    received,
    address: `http://127.0.0.1:${server.address().port}`,
    close: () => server.close(),
  };
}

test('with an address, a collector receives every span and every metric, to the rules of OTLP', async () => {
  const { received, address, close } = await collector();

  try {
    // As copied from a collector's page, with the path of one of the two
    assert.match(await exportRecording(alone, `${address}/v1/traces`), /1 requests of traces/);
  } finally {
    close();
  }

  assert.deepEqual(new Set(received.map(({ url }) => url)), new Set(['/v1/traces', '/v1/metrics']));
  assert.ok(received.every(({ type }) => type === 'application/json'));
  assert.deepEqual(
    received.flatMap(({ body }) => otlpFaults(body)),
    [],
  );

  const spans = (requests) =>
    requests.flatMap(({ resourceSpans = [] }) =>
      resourceSpans.flatMap(({ scopeSpans }) => scopeSpans.flatMap((scope) => scope.spans)),
    );
  const written = readFileSync(join(alone, 'traces.jsonl'), 'utf8').trim().split('\n');
  assert.deepEqual(
    spans(received.map(({ body }) => body)),
    spans(written.map((line) => JSON.parse(line))),
  );

  const metrics = received.flatMap(({ body }) =>
    (body.resourceMetrics ?? []).flatMap(({ scopeMetrics }) =>
      scopeMetrics.flatMap((scope) => scope.metrics.map(({ name }) => name)),
    ),
  );
  for (const name of ['applied.page.memory', 'applied.frame.worst', 'applied.frame.late']) {
    assert.ok(metrics.includes(name), name);
  }
});

test('a collector that is busy is asked again, one that refuses is told', async () => {
  const busy = await collector((times) =>
    times === 1
      ? { status: 503, body: 'wait', headers: { 'Retry-After': '0.01' } }
      : { status: 200, body: '{}' },
  );
  const refuses = await collector(() => ({ status: 400, body: 'bad ids' }));
  const partly = await collector(() => ({
    status: 200,
    body: '{"partialSuccess":{"rejectedSpans":"3","errorMessage":"too old"}}',
  }));

  try {
    assert.match(await exportRecording(alone, busy.address), /^Sent to/);
    assert.equal(busy.received.length, 3);
    await assert.rejects(exportRecording(alone, refuses.address), /answered 400: bad ids/);
    await assert.rejects(exportRecording(alone, partly.address), /refused 3 of them: too old/);
  } finally {
    [busy, refuses, partly].forEach(({ close }) => {
      close();
    });
  }

  await assert.rejects(exportRecording(alone, busy.address), /does not answer: ECONN/);
});

test("a file that is not OpenTelemetry's is not sent", async () => {
  const folder = write('2026-12-20T00-00', {});
  writeFileSync(
    join(folder, 'traces.jsonl'),
    '{"resourceSpans":[{"scopeSpans":[{"spans":[{"trace_id":"x"}]}]}]}\n',
  );
  await assert.rejects(
    exportRecording(folder),
    /Not OpenTelemetry.s format, so nothing was exported. 6 faults/,
  );
});
