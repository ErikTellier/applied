// The selection's gestures (docs/specs/selection.md, criteria 2 to 5): a click, Shift and a
// click, a rectangle, a move from its press, a resize at each handle within the limits, the
// keys, the others' changes; through a real editor and live layer, nothing sent. A free text
// (docs/specs/free-text.md): hugging its text, resized by its width alone, removed when left empty
// in the step that made it.
import {
  ALIGN_LEFT,
  MAX_BRICK_SIDE,
  MAX_TEXT_LENGTH,
  MIN_HAND_SIDE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { BOARD_EXTENT, type BrickFields } from '@applied/contracts/change';
import { BoardEditor } from '../../src/board/board-editor.js';
import { newBrick } from '../../src/board/creation.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { History } from '../../src/board/history.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import {
  HANDLES,
  resized,
  Selection,
  squared,
  type Handle,
  type PointerInput,
} from '../../src/board/selection.js';

// Chunk (0, 0): brick 1 at (100, 100) 200 × 100, brick 2 at (400, 100) 100 × 100, brick 3 at
// (100, 400) 100 × 100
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
    order: Uint32Array.from(Uint32Array.of(1, 2, 3), (_, i) => 0 + i),
    byId: Uint32Array.from(Uint32Array.of(1, 2, 3), (_, i) => i),
  };
}

const timers = { now: () => 0, setTimeout: () => 0 };

// The board at zoom `scale`, its origin at the screen's
function setup(scale = 1) {
  const layer = new LiveLayer();
  layer.addChunk(chunk());
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), timers);
  const apply = vi.spyOn(editor, 'apply');
  const selection = new Selection(layer, editor);
  const at = (x: number, y: number, shift = false): PointerInput => ({
    screen: { x: x * scale, y: y * scale },
    board: { x, y },
    scale,
    shift,
  });
  // A press, moves through the points given, a release at the last
  const drag = (points: [number, number][], shift = false): void => {
    const [first] = points;
    selection.press(at(first?.[0] ?? 0, first?.[1] ?? 0, shift));
    points.slice(1).forEach(([x, y]) => {
      selection.move(at(x, y, shift));
    });
    const last = points.at(-1) ?? [0, 0];
    selection.release(at(last[0], last[1], shift));
  };
  const click = (x: number, y: number, shift = false): void => {
    drag([[x, y]], shift);
  };

  return { layer, editor, apply, selection, at, drag, click };
}

const selected = (selection: Selection): string[] => [...selection.selected];

describe('Selection: selecting', () => {
  it('selects a brick alone with a click, toggles it with Shift, empties on the empty board', () => {
    const { selection, click } = setup();

    click(150, 150);
    expect(selected(selection)).toEqual([keyOf(1)]);

    click(450, 150);
    expect(selected(selection)).toEqual([keyOf(2)]);

    click(150, 150, true);
    expect(selected(selection)).toEqual([keyOf(2), keyOf(1)]);

    click(450, 150, true);
    expect(selected(selection)).toEqual([keyOf(1)]);

    click(800, 800);
    expect(selected(selection)).toEqual([]);
  });

  it('keeps the selection on a press on one of its bricks, and selects it alone on release', () => {
    const { selection, click, at } = setup();
    click(150, 150);
    click(450, 150, true);

    selection.press(at(150, 150));
    expect(selected(selection)).toEqual([keyOf(1), keyOf(2)]);

    selection.release(at(151, 150));
    expect(selected(selection)).toEqual([keyOf(1)]);
  });

  it('selects the bricks wholly within a rectangle, added with Shift (criterion 2)', () => {
    const { selection, drag, click } = setup();

    // Bricks 1 and 3 within; 2 crosses the edge
    drag([
      [50, 50],
      [350, 300],
      [350, 550],
    ]);
    expect(selected(selection)).toEqual([keyOf(1), keyOf(3)]);
    expect(selection.rect).toBeUndefined();

    click(800, 800);
    click(450, 150);
    drag(
      [
        [50, 350],
        [250, 550],
      ],
      true,
    );
    expect(selected(selection)).toEqual([keyOf(2), keyOf(3)]);
  });

  it('shows the rectangle while it is dragged, and hovers the topmost brick not selected', () => {
    const { selection, at } = setup();

    selection.move(at(150, 150));
    expect(selection.hovered).toBe(keyOf(1));

    selection.press(at(50, 50));
    expect(selection.hovered).toBeUndefined();
    selection.move(at(60, 70));
    expect(selection.rect).toEqual({ minX: 50, minY: 50, maxX: 60, maxY: 70 });
    selection.release(at(60, 70));

    selection.move(at(450, 150));
    expect(selection.hovered).toBe(keyOf(2));

    selection.press(at(450, 150));
    selection.release(at(450, 150));
    expect(selection.hovered).toBeUndefined();
  });

  it('neither hovers nor selects below the bricks’ level, and keeps a selection made before', () => {
    const { selection, click, at } = setup();
    click(150, 150);

    selection.move({ ...at(450, 150), scale: 1 / 100 });
    selection.press({ ...at(450, 150), scale: 1 / 100 });
    selection.release({ ...at(450, 150), scale: 1 / 100 });

    expect(selection.hovered).toBeUndefined();
    expect(selected(selection)).toEqual([keyOf(1)]);
  });
});

