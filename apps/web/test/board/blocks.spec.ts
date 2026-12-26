// The blocks' desk (src/board/blocks.ts) with the board's own saving: whatever writes a formula in a box, what the
// server gives the box (its size, with its result) is never written over by a change of the page, which sends a box whole.
// The server is faked by its requests, not by a module mocked: an import another file left on its way as it ended is
// kept for this one (isolate: false), and would bring the module as it is.
import type { BrickFields } from '@applied/contracts/change';
import type { Variable } from '../../src/api/variables.js';
import { putDown } from '../../src/board/block-boxes.js';
import { BlockDesk, type BlocksHost } from '../../src/board/blocks.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { LiveLayer } from '../../src/board/live-layer.js';

// POST /v1/blocks: what the server answers, or its refusal
const asked = vi.fn<(url: string) => Promise<Response>>();

const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

const BOX: BrickFields = {
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 160,
  height: 72,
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
  order: 1,
  groups: [],
  angle: 0,
};
// What the server writes in the box: wide enough for its result
const FITTED = { text: 'f(x) = x^3\nFunction of x', width: 340, height: 76, align: 1 };
// How long the server takes to write it, one change after another, then to answer
const WRITE_MS = 20;
const ANSWER_MS = 400;

// A board whose server holds brick 7, as the page's changes and the formulas leave it
function board() {
  const stored: { box: Partial<BrickFields> } = { box: {} };
  const editor = new BoardEditor(
    new LiveLayer(),
    async (changes) => {
      await new Promise((later) => setTimeout(later, 50));

      for (const change of changes) {
        if (change.op === 'create' && 'brick' in change) {
          stored.box = change.brick;
        } else if (change.op === 'update') {
          stored.box = { ...stored.box, ...(change.fields as Partial<BrickFields>) };
        }
      }

      return { seq: 8, ids: { made: 7 } };
    },
    timers,
  );
  asked.mockImplementation(async () => {
    await new Promise((later) => setTimeout(later, WRITE_MS));
    stored.box = { ...stored.box, ...FITTED };
    await new Promise((later) => setTimeout(later, ANSWER_MS));
    return Response.json({ changed: [{ brick: 7, ...FITTED }], seq: 40 });
  });
  const host = {
    idOf: (key: string) => editor.idOf(key),
    pending: () => editor.pending,
    keep: (key: string) => editor.keep(key),
    resolve: (key: string) => key,
    fieldsOf: (key: string) => editor.fieldsOf(editor.keyNow(key)),
    show: (key: string, fields: Partial<BrickFields>, seq?: number) => {
      editor.show(key, fields, seq);
    },
    drawBoxes: () => ['made'],
    madeLast: () => true,
    record: vi.fn(),
    refresh: vi.fn(),
    notice: vi.fn(),
  } as unknown as BlocksHost;
  editor.apply([{ op: 'create', ref: 'made', brick: BOX }]);
  return { editor, stored, desk: new BlockDesk(host), host };
}

const formula = { input: 'f(x) = x^3', was: { text: '', rich: false } };

beforeEach(() => {
  vi.useFakeTimers();
  asked.mockReset();
  vi.stubGlobal('fetch', asked);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('BlockDesk', () => {
  it('keeps the size a formula gives a box moved while the server writes it', async () => {
    const { editor, stored, desk } = board();
    void desk.set([{ key: 'made', change: formula }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS + 150);
    expect(asked).toHaveBeenCalledOnce();
    editor.apply([{ op: 'update', id: 7, fields: { x: 500 } }]);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1_000);

    expect(stored.box).toMatchObject({ ...FITTED, x: 500 });
    expect(editor.fieldsOf(editor.keyNow('#7'))).toMatchObject({ ...FITTED, x: 500 });
    expect(editor.pending).toBe(0);
  });

  it('keeps the size of a line put on the whiteboard, its box changed before it is asked for', async () => {
    const { editor, stored, desk, host } = board();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS + 150);
    asked.mockClear();
    // On its way, or still to send, when the line is put
    editor.apply([{ op: 'update', id: 7, fields: { fill: 3 } }]);
    putDown(desk, host, [{ id: 5, name: 'f' } as unknown as Variable], { x: 0, y: 0 }, false);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1_000);

    expect(asked).toHaveBeenCalledOnce();
    expect(stored.box).toMatchObject({ ...FITTED, fill: 3 });
  });

  it('saves the changes of a box whose formula the server refused', async () => {
    const { editor, stored, desk } = board();
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS + 150);
    asked.mockImplementation(async () => {
      await new Promise((later) => setTimeout(later, ANSWER_MS));
      return Response.json({ message: 'no' }, { status: 400 });
    });
    const refused = desk.send([{ brick: 7, input: '= 1' }]).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10);
    editor.apply([{ op: 'update', id: 7, fields: { x: 500 } }]);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1_000);

    expect(await refused).toEqual(new Error('no'));
    expect(stored.box).toMatchObject({ x: 500, width: 160 });
  });

  it('gives what it has not sent to the last request, once, in the order typed', async () => {
    const { editor, desk } = board();
    void desk.set([{ key: 'made', change: formula }]);
    desk.draft = {
      key: 'made',
      line: undefined,
      name: '',
      input: '= 1 +',
      unit: '',
      loose: false,
      was: formula.was,
    };
    const inputs = [
      { ref: 'made', input: 'f(x) = x^3' },
      { ref: 'made', input: '= 1 +' },
    ];
    expect(desk.unsaved()).toMatchObject(inputs);
    expect(desk.goWith()).toMatchObject(inputs);
    expect(desk.goWith()).toEqual([]);

    // The desktop app's page stays a moment: its changes are answered, and nothing is sent again
    await vi.advanceTimersByTimeAsync(20_000);
    expect(editor.idOf('made')).toBe(7);
    expect(asked).not.toHaveBeenCalled();
  });

  it('names a box saved by its number, and leaves out a formula on its way', async () => {
    const { desk } = board();
    void desk.set([{ key: 'made', change: formula }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS + 150);
    expect(asked).toHaveBeenCalledOnce();
    void desk.set([{ key: 'made', change: { input: '= 2' } }]);
    expect(desk.goWith()).toEqual([{ brick: 7, input: '= 2' }]);
  });
});
