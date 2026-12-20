// The frames' contents through the page's real editor and history
// (docs/specs/layouts-without-limits.md, step 2): a gesture's step sets each brick's frame as it
// closes, an undo gives it back, a frame made again has its children again, and what is saved names
// a frame by its id once it has one; a child taken out of its layout and put back by the inspector.
import { SHAPE_FRAME, SIZING_FILL } from '@applied/contracts/brick';
import type { BoardChange, BrickFields } from '@applied/contracts/change';
import { DEFAULT_LAYOUT, packLayout } from '@applied/contracts/layout';
import { BoardEditor } from '../../src/board/board-editor.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { History } from '../../src/board/history.js';
import { absoluteEdits } from '../../src/board/inspector-edits.js';
import { placeStateOf } from '../../src/board/inspector-state.js';
import { LiveLayer } from '../../src/board/live-layer.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 0,
  border: 0,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 100,
  groups: [],
  angle: 0,
  ...changes,
});

const frame = (changes: Partial<BrickFields> = {}): BrickFields =>
  brick({ shape: SHAPE_FRAME, width: 800, height: 600, order: 50, ...changes });

// A page whose saves are answered with ids from 1 on
function page() {
  const sent: BoardChange[][] = [];
  let id = 0;
  const editor = new BoardEditor(
    new LiveLayer(),
    (changes) => {
      sent.push(changes);
      const ids: Record<string, number> = {};

      for (const change of changes) {
        if (change.op === 'create') {
          ids[change.ref] = id += 1;
        }
      }

      return Promise.resolve({ seq: sent.length, ids });
    },
    { now: () => Date.now(), setTimeout: (run, ms) => setTimeout(run, ms) },
  );
  let ref = 0;
  const history = new History(editor);

  return {
    editor,
    history,
    sent,
    undo: () => {
      editor.apply(history.undo(() => `again-${String((ref += 1))}`)?.changes ?? [], true);
    },
    frameOf: (key: string) => editor.frameOf(history.resolve(key)),
  };
}

describe('a step and the frames', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts a brick in the frame it is dropped in, in the gesture’s own step', () => {
    const { editor, history, undo, frameOf } = page();
    history.apply([{ op: 'create', ref: 'f', brick: frame() }]);
    history.apply([{ op: 'create', ref: 'b', brick: brick({ x: 2_000 }) }]);
    expect(frameOf('b')).toBeUndefined();

    history.begin();
    history.apply([{ op: 'update', id: 'b', fields: { x: 300, y: 100 } }]);
    // Not before the drop
    expect(frameOf('b')).toBeUndefined();
    history.end();
    expect(frameOf('b')).toBe('f');
    expect(editor.childrenOf('f')).toEqual(['b']);

    undo();
    expect(frameOf('b')).toBeUndefined();
    expect(editor.fieldsOf('b')?.x).toBe(2_000);
  });

  it('gives a frame made again its children', () => {
    const { editor, history, undo, frameOf } = page();
    history.apply([{ op: 'create', ref: 'f', brick: frame() }]);
    history.apply([{ op: 'create', ref: 'b', brick: brick({ x: 300, y: 100 }) }]);
    history.apply([
      { op: 'delete', id: 'f' },
      { op: 'delete', id: 'b' },
    ]);
    expect(editor.fieldsOf('b')).toBeUndefined();

    undo();
    expect(history.resolve('b')).not.toBe('b');
    expect(frameOf('b')).toBe(history.resolve('f'));
  });

  it('draws a frame around bricks, then saves it before them and by its id', async () => {
    const { editor, history, sent } = page();
    history.apply([{ op: 'create', ref: 'b', brick: brick({ x: 300, y: 100 }) }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS * 2);
    history.apply([{ op: 'create', ref: 'f', brick: frame({ order: 300 }) }]);
    expect(editor.fieldsOf('f')?.order).toBe(99);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS * 2);

    const last = sent[sent.length - 1] ?? [];
    expect(last.map((change) => change.op)).toEqual(['create', 'update']);
    expect(last[1]).toMatchObject({ fields: { parent: 'f' } });

    // Saved, the frame goes by its id
    history.apply([{ op: 'create', ref: 'c', brick: brick({ x: 400, y: 300 }) }]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS * 2);
    expect(sent[sent.length - 1]).toMatchObject([{ op: 'create', brick: { parent: 2 } }]);
    expect(editor.childrenOf('f').sort()).toEqual(['b', 'c']);
  });

  it('takes a child out of its layout where it is, and back', () => {
    const { editor, history } = page();
    const layout = packLayout(DEFAULT_LAYOUT);
    history.apply([{ op: 'create', ref: 'f', brick: frame({ width: 300, layout }) }]);
    history.apply([
      { op: 'create', ref: 'a', brick: brick({ x: 20, y: 20, sizing: SIZING_FILL }) },
      { op: 'create', ref: 'b', brick: brick({ x: 20, y: 200, sizing: SIZING_FILL }) },
    ]);
    const was = editor.fieldsOf('a');
    const picked = () => [{ key: 'a', fields: editor.fieldsOf('a') ?? brick() }];
    const shown = () =>
      placeStateOf(picked(), (key) => editor.fieldsOf(editor.frameOf(key) ?? ''), { x: 0, y: 0 });
    expect(shown().absolute).toBe(false);

    history.apply(absoluteEdits(picked(), true, (key) => editor.layoutParentOf(key)));
    expect(editor.fieldsOf('a')).toMatchObject({
      absolute: true,
      x: was?.x,
      y: was?.y,
      width: was?.width,
    });
    expect(editor.fieldsOf('b')?.y).toBe(was?.y);
    expect(editor.layoutParentOf('a')).toBeUndefined();
    expect(shown()).toEqual({
      absolute: true,
      x: was?.x,
      y: was?.y,
      pinAcross: 'start',
      pinDown: 'start',
    });

    history.apply(absoluteEdits(picked(), false, (key) => editor.layoutParentOf(key)));
    expect(shown().absolute).toBe(false);
    expect(new Set([editor.fieldsOf('a')?.y, editor.fieldsOf('b')?.y]).size).toBe(2);
  });

  it('lights the frame a drag would drop its bricks in, not the one they are in', () => {
    const { editor, history } = page();
    history.apply([
      { op: 'create', ref: 'f', brick: frame() },
      { op: 'create', ref: 'g', brick: frame({ x: 2_000 }) },
    ]);
    history.apply([{ op: 'create', ref: 'b', brick: brick({ x: 300, y: 100 }) }]);
    const drag = new Set(['b']);

    history.begin();
    history.apply([{ op: 'update', id: 'b', fields: { x: 350 } }]);
    expect(editor.dropFrame(drag)).toBeUndefined();
    history.apply([{ op: 'update', id: 'b', fields: { x: 2_100 } }]);
    expect(editor.dropFrame(drag)).toBe('g');
    history.end();
    expect(editor.frameOf('b')).toBe('g');
  });
});
