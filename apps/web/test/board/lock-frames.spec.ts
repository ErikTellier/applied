// A locked frame and what it holds (docs/specs/lock.md, As built): locked with it at any depth, freed
// with it, and nothing put in it. A frame selected, dragged from anywhere inside it
// (docs/specs/frames.md, As built): it moves with all it holds, and a click still picks what is under
// the pointer. Through a real editor, history and live layer, nothing sent.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';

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
  order: 300,
  groups: [],
  angle: 0,
  ...changes,
});

// The frame "outer" holds the frame "inner", which holds "deep"; "out" is in none
function setup() {
  const layer = new LiveLayer();
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), {
    now: () => 0,
    setTimeout: () => 0,
  });
  const history = new History(editor);
  const selection = new Selection(layer, history);
  history.apply([
    {
      op: 'create',
      ref: 'outer',
      brick: brick({ shape: SHAPE_FRAME, width: 800, height: 600, order: 100 }),
    },
    {
      op: 'create',
      ref: 'inner',
      brick: brick({ shape: SHAPE_FRAME, x: 100, y: 100, width: 400, height: 300, order: 200 }),
    },
    { op: 'create', ref: 'deep', brick: brick({ x: 200, y: 200 }) },
    { op: 'create', ref: 'out', brick: brick({ x: 1_000, y: 200 }) },
  ]);

  const at = (x: number, y: number, shift = false): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift,
  });
  const drag = (from: [number, number], to: [number, number], shift = false): void => {
    selection.press(at(...from, shift));
    selection.move(at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, shift));
    selection.move(at(...to, shift));
    selection.release(at(...to, shift));
  };
  const place = (key: string): [number, number] => {
    const fields = editor.fieldsOf(key);
    return [fields?.x ?? NaN, fields?.y ?? NaN];
  };
  const lock = (key: string): void => {
    selection.selectOnly([key]);
    selection.toggleLock();
  };

  return { editor, history, selection, at, drag, place, lock };
}

describe('a locked frame', () => {
  it('locks what it holds, at any depth, without writing it on each', () => {
    const { editor, selection, lock } = setup();
    expect(editor.frameOf('deep')).toBe('inner');
    lock('outer');

    expect(['outer', 'inner', 'deep', 'out'].map((key) => selection.isLocked(key))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(editor.fieldsOf('deep')?.locked).toBe(false);
  });

  it('keeps what it holds from a drag, the arrow keys, Delete and its text', () => {
    const { selection, editor, drag, place, lock } = setup();
    lock('outer');
    selection.selectOnly([]);
    drag([250, 225], [350, 325]);
    expect(place('deep')).toEqual([200, 200]);

    selection.selectOnly(['deep', 'out']);
    selection.key('ArrowRight', true);
    expect(place('deep')).toEqual([200, 200]);
    expect(place('out')).toEqual([1_010, 200]);

    selection.selectOnly(['deep']);
    expect(selection.locked).toBe(true);
    expect(selection.deleteSelected()).toBe(false);
    expect(selection.open('deep')).toBe(false);
    expect(editor.fieldsOf('deep')).toBeDefined();
  });

  it('is passed over by a marquee, with what it holds', () => {
    const { selection, drag, lock } = setup();
    lock('outer');
    selection.selectOnly([]);
    drag([-50, -50], [1_200, 700]);
    expect([...selection.selected]).toEqual(['out']);
  });

  it('is unlocked from what it holds', () => {
    const { selection, lock } = setup();
    lock('outer');
    selection.selectOnly(['deep']);
    selection.toggleLock();
    expect(selection.isLocked('outer')).toBe(false);
    expect(selection.isLocked('deep')).toBe(false);
  });

  it('takes nothing dropped in it', () => {
    const { editor, selection, drag, lock } = setup();
    lock('outer');
    selection.selectOnly([]);
    drag([1_050, 225], [650, 225]);
    expect(editor.frameOf('out')).toBeUndefined();
  });

  it('stays with what it holds when the frame around it moves', () => {
    const { selection, drag, place, lock } = setup();
    lock('inner');
    selection.selectOnly(['outer']);
    drag([700, 500], [750, 500]);
    expect([place('outer'), place('inner'), place('deep')]).toEqual([
      [50, 0],
      [100, 100],
      [200, 200],
    ]);
  });
});

describe('a frame selected', () => {
  const moved = [
    [60, 0],
    [160, 100],
    [260, 200],
  ];

  it('moves with all it holds, dragged from a brick inside it', () => {
    const { selection, drag, place } = setup();
    selection.selectOnly(['outer']);
    drag([250, 225], [310, 225]);
    expect([place('outer'), place('inner'), place('deep')]).toEqual(moved);
    expect([...selection.selected]).toEqual(['outer']);
  });

  it('moves with all it holds, dragged from an empty place inside it', () => {
    const { selection, drag, place } = setup();
    selection.selectOnly(['outer']);
    drag([700, 500], [760, 500]);
    expect([place('outer'), place('inner'), place('deep')]).toEqual(moved);
  });

  it('leaves the selection to what a click inside takes: the outermost below it', () => {
    const { selection, at } = setup();
    selection.selectOnly(['outer']);
    selection.press(at(250, 225));
    selection.release(at(250, 225));
    // "outer" lies on the page: a click on "deep" takes "inner", the frame holding it
    // (docs/specs/variables-and-prefabs.md, item 1)
    expect([...selection.selected]).toEqual(['inner']);

    selection.selectOnly(['outer']);
    selection.press(at(700, 500));
    selection.release(at(700, 500));
    expect([...selection.selected]).toEqual([]);
  });

  it('lets Shift draw a marquee inside it', () => {
    const { selection, drag, place } = setup();
    selection.selectOnly(['outer']);
    drag([150, 150], [350, 300], true);
    expect(place('outer')).toEqual([0, 0]);
    expect(selection.selected.has('deep')).toBe(true);
  });

  it('does not move with a brick inside it when it is not selected', () => {
    const { selection, drag, place } = setup();
    selection.selectOnly([]);
    drag([250, 225], [310, 225]);
    expect([place('outer'), place('deep')]).toEqual([
      [0, 0],
      [260, 200],
    ]);
  });
});
