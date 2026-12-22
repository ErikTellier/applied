// The editing API (docs/specs/live-layer.md, criterion 7 and Key functionality 2): a change drawn
// at once, saved, the brick leaving the live layer only once every chunk is swapped and its
// change baked; a refused change undone; the other pages' changes drawn, the page's own kept.
import { MAX_ORDER, ORDER_TOP } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { BoardDescription } from '../../src/api/client.js';
import { ChangesRefused } from '../../src/api/client.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';

const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

// A loaded chunk (0, 0) of one brick, id 3, at (10, 20), 120 × 60, white, thin border, size M
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(INSTANCE_BYTES);
  new Float32Array(instances).set([10, 20, 120, 60]);
  // White (fill 0), in Ink (colour 0), size M in its lettering, a thin border
  new Uint8Array(instances).set([0, 0, 1, 0b00001], 16);

  return {
    key: '0,0',
    cx: 0,
    cy: 0,
    instances,
    ids: Uint32Array.of(3),
    texts: { offsets: Uint32Array.of(0, 2), bytes: new TextEncoder().encode('ab') },
    order: Uint32Array.from(Uint32Array.of(3), (_, i) => 0 + i),
    byId: Uint32Array.from(Uint32Array.of(3), (_, i) => i),
  };
}

const BAKED: BrickFields = {
  locked: false,
  image: '',
  x: 10,
  y: 20,
  width: 120,
  height: 60,
  fill: 0,
  border: 1,
  dashed: false,
  text: 'ab',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
};

