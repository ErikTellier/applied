// A session told to a developer or an agent (docs/specs/session-recorder.md, item 16): readable alone, short
// whatever the length, its findings leading to code that exists, what is not known said.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { reportMarkdown, reportOf } from '../src/session.report.js';
import { KNOWN, sourceOf } from '../src/session.sources.js';
import { readRecording, type Recording, type Span } from '../src/session.recording.js';
import { makeRecording, type Making } from './session-generator.js';

const command = 'pnpm session report x';
const run = (seed: number, making: Making = {}): Recording[] =>
  [1, 2, 3].map((play) =>
    readRecording(
      makeRecording({ seed: seed * 10 + play, play, wavering: 0.02, shaking: 0.1, ...making }),
    ),
  );
// A span of a recording, to make others like it
const like = (play: Recording | undefined, name: string): Span => {
  const found = play?.spans.find((span) => span.name === name);

  if (!found) {
    throw new Error(`no ${name}`);
  }

  return found;
};
const slow = (): Recording[] => run(1, { texts: 50, write: 200 });
const ROOT = new URL('../../../', import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, ROOT), 'utf8');

describe('reportMarkdown', () => {
  it('says the session, its figures, its findings and where to look', () => {
    const said = reportMarkdown(reportOf(slow()), { command });

    for (const words of [
      'the journey "example", 3 play(s)',
      'applied 0.4.0, commit abc1234, browser',
      '16 cores, 32 GB, ?, screen at 60 Hz, window 1280 x 800',
      'made-11, made-12, made-13',
      '- **Length:** 60.0 s',
      'of which 10 late',
      '### 1. late frames during "type": laying out the texts: 580 ms lost',
      'interval 75 (17) > work 53 (2.0) > texts 51 (0.5)',
      '`apps/web/src/board/board-texts.ts` (`BoardTexts`)',
      '### 2. POST /v1/changes, after the screen had shown the action',
      'writing in the database',
      '- **A guess:** what the person was doing is matched by the time alone',
      "The graphics card's own time is not measured",
    ]) {
      expect(said).toContain(words);
    }

    expect(said.split('\n').length).toBeLessThan(150);
  });

  it('stays short when there is much to say, and says what it leaves out', () => {
    const many = slow().map((play) => ({
      ...play,
      spans: play.spans.flatMap((span) =>
        span.kind === 3
          ? Array.from({ length: 30 }, (_, i) => ({
              ...span,
              id: `${span.id}${String(i)}`,
              name: `${span.name}|${String(i)}`,
              duration: 400,
            }))
          : [span],
      ),
    }));
    const said = reportMarkdown(reportOf(many, run(2)), { command });

    expect(said.split('\n').length).toBeLessThan(150);
    expect(said).toMatch(/\d+ smaller ones are left out/u);
    expect(said).toContain('GET /v1/pages/{id}\\|');
  });

  it('tells one finding whole, and one operation', () => {
    const report = reportOf(slow());
    const finding = reportMarkdown(report, { command, finding: 2 });

    expect(finding).toContain('| - - - db write | server |');
    expect(finding).toMatch(
      /- \*\*Example:\*\* made-1\d, at 2026-12-23T10:.*, trace [0-9a-f]{32}/u,
    );
    expect(finding).toContain('| waiting for the database |');
    expect(reportMarkdown(report, { command, finding: 1 })).toContain('| - - texts | page |');

    const operation = reportMarkdown(report, { command, operation: 'db write' });
    expect(operation).toContain('| db write | server | 60 |');
    expect(operation).toContain('**In the findings:** 2');
    expect(reportMarkdown(report, { command, operation: 'action pan' })).toContain(
      '**In the findings:** none',
    );
  });

  it('cuts a thread too long to read', () => {
    const [play] = slow();
    const action = like(play, 'action move');
    const more = Array.from({ length: 90 }, (_, i) => ({
      ...action,
      id: `more-${String(i)}`,
      parent: action.id,
      name: 'GET /v1/play',
      kind: 3,
      duration: 900,
    }));
    const report = reportOf(play ? [{ ...play, spans: [...play.spans, ...more] }] : []);
    const at = report.findings.findIndex((finding) => finding.name.startsWith('GET /v1/play'));
    expect(reportMarkdown(report, { command, finding: at + 1 })).toMatch(
      /\d+ more lines are left out/u,
    );
  });

  it('refuses a finding or an operation that is not there, and says which are', () => {
    const report = reportOf(slow());
    expect(() => reportMarkdown(report, { command, finding: 99 })).toThrow(/there are 2/u);
    expect(() => reportMarkdown(report, { command, operation: 'x' })).toThrow(
      /There are: .*db write/u,
    );
    expect(() => reportOf([])).toThrow(RangeError);
  });

  it('says what changed, with its noise', () => {
    const worse = reportMarkdown(reportOf(slow(), run(2)), { command });
    expect(worse).toContain('**Changed beyond the noise:**');
    expect(worse).toMatch(/\| WORSE \| late frames \| 0 \| 10 \| from none \| \d+ % \|/u);
    expect(worse).toMatch(/\| WORSE \| POST \/v1\/changes \| \d+.* ms \| 21\d ms \| \+\d+ % \|/u);

    const plays = slow();
    const same = reportMarkdown(reportOf(plays, plays), { command });
    expect(same).toMatch(/\*\*Nothing changed:\*\* the \d+ figures/u);
  });

  it('warns of a comparison that is not fair', () => {
    const [other] = run(2, { seconds: 30 }).map((play) => ({
      ...play,
      spans: play.spans.filter((span) => span.name !== 'bake chunks'),
      info: { ...play.info, machine: { gpu: 'another' } },
    }));
    const said = reportMarkdown(reportOf(slow().slice(0, 1), other && [other]), { command });
    expect(said).toContain('Not the same machine, nor the same window (cores, gpu,');
    expect(said).toContain('Not the same journey: 30 actions and openings before, 60 after');
    expect(said).toContain('the noise is assumed');
    expect(said).toMatch(/\| new \| bake chunks, in the server \| - \| \d+ ms \| - \| - \|/u);
  });

  it('says what was not measured, and what is cut', () => {
    const files = makeRecording({ seconds: 6 });
    const said = (recording: Recording): string =>
      reportMarkdown(reportOf([recording]), { command });

    const empty = said(readRecording({}));
    expect(empty).toContain('No action nor request was recorded');
    expect(empty).toContain('session.json cannot be read');
    expect(empty).toContain('Nothing was too long');
    expect(empty).toContain('## Operations');
    expect(empty).toContain('- No frame was recorded');
    expect(empty).toContain('a session of a person');
    expect(empty).toContain('commit unknown');

    const cut = said(
      readRecording({
        ...files,
        traces: files.traces?.slice(0, -9),
        frames: files.frames?.subarray(0, 9000),
      }),
    );
    expect(cut).toMatch(/left out: 1 lines of traces or metrics, the last frames/u);
    expect(cut).toMatch(/s have no frame/u);

    const running = readRecording({ ...files, session: '{"version":1}' });
    expect(said(running)).toContain('The recording was never stopped');
  });

  it("shows the recorder's own time apart", () => {
    const [play] = slow();
    const task = (script: string, start: number): Span => ({
      ...like(play, 'open page'),
      id: script,
      trace: script,
      parent: undefined,
      name: 'long task',
      start,
      duration: 90,
      attributes: { 'applied.script': script },
    });
    const at = Number(play?.frames.at[0]);
    play?.frames.interval.set([100], 0);
    const spans = [...(play?.spans ?? []), task('recorder-DPBY1gyl.js', at - 95)];
    const report = reportOf(play ? [{ ...play, spans }] : []);

    expect(report.findings.some(({ name }) => name.includes('recorder'))).toBe(false);
    expect(report.unmeasured.join()).toContain('the recorder itself held the page 90 ms');
  });

  it('says a cause that is not known to be so', () => {
    const [play] = run(3);
    play?.frames.interval.set([300], 500);
    const report = reportOf(play ? [play] : []);
    expect(report.findings[0]?.doubts[0]).toContain('not explained');
    expect(reportMarkdown(report, { command })).toContain('nothing recorded leads to the code');
  });
});

