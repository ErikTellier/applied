// The frames' layouts on the page (docs/specs/container-layout.md, Front): a batch that touches a
// layout frame gains its children's moves and the frame's new size, nested frames innermost
// first; a drag floats its bricks out and opens a slot under the pointer; a layout leaves a brick's
// handles on the axes it does not set. The sides sized Fixed, Hug or Fill (docs/specs/
// frame-sizing.md): the spec's use cases built by the inspector's edits, one batch each.
import {
  MAX_BRICK_SIDE,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_TEXT,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  DEFAULT_LAYOUT,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_ROW,
  LAYOUT_TREE,
  packLayout,
  type Sizes,
  storedSizes,
  unpackLayout,
} from '@applied/contracts/layout';
import type { EditChange } from '../../src/board/board-editor.js';
import { layoutBoxEdits, type Picked, sizingEdits } from '../../src/board/inspector-edits.js';
import { sizingStateOf } from '../../src/board/inspector-state.js';
import { layoutEdits } from '../../src/board/layout-edits.js';
import {
  type LayoutParent,
  Layouts,
  type LayoutWorld,
  shownSizes,
} from '../../src/board/layouts.js';
import { onFreeAxes } from '../../src/board/selection.js';
import { inFrames, pageWorld } from './frames-page.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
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

// A monospaced font: every character half the font size wide, 7 units at 14
const measure = (text: string): number => Array.from(text).length * 0.5;

// A column, padding 16, gap 0, its children filling its width
const COLUMN = packLayout(DEFAULT_LAYOUT);

// A page of bricks by key, each in the frame it lies in
function world(bricks: Record<string, BrickFields>): LayoutWorld {
  return { ...pageWorld(inFrames(bricks)), measure: () => measure };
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
      [{ op: 'create', ref: 'n', brick: brick({ x: 30, y: 50, width: 80, parent: 1 }) }],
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

  it('stops a frame at a brick’s longest side, its children going on past its edge', () => {
    const layouts = new Layouts();
    const rows: EditChange[] = Array.from({ length: 1_200 }, (_, i) => ({
      op: 'create',
      ref: `r${String(i)}`,
      brick: brick({ x: 20, y: 120 + i, parent: 1 }),
    }));
    const changes = layouts.expand(rows, world(table()));

    expect(after(changes, 1)).toEqual({ height: MAX_BRICK_SIDE });
    expect(after(changes, 'r1199').y).toBe(16 + 30 * 1_202);
  });

  it('leaves an absolute child where it is, takes no slot for it, and does not grow', () => {
    const layouts = new Layouts();
    const page = table();
    page['#5'] = brick({ x: 120, y: 60, height: 200, parent: 1, absolute: true });
    const changes = layouts.expand([{ op: 'delete', id: 3 }], world(page));

    expect(after(changes, 5)).toEqual({});
    expect(after(changes, 4)).toEqual({ y: 46 });
    expect(after(changes, 1)).toEqual({ height: 92 });
  });

  it('keeps an absolute child’s place from its frame’s corner, the frame moved or resized', () => {
    const layouts = new Layouts();
    const page = table();
    page['#5'] = brick({ x: 120, y: 60, parent: 1, absolute: true });

    const changes = layouts.expand(
      [{ op: 'update', id: 1, fields: { x: -50, width: 250 } }],
      world(page),
    );
    expect(after(changes, 5)).toEqual({ x: 70 });
  });

  it('lays a brick out again once it is absolute no more, and the others around it', () => {
    const layouts = new Layouts();
    const page = table();
    page['#5'] = brick({ x: 120, y: 60, parent: 1, absolute: true });
    const changes = layouts.expand(
      [{ op: 'update', id: 5, fields: { absolute: false } }],
      world(page),
    );

    expect(after(changes, 5)).toMatchObject({ x: 16 });
    expect(after(changes, 1)).toEqual({ height: 152 });
  });

  it('places a child that lies outside its frame, and not a brick over it that is not its own', () => {
    const layouts = new Layouts();
    const page = table();
    page['#4'] = brick({ x: 900, y: 900, parent: 1 });
    page['#5'] = brick({ x: 20, y: 80, parent: null });
    const changes = layouts.expand([{ op: 'update', id: 3, fields: { height: 40 } }], world(page));

    expect(after(changes, 4)).toEqual({ x: 16, y: 86, width: 168 });
    expect(after(changes, 5)).toEqual({});
  });
});

