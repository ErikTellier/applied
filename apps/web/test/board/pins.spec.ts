// The pins on the page (docs/specs/inspector-looks.md, item 18): what a child follows of its frame
// when that one is given another size, by hand, by its own layout, at any depth; a frame made small
// then large in one gesture gives its children back; one undo puts all back; the inspector's presses.
import { SHAPE_FRAME, SHAPE_ICON, SHAPE_TEXT, SIZING_FILL } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { DEFAULT_LAYOUT, packLayout, storedSizes } from '@applied/contracts/layout';
import { PINS } from '@applied/contracts/layout-more';
import { BoardEditor, type EditChange } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { Layouts, type LayoutWorld } from '../../src/board/layouts.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { pinEdits } from '../../src/board/pin-edits.js';
import { inFrames, pageWorld } from './frames-page.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 40,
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
  order: 10,
  groups: [],
  angle: 0,
  ...changes,
});
const frame = (changes: Partial<BrickFields> = {}): BrickFields =>
  brick({ shape: SHAPE_FRAME, width: 400, height: 300, order: 1, ...changes });
const measure = (text: string): number => Array.from(text).length * 0.5;
const world = (bricks: Record<string, BrickFields>): LayoutWorld => ({
  ...pageWorld(inFrames(bricks)),
  measure: () => measure,
  anyPinned: () => true,
});

// The box a batch leaves a brick with
function boxAfter(changes: EditChange[], bricks: Record<string, BrickFields>, id: number) {
  const fields = changes.reduce<Partial<BrickFields>>(
    (now, change) =>
      change.op === 'update' && !('kind' in change) && change.id === id
        ? { ...now, ...change.fields }
        : now,
    { ...bricks[`#${String(id)}`] },
  );
  return [fields.x, fields.y, fields.width, fields.height];
}

const resize = (
  bricks: Record<string, BrickFields>,
  fields: Partial<BrickFields>,
  layouts = new Layouts(),
): EditChange[] => layouts.expand([{ op: 'update', id: 1, fields }], world(bricks));

describe('what is pinned in a frame resized', () => {
  const bricks: Record<string, BrickFields> = {
    '#1': frame(),
    '#2': brick({ x: 280, y: 20, layoutMore: 'pins:end,end' }),
    '#3': brick({ x: 20, y: 20 }),
    '#4': frame({ x: 20, y: 80, width: 360, height: 100, order: 2, layoutMore: 'pins:both,start' }),
    '#5': brick({ x: 320, y: 100, width: 40, layoutMore: 'pins:end,centre' }),
    '#6': brick({ x: 150, y: 200, layoutMore: 'pins:centre,centre' }),
    '#7': brick({ x: 100, y: 250, width: 200, height: 30, layoutMore: 'pins:scaled,start' }),
    '#8': brick({ x: 20, y: 240, layoutMore: 'pins:end,end', locked: true }),
  };

  // The same figures as the server's test (crates/applied-server/tests/text_looks.rs)
  it('follows its right, its both sides, its middle or its whole, at any depth', () => {
    const changes = resize(bricks, { width: 600, height: 400 });

    expect(boxAfter(changes, bricks, 2)).toEqual([480, 120, 100, 40]);
    expect(boxAfter(changes, bricks, 3)).toEqual([20, 20, 100, 40]);
    expect(boxAfter(changes, bricks, 4)).toEqual([20, 80, 560, 100]);
    expect(boxAfter(changes, bricks, 5)).toEqual([520, 100, 40, 40]);
    expect(boxAfter(changes, bricks, 6)).toEqual([250, 250, 100, 40]);
    expect(boxAfter(changes, bricks, 7)).toEqual([150, 250, 300, 30]);
    // A locked one stays
    expect(boxAfter(changes, bricks, 8)).toEqual([20, 240, 100, 40]);
  });

  it('stays at its place on the board when the left edge is dragged and it is pinned there not', () => {
    const changes = resize(bricks, { x: -200, width: 600 });

    expect(boxAfter(changes, bricks, 2)).toEqual([280, 20, 100, 40]);
    expect(boxAfter(changes, bricks, 3)).toEqual([20, 20, 100, 40]);
    expect(boxAfter(changes, bricks, 4)).toEqual([-180, 80, 560, 100]);
  });

  it('leaves what the batch places itself where it says', () => {
    const changes = new Layouts().expand(
      [
        { op: 'update', id: 1, fields: { width: 600 } },
        { op: 'update', id: 2, fields: { x: 300 } },
        {
          op: 'create',
          ref: 'n',
          brick: brick({ x: 400, parent: 1, layoutMore: 'pins:end,start' }),
        },
      ],
      world(bricks),
    );

    expect(boxAfter(changes, bricks, 2)).toEqual([300, 20, 100, 40]);
    expect(changes.filter((change) => change.op === 'update' && change.id === 'n')).toEqual([]);
  });

  it('moves an icon and never stretches it, and wraps a text in the width it is given', () => {
    const page: Record<string, BrickFields> = {
      '#1': frame(),
      '#2': brick({ shape: SHAPE_ICON, x: 20, y: 20, width: 40, layoutMore: 'pins:both,both' }),
      '#3': brick({
        shape: SHAPE_TEXT,
        text: 'one two three four five six seven',
        handSized: true,
        x: 20,
        y: 100,
        width: 360,
        height: 28,
        layoutMore: 'pins:both,start',
      }),
    };
    const changes = resize(page, { width: 200 });

    expect(boxAfter(changes, page, 2).slice(2)).toEqual([40, 40]);
    const [x, y, width, height] = boxAfter(changes, page, 3);
    expect([x, y, width]).toEqual([20, 100, 160]);
    expect(height).toBeGreaterThan(40);
  });

  it('follows a frame its own layout stretches, and one out of the layout follows its corner', () => {
    const page: Record<string, BrickFields> = {
      '#1': frame({ height: 132, layout: packLayout(DEFAULT_LAYOUT) }),
      '#2': frame({
        x: 16,
        y: 16,
        width: 368,
        height: 100,
        order: 2,
        ...storedSizes({ width: SIZING_FILL, height: 0 }),
      }),
      '#3': brick({ x: 324, y: 26, height: 20, width: 40, layoutMore: 'pins:end,start' }),
      '#4': brick({
        x: 350,
        y: 5,
        width: 40,
        parent: 1,
        absolute: true,
        layoutMore: 'pins:end,start',
      }),
    };
    const changes = resize(page, { width: 600 });

    expect(boxAfter(changes, page, 2)[2]).toBe(568);
    expect(boxAfter(changes, page, 3)[0]).toBe(524);
    expect(boxAfter(changes, page, 4)[0]).toBe(550);
  });
});

