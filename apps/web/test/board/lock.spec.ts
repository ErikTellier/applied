// Lock (docs/specs/lock.md): a locked brick read from its chunk's fill byte; the hit test that
// reports it and the marquee that passes over it; a click that selects it alone and a drag from it
// that draws a marquee; no handle, no move, no delete, no text; the lock toggled on the selection;
// a locked arrow freed by a delete unlocked and locked around it. Through a real editor and live
// layer, nothing sent.
import { SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import { BoardEditor, type EditChange } from '../../src/board/board-editor.js';
import {
  FILL_OFFSET,
  BORDER_OFFSET,
  INSTANCE_BYTES,
  LOCKED_FLAG,
} from '../../src/board/gpu-layout.js';
import { brickAt, bricksWithin } from '../../src/board/hit-test.js';
import { History } from '../../src/board/history.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';
import type { PageArrow } from '../../src/board/arrows.js';

// Chunk (0, 0): brick 1 at (100, 100) 100 × 100, locked; brick 2 at (300, 100) 100 × 100
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(2 * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  floats.set([100, 100, 100, 100], 0);
  floats.set([300, 100, 100, 100], INSTANCE_BYTES / 4);
  // Fill 2, locked
  new Uint8Array(instances)[FILL_OFFSET] = 2;
  new Uint8Array(instances)[BORDER_OFFSET] = LOCKED_FLAG;

  return {
    key: '0,0',
    cx: 0,
    cy: 0,
    instances,
    ids: Uint32Array.of(1, 2),
    texts: { offsets: new Uint32Array(3), bytes: new Uint8Array(0) },
    order: Uint32Array.of(0, 1),
    byId: Uint32Array.of(0, 1),
  };
}

const timers = { now: () => 0, setTimeout: () => 0 };

function setup() {
  const layer = new LiveLayer();
  layer.addChunk(chunk());
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
  const selection = new Selection(layer, editor);
  const at = (x: number, y: number, shift = false): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift,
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

  return { layer, editor, selection, at, drag };
}

describe('a locked brick', () => {
  it('is read locked from its fill byte, its fill kept', () => {
    const { editor } = setup();

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ fill: 2, locked: true });
    expect(editor.fieldsOf(keyOf(2))).toMatchObject({ fill: 0, locked: false });
  });

  it('is hit as locked, and a marquee passes over it', () => {
    const { layer } = setup();

    expect(brickAt(layer, 150, 150)).toMatchObject({ key: keyOf(1), locked: true });
    expect(
      bricksWithin(layer, { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }).map((hit) => hit.key),
    ).toEqual([keyOf(2)]);
  });

  it('is selected alone by a click, a grey frame with no handle nor turn', () => {
    const { selection, at } = setup();
    selection.selectOnly([keyOf(2)]);
    selection.press(at(150, 150));
    selection.release(at(150, 150));

    expect([...selection.selected]).toEqual([keyOf(1)]);
    expect(selection.locked).toBe(true);
    expect(selection.handleAt(at(100, 100))).toBeUndefined();
    expect(selection.turnHandle(1)).toBeUndefined();
  });

  it('draws a marquee when dragged from, and stays put', () => {
    const { selection, editor, drag } = setup();
    drag([
      [150, 150],
      [200, 120],
      [450, 250],
    ]);

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100, y: 100 });
    // The marquee from (150, 150) to (450, 250) holds no brick wholly: nothing taken
    expect([...selection.selected]).toEqual([]);

    // From its top edge, over brick 2 wholly
    drag([
      [199, 100],
      [300, 200],
      [450, 250],
    ]);
    expect([...selection.selected]).toEqual([keyOf(2)]);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100, y: 100 });
  });

  it('is not moved by the arrow keys, deleted, nor opened', () => {
    const { selection, editor } = setup();
    // Selected with brick 2 (as Ctrl+A would)
    selection.selectOnly([keyOf(1), keyOf(2)]);
    selection.key('ArrowRight', true);

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100 });
    expect(editor.fieldsOf(keyOf(2))).toMatchObject({ x: 310 });

    expect(selection.deleteSelected()).toBe(true);
    expect(editor.fieldsOf(keyOf(1))).toBeDefined();
    expect(editor.fieldsOf(keyOf(2))).toBeUndefined();
    expect([...selection.selected]).toEqual([keyOf(1)]);
    // Nothing left to delete
    expect(selection.deleteSelected()).toBe(false);

    expect(selection.open(keyOf(1))).toBe(false);
    expect(selection.editing).toBeUndefined();
  });
});

