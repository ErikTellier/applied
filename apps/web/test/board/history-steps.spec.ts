// The steps the selection makes (docs/specs/undo-redo.md, criterion 5): a drag of 30 frames is
// one step, a resize one, an arrow key one, a click none, a text from its opening to its closing
// one; through a real editor, live layer and history, nothing sent. Undone, each puts the board
// back as it was before it.
import { BoardEditor } from '../../src/board/board-editor.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { History } from '../../src/board/history.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';

// Chunk (0, 0): brick 1 at (100, 100) 200 × 100, brick 2 at (400, 100) 100 × 100
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(2 * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  floats.set([100, 100, 200, 100], 0);
  floats.set([400, 100, 100, 100], INSTANCE_BYTES / 4);

  return {
    key: '0,0',
    cx: 0,
    cy: 0,
    instances,
    ids: Uint32Array.of(1, 2),
    texts: { offsets: new Uint32Array(3), bytes: new Uint8Array(0) },
    order: Uint32Array.from(Uint32Array.of(1, 2), (_, i) => 0 + i),
    byId: Uint32Array.from(Uint32Array.of(1, 2), (_, i) => i),
  };
}

const timers = { now: () => 0, setTimeout: () => 0 };

function setup() {
  const layer = new LiveLayer();
  layer.addChunk(chunk());
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
  const history = new History(editor);
  const selection = new Selection(layer, history);
  const at = (x: number, y: number): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift: false,
  });
  const drag = (points: [number, number][]): void => {
    const [first] = points;
    selection.press(at(first?.[0] ?? 0, first?.[1] ?? 0));
    points.slice(1).forEach(([x, y]) => {
      selection.move(at(x, y));
    });
    const last = points.at(-1) ?? [0, 0];
    selection.release(at(last[0], last[1]));
  };
  let n = 0;
  const undo = (): void => {
    editor.apply(history.undo(() => `u-${String((n += 1))}`)?.changes ?? []);
  };

  return { editor, history, selection, drag, undo };
}

describe('the selection’s steps', () => {
  it('records a drag, a resize, an arrow key and a text, and no click', () => {
    const { editor, history, selection, drag, undo } = setup();
    const one = (): unknown => editor.fieldsOf(keyOf(1));
    const start = one();

    // A click: no step
    drag([[150, 150]]);
    expect(history.undoCount).toBe(0);

    // A drag of 30 frames: one step
    drag(Array.from({ length: 31 }, (_, i): [number, number] => [150 + i * 5, 150]));
    expect(history.undoCount).toBe(1);
    const moved = one();

    // A resize by the bottom-right handle, the brick now at (250, 100) to (450, 200): one step
    drag([
      [454, 204],
      [500, 260],
    ]);
    expect(history.undoCount).toBe(2);
    const resized = one();
    expect(resized).not.toEqual(moved);

    // An arrow key: one step
    selection.key('ArrowRight', false);
    expect(history.undoCount).toBe(3);

    // A text, typed in three changes then closed: one step
    selection.key('Enter', false);
    selection.write('A', undefined);
    selection.write('AB', undefined);
    selection.write('ABC', undefined);
    expect(history.undoCount).toBe(3);
    selection.close();
    expect(history.undoCount).toBe(4);

    // Undone one by one, back to the start
    undo();
    expect(editor.fieldsOf(keyOf(1))?.text).toBe('');
    undo();
    expect(one()).toEqual(resized);
    undo();
    expect(one()).toEqual(moved);
    undo();
    expect(one()).toEqual(start);
    expect(history.redoCount).toBe(4);
  });

  it('records a deletion, undone as a new brick', () => {
    const { editor, history, selection, drag, undo } = setup();
    const before = editor.fieldsOf(keyOf(2));

    drag([[450, 150]]);
    selection.key('Delete', false);
    expect(editor.fieldsOf(keyOf(2))).toBeUndefined();
    expect(history.undoCount).toBe(1);

    undo();
    expect(editor.fieldsOf('u-1')).toEqual(before);
  });
});
