// Every layout on the page (docs/specs/layouts-without-limits.md, step 4): a row that wraps keeps its
// children's order whatever changes around them (one made taller, the frame narrowed, the layout
// turned), a drag opens its slot in the line under the pointer; the inspector's edits say a setting
// once and size what goes with it (a frame that wraps keeps its length, a child that fills takes its
// frame's thickness), and its state reads them back.
import { SHAPE_FRAME, SIZING_FILL, SIZING_FIXED, SIZING_HUG } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  CHILDREN_START,
  DEFAULT_LAYOUT,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_NONE,
  LAYOUT_ROW,
  packLayout,
  sizesOf,
  storedSizes,
  unpackLayout,
} from '@applied/contracts/layout';
import {
  ALIGN_END,
  ALIGN_FILL,
  ALIGN_FRAME,
  JUSTIFY_BETWEEN,
  TRACK_HUG,
} from '@applied/contracts/layout-more';
import type { EditChange } from '../../src/board/board-editor.js';
import type { Picked } from '../../src/board/inspector-edits.js';
import { sizingEdits } from '../../src/board/inspector-edits.js';
import { childStateOf, inspectorStateOf } from '../../src/board/inspector-state.js';
import { childEdits, layoutEdits, OWN_SIDE } from '../../src/board/layout-edits.js';
import { Layouts, type LayoutParent } from '../../src/board/layouts.js';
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

// Gap 8, padding 16, the children at the start
const layoutOf = (mode: number): number =>
  packLayout({ ...DEFAULT_LAYOUT, mode, gap: 1, children: CHILDREN_START });

// A page whose batches are laid out and kept, as the editor does
class Page {
  readonly layouts = new Layouts();
  bricks: Record<string, BrickFields>;

  constructor(bricks: Record<string, BrickFields>) {
    this.bricks = inFrames(bricks);
  }

  apply(changes: EditChange[]): EditChange[] {
    const all = this.layouts.expand(changes, pageWorld(this.bricks));
    const next = { ...this.bricks };

    for (const change of all) {
      if ('kind' in change) {
        continue;
      }

      if (change.op === 'create') {
        next[change.ref] = change.brick;
      } else {
        const key = typeof change.id === 'number' ? `#${String(change.id)}` : change.id;
        const now = next[key];

        if (change.op === 'update' && now) {
          next[key] = { ...now, ...change.fields };
        }
      }
    }

    this.bricks = next;
    return all;
  }

  of(id: number | string): BrickFields {
    const fields = this.bricks[typeof id === 'number' ? `#${String(id)}` : id];

    if (!fields) {
      throw new Error(`no brick ${String(id)}`);
    }

    return fields;
  }

  pick(...ids: number[]): Picked[] {
    return ids.map((id) => ({ key: `#${String(id)}`, fields: this.of(id) }));
  }

  readonly parentOf = (key: string): LayoutParent | undefined =>
    this.layouts.parentOf(key, pageWorld(this.bricks));

  // The places of the children, "x,y"
  places(...ids: (number | string)[]): string[] {
    return ids.map((id) => `${String(this.of(id).x)},${String(this.of(id).y)}`);
  }
}

// A frame 320 wide that wraps, seven chips in it: three a line
function chips(): Page {
  const page = new Page({
    '#1': brick({ shape: SHAPE_FRAME, width: 320, height: 400, order: 1 }),
    ...Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        `#${String(i + 2)}`,
        brick({ x: 20 + i * 10, y: 20, width: 90, height: 28 }),
      ]),
    ),
  });
  page.apply([
    {
      op: 'update',
      id: 1,
      fields: {
        layout: layoutOf(LAYOUT_ROW),
        layoutMore: 'wrap:1',
        ...storedSizes({ width: SIZING_FIXED, height: SIZING_HUG }),
      },
    },
  ]);
  return page;
}

const IDS = [2, 3, 4, 5, 6, 7, 8];
const IN_LINES = ['16,16', '114,16', '212,16', '16,52', '114,52', '212,52', '16,88'];

