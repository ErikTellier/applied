// The selection snapping (docs/specs/snap-guides.md, criterion 4): a move snapped onto the
// neighbours' lines, its guides while dragged and gone at the release; Alt freeing it; a resize
// snapped by its side, the ratio kept freeing it; too many bricks on the screen giving none;
// through a real editor and live layer, nothing sent.
import { BoardEditor } from '../../src/board/board-editor.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';
import { MAX_SNAP_NEIGHBOURS } from '../../src/board/snap.js';

// [x, y, width, height] of each brick of chunk (0, 0), ids from 1
function chunk(bricks: [number, number, number, number][]): BakedChunk {
  const instances = new ArrayBuffer(bricks.length * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  bricks.forEach((brick, i) => {
    floats.set(brick, (i * INSTANCE_BYTES) / 4);
  });

  return {
    key: '0,0',
    cx: 0,
    cy: 0,
    instances,
    ids: Uint32Array.from(bricks, (_, i) => i + 1),
    texts: { offsets: new Uint32Array(bricks.length + 1), bytes: new Uint8Array(0) },
    order: Uint32Array.from(
      Uint32Array.from(bricks, (_, i) => i + 1),
      (_, i) => 0 + i,
    ),
    byId: Uint32Array.from(
      Uint32Array.from(bricks, (_, i) => i + 1),
      (_, i) => i,
    ),
  };
}

const timers = { now: () => 0, setTimeout: () => 0 };

// Brick 1 at (100, 100) 200 × 100, brick 2 at (400, 100) 100 × 100, brick 3 at (100, 400)
// 100 × 100; the screen showing (0, 0) to (1 000, 1 000) at zoom 1
function setup(more: [number, number, number, number][] = []) {
  const layer = new LiveLayer();
  layer.addChunk(
    chunk([[100, 100, 200, 100], [400, 100, 100, 100], [100, 400, 100, 100], ...more]),
  );
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
  const selection = new Selection(layer, editor);
  const at = (
    x: number,
    y: number,
    keys: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {},
  ): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift: keys.shift ?? false,
    alt: keys.alt ?? false,
    ctrl: keys.ctrl ?? false,
    view: { minX: 0, minY: 0, maxX: 1_000, maxY: 1_000 },
  });

  return { editor, selection, at };
}

describe('Selection: snapping', () => {
  it('snaps a brick dragged near the others’ tops, its guides shown until the release', () => {
    const { editor, selection, at } = setup();

    // Brick 3 dragged to (600, 104): its top, middle and bottom 4 below bricks 1 and 2's
    selection.press(at(150, 450));
    selection.move(at(650, 154));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 100 });
    expect(selection.guides.map((guide) => [guide.axis, guide.at])).toEqual([
      ['y', 100],
      ['y', 150],
      ['y', 200],
    ]);
    expect(selection.guides[0]?.marks).toEqual([600, 700, 100, 300, 400, 500]);

    // Further than the reach: free
    selection.move(at(650, 170));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 120 });
    expect(selection.guides).toEqual([]);

    selection.move(at(650, 154));
    selection.release(at(650, 154));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 100 });
    expect(selection.guides).toEqual([]);
  });

  it('snaps nothing with Ctrl held, and again once released', () => {
    const { editor, selection, at } = setup();

    selection.press(at(150, 450));
    selection.move(at(650, 154, { ctrl: true }));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 104 });
    expect(selection.guides).toEqual([]);

    selection.move(at(650, 154));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 100 });
    selection.release(at(650, 154));
  });

  it('snaps the side a handle moves, and nothing with the ratio kept', () => {
    const { editor, selection, at } = setup();
    selection.press(at(150, 450));
    selection.release(at(150, 450));

    // The east handle at (204, 450) dragged 97 right: the right edge 297, onto brick 1's 300
    selection.press(at(204, 450));
    selection.move(at(301, 450));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 100, width: 200 });
    expect(selection.guides.map((guide) => [guide.axis, guide.at])).toEqual([['x', 300]]);
    selection.release(at(301, 450));

    // The south-east corner with Shift, the same way: 197 wide, not snapped
    selection.press(at(304, 504));
    selection.move(at(301 + 97, 504, { shift: true }));
    expect(editor.fieldsOf(keyOf(3))?.width).not.toBe(400);
    expect(selection.guides).toEqual([]);
    selection.release(at(301 + 97, 504, { shift: true }));
  });

  it('snaps to nothing with more than MAX_SNAP_NEIGHBOURS bricks on the screen', () => {
    // Small bricks in rows below, all on the screen
    const many = Array.from(
      { length: MAX_SNAP_NEIGHBOURS + 1_001 },
      (_, i): [number, number, number, number] => [
        (i % 100) * 9,
        600 + Math.floor(i / 100) * 5,
        4,
        4,
      ],
    );
    const { editor, selection, at } = setup(many);

    selection.press(at(150, 450));
    selection.move(at(650, 154));
    expect(editor.fieldsOf(keyOf(3))).toMatchObject({ x: 600, y: 104 });
    expect(selection.guides).toEqual([]);
    selection.release(at(650, 154));
  });
});
