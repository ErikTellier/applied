// Saving the changes (docs/specs/live-layer.md, criterion 6): a brick changed every 16 ms for a
// second sends ten requests at most, one in flight at a time, each with its last state; a
// created brick is sent as such, then by its id; a refused batch is undone, a lost one tried
// again then undone.
import type { BoardChange, BrickFields } from '@applied/contracts/change';
import { ChangesRefused } from '../../src/api/client.js';
import {
  ChangeQueue,
  RETRY_DELAYS_MS,
  SEND_EVERY_MS,
  type QueueHost,
} from '../../src/board/change-queue.js';

const brick = (x: number): BrickFields => ({
  locked: false,
  role: 0,
  image: '',
  x,
  y: 0,
  width: 120,
  height: 60,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
});

// The bricks' states as the page holds them, and what the queue told
function host(): QueueHost & {
  states: Map<string, { id: number | undefined; fields: BrickFields | null }>;
  savedKeys: string[][];
  failedKeys: string[][];
} {
  const states = new Map<string, { id: number | undefined; fields: BrickFields | null }>();
  const savedKeys: string[][] = [];
  const failedKeys: string[][] = [];

  return {
    states,
    savedKeys,
    failedKeys,
    stateOf: (key) => states.get(key),
    saved: (keys, _seq, ids) => {
      savedKeys.push(keys);

      for (const [ref, id] of Object.entries(ids)) {
        const state = states.get(ref);

        if (state) {
          state.id = id;
        }
      }
    },
    failed: (keys) => {
      failedKeys.push(keys);
    },
  };
}

// Fake timers on vitest's clock
const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ChangeQueue', () => {
  it('sends a brick moved every 16 ms for a second ten times at most, its last state each time', async () => {
    const page = host();
    page.states.set('#7', { id: 7, fields: brick(0) });
    let inFlight = 0;
    let most = 0;
    const sent: BoardChange[][] = [];
    // Each request answered after 30 ms
    const send = vi.fn(async (changes: BoardChange[]) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      sent.push(changes);
      await new Promise((resolve) => setTimeout(resolve, 30));
      inFlight -= 1;
      return { seq: sent.length, ids: {} };
    });
    const queue = new ChangeQueue(send, page, timers);

    for (let frame = 0; frame < 60; frame++) {
      page.states.set('#7', { id: 7, fields: brick(frame) });
      queue.mark('#7');
      await vi.advanceTimersByTimeAsync(16);
    }

    await vi.advanceTimersByTimeAsync(1_000);

    expect(send.mock.calls.length).toBeLessThanOrEqual(1_000 / SEND_EVERY_MS);
    expect(most).toBe(1);
    expect(sent.at(-1)).toEqual([{ op: 'update', id: 7, fields: brick(59) }]);
    expect(queue.pending).toBe(0);
  });

  it('creates a brick, then sends its next change by the id it was given', async () => {
    const page = host();
    page.states.set('new-1', { id: undefined, fields: brick(5) });
    const sent: BoardChange[][] = [];
    const send = vi.fn((changes: BoardChange[]) => {
      sent.push(changes);
      return Promise.resolve({ seq: sent.length, ids: sent.length === 1 ? { 'new-1': 40 } : {} });
    });
    const queue = new ChangeQueue(send, page, timers);

    queue.mark('new-1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    page.states.set('new-1', { id: 40, fields: brick(6) });
    queue.mark('new-1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(sent).toEqual([
      [{ op: 'create', ref: 'new-1', brick: brick(5) }],
      [{ op: 'update', id: 40, fields: brick(6) }],
    ]);
  });

  it('undoes a refused batch at once, a lost one after its tries', async () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: null });
    const refused = new ChangeQueue(() => Promise.reject(new ChangesRefused(404)), page, timers);

    refused.mark('#1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(page.failedKeys).toEqual([['#1']]);

    const lost = vi.fn(() => Promise.reject(new Error('offline')));
    const queue = new ChangeQueue(lost, page, timers);
    queue.mark('#1');
    await vi.advanceTimersByTimeAsync(
      RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) + SEND_EVERY_MS * 2,
    );

    expect(lost).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
    expect(page.failedKeys).toEqual([['#1'], ['#1']]);
  });

  it('says when a request is to be tried again, and tells each request out (interface-shell.md, 4)', async () => {
    const page = { ...host(), sending: vi.fn() };
    page.states.set('#1', { id: 1, fields: brick(4) });
    let answer: () => Promise<{ seq: number; ids: Record<string, number> }> = () =>
      Promise.reject(new Error('offline'));
    const queue = new ChangeQueue(() => answer(), page, timers);

    queue.mark('#1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(queue.retrying).toBe(true);
    expect(page.sending).toHaveBeenCalledTimes(2);

    answer = () => Promise.resolve({ seq: 3, ids: {} });
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] ?? 0);

    expect(queue.retrying).toBe(false);
    expect(page.savedKeys).toEqual([['#1']]);
  });
});