// Hidden (docs/specs/layers-and-modes.md, item 27)
describe('a hidden child', () => {
  // The page after a batch, its changes merged
  const applied = (
    page: Record<string, BrickFields>,
    changes: EditChange[],
  ): Record<string, BrickFields> =>
    Object.fromEntries(
      Object.entries(page).map(([key, fields]) => [
        key,
        { ...fields, ...after(changes, Number(key.slice(1))) },
      ]),
    );

  it('leaves its slot, and takes it back when it is shown, wherever the others went', () => {
    const layouts = new Layouts();
    const hide = layouts.expand(
      [{ op: 'update', id: 3, fields: { hidden: true } }],
      world(table()),
    );
    expect(after(hide, 4)).toMatchObject({ y: 46 });
    expect(after(hide, 1)).toMatchObject({ height: 92 });

    const hidden = applied(table(), hide);
    // Just before the row that follows it
    expect(hidden['#3']?.y).toBeCloseTo(46 - 1 / 32);

    // The first row taller meanwhile
    const taller = applied(
      hidden,
      layouts.expand([{ op: 'update', id: 2, fields: { height: 60 } }], world(hidden)),
    );
    expect(taller['#4']?.y).toBe(76);

    const shown = applied(
      taller,
      layouts.expand([{ op: 'update', id: 3, fields: { hidden: false } }], world(taller)),
    );
    expect([shown['#2']?.y, shown['#3']?.y, shown['#4']?.y]).toEqual([16, 76, 106]);
    expect(shown['#1']?.height).toBe(152);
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

    page['#2'] = { ...brick(page['#2']), x: 60, y: 60, parent: 1 };
    expect(layouts.land(world(page))).toEqual([{ op: 'update', id: 2, fields: { x: 16, y: 76 } }]);
    expect(layouts.floating).toBeUndefined();
  });

  it('opens no slot when the pointer is over no layout frame', () => {
    const layouts = new Layouts();
    layouts.floating = { keys: new Set(['#2']), x: 900, y: 900 };
    layouts.expand([{ op: 'update', id: 2, fields: { x: 880, y: 880 } }], world(table()));

    expect(layouts.target).toBeUndefined();
    // Dropped there, it is in the layout no more
    layouts.land(world(table()));
    expect([...layouts.released]).toEqual(['#2']);
  });

  it('lets a brick dragged in a frame without a layout stay in it', () => {
    const layouts = new Layouts();
    const page = table();
    page['#1'] = { ...brick(page['#1']), layout: 0 };
    layouts.floating = { keys: new Set(['#2']), x: 900, y: 900 };
    layouts.land(world(page));
    expect([...layouts.released]).toEqual([]);
  });

  it('puts a brick dropped on a slot in that frame, and opens none for its own absolute child', () => {
    const layouts = new Layouts();
    const page: Record<string, BrickFields> = {
      ...table(),
      '#5': brick({ x: 60, y: 60, parent: null }),
    };
    layouts.floating = { keys: new Set(['#5']), x: 100, y: 70 };
    layouts.expand([{ op: 'update', id: 5, fields: { x: 61 } }], world(page));
    expect(layouts.land(world(page))).toMatchObject([{ id: 5, fields: { parent: 1 } }]);

    page['#5'] = brick({ x: 60, y: 60, parent: 1, absolute: true });
    layouts.floating = { keys: new Set(['#5']), x: 100, y: 70 };
    layouts.expand([{ op: 'update', id: 5, fields: { x: 61 } }], world(page));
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

// A board edited as the engine does: each batch expanded, then its changes kept
class Page {
  readonly layouts = new Layouts();
  readonly bricks: Record<string, BrickFields>;

  constructor(bricks: Record<string, BrickFields>) {
    this.bricks = inFrames(bricks);
  }

  get parentOf(): (key: string) => LayoutParent | undefined {
    return (key) => this.layouts.parentOf(key, world(this.bricks));
  }

  pick(...ids: number[]): Picked[] {
    return ids.map((id) => ({ key: `#${String(id)}`, fields: this.of(id) }));
  }

  of(id: number): BrickFields {
    return brick(this.bricks[`#${String(id)}`]);
  }

  box(id: number): number[] {
    const { x, y, width, height } = this.of(id);
    return [x, y, width, height];
  }

  apply(changes: EditChange[]): void {
    for (const change of this.layouts.expand(changes, world({ ...this.bricks }))) {
      if (change.op === 'update' && !('kind' in change)) {
        this.bricks[`#${String(change.id)}`] = {
          ...this.of(Number(change.id)),
          ...change.fields,
        };
      }
    }
  }

  size(id: number, side: 'sizeWidth' | 'sizeHeight', sizing: number): void {
    this.apply(sizingEdits(this.pick(id), side, sizing, this.parentOf));
  }

  type(id: number, side: 'width' | 'height', value: number): void {
    this.apply(layoutBoxEdits(this.pick(id), side, value, measure, this.parentOf));
  }

  shown(id: number): Sizes {
    return shownSizes(this.of(id), this.parentOf(`#${String(id)}`));
  }
}

const row = (changes = {}): number =>
  packLayout({
    ...DEFAULT_LAYOUT,
    mode: LAYOUT_ROW,
    free: true,
    gap: 8,
    padding: 10,
    children: 2,
    ...changes,
  });

// "Cancel" and "Pay" in a row, as the Row's first layout leaves them
function buttons(): Page {
  return new Page({
    '#1': brick({ shape: SHAPE_FRAME, width: 188, height: 60, order: 1, layout: row() }),
    '#2': brick({ x: 10, y: 10, width: 80, height: 40, text: 'Cancel', textSize: 1 }),
    '#3': brick({ x: 98, y: 10, width: 80, height: 40, text: 'Pay', textSize: 1 }),
  });
}

describe('Frames and children sized per axis (docs/specs/frame-sizing.md)', () => {
  it('builds a button row: Cancel hugs, Pay fills what is left (use case 2)', () => {
    const page = buttons();
    page.type(1, 'width', 320);
    expect(page.shown(1)).toEqual({ width: SIZING_FIXED, height: SIZING_FIXED });
    expect(page.box(1)).toEqual([0, 0, 320, 60]);

    page.size(2, 'sizeWidth', SIZING_HUG);
    const hugged = page.of(2).width;
    expect(hugged).toBeGreaterThan(42);
    expect(hugged).toBeLessThan(80);
    expect(page.of(3).x).toBe(10 + hugged + 8);

    page.size(3, 'sizeWidth', SIZING_FILL);
    expect(page.box(3)).toEqual([18 + hugged, 10, 320 - 28 - hugged, 40]);

    // The row made narrower: Pay stays in it, and takes less
    page.type(1, 'width', 200);
    expect(page.box(1)).toEqual([0, 0, 200, 60]);
    expect(page.box(3)).toEqual([18 + hugged, 10, 200 - 28 - hugged, 40]);

    // Typing Pay's width sets it to Fixed
    page.type(3, 'width', 64);
    expect(page.shown(3).width).toBe(SIZING_FIXED);
    expect(page.of(3).width).toBe(64);
  });

  it('hugs a text in its own line height (docs/specs/typography.md)', () => {
    const hugged = (lineHeight: number): number => {
      const page = new Page({
        '#1': brick({ shape: SHAPE_FRAME, width: 120, height: 400, order: 1, layout: row() }),
        '#2': brick({
          x: 10,
          y: 10,
          width: 80,
          height: 40,
          text: 'one two three four five six seven eight nine ten',
          textSize: 1,
          lineHeight,
        }),
      });
      page.size(2, 'sizeHeight', SIZING_HUG);
      return page.of(2).height;
    };

    expect(hugged(200)).toBeGreaterThan(hugged(0));
    expect(hugged(100)).toBeLessThan(hugged(0));
  });

  it('sets a hugging frame Fixed when a child is set to fill along it', () => {
    const page = buttons();
    page.size(3, 'sizeWidth', SIZING_FILL);

    expect(page.shown(1)).toEqual({ width: SIZING_FIXED, height: SIZING_FIXED });
    expect(page.box(1)).toEqual([0, 0, 188, 60]);
    page.type(1, 'width', 300);
    expect(page.of(3).width).toBe(192);
  });

  it('grows a card with its text, its width Fixed (use case 1)', () => {
    const page = new Page({
      '#1': brick({
        shape: SHAPE_FRAME,
        width: 320,
        height: 132,
        order: 1,
        layout: packLayout({ ...DEFAULT_LAYOUT, free: true, gap: 12, padding: 20 }),
      }),
      '#2': brick({ x: 20, y: 20, width: 280, height: 40, text: 'Title', textSize: 1 }),
      '#3': brick({ x: 20, y: 72, width: 280, height: 40, text: 'Text', textSize: 1 }),
    });
    page.size(3, 'sizeHeight', SIZING_HUG);
    expect(page.shown(3)).toEqual({ width: SIZING_FILL, height: SIZING_HUG });

    page.apply([{ op: 'update', id: 3, fields: { text: 'lorem ipsum '.repeat(20) } }]);
    const [, , width = 0, height = 0] = page.box(3);
    expect(width).toBe(280);
    expect(height).toBeGreaterThan(100);
    expect(page.box(1)).toEqual([0, 0, 320, 20 + 40 + 12 + height + 20]);

    // Shorter again, the frame follows
    page.apply([{ op: 'update', id: 3, fields: { text: 'Text' } }]);
    expect(page.of(1).height).toBe(136);
  });

  it('keeps a child made wider than its frame by its text, its lines wrapped', () => {
    const page = new Page(table());
    page.apply([
      { op: 'update', id: 3, fields: { text: 'x '.repeat(60), width: 360, height: 60 } },
    ]);

    expect(page.of(3).width).toBe(168);
    expect(page.of(3).height).toBeGreaterThan(60);
    expect(page.of(4).y).toBe(46 + page.of(3).height);
  });

  it('hugs across: as wide as the widest child, its padding added', () => {
    const page = new Page(table());
    page.size(1, 'sizeWidth', SIZING_HUG);
    expect(page.of(1).width).toBe(200);
    page.type(3, 'width', 90);
    page.type(2, 'width', 120);
    page.type(4, 'width', 70);
    expect(page.of(1).width).toBe(152);
    expect(page.of(1).handSized).toBe(false);
  });

  it('keeps a frame of a fixed height, but never shorter than its children', () => {
    const page = new Page(table());
    page.type(1, 'height', 300);
    expect(page.box(1)).toEqual([0, 0, 200, 300]);
    page.apply([{ op: 'delete', id: 4 }]);
    expect(page.of(1).height).toBe(300);
    page.type(1, 'height', 50);
    expect(page.of(1).height).toBe(122);
    page.size(1, 'sizeHeight', SIZING_HUG);
    expect(page.of(1).height).toBe(122);
  });

  it('settles a nested frame that fills, its own children filling it', () => {
    const inner = storedSizes({ width: SIZING_FILL, height: SIZING_FIXED });
    const outer = storedSizes({ width: SIZING_FIXED, height: SIZING_FIXED });
    const page = new Page({
      '#1': brick({
        shape: SHAPE_FRAME,
        width: 500,
        height: 120,
        order: 1,
        layout: row(),
        ...outer,
      }),
      '#2': brick({ x: 10, y: 10, width: 100, height: 40 }),
      '#3': brick({
        shape: SHAPE_FRAME,
        x: 118,
        y: 10,
        width: 372,
        height: 60,
        order: 2,
        layout: row(),
        ...inner,
      }),
      '#4': brick({ x: 128, y: 20, width: 172, height: 40, ...inner }),
      '#5': brick({ x: 308, y: 20, width: 172, height: 40, ...inner }),
    });
    page.type(1, 'width', 300);
    expect(page.of(3).width).toBe(172);
    expect([page.of(4).width, page.of(5).width]).toEqual([72, 72]);
    // Laid out again, nothing moves
    const before = structuredClone(page.bricks);
    page.apply([{ op: 'update', id: 2, fields: { color: 1 } }]);
    expect({ ...page.bricks, '#2': before['#2'] }).toEqual(before);
  });

  it('never stretches an icon, which is square', () => {
    const page = new Page(table());
    page.bricks['#3'] = brick({ shape: SHAPE_ICON, x: 16, y: 46, width: 30, height: 30 });
    page.apply([{ op: 'update', id: 2, fields: { height: 40 } }]);
    expect(page.box(3)).toEqual([16, 56, 30, 30]);
  });
});

describe('The sizing the inspector shows and the gap it sets', () => {
  it('shows what was never set from the layouts’ defaults', () => {
    const page = new Page(table());
    expect(page.shown(1)).toEqual({ width: SIZING_FIXED, height: SIZING_HUG });
    expect(page.shown(2)).toEqual({ width: SIZING_FILL, height: SIZING_FIXED });
    expect(sizingStateOf(page.pick(2, 3), page.parentOf)).toEqual({
      width: SIZING_FILL,
      height: SIZING_FIXED,
      widthOffers: 7,
      heightOffers: 7,
    });
    // A picture has nothing to hug, a free text's height is its lines'
    page.bricks['#3'] = brick({ ...page.of(3), shape: SHAPE_IMAGE });
    page.bricks['#4'] = brick({ ...page.of(4), shape: SHAPE_TEXT });
    expect(sizingStateOf(page.pick(3), page.parentOf)).toMatchObject({ widthOffers: 5 });
    expect(sizingStateOf(page.pick(4), page.parentOf)).toMatchObject({ heightOffers: 2 });
    // Out of any layout: no menu
    page.bricks['#9'] = brick({ x: 900 });
    expect(sizingStateOf(page.pick(9), page.parentOf)).toBeUndefined();
    expect(sizingStateOf(page.pick(2, 9), page.parentOf)).toBeUndefined();
  });

  it('offers a grid its height alone, a graph nothing but hugging', () => {
    const page = new Page(table());
    const set = (mode: number): void => {
      page.bricks['#1'] = { ...page.of(1), layout: packLayout({ ...DEFAULT_LAYOUT, mode }) };
    };
    set(LAYOUT_GRID);
    expect(sizingStateOf(page.pick(1), page.parentOf)).toMatchObject({
      widthOffers: 1,
      heightOffers: 3,
    });
    set(LAYOUT_TREE);
    expect(sizingStateOf(page.pick(1), page.parentOf)).toMatchObject({
      width: SIZING_HUG,
      widthOffers: 2,
      heightOffers: 2,
    });
    expect(sizingEdits(page.pick(2), 'sizeWidth', SIZING_FILL, page.parentOf)).toEqual([]);
  });

  it('keeps a frame of preset sizes in its old bits, any other in free units', () => {
    const frame = (layout: number): Picked[] => [
      { key: '#1', fields: brick({ shape: SHAPE_FRAME, layout }) },
    ];
    const layoutOf = (changes: EditChange[]): number => after(changes, 1).layout ?? -1;

    expect(layoutOf(layoutEdits(frame(COLUMN), 'layoutGap', 24))).toBe(
      packLayout({ ...DEFAULT_LAYOUT, gap: 3 }),
    );
    const free = layoutOf(layoutEdits(frame(COLUMN), 'layoutGap', 12));
    expect(unpackLayout(free)).toMatchObject({
      mode: LAYOUT_COLUMN,
      free: true,
      gap: 12,
      padding: 16,
    });
    expect(layoutOf(layoutEdits(frame(free), 'layoutGap', 0))).toBe(COLUMN);
    expect(unpackLayout(layoutOf(layoutEdits(frame(COLUMN), 'layoutPadding', 999)))).toMatchObject({
      gap: 0,
      padding: 255,
    });
    // A graph's own presets
    const tree = packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_TREE });
    expect(unpackLayout(layoutOf(layoutEdits(frame(tree), 'layoutGap', 64)))).toMatchObject({
      gap: 4,
    });
  });
});