describe('Selection: moving (criterion 3)', () => {
  it('moves every brick by the pointer’s move over the zoom, from the press, one apply a move', () => {
    const { selection, editor, apply, click, drag } = setup(2);
    click(150, 150);
    click(450, 150, true);
    apply.mockClear();

    // Screen moves of (20, 10), then (60, -40): board units at zoom 2, from the press
    drag([
      [150, 150],
      [160, 155],
      [180, 130],
    ]);

    expect(apply).toHaveBeenCalledTimes(2);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 130, y: 80 });
    expect(editor.fieldsOf(keyOf(2))).toMatchObject({ x: 430, y: 80 });
    expect(selected(selection)).toEqual([keyOf(1), keyOf(2)]);
  });

  it('moves nothing for a press released within 3 px', () => {
    const { apply, drag } = setup();

    drag([
      [150, 150],
      [151, 152],
    ]);

    expect(apply).not.toHaveBeenCalled();
  });

  it('drags a brick not selected at once, alone', () => {
    const { selection, editor, click, drag } = setup();
    click(150, 150);

    drag([
      [450, 150],
      [460, 150],
    ]);

    expect(selected(selection)).toEqual([keyOf(2)]);
    expect(editor.fieldsOf(keyOf(2))).toMatchObject({ x: 410, y: 100 });
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100 });
  });

  it('stops the move at the board’s extent', () => {
    const { editor, drag } = setup(1 / 32);

    drag([
      [150, 150],
      [-10 * BOARD_EXTENT, 150],
    ]);

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: -BOARD_EXTENT, y: 100 });
  });
});

