// Quick connect (docs/specs/quick-connect.md): the handles' places and reach, the copy's place
// (stacked beside the copies already there, frames not in the way, the next column), the place of
// a copy dropped by a drag, the batch; and the selection's side of it: the handles shown on the
// brick hovered or selected alone, kept on the way to them, a press on one a quick connect, not a
// resize nor a move; a free text's copy left empty removed with its arrow.
import { HEAD_ARROW, SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
import {
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { BoardEditor } from '../../src/board/board-editor.js';
import { newBrick } from '../../src/board/creation.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { History } from '../../src/board/history.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import {
  droppedPlace,
  GAP,
  handleAt,
  handleCentre,
  HANDLE_OFFSET_PX,
  keepsHandles,
  quickConnectChanges,
  quickPlace,
  searchArea,
  showsHandles,
  STACK_GAP,
  type ConnectBox,
  type Place,
} from '../../src/board/quick-connect.js';
import type { Rect } from '../../src/board/rect.js';
import { Selection, type PointerInput, type QuickConnector } from '../../src/board/selection.js';

const brick: ConnectBox = { x: 100, y: 100, width: 160, height: 64, shape: SHAPE_RECTANGLE };
const place = (): Place => ({ x: 0, y: 0, side: 0 });
const rectOf = (p: { x: number; y: number }, box = brick): Rect => ({
  minX: p.x,
  minY: p.y,
  maxX: p.x + box.width,
  maxY: p.y + box.height,
});

describe('quick connect: the handles', () => {
  it('puts each handle HANDLE_OFFSET_PX outside its side’s middle, at any zoom', () => {
    for (const scale of [0.5, 1, 2.5]) {
      const out = { x: 0, y: 0 };
      const off = HANDLE_OFFSET_PX / scale;
      expect(handleCentre(brick, SIDE_N, scale, out)).toEqual({ x: 180, y: 100 - off });
      expect(handleCentre(brick, SIDE_E, scale, out)).toEqual({ x: 260 + off, y: 132 });
      expect(handleCentre(brick, SIDE_S, scale, out)).toEqual({ x: 180, y: 164 + off });
      expect(handleCentre(brick, SIDE_W, scale, out)).toEqual({ x: 100 - off, y: 132 });
    }
  });

  it('puts an ellipse’s and a diamond’s handles off their bounding box', () => {
    for (const shape of [SHAPE_ELLIPSE, SHAPE_DIAMOND]) {
      expect(handleCentre({ ...brick, shape }, SIDE_E, 1, { x: 0, y: 0 })).toEqual({
        x: 284,
        y: 132,
      });
    }
  });

  it('meets a handle within 10 px of its centre, not at 11, nor where the frame’s side is grabbed', () => {
    expect(handleAt(brick, 284 + 10, 132, 1)).toBe(SIDE_E);
    expect(handleAt(brick, 284, 132 - 11, 1)).toBe(-1);
    // The frame's side line is 4 px out, grabbed within 4 px: up to 8 px out
    expect(handleAt(brick, 268, 132, 1)).toBe(-1);
    expect(handleAt(brick, 180, 100 - 24 * 2, 0.5)).toBe(SIDE_N);
  });

  it('shows no handles on a frame, below the bricks’ level, or on a brick under 24 px', () => {
    expect(showsHandles(brick, 1)).toBe(true);
    expect(showsHandles({ ...brick, shape: SHAPE_FRAME }, 1)).toBe(false);
    // A table's row on a Database page is joined by the Relation tool (diagram-pages.md)
    expect(showsHandles({ ...brick, role: 3 }, 1)).toBe(false);
    expect(showsHandles(brick, 0.01)).toBe(false);
    expect(showsHandles({ ...brick, height: 30 }, 0.7)).toBe(false);
  });

  it('keeps the handles within 40 px of the brick', () => {
    expect(keepsHandles(brick, 300, 132, 1)).toBe(true);
    expect(keepsHandles(brick, 301, 132, 1)).toBe(false);
  });
});

describe('quick connect: where the copy goes', () => {
  it('puts the first copy GAP beyond the side, centred on the brick’s axis, on every side', () => {
    expect(quickPlace(brick, SIDE_E, [], place())).toEqual({ x: 260 + GAP, y: 100, side: SIDE_W });
    expect(quickPlace(brick, SIDE_W, [], place())).toEqual({
      x: 100 - GAP - 160,
      y: 100,
      side: SIDE_E,
    });
    expect(quickPlace(brick, SIDE_S, [], place())).toEqual({ x: 100, y: 164 + GAP, side: SIDE_N });
    expect(quickPlace(brick, SIDE_N, [], place())).toEqual({
      x: 100,
      y: 100 - GAP - 64,
      side: SIDE_S,
    });
  });

  it('stacks the copies at 0, below, above, STACK_GAP apart, none overlapping', () => {
    const taken: Rect[] = [];
    const ys: number[] = [];

    for (let i = 0; i < 5; i += 1) {
      const p = quickPlace(brick, SIDE_E, taken, place());
      ys.push(p.y);
      taken.push(rectOf(p));
    }

    const step = 64 + STACK_GAP;
    expect(ys).toEqual([100, 100 + step, 100 - step, 100 + 2 * step, 100 - 2 * step]);
  });

  it('stacks right then left on the bottom side', () => {
    const taken = [rectOf({ x: 100, y: 164 + GAP })];
    expect(quickPlace(brick, SIDE_S, taken, place()).x).toBe(100 + 160 + STACK_GAP);
  });

  it('takes a place a brick only comes near, but not one it is within STACK_GAP / 2 of', () => {
    const near = { minX: 340, minY: 164 + STACK_GAP / 2 + 1, maxX: 500, maxY: 300 };
    expect(quickPlace(brick, SIDE_E, [near], place()).y).toBe(100);
    const close = { ...near, minY: 164 + STACK_GAP / 2 - 1 };
    expect(quickPlace(brick, SIDE_E, [close], place()).y).not.toBe(100);
  });

  it('goes to the next column when a whole column is taken, and back to the first place at last', () => {
    const column = searchArea(brick, SIDE_E);
    const wall = { minX: 340, minY: column.minY, maxX: 500, maxY: column.maxY };
    expect(quickPlace(brick, SIDE_E, [wall], place())).toEqual({
      x: 260 + GAP + 160 + GAP,
      y: 100,
      side: SIDE_W,
    });
    expect(quickPlace(brick, SIDE_E, [column], place())).toEqual({ x: 340, y: 100, side: SIDE_W });
  });

  it('drops a copy with its side facing back centred on the pointer', () => {
    const from = { x: 284, y: 132 };
    expect(droppedPlace(brick, from, 500, 150, place())).toEqual({ x: 500, y: 118, side: SIDE_W });
    expect(droppedPlace(brick, from, 0, 150, place())).toEqual({ x: -160, y: 118, side: SIDE_E });
    expect(droppedPlace(brick, from, 300, 400, place())).toEqual({ x: 220, y: 400, side: SIDE_N });
    expect(droppedPlace(brick, from, 300, -100, place())).toEqual({
      x: 220,
      y: -164,
      side: SIDE_S,
    });
  });

  it('makes the batch: the copy without its text, the arrow between the facing middles', () => {
    const fields: BrickFields = {
      ...newBrick({ x: 180, y: 132 }, { x: 0, y: 0 }, false),
      text: 'A',
    };
    let ref = 0;
    const made = quickConnectChanges(
      'b#7',
      fields,
      SIDE_E,
      { x: 400, y: 100, side: SIDE_W },
      () => {
        ref += 1;
        return `r${String(ref)}`;
      },
    );

    expect(made.brick).toBe('r1');
    expect(made.arrow).toBe('a:r2');
    const [copy, arrow] = made.changes;
    expect(copy).toEqual({
      op: 'create',
      ref: 'r1',
      brick: { ...fields, x: 400, y: 100, text: '' },
    });
    expect(arrow).toMatchObject({
      op: 'create',
      kind: 'arrow',
      ref: 'a:r2',
      arrow: {
        start: { brick: 'b#7', side: SIDE_E, at: 0.5, x: fields.x + fields.width, y: 132 },
        end: { brick: 'r1', side: SIDE_W, at: 0.5, x: 400, y: 100 + fields.height / 2 },
        endHead: HEAD_ARROW,
      },
    });
  });
});

// Chunk (0, 0): brick 1 at (100, 100) 200 × 100, brick 2 at (500, 100) 100 × 100
function chunk(): BakedChunk {
  const instances = new ArrayBuffer(2 * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  floats.set([100, 100, 200, 100], 0);
  floats.set([500, 100, 100, 100], INSTANCE_BYTES / 4);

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

function setup() {
  const layer = new LiveLayer();
  layer.addChunk(chunk());
  const editor = new BoardEditor(layer, () => new Promise(() => undefined), {
    now: () => 0,
    setTimeout: () => 0,
  });
  const history = new History(editor);
  const selection = new Selection(layer, history);
  const connector = { drag: vi.fn(), finish: vi.fn(), cancel: vi.fn() };
  selection.connector = connector satisfies QuickConnector;
  const at = (x: number, y: number): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift: false,
  });

  return { layer, editor, history, selection, connector, at };
}

describe('quick connect: the selection', () => {
  it('shows the handles of the brick hovered, kept on the way to one, the one under the pointer', () => {
    const { selection, at } = setup();

    selection.move(at(150, 150));
    expect(selection.connecting).toBe(keyOf(1));
    expect(selection.connectSide).toBe(-1);

    // Out of the brick, within 40 px: still hovered
    selection.move(at(320, 150));
    expect(selection.hovered).toBe(keyOf(1));
    selection.move(at(324, 150));
    expect(selection.connecting).toBe(keyOf(1));
    expect(selection.connectSide).toBe(SIDE_E);
    expect(selection.cursor).toBe('pointer');

    // Far from it: gone
    selection.move(at(400, 400));
    expect(selection.hovered).toBeUndefined();
    expect(selection.connecting).toBeUndefined();
  });

  it('starts a quick connect on a press on a handle of the brick selected alone, not a resize', () => {
    const { selection, connector, at } = setup();
    selection.selectOnly([keyOf(1)]);

    selection.press(at(200, 100 - 24));
    selection.release(at(200, 100 - 24));
    expect(connector.finish).toHaveBeenCalledWith(keyOf(1), SIDE_N, at(200, 76), false);
    expect([...selection.selected]).toEqual([keyOf(1)]);

    selection.press(at(324, 150));
    selection.move(at(360, 150));
    expect(connector.drag).toHaveBeenCalledWith(keyOf(1), SIDE_E, at(360, 150));
    selection.release(at(380, 150));
    expect(connector.finish).toHaveBeenLastCalledWith(keyOf(1), SIDE_E, at(380, 150), true);
  });

  it('cancels a drag from a handle with Escape', () => {
    const { selection, connector, at } = setup();
    selection.selectOnly([keyOf(1)]);
    selection.press(at(324, 150));
    selection.move(at(360, 150));

    expect(selection.key('Escape', false)).toBe(true);
    expect(connector.cancel).toHaveBeenCalled();
    expect(selection.busy).toBe(false);
    expect([...selection.selected]).toEqual([keyOf(1)]);
  });

  it('shows no handles on two bricks selected, with a text open, or without the Select tool', () => {
    const { selection, at } = setup();
    selection.selectOnly([keyOf(1), keyOf(2)]);
    expect(selection.connectAt(at(324, 150))).toBeUndefined();

    selection.selectOnly([keyOf(1)]);
    expect(selection.connectAt(at(324, 150))).toEqual({ key: keyOf(1), side: SIDE_E });
    selection.connectable = false;
    expect(selection.connectAt(at(324, 150))).toBeUndefined();
    selection.connectable = true;

    selection.open(keyOf(1));
    expect(selection.connectAt(at(324, 150))).toBeUndefined();
  });

  it('removes a free text’s empty copy with its arrow, leaving no step', () => {
    const { editor, history, selection } = setup();
    const text = { ...newBrick({ x: 700, y: 400 }, { x: 0, y: 0 }, false, SHAPE_TEXT), text: 'A' };
    history.apply([{ op: 'create', ref: 'r1', brick: text }]);
    history.end();
    const made = quickConnectChanges('r1', text, SIDE_E, { x: 900, y: 400, side: SIDE_W }, () =>
      String(Math.random()),
    );

    history.begin();
    history.apply(made.changes);
    selection.openNew(made.brick);
    selection.connected = { brick: made.brick, arrow: made.arrow };
    expect(editor.arrowOf(made.arrow)).toBeDefined();

    selection.close();
    expect(editor.fieldsOf(made.brick)).toBeUndefined();
    expect(editor.arrowOf(made.arrow)).toBeUndefined();
    // The step left is the first text's creation alone
    expect(history.undo(() => 'x')?.changes).toEqual([{ op: 'delete', id: 'r1' }]);
    expect(history.undo(() => 'x')).toBeUndefined();
  });
});