describe('a real recording', () => {
  // The recorder's own example: a page opened, a brick drawn and moved, an undo
  const file = (name: string): Uint8Array<ArrayBuffer> =>
    new Uint8Array(readFileSync(new URL(`../fixtures/session/${name}`, import.meta.url)));
  const text = (name: string): string => new TextDecoder().decode(file(name));
  const real = readRecording({
    session: text('session.json'),
    traces: text('traces.jsonl'),
    metrics: text('metrics.jsonl'),
    frames: file('frames.bin'),
  });

  it('is read whole, and told', () => {
    expect(real.cut).toEqual({ session: false, lines: 0, blocks: 0 });
    expect(
      real.frames.interval.every((interval, i) => Number(real.frames.work[i]) <= interval),
    ).toBe(true);
    const said = reportMarkdown(reportOf([real]), { command });
    expect(said).toContain('the journey "fixture"');
    expect(said).toContain('late frames during "open board"');
    expect(said.split('\n').length).toBeLessThan(150);
  });

  it('leads from each of its steps to the code', () => {
    const own = /^(action .*|frame late|long task|receive)$/u;
    const names = new Set(real.spans.map(({ name }) => name).filter((name) => !own.test(name)));
    expect(names.size).toBeGreaterThan(10);
    expect([...names].filter((name) => sourceOf(name) === undefined)).toEqual([]);
  });

  it('compared with itself has not changed, its memory included', () => {
    const { changes, changed } = reportOf([real], [real]).comparison ?? {};
    expect(changed).toBe(false);
    expect(changes?.filter(({ kind }) => kind === 'size').map(({ name }) => name)).toEqual(
      expect.arrayContaining(["the server's memory, at its highest"]),
    );
  });
});

describe('sourceOf', () => {
  it('leads to files that exist and hold the name', () => {
    for (const [name, source] of KNOWN) {
      expect(existsSync(new URL(source.file, ROOT)), `${name}: ${source.file}`).toBe(true);
      const defined = new RegExp(`(fn|function|class|private|async) ${source.name}\\b`, 'u');
      expect(read(source.file), `${name}: ${source.name}`).toMatch(defined);
    }
  });

  it('knows every route of the server', () => {
    const folder = 'crates/applied-server/src/';
    const files = readdirSync(new URL(folder, ROOT), { recursive: true, encoding: 'utf8' });
    const routes = files
      .filter((file) => file.endsWith('.rs'))
      .flatMap((file) => [...read(`${folder}${file.replaceAll('\\', '/')}`).matchAll(ROUTE)])
      .map(([, route]) => String(route))
      // The recorder's own, never recorded, and those that answer "not found"
      .filter((route) => !/^\/v1(\/sessions.*|\/\{\*rest\})?$/u.test(route));
    const known = new Set(KNOWN.map(([name]) => name.split(' ').at(-1)));

    expect(routes.length).toBeGreaterThan(40);
    expect(routes.filter((route) => !known.has(route))).toEqual([]);
  });

  it('says so for a name it does not know', () => {
    expect(sourceOf('constructor')).toBeUndefined();
    expect(sourceOf('GET /v1/board')?.name).toBe('describe');
  });
});

const ROUTE = /\.route\(\s*"(\/v1[^"]*)"/gu;