describe('Selection: resizing (criterion 4)', () => {
  // Brick 1 spans (100, 100) to (300, 200); each handle's place on the board at zoom 1, the frame
  // 4 px outside
  const place: Record<Handle, [number, number]> = {
    nw: [96, 96],
    n: [200, 96],
    ne: [304, 96],
    e: [304, 150],
    se: [304, 204],
    s: [200, 204],
    sw: [96, 204],
    w: [96, 150],
  };

  it.each([
    ['n', 140, 96],
    ['s', 280, 204],
    ['e', 304, 110],
    ['w', 96, 190],
  ] as const)('finds the %s side anywhere along it (%d, %d), between its corners', (side, x, y) => {
    const { selection, click } = setup();
    click(150, 150);
    const at = (px: number, py: number) =>
      selection.handleAt({
        screen: { x: px, y: py },
        board: { x: px, y: py },
        scale: 1,
        shift: false,
      })?.handle;

    expect(at(x, y)).toBe(side);
    // Out of reach: 5 px off the side's line, outward
    const [ox, oy] = ({ n: [0, -5], s: [0, 5], e: [5, 0], w: [-5, 0] } as const)[side];
    expect(at(x + ox, y + oy)).toBeUndefined();
  });

  it('prefers a corner where a corner and a side are both in reach', () => {
    const { selection, click } = setup();
    click(150, 150);
    expect(
      selection.handleAt({
        screen: { x: 302, y: 99 },
        board: { x: 302, y: 99 },
        scale: 1,
        shift: false,
      })?.handle,
    ).toBe('ne');
  });

  it.each(HANDLES)('resizes by the %s handle, its opposite side or corner in place', (handle) => {
    const { selection, editor, click, drag } = setup();
    click(150, 150);
    const [hx, hy] = place[handle];
    expect(
      selection.handleAt({
        screen: { x: hx, y: hy },
        board: { x: hx, y: hy },
        scale: 1,
        shift: false,
      })?.handle,
    ).toBe(handle);

    // Every handle dragged 50 outward (and inward along the axes it does not move)
    const dx = handle.includes('w') ? -50 : 50;
    const dy = handle.includes('n') ? -50 : 50;
    drag([
      [hx, hy],
      [hx + dx, hy + dy],
    ]);

    const after = editor.fieldsOf(keyOf(1));
    const moves = {
      w: handle.includes('w'),
      e: handle.includes('e'),
      n: handle.includes('n'),
      s: handle.includes('s'),
    };
    expect(after).toMatchObject({
      x: moves.w ? 50 : 100,
      y: moves.n ? 50 : 100,
      width: moves.w || moves.e ? 250 : 200,
      height: moves.n || moves.s ? 150 : 100,
      // Sized by hand from now on (docs/specs/note.md)
      handSized: true,
      color: 0,
      points: '',
    });
    expect(selected(selection)).toEqual([keyOf(1)]);
  });

  it('keeps each side within the brick’s limits, never flipping it', () => {
    const start = { minX: 100, minY: 100, maxX: 300, maxY: 200 };

    expect(resized(start, 'w', 1_000, 0, false)).toEqual({
      x: 300 - MIN_HAND_SIDE,
      y: 100,
      width: MIN_HAND_SIDE,
      height: 100,
    });
    expect(resized(start, 'se', 50_000, -500, false)).toEqual({
      x: 100,
      y: 100,
      width: MAX_BRICK_SIDE,
      height: MIN_HAND_SIDE,
    });
  });

  it('keeps the ratio with Shift on a corner, within the limits', () => {
    const start = { minX: 100, minY: 100, maxX: 300, maxY: 200 };

    expect(resized(start, 'se', 200, 10, true)).toEqual({
      x: 100,
      y: 100,
      width: 400,
      height: 200,
    });
    expect(resized(start, 'nw', -10, -100, true)).toEqual({
      x: -100,
      y: 0,
      width: 400,
      height: 200,
    });
    // Shrunk: the short side stops at the least
    expect(resized(start, 'se', -1_000, -1_000, true)).toMatchObject({
      width: 2 * MIN_HAND_SIDE,
      height: MIN_HAND_SIDE,
    });
    // A side's middle ignores it
    expect(resized(start, 'e', 100, 0, true)).toMatchObject({ width: 300, height: 100 });
  });

  it('shows no handle for several bricks', () => {
    const { selection, click } = setup();
    click(150, 150);
    click(450, 150, true);

    expect(
      selection.handleAt({
        screen: { x: 96, y: 96 },
        board: { x: 96, y: 96 },
        scale: 1,
        shift: false,
      }),
    ).toBeUndefined();
  });
});