describe('a gesture and its undo', () => {
  it('gives the children back when the frame is made small then as it was, all in one step', () => {
    const editor = new BoardEditor(new LiveLayer(), () => Promise.resolve({ seq: 1, ids: {} }), {
      now: () => 0,
      setTimeout: () => 0,
    });
    const history = new History(editor);
    history.apply([{ op: 'create', ref: 'f', brick: frame() }]);
    history.apply([
      {
        op: 'create',
        ref: 'b',
        brick: brick({ x: 20, y: 20, width: 360, layoutMore: 'pins:both,start' }),
      },
    ]);
    expect(editor.frameOf('b')).toBe('f');

    const size = (width: number): void => {
      history.apply([{ op: 'update', id: 'f', fields: { width } }]);
    };
    const wide = (): number | undefined => editor.fieldsOf('b')?.width;
    history.begin();
    size(30);
    const least = wide() ?? 0;
    expect(least).toBeLessThan(30);
    size(400);
    expect(wide()).toBe(360);
    size(500);
    history.end();
    expect(wide()).toBe(460);

    editor.apply(history.undo(() => 'again')?.changes ?? [], true);
    expect([editor.fieldsOf('f')?.width, wide()]).toEqual([400, 360]);
  });
});

describe('pinEdits', () => {
  const across = (pin: (typeof PINS)[number]): number => PINS.indexOf(pin);

  it('writes the pins once, none when both are at the start', () => {
    const inside = [{ key: '#2', fields: brick({ layoutMore: 'minw:40' }) }];
    const [edit] = pinEdits(inside, 'pinAcross', across('end'), () => frame());
    expect(edit).toEqual({ op: 'update', id: 2, fields: { layoutMore: 'minw:40 pins:end,start' } });

    const pinned = [{ key: '#2', fields: brick({ layoutMore: 'pins:end,start' }) }];
    expect(pinEdits(pinned, 'pinAcross', across('end'), () => frame())).toEqual([]);
    expect(pinEdits(pinned, 'pinAcross', across('start'), () => frame())).toEqual([
      { op: 'update', id: 2, fields: { layoutMore: '' } },
    ]);
  });

  it('changes nothing outside a frame, in a layout or under a lock', () => {
    const one = [{ key: '#2', fields: brick() }];
    const locked = [{ key: '#2', fields: brick({ locked: true }) }];
    const column = frame({ layout: packLayout(DEFAULT_LAYOUT) });

    expect(pinEdits(one, 'pinDown', 1, () => undefined)).toEqual([]);
    expect(pinEdits(one, 'pinDown', 1, () => column)).toEqual([]);
    expect(pinEdits(locked, 'pinDown', 1, () => frame())).toEqual([]);
  });

  it('fixes the width of a free text that is to stretch', () => {
    const text = [{ key: '#2', fields: brick({ shape: SHAPE_TEXT, text: 'Stage' }) }];
    const [edit] = pinEdits(text, 'pinAcross', across('both'), () => frame());

    expect(edit).toMatchObject({ fields: { layoutMore: 'pins:both,start', handSized: true } });
  });
});
