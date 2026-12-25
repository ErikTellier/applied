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

  it('keeps a brick the server writes: its changes before go first, those since once it is freed', async () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: brick(1) });
    const sent: BoardChange[][] = [];
    const queue = new ChangeQueue(
      async (changes) => {
        sent.push(changes);
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { seq: sent.length, ids: {} };
      },
      page,
      timers,
    );
    const ready = vi.fn();

    queue.mark('#1');
    const { ready: saved, free } = queue.keep('#1');
    void saved.then(ready);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    // Changed again while its change is on its way: a brick dragged does not put off the server's write
    page.states.set('#1', { id: 1, fields: brick(2) });
    queue.mark('#1');
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(ready).toHaveBeenCalledOnce();

    // The others are saved meanwhile
    page.states.set('#2', { id: 2, fields: brick(5) });
    queue.mark('#2');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toEqual([
      [{ op: 'update', id: 1, fields: brick(1) }],
      [{ op: 'update', id: 2, fields: brick(5) }],
    ]);

    free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(sent.at(-1)).toEqual([{ op: 'update', id: 1, fields: brick(2) }]);
  });

  it('waits for nothing with a brick saved, or once the page goes', async () => {
    const page = host();
    const queue = new ChangeQueue(() => Promise.reject(new Error('offline')), page, timers);
    await queue.keep('#1').ready;
    page.states.set('#2', { id: 2, fields: brick(1) });
    queue.mark('#2');
    const { ready } = queue.keep('#2');
    queue.stop();
    await ready;
  });

  it('keeps a brick twice one after the other: the second waits for the first to be freed', async () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: brick(1) });
    const send = vi.fn(() => Promise.resolve({ seq: 1, ids: {} }));
    const queue = new ChangeQueue(send, page, timers);
    const first = queue.keep('#1');
    await first.ready;
    // Changed while the server writes it, then asked to be written again
    queue.mark('#1');
    const second = queue.keep('#1');
    const given = queue.keep('#1');
    const ready = vi.fn();
    void second.ready.then(ready);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(send).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();

    // Given up before its turn: nothing of it is left
    given.free();
    first.free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).toHaveBeenCalledOnce();
    expect(ready).toHaveBeenCalledOnce();
    queue.mark('#1');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(send).toHaveBeenCalledOnce();
    second.free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).toHaveBeenCalledTimes(2);
    expect(queue.keeps('#1')).toBe(false);
  });

  it('sends the deletion of a brick kept once it is freed', async () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: brick(1) });
    const send = vi.fn(() => Promise.resolve({ seq: 1, ids: {} }));
    const queue = new ChangeQueue(send, page, timers);
    const { ready, free } = queue.keep('#1');
    await ready;
    page.states.set('#1', { id: 1, fields: null });
    queue.mark('#1');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(send).not.toHaveBeenCalled();
    free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).toHaveBeenCalledExactlyOnceWith([{ op: 'delete', id: 1 }]);
  });

  it('sends a brick kept again after a request that failed, before it is ready', async () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: brick(1) });
    const send = vi.fn(() => Promise.resolve({ seq: 1, ids: {} }));
    send.mockRejectedValueOnce(new Error('offline'));
    const queue = new ChangeQueue(send, page, timers);
    const ready = vi.fn();

    queue.mark('#1');
    void queue.keep('#1').ready.then(ready);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] ?? 0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(ready).toHaveBeenCalledOnce();
  });

  it('gives what is not saved as the page goes: what the request in flight creates by its reference', async () => {
    const page = host();
    page.states.set('new-1', { id: undefined, fields: brick(5) });
    page.states.set('new-2', { id: undefined, fields: brick(6) });
    page.states.set('#7', { id: 7, fields: brick(7) });
    const queue = new ChangeQueue(() => new Promise(() => undefined), page, timers);

    expect(queue.leaving()).toBeUndefined();
    queue.mark('new-1');
    queue.mark('new-2');
    expect(queue.leaving()).toMatchObject({
      unanswered: false,
      changes: [{ op: 'create' }, { op: 'create' }],
    });
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(queue.leaving()).toMatchObject({ unanswered: true, changes: [], held: false });

    // Behind it: one moved, the other deleted, a third made, one already saved moved
    page.states.set('new-1', { id: undefined, fields: brick(50) });
    page.states.set('new-2', { id: undefined, fields: null });
    page.states.set('new-3', { id: undefined, fields: brick(8) });

    for (const key of ['#7', 'new-1', 'new-2', 'new-3']) {
      queue.mark(key);
    }

    expect(queue.leaving()?.changes).toEqual([
      { op: 'update', ref: 'new-1', fields: brick(50) },
      { op: 'delete', ref: 'new-2' },
      { op: 'create', ref: 'new-3', brick: brick(8) },
      { op: 'update', id: 7, fields: brick(7) },
    ]);
    queue.stop();
    expect(queue.leaving()).toBeUndefined();
  });

  it('says nothing is left of a batch given up, nor of a refused one, as the page goes', async () => {
    const page = host();
    page.states.set('new-1', { id: undefined, fields: brick(5) });
    const send = vi.fn(() => Promise.reject(new Error('offline')));
    const queue = new ChangeQueue(send, page, timers);

    queue.mark('new-1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    // To be tried again: nothing says whether it was written
    expect(queue.leaving()).toMatchObject({ unanswered: true, changes: [] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(page.failedKeys).toEqual([['new-1']]);
    expect(queue.leaving()).toBeUndefined();
  });

  it('says a brick the server writes is held, as the page goes', () => {
    const page = host();
    page.states.set('#1', { id: 1, fields: brick(1) });
    const queue = new ChangeQueue(vi.fn(), page, timers);
    queue.keep('#1');
    queue.mark('#1');
    expect(queue.leaving()).toMatchObject({ changes: [], held: true });
  });

  it('tries the same request again, what changed meanwhile after it, so a brick is created once', async () => {
    const page = host();
    page.states.set('new-1', { id: undefined, fields: brick(5) });
    const sent: BoardChange[][] = [];
    const send = vi.fn((changes: BoardChange[]) => {
      sent.push(changes);
      return sent.length === 1
        ? Promise.reject(new Error('cut'))
        : Promise.resolve({ seq: sent.length, ids: sent.length === 2 ? { 'new-1': 40 } : {} });
    });
    const queue = new ChangeQueue(send, page, timers);

    queue.mark('new-1');
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(queue.pending).toBe(1);
    page.states.set('new-1', { id: undefined, fields: brick(6) });
    queue.mark('new-1');
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] ?? 0) + SEND_EVERY_MS);

    expect(sent[1]).toBe(sent[0]);
    expect(sent[1]).toEqual([{ op: 'create', ref: 'new-1', brick: brick(5) }]);
    expect(sent[2]).toEqual([{ op: 'update', id: 40, fields: brick(6) }]);
    expect(queue.pending).toBe(0);
  });
});
