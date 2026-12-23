// The session recorder from end to end (docs/specs/session-recorder.md, step S1): a recording started, a block
// moved, stopped, its files read back: the move, its request and its write are one thread; what is typed is in
// none of the files; `?record` catches the opening; a page closed leaves a recording that can be read.
import { readFileSync, rmSync } from 'node:fs';
import { expect, test, type Page } from '../support/test.js';

// What the page gives a script that plays a journey
interface RecorderWindow {
  __recorder?: { id: string; stop: () => Promise<{ id: string; folder: string }> };
}

// A recording as the server lists it
interface Listed {
  id: string;
  stopped?: string;
  journey?: object;
}

interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: { key: string; value: Record<string, string | number> }[];
}

const FILES = ['session.json', 'traces.jsonl', 'metrics.jsonl', 'frames.bin'];
// A row of frames.bin, after its block's 8 bytes: an f64 and eight f32
const ROW_BYTES = 40;

const spansOf = (folder: string): Span[] =>
  readFileSync(`${folder}/traces.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .flatMap(
      (line) =>
        (JSON.parse(line) as { resourceSpans: [{ scopeSpans: [{ spans: Span[] }] }] })
          .resourceSpans[0].scopeSpans[0].spans,
    );

// A span found, or the test ends there, saying which
function found(spans: Span[], what: string, of: (span: Span) => boolean): Span {
  const span = spans.find(of);

  if (!span) {
    throw new Error(`No ${what} among: ${spans.map(({ name }) => name).join(', ')}`);
  }

  return span;
}

const attribute = (span: Span, key: string): string | number | undefined =>
  Object.values(span.attributes.find((one) => one.key === key)?.value ?? {})[0];

// Every frame's interval and work
function framesOf(folder: string): { interval: number; work: number }[] {
  const bytes = readFileSync(`${folder}/frames.bin`);
  const rows: { interval: number; work: number }[] = [];

  for (let at = 0; at < bytes.length;) {
    expect(bytes.toString('latin1', at, at + 4)).toBe('SRF1');
    const count = bytes.readUInt32LE(at + 4);
    const columns = at + 8 + count * 8;

    for (let row = 0; row < count; row += 1) {
      rows.push({
        interval: bytes.readFloatLE(columns + row * 4),
        work: bytes.readFloatLE(columns + (count + row) * 4),
      });
    }

    at += 8 + count * ROW_BYTES;
  }

  return rows;
}

const recording = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as RecorderWindow).__recorder !== undefined);

const stop = (page: Page): Promise<{ id: string; folder: string }> =>
  page.evaluate(() => {
    const recorder = (window as RecorderWindow).__recorder;
    return recorder ? recorder.stop() : Promise.reject(new Error('Nothing is recorded.'));
  });

// A rectangle drawn by hand, away from the panels
async function draw(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Shapes (R, O, D)', exact: true }).click();
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(820, 480, { steps: 5 });
  await page.mouse.up();
  // Its text opens as it is drawn
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-stat="pending"]')).toHaveText('0');
}

test('a block moved is one thread, from the hand to the database', async ({ page }) => {
  await page.goto('/?stats');
  await expect(page.locator('[data-stat="drawn"]')).toBeAttached();
  await page.locator('.board-host canvas').first().waitFor();
  const button = page.getByRole('button', { name: 'Record this session' });
  await button.click();
  await expect.poll(() => recording(page)).toBe(true);
  const dot = page.getByRole('button', { name: 'Stop recording this session' }).last();
  await expect(dot).toBeVisible();
  await draw(page);
  await page.mouse.move(760, 440);
  await page.mouse.down();
  await page.mouse.move(660, 380, { steps: 10 });
  await page.mouse.up();
  // Words typed on purpose
  await page.mouse.dblclick(660, 380);
  await page.keyboard.type('Quetzalcoatl');
  await page.keyboard.press('Escape');
  const { id, folder } = await stop(page);

  try {
    expect(folder).toContain(id);
    await expect(page.locator('.session-dot')).toHaveCount(0);
    const spans = spansOf(folder);
    const move = found(spans, 'move', ({ name }) => name === 'action move');
    expect(attribute(move, 'applied.objects')).toBe('1');
    expect(Number(attribute(move, 'applied.shown_ms'))).toBeGreaterThan(0);
    const request = found(
      spans,
      'save of the move',
      ({ name, parentSpanId }) =>
        name === 'POST /v1/board/{version}/changes' && parentSpanId === move.spanId,
    );
    const served = found(
      spans,
      'answer of the server',
      ({ parentSpanId, kind }) => parentSpanId === request.spanId && kind === 2,
    );
    const write = found(
      spans,
      'write',
      ({ parentSpanId, name }) => parentSpanId === served.spanId && name === 'db write',
    );
    expect(served.name).toBe(request.name);
    expect(Number(attribute(write, 'applied.rows'))).toBeGreaterThan(0);
    expect(new Set([move, request, served, write].map(({ traceId }) => traceId)).size).toBe(1);
    // Each inside the one that caused it, whichever clock dated it (a millisecond for the two compared)
    const from = (span: Span): number => Number(BigInt(span.startTimeUnixNano) / 1_000n);
    expect(from(served) + 1_000).toBeGreaterThanOrEqual(from(request));
    expect(from(write)).toBeGreaterThanOrEqual(from(served));

    // The frames follow one another, no work longer than its frame
    const frames = framesOf(folder);
    expect(frames.length).toBeGreaterThan(10);
    expect(frames.some(({ work }) => work > 0)).toBe(true);
    expect(frames.every(({ interval, work }) => work <= interval + 0.01)).toBe(true);

    for (const file of FILES) {
      expect(readFileSync(`${folder}/${file}`, 'latin1').toLowerCase()).not.toContain('quetzal');
    }

    const session = JSON.parse(readFileSync(`${folder}/session.json`, 'utf8')) as {
      stopped: string;
      cost: number;
    };
    expect(session.stopped).toBe('person');
    expect(session.cost).toBeGreaterThan(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('?record catches the opening, and a page closed leaves its recording', async ({
  page,
  request,
}) => {
  await page.goto('/?record&journey=opening&play=2&run=r1');
  await expect.poll(() => recording(page)).toBe(true);
  const id = await page.evaluate(() => (window as RecorderWindow).__recorder?.id);
  // Until all is drawn, and sent once
  await page.waitForTimeout(3_000);
  await page.goto('about:blank');
  const listed = async (): Promise<Listed | undefined> => {
    const answer = (await (await request.get('/v1/sessions')).json()) as {
      sessions: Listed[];
    };

    return answer.sessions.find((one) => one.id === id);
  };
  await expect.poll(async () => (await listed())?.stopped).toBe('closed');
  expect((await listed())?.journey).toEqual({ name: 'opening', play: 2, run: 'r1' });
  const { folder } = (await (await request.post(`/v1/sessions/${String(id)}/stop`)).json()) as {
    folder: string;
  };
  const spans = spansOf(folder);
  const open = found(spans, 'opening', ({ name }) => name === 'open board');
  expect(Number(attribute(open, 'applied.complete_ms'))).toBeGreaterThan(0);
  expect(
    spans.some(
      ({ name, parentSpanId }) => name === 'GET /v1/board' && parentSpanId === open.spanId,
    ),
  ).toBe(true);
  expect(spans.some(({ name, traceId }) => name === 'draw' && traceId === open.traceId)).toBe(true);
  expect((await request.delete(`/v1/sessions/${String(id)}`)).ok()).toBe(true);
});