describe('Selection: keys (criterion 5) and the others’ changes', () => {
  it('moves by 1 with an arrow, 10 with Shift, empties with Escape', () => {
    const { selection, editor, click } = setup();
    click(150, 150);

    expect(selection.key('ArrowRight', false)).toBe(true);
    expect(selection.key('ArrowDown', true)).toBe(true);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 101, y: 110 });

    selection.key('ArrowLeft', true);
    selection.key('ArrowUp', false);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 91, y: 109 });

    expect(selection.key('Escape', false)).toBe(true);
    expect(selected(selection)).toEqual([]);
    expect(selection.key('ArrowRight', false)).toBe(false);
  });

  it('deletes the selection with Delete or Backspace', () => {
    const { selection, editor, click } = setup();
    click(150, 150);
    click(450, 150, true);

    expect(selection.key('Delete', false)).toBe(true);
    expect(editor.fieldsOf(keyOf(1))).toBeUndefined();
    expect(editor.fieldsOf(keyOf(2))).toBeUndefined();
    expect(selected(selection)).toEqual([]);

    click(150, 450);
    selection.key('Backspace', false);
    expect(editor.fieldsOf(keyOf(3))).toBeUndefined();
  });

  it('lets a brick another page deletes leave the selection', () => {
    const { selection, layer, click } = setup();
    click(150, 150);
    click(450, 150, true);

    layer.put(keyOf(2), 2, null, 9);
    selection.prune();

    expect(selected(selection)).toEqual([keyOf(1)]);
  });

  it('opens a brick just created, selected alone; keeps it selected by its id once baked', () => {
    const { selection, editor, click } = setup();
    click(150, 150);
    const brick = { ...editor.fieldsOf(keyOf(1)), x: 900, y: 900 } as BrickFields;
    editor.apply([{ op: 'create', ref: 'n1', brick }]);

    selection.openNew('n1');

    expect(selected(selection)).toEqual(['n1']);
    expect(selection.editing).toBe('n1');

    // Baked: the page knows it by its id now
    selection.close();
    vi.spyOn(editor, 'fieldsOf').mockImplementation((key) =>
      key === keyOf(40) ? brick : undefined,
    );
    vi.spyOn(editor, 'renamed').mockImplementation((key) => (key === 'n1' ? keyOf(40) : undefined));
    selection.prune();

    expect(selected(selection)).toEqual([keyOf(40)]);
  });
});

