// Rotation (docs/specs/rotation.md): the pure geometry of rotation.ts; the hit test inside a turned
// outline; the rotation handle's drag on one brick and on several (Shift steps, Escape back); a
// turned brick resized along its own sides; an arrow's end on a turned brick; the Angle row's
// changes. Through a real editor and live layer, nothing sent.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { SIDE_E, SIDE_S } from '@applied/contracts/arrow';
import { anchorEnd, routeEnd } from '../../src/board/arrow-route.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { newBrick } from '../../src/board/creation.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { brickAt } from '../../src/board/hit-test.js';
import { inspectorEdits } from '../../src/board/inspector-edits.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import {
  corners,
  handleAngle,
  normalAngle,
  resizedTurned,
  turnedAbout,
  turnedBox,
  unturned,
} from '../../src/board/rotation.js';
import {
  Selection,
  TURN_HANDLE_ALONE_PX,
  turnedHandle,
  type PointerInput,
} from '../../src/board/selection.js';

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
  const drag = (points: [number, number][], shift = false): void => {
    const [first] = points;
    selection.press(at(first?.[0] ?? 0, first?.[1] ?? 0, shift));
    points.slice(1).forEach(([x, y]) => {
      selection.move(at(x, y, shift));
    });
    const last = points.at(-1) ?? [0, 0];
    selection.release(at(last[0], last[1], shift));
  };
  const turn = (key: string, angle: number): void => {
    editor.apply([{ op: 'update', id: Number(key.slice(1)), fields: { angle } }]);
  };

  return { layer, editor, selection, at, drag, turn };
}

const box = (x: number, y: number, width: number, height: number, angle: number) => ({
  x,
  y,
  width,
  height,
  angle,
});

describe('rotation.ts', () => {
  it('keeps an angle within a turn, on the steps a brick keeps', () => {
    expect(normalAngle(1.25)).toBe(0.25);
    expect(normalAngle(-0.25)).toBe(0.75);
    expect(normalAngle(1)).toBe(0);
  });

  it('gives the corners and the box of a brick turned a quarter about its centre', () => {
    const quarter = box(100, 100, 200, 100, 0.25);
    const [topLeft] = corners(quarter);

    // Clockwise on the screen: its top-left corner goes to the top right
    expect(topLeft.x).toBeCloseTo(250);
    expect(topLeft.y).toBeCloseTo(50);
    const r = turnedBox(quarter);
    expect([r.minX, r.minY, r.maxX, r.maxY].map((v) => Math.round(v))).toEqual([150, 50, 250, 250]);
  });

  it('brings a board point into the brick own frame', () => {
    const p = unturned(200, 240, box(100, 100, 200, 100, 0.25));

    expect(p.x).toBeCloseTo(290);
    expect(p.y).toBeCloseTo(150);
  });

  it('gives the angle of the handle dragged, in steps of 15° with Shift', () => {
    const centre = { x: 0, y: 0 };

    expect(handleAngle(centre, { x: 0, y: -10 }, false)).toBe(0);
    expect(handleAngle(centre, { x: 10, y: 0 }, false)).toBe(0.25);
    expect(handleAngle(centre, { x: -10, y: 0 }, false)).toBe(0.75);
    expect(handleAngle(centre, { x: 10, y: -1 }, true)).toBe(0.25);
  });

  it('turns an object about a centre, and resizes a turned one with its held side in place', () => {
    const moved = turnedAbout(box(400, 100, 100, 100, 0), { x: 300, y: 150 }, 0.25);

    expect(moved.x).toBeCloseTo(250);
    expect(moved.y).toBeCloseTo(250);
    expect(moved.angle).toBe(0.25);

    const resized = resizedTurned(box(100, 100, 200, 100, 0.25), {
      x: 100,
      y: 100,
      width: 250,
      height: 100,
    });
    expect(resized.x).toBeCloseTo(75);
    expect(resized.y).toBeCloseTo(125);
  });
});

describe('the hit test on a turned brick', () => {
  it('finds it inside its turned outline, not in the rest of its unturned box', () => {
    const { layer, turn } = setup();
    turn(keyOf(1), 0.25);

    expect(brickAt(layer, 200, 240)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 280, 150)).toBeUndefined();
  });
});