describe('a row that wraps', () => {
  it('goes to the next line when it is full, the frame as tall as its lines', () => {
    const page = chips();
    expect(page.places(...IDS)).toEqual(IN_LINES);
    expect(page.of(1)).toMatchObject({ width: 320, height: 132 });
  });

  it('takes its lines back as it is made wider or narrower, in the same order', () => {
    const page = chips();

    for (let width = 320; width >= 130; width -= 10) {
      page.apply([{ op: 'update', id: 1, fields: { width } }]);
    }

    // One a line
    expect(page.places(...IDS)).toEqual(IDS.map((_, i) => `16,${String(16 + i * 36)}`));
    page.apply([{ op: 'update', id: 1, fields: { width: 320 } }]);
    expect(page.places(...IDS)).toEqual(IN_LINES);
  });

  it('keeps the order of one made taller than its line', () => {
    const page = chips();
    page.apply([{ op: 'update', id: 3, fields: { height: 80 } }]);

    expect(page.places(...IDS)).toEqual([
      '16,16',
      '114,16',
      '212,16',
      '16,104',
      '114,104',
      '212,104',
      '16,140',
    ]);
  });

  it('keeps the order when the layout is turned, unwrapped and wrapped again', () => {
    const page = chips();
    const edit = (property: 'layoutMode' | 'layoutWrap', value: number): void => {
      page.apply(layoutEdits(page.pick(1), property, value, page.parentOf));
    };
    edit('layoutWrap', 0);
    expect(page.places(...IDS)).toEqual(IDS.map((_, i) => `${String(16 + i * 98)},16`));
    edit('layoutMode', LAYOUT_COLUMN);
    expect(page.places(...IDS)).toEqual(IDS.map((_, i) => `16,${String(16 + i * 36)}`));
    edit('layoutMode', LAYOUT_ROW);
    // A row on one line is never shorter than its children: wrapped, it is
    edit('layoutWrap', 1);
    page.apply([{ op: 'update', id: 1, fields: { width: 320 } }]);
    expect(page.places(...IDS)).toEqual(IN_LINES);
  });

  it('reads one moved where it was put, and one added after the brick it is next to', () => {
    const page = chips();
    // The last, dropped between the first two
    page.apply([{ op: 'update', id: 8, fields: { x: 60, y: 18 } }]);
    expect(page.places(2, 8, 3, 4)).toEqual(['16,16', '114,16', '212,16', '16,52']);

    page.apply([
      {
        op: 'create',
        ref: 'n',
        brick: brick({ x: 114.5, y: 16, width: 90, height: 28, parent: 1 }),
      },
    ]);
    expect(page.places(2, 8, 'n', 3)).toEqual(['16,16', '114,16', '212,16', '16,52']);
  });

  it('opens a drag’s slot in the line under the pointer', () => {
    const page = chips();
    page.bricks['#9'] = brick({ x: 600, y: 0, width: 90, height: 28 });
    page.layouts.floating = { keys: new Set(['#9']), x: 120, y: 66 };
    page.apply([{ op: 'update', id: 9, fields: { x: 90, y: 52 } }]);

    expect(page.layouts.target).toMatchObject({ frame: '#1', slot: 4, box: { x: 114, y: 52 } });
    expect(page.places(2, 3, 4, 5, 6, 7)).toEqual([
      '16,16',
      '114,16',
      '212,16',
      '16,52',
      '212,52',
      '16,88',
    ]);
    page.apply(page.layouts.land(pageWorld(page.bricks)));
    expect(page.places(5, 9, 6)).toEqual(['16,52', '114,52', '212,52']);
  });
});

