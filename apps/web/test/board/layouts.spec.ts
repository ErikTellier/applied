// The frames' layouts on the page (docs/specs/container-layout.md, Front): a batch that touches a
// layout frame gains its children's moves and the frame's new size, nested frames innermost
// first; a drag floats its bricks out and opens a slot under the pointer; a layout leaves a brick's
// handles on the axes it does not set.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { DEFAULT_LAYOUT, packLayout } from '@applied/contracts/layout';
import type { EditChange } from '../../src/board/board-editor.js';
import { LayoutOverflow, Layouts, type LayoutWorld } from '../../src/board/layouts.js';
import { onFreeAxes } from '../../src/board/selection.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  role: 0,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 30,
  fill: 0,
  border: 0,
  dashed: false,
  text: '',
  textSize: 2,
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

// A column, padding 16, gap 0, its children filling its width
const COLUMN = packLayout(DEFAULT_LAYOUT);

// A page of bricks by key, the frames among them read from their fields
function world(bricks: Record<string, BrickFields>): LayoutWorld {
  return {
    fieldsOf: (key) => bricks[key],
    meeting: (rect) =>
      Object.entries(bricks)
        .filter(
          ([, b]) =>
            b.x <= rect.maxX &&
            b.x + b.width >= rect.minX &&
            b.y <= rect.maxY &&
            b.y + b.height >= rect.minY,
        )
        .map(([key]) => ({ key })),
    anyLayoutFrame: () => Object.values(bricks).some((b) => (b.layout ?? 0) !== 0),
    layoutFrames: () =>
      Object.entries(bricks)
        .filter(([, b]) => (b.layout ?? 0) !== 0)
        .map(([key]) => key),
  };
}

// A table already laid out: a frame 200 wide, three rows 30 high
function table(): Record<string, BrickFields> {
  return {
    '#1': brick({ shape: SHAPE_FRAME, width: 200, height: 122, order: 1, layout: COLUMN }),
    '#2': brick({ x: 16, y: 16, width: 168 }),
    '#3': brick({ x: 16, y: 46, width: 168 }),
    '#4': brick({ x: 16, y: 76, width: 168 }),
  };
}

// The fields a batch sets on a brick, merged in order
function after(changes: EditChange[], id: number | string): Partial<BrickFields> {
  return changes
    .filter((change) => change.op === 'update' && !('kind' in change) && change.id === id)
    .reduce<Partial<BrickFields>>(
      (fields, change) => ({ ...fields, ...(change as { fields: Partial<BrickFields> }).fields }),
      {},
    );
}

describe('Layouts.expand', () => {
  it('leaves a batch that touches no layout frame as it is', () => {
    const layouts = new Layouts();
    const changes: EditChange[] = [{ op: 'update', id: 9, fields: { x: 500 } }];
    const page = world({ '#9': brick({ x: 400 }) });

    expect(layouts.expand(changes, page)).toBe(changes);
  });

  it('places a brick created in a column at its reading order, the frame grown', () => {
    const layouts = new Layouts();
    const changes = layouts.expand(
      [{ op: 'create', ref: 'n', brick: brick({ x: 30, y: 50, width: 80 }) }],
      world(table()),
    );

    expect(after(changes, 'n')).toEqual({ x: 16, y: 76, width: 168 });
    expect(after(changes, 4)).toEqual({ y: 106 });
    expect(after(changes, 1)).toEqual({ height: 152 });
  });

  it('closes the gap of a row deleted, and is idempotent', () => {
    const layouts = new Layouts();
    const page = world(table());
    const once = layouts.expand([{ op: 'delete', id: 3 }], page);

    expect(after(once, 4)).toEqual({ y: 46 });
    expect(after(once, 1)).toEqual({ height: 92 });
    expect(layouts.expand(once, page)).toEqual(once);
  });

  it('moves a nested layout frame with its children when its parent lays it out', () => {
    const layouts = new Layouts();
    const page = table();
    // An inner column in place of the third row, with one child of its own
    delete page['#4'];
    page['#5'] = brick({
      shape: SHAPE_FRAME,
      x: 16,
      y: 76,
      width: 168,
      height: 62,
      order: 2,
      layout: COLUMN,
    });
    page['#6'] = brick({ x: 32, y: 92, width: 136 });
    page['#1'] = { ...brick(page['#1']), height: 154 };
    const changes = layouts.expand([{ op: 'delete', id: 2 }], world(page));

    expect(after(changes, 3)).toEqual({ y: 16 });
    expect(after(changes, 5)).toEqual({ y: 46 });
    expect(after(changes, 6)).toEqual({ y: 62 });
    expect(after(changes, 1)).toEqual({ height: 124 });
  });

  it('refuses a column grown past a brick’s longest side', () => {
    const layouts = new Layouts();
    const rows: EditChange[] = Array.from({ length: 70 }, (_, i) => ({
      op: 'create',
      ref: `r${String(i)}`,
      brick: brick({ x: 20, y: 20 + i }),
    }));

    expect(() => layouts.expand(rows, world(table()))).toThrow(LayoutOverflow);
  });
});

describe('Layouts while dragging', () => {
  it('floats the rows dragged, opens their slot under the pointer, and lands them there', () => {
    const layouts = new Layouts();
    const page = table();
    layouts.floating = { keys: new Set(['#2']), x: 100, y: 70 };
    const changes = layouts.expand(
      [{ op: 'update', id: 2, fields: { x: 60, y: 60 } }],
      world(page),
    );

    // The others close up; the slot opens after them, as the pointer is below their middles
    expect(after(changes, 3)).toEqual({ y: 16 });
    expect(after(changes, 4)).toEqual({ y: 46 });
    expect(after(changes, 2)).toEqual({ x: 60, y: 60 });
    expect(layouts.target).toMatchObject({ frame: '#1', slot: 2, box: { x: 16, y: 76 } });

    page['#2'] = { ...brick(page['#2']), x: 60, y: 60 };
    expect(layouts.land(world(page))).toEqual([{ op: 'update', id: 2, fields: { x: 16, y: 76 } }]);
    expect(layouts.floating).toBeUndefined();
  });

  it('opens no slot when the pointer is over no layout frame', () => {
    const layouts = new Layouts();
    layouts.floating = { keys: new Set(['#2']), x: 900, y: 900 };
    layouts.expand([{ op: 'update', id: 2, fields: { x: 880, y: 880 } }], world(table()));

    expect(layouts.target).toBeUndefined();
  });
});

describe('onFreeAxes', () => {
  it('turns a corner into the side a layout leaves free, and drops the side it does not', () => {
    const width = { x: true, y: false };
    const height = { x: false, y: true };

    expect(onFreeAxes('se', { x: true, y: true })).toBe('se');
    expect(onFreeAxes('se', width)).toBe('e');
    expect(onFreeAxes('nw', height)).toBe('n');
    expect(onFreeAxes('n', width)).toBeUndefined();
    expect(onFreeAxes('w', { x: false, y: false })).toBeUndefined();
  });
});