// A description whose only interest is its live changes
const described = (live: BoardDescription['live']): BoardDescription =>
  ({ live, liveArrows: [], orders: { top: 0, bottom: 0 } }) as unknown as BoardDescription;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BoardEditor', () => {
  it('moves a baked brick at once, then lets it leave only once saved, baked and swapped', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.resolve({ seq: 8, ids: {} }));
    const editor = new BoardEditor(layer, send, timers);

    editor.apply([{ op: 'update', id: 3, fields: { x: 500 } }]);

    expect(layer.get(keyOf(3))?.fields).toEqual({ ...BAKED, x: 500 });
    expect(editor.pending).toBe(1);

    // Not saved yet: it stays whatever the chunks
    editor.settle(10, true);
    expect(editor.live).toBe(1);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(send).toHaveBeenCalledWith([{ op: 'update', id: 3, fields: { ...BAKED, x: 500 } }]);
    expect(editor.pending).toBe(0);

    // Saved as change 8: kept while it is not baked, or a chunk is still to swap
    editor.settle(7, true);
    expect(editor.live).toBe(1);
    editor.settle(8, false);
    expect(editor.live).toBe(1);
    editor.settle(8, true);
    expect(editor.live).toBe(0);
  });

  it('saves what the server wrote in a brick with what the person did to it meanwhile', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.resolve({ seq: 12, ids: {} }));
    const editor = new BoardEditor(layer, send, timers);

    // A formula set in it: moved and made taller by hand before the server's answer, which fits its width
    const { ready, free } = editor.keep(keyOf(3));
    await ready;
    editor.apply([{ op: 'update', id: 3, fields: { x: 500, height: 200 } }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(send).not.toHaveBeenCalled();
    editor.show(keyOf(3), { text: '12', width: 300, height: 76 }, 9);
    free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(send).toHaveBeenCalledExactlyOnceWith([
      { op: 'update', id: 3, fields: { ...BAKED, x: 500, text: '12', width: 300, height: 200 } },
    ]);
  });

  it('goes back to what the server wrote when a change made meanwhile is refused', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const editor = new BoardEditor(layer, () => Promise.reject(new ChangesRefused(400)), timers);
    const { ready, free } = editor.keep(keyOf(3));
    await ready;
    editor.apply([{ op: 'update', id: 3, fields: { x: 500 } }]);
    editor.show(keyOf(3), { text: '12', width: 300 }, 9);
    free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(editor.fieldsOf(keyOf(3))).toEqual({ ...BAKED, text: '12', width: 300 });
  });

  it('leaves a brick deleted while the server writes it deleted', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.resolve({ seq: 12, ids: {} }));
    const editor = new BoardEditor(layer, send, timers);
    const { ready, free } = editor.keep(keyOf(3));
    await ready;
    editor.apply([{ op: 'delete', id: 3 }]);
    editor.show(keyOf(3), { text: '12', width: 300 }, 9);
    free();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).toHaveBeenCalledExactlyOnceWith([{ op: 'delete', id: 3 }]);
    expect(editor.fieldsOf(keyOf(3))).toBeUndefined();
    expect(editor.pending).toBe(0);
  });

  it('lays Play’s bricks over the page’s, sends none of them, and takes them all away', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.resolve({ seq: 8, ids: { made: 5 } }));
    const editor = new BoardEditor(layer, send, timers);
    const made = { ...BAKED, x: 700, order: 9 };

    // A change not saved yet, drawn otherwise by Play before it is sent
    editor.apply([{ op: 'create', ref: 'made', brick: made }]);
    editor.lay(
      new Map([
        [keyOf(3), { ...BAKED, fill: 7 }],
        ['made', null],
        ['play:3.40', { ...BAKED, parent: 3 }],
      ]),
    );

    expect(editor.fieldsOf(keyOf(3))?.fill).toBe(7);
    expect(editor.fieldsOf('made')).toBeUndefined();
    expect(editor.childrenOf(keyOf(3))).toEqual(['play:3.40']);
    expect(editor.pending).toBe(1);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([{ op: 'create', ref: 'made', brick: made }]);

    // Another page's change and a bake meanwhile: what Play shows stays, the change is under it
    editor.sync(described([{ id: 3, seq: 9, brick: { ...BAKED, text: 'cd' } }]));
    editor.settle(8, true);
    expect(editor.fieldsOf(keyOf(3))).toEqual({ ...BAKED, fill: 7 });

    // Laid again with less, then nothing: the board as it is
    editor.lay(new Map([[keyOf(5), { ...made, fill: 6 }]]));
    expect(editor.fieldsOf('made')?.fill).toBe(6);
    expect(editor.fieldsOf('play:3.40')).toBeUndefined();
    editor.lay(new Map());
    expect(editor.fieldsOf(keyOf(3))).toEqual({ ...BAKED, text: 'cd' });
    expect(editor.fieldsOf('made')).toEqual(made);
    expect(editor.childrenOf(keyOf(3))).toEqual([]);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS * 4);
    expect(send).toHaveBeenCalledTimes(1);
    editor.settle(9, true);
    expect(editor.live).toBe(0);
  });

  it('gives a brick’s state now: live, baked, or none once deleted', () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);

    expect(editor.fieldsOf(keyOf(3))).toEqual(BAKED);
    expect(editor.fieldsOf(keyOf(4))).toBeUndefined();

    editor.apply([{ op: 'update', id: 3, fields: { y: 90 } }]);
    expect(editor.fieldsOf(keyOf(3))).toEqual({ ...BAKED, y: 90 });

    editor.apply([{ op: 'delete', id: 3 }]);
    expect(editor.fieldsOf(keyOf(3))).toBeUndefined();
  });

  it('holds a brick live without a change to send, and lets it go unchanged (text-editing.md, 3)', async () => {
    const layer = new LiveLayer();
    const baked = chunk();
    layer.addChunk(baked);
    const send = vi.fn(() => Promise.resolve({ seq: 4, ids: {} }));
    const editor = new BoardEditor(layer, send, timers);

    expect(editor.hold(keyOf(3))).toBe(true);
    expect(editor.live).toBe(1);
    expect(new Float32Array(baked.instances)[2]).toBe(0);
    expect(editor.hold(keyOf(8))).toBe(false);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    expect(send).not.toHaveBeenCalled();

    editor.release(keyOf(3));
    expect(editor.live).toBe(0);
    expect(new Float32Array(baked.instances)[2]).toBe(120);

    // Changed while held: it stays live until its change is baked
    editor.hold(keyOf(3));
    editor.apply([{ op: 'update', id: 3, fields: { text: 'Nouveau' } }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    editor.release(keyOf(3));
    expect(editor.live).toBe(1);
    editor.settle(4, true);
    expect(editor.live).toBe(0);
  });

  it('keeps a brick whose text is open live once baked, until released (interface-shell.md)', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.resolve({ seq: 4, ids: {} }));
    const editor = new BoardEditor(layer, send, timers);

    editor.hold(keyOf(3));
    editor.apply([{ op: 'update', id: 3, fields: { text: 'Nouveau' } }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    editor.settle(4, true);
    expect(editor.live).toBe(1);

    editor.release(keyOf(3));
    editor.settle(4, true);
    expect(editor.live).toBe(0);
  });

  it('knows a brick created here by its id once it left the live layer', async () => {
    const layer = new LiveLayer();
    const send = vi.fn(() => Promise.resolve({ seq: 5, ids: { n1: 40 } }));
    const editor = new BoardEditor(layer, send, timers);

    editor.apply([{ op: 'create', ref: 'n1', brick: BAKED }]);
    // Its text open as it is made: held until released
    expect(editor.hold('n1')).toBe(true);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(editor.renamed('n1')).toBeUndefined();
    editor.settle(5, true);
    expect(editor.fieldsOf('n1')).toEqual(BAKED);

    editor.release('n1');
    editor.settle(5, true);

    expect(editor.fieldsOf('n1')).toBeUndefined();
    expect(editor.renamed('n1')).toBe(keyOf(40));
    expect(editor.renamed('n2')).toBeUndefined();
  });

  it('says when a request is tried again, and when changes were given up (interface-shell.md, 4)', async () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const send = vi.fn(() => Promise.reject(new ChangesRefused(400)));
    const editor = new BoardEditor(layer, send, timers);
    const onSaveState = vi.fn();
    editor.onSaveState = onSaveState;

    editor.apply([{ op: 'update', id: 3, fields: { x: 1 } }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(editor.givenUp).toBe(true);
    expect(editor.retrying).toBe(false);
    expect(onSaveState).toHaveBeenCalledTimes(2);

    send.mockImplementation(() => Promise.resolve({ seq: 9, ids: {} }) as never);
    editor.apply([{ op: 'update', id: 3, fields: { x: 2 } }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(editor.givenUp).toBe(false);
  });

  it('undoes a change the API refuses', async () => {
    const layer = new LiveLayer();
    const baked = chunk();
    layer.addChunk(baked);
    const editor = new BoardEditor(layer, () => Promise.reject(new ChangesRefused(404)), timers);

    editor.apply([{ op: 'delete', id: 3 }]);

    expect(new Float32Array(baked.instances)[2]).toBe(0);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(editor.live).toBe(0);
    expect(new Float32Array(baked.instances)[2]).toBe(120);
  });

  it('puts a brick created without an order on top, in turn, past the top it is told of', () => {
    const layer = new LiveLayer();
    const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
    editor.sync({
      ...described([{ id: 7, seq: 2, brick: { ...BAKED, order: 2_000 } }]),
      orders: { top: 1_500, bottom: 900 },
    });

    editor.apply([
      { op: 'create', ref: 'a', brick: { ...BAKED, order: ORDER_TOP } },
      { op: 'create', ref: 'b', brick: { ...BAKED, order: ORDER_TOP } },
      { op: 'create', ref: 'c', brick: { ...BAKED, order: 10 } },
    ]);

    // Over the live brick's order, the highest known; an order given kept as it is
    expect(['a', 'b', 'c'].map((key) => layer.get(key)?.fields?.order)).toEqual([2_002, 2_004, 10]);
    expect(editor.orders()).toEqual({ top: 2_004, bottom: 10 });
  });

  it('creates bricks at the last order once the orders are used up, never past it', async () => {
    const layer = new LiveLayer();
    const sent: unknown[] = [];
    const editor = new BoardEditor(
      layer,
      (changes) => {
        sent.push(...changes);
        return new Promise(() => undefined);
      },
      timers,
    );
    editor.sync({ ...described([]), orders: { top: MAX_ORDER - 1, bottom: 900 } });

    editor.apply([
      { op: 'create', ref: 'a', brick: { ...BAKED, order: ORDER_TOP } },
      { op: 'create', ref: 'b', brick: { ...BAKED, order: ORDER_TOP } },
    ]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    // What the server takes: ORDER_TOP, the page's own mark, is never sent
    expect(sent).toMatchObject([
      { ref: 'a', brick: { order: MAX_ORDER } },
      { ref: 'b', brick: { order: MAX_ORDER } },
    ]);
  });

  it('draws the other pages’ changes, and keeps its own not saved yet', () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk());
    const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
    editor.apply([{ op: 'create', ref: 'mine', brick: BAKED }]);

    editor.sync(
      described([
        { id: 3, seq: 4, brick: { ...BAKED, fill: 5 } },
        { id: 9, seq: 5, brick: null },
      ]),
    );

    expect(layer.get(keyOf(3))?.fields?.fill).toBe(5);
    expect(layer.get(keyOf(9))?.fields).toBeNull();
    expect(layer.get('mine')?.fields).toEqual(BAKED);
  });

  it('refuses a change out of limits, or to a brick it does not know, applying none', () => {
    const layer = new LiveLayer();
    const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);

    expect(() => {
      editor.apply([
        { op: 'create', ref: 'a', brick: BAKED },
        { op: 'update', id: 'a', fields: { width: 0.5 } },
      ]);
    }).toThrow(/not within 1 and 32000/);
    expect(() => {
      editor.apply([{ op: 'update', id: 77, fields: { x: 1 } }]);
    }).toThrow(/no brick 77/);
    expect(editor.live).toBe(0);
  });
});