describe('Selection: the text (text-editing.md, criteria 3 and 4)', () => {
  // A monospaced font: every character half the font size wide
  const measure = (text: string): number => Array.from(text).length * 0.5;

  it('opens the text of a brick double clicked, selected alone, held live without a change', () => {
    const { selection, editor, apply, click, at } = setup();
    click(450, 150);
    apply.mockClear();

    selection.doubleClick(at(150, 150));

    expect(selection.editing).toBe(keyOf(1));
    expect(selected(selection)).toEqual([keyOf(1)]);
    expect(editor.live).toBe(1);
    expect(editor.pending).toBe(0);
    expect(apply).not.toHaveBeenCalled();
    // No handle while the text is open
    expect(
      selection.handleAt({
        screen: { x: 96, y: 96 },
        board: { x: 96, y: 96 },
        scale: 1,
        shift: false,
      }),
    ).toBeUndefined();

    // Nothing on the empty board
    selection.close();
    selection.doubleClick(at(800, 800));
    expect(selection.editing).toBeUndefined();
  });

  it('opens with Enter on a brick selected alone only, closes with Escape, the brick kept selected', () => {
    const { selection, editor, click } = setup();
    click(150, 150);
    click(450, 150, true);

    expect(selection.key('Enter', false)).toBe(false);
    expect(selection.editing).toBeUndefined();

    click(150, 150);
    expect(selection.key('Enter', false)).toBe(true);
    expect(selection.editing).toBe(keyOf(1));

    // The board's keys are the text's while it is open
    expect(selection.key('Delete', false)).toBe(false);
    expect(editor.fieldsOf(keyOf(1))).toBeDefined();

    expect(selection.key('Escape', false)).toBe(true);
    expect(selection.editing).toBeUndefined();
    expect(selected(selection)).toEqual([keyOf(1)]);
    // Unchanged: back in its chunk
    expect(editor.live).toBe(0);
  });

  it('closes on a press elsewhere, and stays open on a press on its brick', () => {
    const { selection, click } = setup();
    click(150, 150);
    selection.key('Enter', false);

    click(160, 160);
    expect(selection.editing).toBe(keyOf(1));

    click(450, 150);
    expect(selection.editing).toBeUndefined();
    expect(selected(selection)).toEqual([keyOf(2)]);
  });

  it('applies each change of the text, growing the brick when it needs, never shrinking it', () => {
    const FIVE_LINES = Math.ceil((5 * 12 * 20) / 14 + 24);
    const { selection, editor, apply, click } = setup();
    // Brick 1: 200 × 100, size S (12 units, lines 12 × 20 / 14 high): 4 lines within the
    // padding
    click(150, 150);
    selection.key('Enter', false);
    apply.mockClear();

    expect(selection.write('Un\nDeux', measure)).toBe('Un\nDeux');
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ text: 'Un\nDeux', height: 100 });

    selection.write('1\n2\n3\n4\n5', measure);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ height: FIVE_LINES });

    // A line deleted leaves the room
    selection.write('1', measure);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ text: '1', height: FIVE_LINES });
    expect(apply).toHaveBeenCalledTimes(3);
  });

  it('widens a brick that follows its text to its longest line, and leaves one sized by hand', () => {
    const { selection, editor, click, drag } = setup();
    // Brick 1: 200 × 100, size S (12 units: 6 units a character)
    click(150, 150);
    selection.key('Enter', false);
    const line = 'Une ligne bien plus large que la brique';
    selection.write(line, measure);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({
      x: 100,
      y: 100,
      width: Math.ceil(line.length * 6 + 24 + 0.01),
      height: 100,
    });
    selection.close();

    // Resized by its east handle, then written: its size stays
    drag([
      [300 + (line.length * 6 + 25 - 200), 150],
      [260, 150],
    ]);
    const resized = editor.fieldsOf(keyOf(1));
    expect(resized?.handSized).toBe(true);
    selection.key('Enter', false);
    selection.write(`${line} ${line}`, measure);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({
      width: resized?.width,
      height: resized?.height,
    });
  });

  it('cuts the text at MAX_TEXT_LENGTH code points', () => {
    const { selection, editor, click } = setup();
    click(150, 150);
    selection.key('Enter', false);

    const kept = selection.write(`${'é'.repeat(MAX_TEXT_LENGTH - 1)}😀😀`, undefined);

    expect(Array.from(kept)).toHaveLength(MAX_TEXT_LENGTH);
    expect(editor.fieldsOf(keyOf(1))?.text).toBe(kept);
  });

  it('closes the text of a brick another page deletes', () => {
    const { selection, layer, click } = setup();
    click(150, 150);
    selection.key('Enter', false);

    layer.put(keyOf(1), 1, null, 9);
    selection.prune();

    expect(selection.editing).toBeUndefined();
  });
});

describe('Selection: arrows', () => {
  // An arrow from brick 1's right side, its end free at (600, 300)
  const loose = {
    locked: false,
    start: { brick: '#1', side: 1, at: 0.5, x: 0, y: 0 },
    end: { brick: null, side: 0, at: 0.5, x: 600, y: 300 },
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
  };

  it('anchors an arrow to bricks only their chunk holds', () => {
    const { editor } = setup();
    editor.apply([
      {
        op: 'create',
        kind: 'arrow',
        ref: 'a:t',
        arrow: { ...loose, end: { brick: '#2', side: 3, at: 0.5, x: 0, y: 0 } },
      },
    ]);

    expect(editor.arrowOf('a:t')?.start.brick).toBe('#1');
    expect(editor.arrowOf('a:t')?.end.brick).toBe('#2');
  });

  it('moves the free end of an arrow selected with its brick', () => {
    const { editor, selection, drag } = setup();
    editor.apply([{ op: 'create', kind: 'arrow', ref: 'a:t', arrow: loose }]);
    selection.selectOnly([keyOf(1), 'a:t']);

    drag([
      [150, 150],
      [160, 170],
    ]);

    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 110, y: 120 });
    expect(editor.arrowOf('a:t')?.start.brick).toBe('#1');
    expect(editor.arrowOf('a:t')?.end).toMatchObject({ brick: null, x: 610, y: 320 });
  });
});