describe('the inspector’s edits', () => {
  // A row 400 wide holding two bricks, in a column 500 wide that stretches it
  const nested = (): Page =>
    new Page({
      '#1': brick({
        shape: SHAPE_FRAME,
        width: 500,
        height: 200,
        order: 1,
        layout: packLayout(DEFAULT_LAYOUT),
      }),
      '#2': brick({
        shape: SHAPE_FRAME,
        x: 16,
        y: 16,
        width: 240,
        height: 62,
        order: 2,
        layout: layoutOf(LAYOUT_ROW),
      }),
      '#3': brick({ x: 32, y: 32 }),
      '#4': brick({ x: 140, y: 32 }),
    });

  it('gives a frame that packs its children apart a length to do it in', () => {
    const page = nested();
    page.apply(layoutEdits(page.pick(2), 'layoutJustify', JUSTIFY_BETWEEN, page.parentOf));

    expect(page.of(2)).toMatchObject({ layoutMore: 'justify:3', width: 468 });
    expect(sizesOf(page.of(2).sizing, page.of(2).handSized)?.width).toBe(SIZING_FILL);
    expect(page.places(3, 4)).toEqual(['32,32', '368,32']);

    // Alone, the length it has
    page.apply(layoutEdits(page.pick(1), 'layoutJustify', JUSTIFY_BETWEEN, page.parentOf));
    expect(sizesOf(page.of(1).sizing, page.of(1).handSized)?.height).toBe(SIZING_FIXED);
    page.apply(layoutEdits(page.pick(1), 'layoutJustify', 0, page.parentOf));
    expect(page.of(1).layoutMore).toBe('');
  });

  it('sets a padding by side, and the four together again', () => {
    const page = nested();
    page.apply(layoutEdits(page.pick(2), 'layoutPadLeft', 700));
    expect(page.of(2).layoutMore).toBe('pad:16,16,16,700');
    expect(page.of(3).x).toBe(716);
    page.apply(layoutEdits(page.pick(2), 'layoutPadding', 300));
    expect(page.of(2).layoutMore).toBe('pad:300,300,300,300');
    page.apply(layoutEdits(page.pick(2), 'layoutPadding', 16));
    expect(page.of(2)).toMatchObject({ layout: layoutOf(LAYOUT_ROW), layoutMore: '' });
  });

  it('gives a grid up to 100 columns, each of its own width', () => {
    const page = nested();
    page.apply(layoutEdits(page.pick(2), 'layoutMode', LAYOUT_GRID, page.parentOf));
    page.apply(layoutEdits(page.pick(2), 'layoutColumns', 30));
    expect(page.of(2).layoutMore).toBe('cols:30');
    page.apply(layoutEdits(page.pick(2), 'layoutColumns', 3));
    page.apply(layoutEdits(page.pick(2), 'layoutTrack1', TRACK_HUG));
    page.apply(layoutEdits(page.pick(2), 'layoutTrack0', 90));
    expect(page.of(2).layoutMore).toBe('tracks:90,h');
    expect(layoutEdits(page.pick(2), 'layoutTrack3', 90)).toEqual([]);

    // The line gap follows the gap, until it is another
    page.apply(layoutEdits(page.pick(2), 'layoutLineGap', 40));
    expect(page.of(2).layoutMore).toBe('tracks:90,h lines:40');
    page.apply(layoutEdits(page.pick(2), 'layoutLineGap', 8));
    expect(page.of(2).layoutMore).toBe('tracks:90,h');

    page.apply(childEdits(page.pick(3), 'spanColumns', 2, page.parentOf));
    expect(page.of(3).layoutMore).toBe('spanc:2');
    expect(childStateOf(page.pick(3), page.parentOf)).toMatchObject({
      spanColumns: 2,
      spanRows: 1,
    });

    // No layout any more: its settings go
    page.apply(childEdits(page.pick(2), 'minWidth', 100, page.parentOf));
    page.apply(layoutEdits(page.pick(2), 'layoutMode', LAYOUT_NONE, page.parentOf));
    expect(page.of(2)).toMatchObject({ layout: 0, layoutMore: 'minw:100' });
  });

  it('aligns one child apart from the others, and back', () => {
    const page = nested();
    page.apply([{ op: 'update', id: 2, fields: { height: 122 } }]);
    const align = (value: number): void => {
      page.apply(childEdits(page.pick(4), 'alignSelf', value, page.parentOf));
    };
    const shown = (): unknown => childStateOf(page.pick(4), page.parentOf)?.align;

    align(ALIGN_END);
    expect(page.of(4)).toMatchObject({ y: 92, height: 30, layoutMore: 'align:3' });
    align(ALIGN_FILL);
    expect(page.of(4)).toMatchObject({ y: 32, height: 90 });
    expect(shown()).toBe(ALIGN_FILL);
    // Sized in H's menu, it fills no more
    page.apply(sizingEdits(page.pick(4), 'sizeHeight', SIZING_FIXED, page.parentOf));
    expect(shown()).toBe(ALIGN_FRAME);
    align(ALIGN_FILL);
    align(ALIGN_FRAME);
    expect(page.of(4).layoutMore).toBe('');
    expect(sizesOf(page.of(4).sizing, page.of(4).handSized)?.height).toBe(SIZING_FIXED);
    // A graph, or no frame at all, aligns nothing
    expect(childEdits(page.pick(1), 'alignSelf', ALIGN_END, page.parentOf)).toEqual([]);
  });

  it('holds a side within its bounds, the one it has at first', () => {
    const page = nested();
    page.apply(childEdits(page.pick(3), 'maxWidth', OWN_SIDE, page.parentOf));
    expect(page.of(3).layoutMore).toBe('maxw:100');
    page.apply([{ op: 'update', id: 3, fields: { width: 180 } }]);
    expect(page.of(3).width).toBe(100);
    page.apply(childEdits(page.pick(3), 'maxWidth', 0, page.parentOf));
    expect(page.of(3).layoutMore).toBe('');
  });

  it('reads the frames’ own settings, not what they ask of theirs', () => {
    const page = nested();
    page.apply(childEdits(page.pick(2), 'minWidth', 100, page.parentOf));
    page.apply(layoutEdits(page.pick(2), 'layoutLineGap', 40));

    expect(inspectorStateOf([page.of(2)])?.layoutMore).toBe('lines:40');
    expect(childStateOf(page.pick(2), page.parentOf)).toMatchObject({ minWidth: 100, maxWidth: 0 });
    expect(unpackLayout(page.of(2).layout ?? 0).mode).toBe(LAYOUT_ROW);
  });
});
