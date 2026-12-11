// The selection and groups (docs/specs/groups.md): a click picks a whole group, the pointer over
// a member shows its group, a marquee meeting a member takes the group, a double click goes
// inside and Escape back out, a group's frame resizes its members, and a change of groups is undone
// as any other; through a real editor, history and live layer, nothing sent.
import { BoardEditor } from '../../src/board/board-editor.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { History } from '../../src/board/history.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { FRAME_OFFSET_PX, Selection, type PointerInput } from '../../src/board/selection.js';

// Chunk (0, 0): bricks 1 at (100, 100) 200 × 100 and 2 at (400, 100) 100 × 100, both in group 7;
// brick 3 at (100, 400) 100 × 100, in none
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(3 * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  floats.set([100, 100, 200, 100], 0);
  floats.set([400, 100, 100, 100], INSTANCE_BYTES / 4);
  floats.set([100, 400, 100, 100], INSTANCE_BYTES / 2);

  return {
    key: '0,0',
    cx: 0,
    cy: 0,
    instances,
    ids: Uint32Array.of(1, 2, 3),
    texts: { offsets: new Uint32Array(4), bytes: new Uint8Array(0) },
    order: Uint32Array.of(0, 1, 2),
    byId: Uint32Array.of(0, 1, 2),
    groups: { offsets: Uint32Array.of(0, 1, 2, 2), ids: Uint32Array.of(7, 7) },
  };
}

const timers = { now: () => 0, setTimeout: () => 0 };

function setup() {
  const layer = new LiveLayer();
  layer.addChunk(chunk());
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
  const history = new History(editor);
  const selection = new Selection(layer, history);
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
  const click = (x: number, y: number): void => {
    drag([[x, y]]);
  };

  return { editor, history, selection, at, drag, click };
}

const selected = (selection: Selection): string[] => [...selection.selected].sort();

describe('Selection: groups', () => {
  it('selects a whole group with a click, and shows it under the pointer', () => {
    const { selection, click, at } = setup();

    selection.move(at(450, 150));
    expect([...selection.hoverGroup].sort()).toEqual([keyOf(1), keyOf(2)]);
    selection.move(at(150, 450));
    expect(selection.hoverGroup).toEqual([]);

    click(450, 150);
    expect(selected(selection)).toEqual([keyOf(1), keyOf(2)]);
    expect(selection.group).toBe(7);

    click(150, 450);
    expect(selected(selection)).toEqual([keyOf(3)]);
    expect(selection.group).toBeUndefined();
  });

  it('takes the whole group when a marquee holds one of its members', () => {
    const { selection, drag } = setup();

    drag([
      [350, 50],
      [550, 250],
    ]);
    expect(selected(selection)).toEqual([keyOf(1), keyOf(2)]);
  });

  it('goes inside with a double click, picks a member there, and back out with Escape', () => {
    const { selection, click, at } = setup();

    click(450, 150);
    selection.doubleClick(at(450, 150));
    expect(selection.scope).toEqual([7]);
    expect(selected(selection)).toEqual([keyOf(2)]);
    expect(selection.editing).toBeUndefined();

    click(150, 150);
    expect(selected(selection)).toEqual([keyOf(1)]);

    // A double click on a member alone now opens its text
    selection.doubleClick(at(150, 150));
    expect(selection.editing).toBe(keyOf(1));
    selection.key('Escape', false);

    expect(selection.key('Escape', false)).toBe(true);
    expect(selection.scope).toEqual([]);
    expect(selected(selection)).toEqual([keyOf(1), keyOf(2)]);
  });

  it('leaves the group on a click outside it', () => {
    const { selection, click, at } = setup();

    click(450, 150);
    selection.doubleClick(at(450, 150));
    click(800, 800);
    expect(selection.scope).toEqual([]);
  });

  it('resizes a group by its frame, its members scaled about the opposite corner', () => {
    const { selection, click, drag, editor } = setup();

    click(450, 150);
    expect(selection.groupFrame()).toEqual({ minX: 100, minY: 100, maxX: 500, maxY: 200 });

    // The south-east corner, from 400 × 100 to 500 × 150
    const corner = 500 + FRAME_OFFSET_PX;
    drag([
      [corner, 200 + FRAME_OFFSET_PX],
      [corner + 50, 225 + FRAME_OFFSET_PX],
      [corner + 100, 250 + FRAME_OFFSET_PX],
    ]);

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100, y: 100, width: 250, height: 150 });
    expect(editor.fieldsOf(keyOf(2))).toMatchObject({ x: 475, y: 100, width: 125, height: 150 });
  });

  it('undoes and redoes a change of groups as any other', () => {
    const { editor, history } = setup();
    let n = 0;
    const ref = (): string => `u-${String((n += 1))}`;

    history.apply([{ op: 'update', id: 1, fields: { groups: [9, 7] } }]);
    expect(editor.groupsOf(keyOf(1))).toEqual([9, 7]);
    expect(editor.inGroup(9)).toEqual([keyOf(1)]);

    editor.apply(history.undo(ref)?.changes ?? []);
    expect(editor.groupsOf(keyOf(1))).toEqual([7]);

    editor.apply(history.redo(ref)?.changes ?? []);
    expect(editor.groupsOf(keyOf(1))).toEqual([9, 7]);
  });
});