describe('toggleLock', () => {
  it('locks the whole selection when part of it is not, then unlocks it', () => {
    const { selection, editor } = setup();
    const sent: EditChange[][] = [];
    const apply = editor.apply.bind(editor);
    editor.apply = (changes) => {
      sent.push(changes);
      apply(changes);
    };
    selection.selectOnly([keyOf(1), keyOf(2)]);

    expect(selection.toggleLock()).toBe(true);
    expect(sent).toEqual([[{ op: 'update', id: 2, fields: { locked: true } }]]);
    expect(editor.fieldsOf(keyOf(2))?.locked).toBe(true);

    selection.toggleLock();
    expect(sent[1]).toEqual([
      { op: 'update', id: 1, fields: { locked: false } },
      { op: 'update', id: 2, fields: { locked: false } },
    ]);
    expect(selection.locked).toBe(false);

    selection.selectOnly([]);
    expect(selection.toggleLock()).toBe(false);
  });
});

describe('a locked arrow', () => {
  const arrow: PageArrow = {
    start: { brick: keyOf(1), side: SIDE_E, at: 0.5, x: 200, y: 150 },
    end: { brick: keyOf(2), side: SIDE_W, at: 0.5, x: 300, y: 150 },
    width: 1,
    dashed: false,
    startHead: 0,
    endHead: 1,
    route: 0,
    bends: [],
    text: '',
    textSize: 1,
    labelAt: 0.5,
    color: 0,
    groups: [],
    locked: true,
  };

  it('is unlocked, freed and locked again when a brick it is anchored to is deleted', () => {
    const { editor } = setup();
    editor.apply([{ op: 'create', kind: 'arrow', ref: 'a:t', arrow }]);
    const expanded = editor.expand([{ op: 'delete', id: 2 }]);

    expect(expanded.map((change) => ('fields' in change ? change.fields : change.op))).toEqual([
      'delete',
      { locked: false },
      { start: arrow.start, end: { ...arrow.end, brick: null } },
      { locked: true },
    ]);
  });

  it('shows no grip and is passed over by a marquee', () => {
    const { editor, selection, drag } = setup();
    editor.apply([{ op: 'create', kind: 'arrow', ref: 'a:t', arrow }]);
    selection.selectOnly(['a:t']);

    expect(selection.locked).toBe(true);
    // A press on its end grip does not drag it: it starts a marquee
    drag([
      [300, 150],
      [500, 400],
    ]);
    expect(editor.arrowOf('a:t')?.end).toMatchObject({ x: 300, y: 150 });
    expect(selection.selected.has('a:t')).toBe(false);
  });
});

describe('the history', () => {
  it('undoes and redoes a lock as any other change', () => {
    const { layer, editor } = setup();
    const history = new History(editor);
    const selection = new Selection(layer, history);
    selection.selectOnly([keyOf(2)]);
    selection.toggleLock();

    const undone = history.undo(() => 'r')?.changes ?? [];
    expect(undone).toEqual([{ op: 'update', id: 2, fields: { locked: false } }]);
    editor.apply(undone);
    expect(history.redo(() => 'r')?.changes).toEqual([
      { op: 'update', id: 2, fields: { locked: true } },
    ]);
  });
});