describe('the rotation handle', () => {
  it('lies above the frame of a brick selected alone, and turns it about its centre', () => {
    const { selection, layer, drag, editor } = setup();
    drag([[150, 150]]);
    const handle = selection.turnHandle(1);

    expect(handle?.handle).toEqual({ x: 200, y: 100 - TURN_HANDLE_ALONE_PX });

    drag([
      [200, 44],
      [250, 100],
      [300, 150],
    ]);
    expect(editor.fieldsOf(keyOf(1))).toMatchObject({ x: 100, y: 100, angle: 0.25 });
    expect(layer.get(keyOf(1))).toMatchObject({ fields: { angle: 0.25 } });
  });

  it('goes by 15° with Shift, and is put back by Escape during the drag', () => {
    const { selection, at, drag, editor } = setup();
    drag([[150, 150]]);
    drag(
      [
        [200, 44],
        [300, 140],
      ],
      true,
    );
    expect(editor.fieldsOf(keyOf(1))?.angle).toBe(0.25);

    // Its handle now right of it, as it turned: dragged down, then Escape
    selection.press(at(200 + 50 + 56, 150));
    selection.move(at(200, 300));
    expect(editor.fieldsOf(keyOf(1))?.angle).toBe(0.5);
    expect(selection.turning?.angle).toBe(0.5);
    expect(selection.key('Escape', false)).toBe(true);
    expect(editor.fieldsOf(keyOf(1))?.angle).toBe(0.25);
    expect(selection.turning).toBeUndefined();
  });

  it('turns several together about their common centre', () => {
    const { selection, at, drag, editor } = setup();
    drag([[150, 150]]);
    selection.press(at(450, 150, true));
    selection.release(at(450, 150, true));
    expect(selection.turnHandle(1)?.centre).toEqual({ x: 300, y: 150 });

    drag([
      [300, 72],
      [400, 150],
    ]);
    const one = editor.fieldsOf(keyOf(1));
    const two = editor.fieldsOf(keyOf(2));
    expect(one?.angle).toBe(0.25);
    expect(one?.x).toBeCloseTo(200);
    expect(one?.y).toBeCloseTo(0);
    expect(two?.x).toBeCloseTo(250);
    expect(two?.y).toBeCloseTo(250);
  });

  it('is not shown on a frame', () => {
    const { selection, drag, editor } = setup();
    editor.apply([
      {
        op: 'create',
        ref: 'f1',
        brick: newBrick({ x: 1_000, y: 1_000 }, { x: 1_400, y: 1_300 }, true, SHAPE_FRAME),
      },
    ]);
    // On its border
    drag([[1_000, 1_150]]);

    expect(selection.alone).toBe('f1');
    expect(selection.turnHandle(1)).toBeUndefined();
  });
});

describe('a turned brick resized', () => {
  it('goes along its own sides, the opposite side held, its cursor turned', () => {
    const { selection, drag, at, editor, turn } = setup();
    turn(keyOf(1), 0.25);
    drag([[200, 200]]);

    // Its own east side lies at the bottom on the screen
    selection.move(at(200, 254));
    expect(selection.cursor).toBe('s-resize');

    drag([
      [200, 254],
      [200, 280],
      [200, 304],
    ]);
    const fields = editor.fieldsOf(keyOf(1));
    expect(fields?.width).toBeCloseTo(250);
    expect(fields?.x).toBeCloseTo(75);
    expect(fields?.y).toBeCloseTo(125);
    expect(fields?.angle).toBe(0.25);
    expect(turnedHandle('nw', 0.25)).toBe('ne');
  });
});

describe('an arrow end on a turned brick', () => {
  it('turns with the brick, and leaves along the nearest axis from the edge of its turned box', () => {
    const end = anchorEnd(routeEnd(), 100, 100, 200, 100, SIDE_E, 0.5, 0, 0.25);

    expect(end.x).toBeCloseTo(200);
    expect(end.y).toBeCloseTo(250);
    expect(end.side).toBe(SIDE_S);
    expect(end.inset).toBeCloseTo(0);
    expect([end.left, end.top, end.width, end.height].map((v) => Math.round(v))).toEqual([
      150, 50, 100, 200,
    ]);

    expect(anchorEnd(routeEnd(), 100, 100, 200, 100, SIDE_E, 0.5).side).toBe(SIDE_E);
  });
});

describe('the Angle row', () => {
  const brick = (x: number, shape = 0): BrickFields => ({
    locked: false,
    role: 0,
    image: '',
    x,
    y: 0,
    width: 100,
    height: 100,
    fill: 0,
    border: 1,
    dashed: false,
    text: '',
    textSize: 1,
    align: 0,
    shape,
    handSized: false,
    color: 0,
    points: '',
    order: 0,
    groups: [],
    angle: 0,
  });

  it('sets each brick but a frame, and turns the set a quarter about its centre', () => {
    const picked = [
      { key: keyOf(1), fields: brick(0) },
      { key: keyOf(2), fields: brick(200, SHAPE_FRAME) },
    ];

    expect(inspectorEdits(picked, 'angle', 0.125, undefined)).toEqual([
      { op: 'update', id: 1, fields: { angle: 0.125 } },
    ]);

    const [one, two] = inspectorEdits(picked, 'turnBy', 0.25, undefined) as {
      fields: Partial<BrickFields>;
    }[];
    expect(one?.fields.angle).toBe(0.25);
    expect(one?.fields.x).toBeCloseTo(100);
    expect(one?.fields.y).toBeCloseTo(-100);
    // The frame's centre moves round, square to the board
    expect(two?.fields.angle).toBe(0);
    expect(two?.fields.x).toBeCloseTo(100);
    expect(two?.fields.y).toBeCloseTo(100);
  });
});