describe('Selection: a free text (docs/specs/free-text.md)', () => {
  // A monospaced font: every character half the font size wide (7 units at M)
  const measure = (text: string): number => Array.from(text).length * 0.5;

  // The board with a history, a free text made by a click at (600, 600) and its text open, as
  // the engine makes it: its creation and its writing one step
  function written() {
    const board = setup();
    const history = new History(board.editor);
    const selection = new Selection(board.layer, history);
    selection.measure = () => measure;
    history.begin();
    history.apply([
      {
        op: 'create',
        ref: 't1',
        brick: newBrick({ x: 600, y: 600 }, { x: 600, y: 600 }, false, SHAPE_TEXT),
      },
    ]);
    selection.openNew('t1');

    return { ...board, history, selection };
  }

  it('leaves nothing, not even a step, when closed empty', () => {
    const { history, selection, editor } = written();

    selection.close();

    expect(editor.fieldsOf('t1')).toBeUndefined();
    expect(selected(selection)).toEqual([]);
    expect(history.undoCount).toBe(0);
  });

  it('hugs its text as it is written, smaller as well as larger, one step with its creation', () => {
    const { history, selection, editor } = written();

    selection.write('Une note libre', measure);
    expect(editor.fieldsOf('t1')).toMatchObject({
      x: 596,
      y: 596,
      width: Math.ceil(14 * 7 + 8 + 0.01),
      height: 28,
      align: ALIGN_LEFT,
    });

    selection.write('Une', measure);
    expect(editor.fieldsOf('t1')?.width).toBe(Math.ceil(28 + 8 + 0.01));
    selection.close();

    expect(history.undoCount).toBe(1);
  });

  it('takes the width alone from a handle, its height following its lines', () => {
    const { selection, editor, at } = written();
    selection.write('Une note libre', measure);
    selection.close();
    const box = editor.fieldsOf('t1');
    const east = (box?.x ?? 0) + (box?.width ?? 0);

    // Its south-east corner dragged to 60 units wide, and down: three lines of M, no taller
    selection.press(at(east, 624));
    selection.move(at(596 + 60, 700));
    selection.release(at(596 + 60, 700));

    expect(editor.fieldsOf('t1')).toMatchObject({
      y: 596,
      width: 60,
      height: 3 * 20 + 8,
      handSized: true,
    });
  });
});

describe('squared (docs/specs/icon-library.md: an icon resized stays square)', () => {
  const start = { minX: 100, minY: 100, maxX: 164, maxY: 164 };

  it('takes the side its handle moved, the opposite corner or side in place', () => {
    // The south-east corner moved right only: square on the width, the top-left kept
    expect(squared(start, 'se', resized(start, 'se', 36, 0, true))).toEqual({
      x: 100,
      y: 100,
      width: 100,
      height: 100,
    });
    // The west side: the right side kept, the middle of its height kept
    expect(squared(start, 'w', { x: 60, y: 100, width: 104, height: 64 })).toEqual({
      x: 60,
      y: 80,
      width: 104,
      height: 104,
    });
    // The north side: the bottom kept, the middle of its width kept
    expect(squared(start, 'n', { x: 100, y: 132, width: 64, height: 32 })).toEqual({
      x: 116,
      y: 132,
      width: 32,
      height: 32,
    });
  });

  it('keeps within MIN_HAND_SIDE and MAX_BRICK_SIDE', () => {
    expect(squared(start, 'se', { x: 100, y: 100, width: 4, height: 4 }).width).toBe(MIN_HAND_SIDE);
    expect(squared(start, 'se', { x: 100, y: 100, width: 50_000, height: 50_000 }).width).toBe(
      MAX_BRICK_SIDE,
    );
  });
});
