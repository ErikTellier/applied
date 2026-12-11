// A frame's layout (docs/specs/container-layout.md): packed in one number and back, its ranges
// checked, and its children placed in a column, a row or a grid as the spec's items 1, 3 and 4 say:
// one after another from the inside's corner, at gap 0 sharing their border, filling across or
// aligned, the frame fitted along and kept across.
import {
  CHILDREN_END,
  CHILDREN_FILL,
  CHILDREN_MIDDLE,
  CHILDREN_START,
  DEFAULT_LAYOUT,
  isLayout,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_LAYERS,
  LAYOUT_NONE,
  LAYOUT_RADIAL,
  LAYOUT_ROW,
  LAYOUT_TREE,
  type Layout,
  type LayoutChild,
  MAX_LAYOUT_VALUE,
  NO_LAYOUT,
  packLayout,
  placeChildren,
  readingOrder,
  slotAt,
  unpackLayout,
} from '../src/board.layout.js';

const box = (x: number, y: number, width: number, height: number, border = 1.5): LayoutChild => ({
  x,
  y,
  width,
  height,
  border,
});
const layout = (fields: Partial<Layout>): Layout => ({ ...DEFAULT_LAYOUT, ...fields });
const frame = { x: 100, y: 200, width: 300, height: 50 };

describe('packing', () => {
  it('packs every layout in 15 bits and back, the graph modes and their direction too', () => {
    for (const mode of [
      LAYOUT_COLUMN,
      LAYOUT_ROW,
      LAYOUT_GRID,
      LAYOUT_TREE,
      LAYOUT_LAYERS,
      LAYOUT_RADIAL,
    ]) {
      for (let gap = 0; gap < 5; gap++) {
        for (let padding = 0; padding < 4; padding++) {
          for (const columns of [2, 7, 12]) {
            for (let children = 0; children < 4; children++) {
              const fields = { mode, gap, padding, columns, children, direction: children % 2 };
              const packed = packLayout(fields);

              expect(packed).toBeGreaterThan(0);
              expect(packed).toBeLessThanOrEqual(MAX_LAYOUT_VALUE);
              expect(isLayout(packed)).toBe(true);
              expect(unpackLayout(packed)).toEqual(fields);
            }
          }
        }
      }
    }
  });

  it('packs no layout as 0, whatever its other fields, and unpacks 0 to the defaults', () => {
    expect(packLayout(layout({ mode: LAYOUT_NONE, gap: 3 }))).toBe(NO_LAYOUT);
    expect(unpackLayout(NO_LAYOUT)).toEqual({ ...DEFAULT_LAYOUT, mode: LAYOUT_NONE });
    expect(isLayout(NO_LAYOUT)).toBe(true);
  });

  it('refuses what is not a layout', () => {
    for (const value of [
      -1,
      1.5,
      '1',
      null,
      MAX_LAYOUT_VALUE + 1,
      // A mode of none with other fields, a gap of index 5, 13 columns
      1 << 2,
      LAYOUT_COLUMN | (5 << 2),
      LAYOUT_GRID | (11 << 7),
      // A seventh mode, a sixteenth bit
      LAYOUT_GRID | (1 << 13),
      1 << 15,
    ]) {
      expect(isLayout(value), String(value)).toBe(false);
    }
  });
});

describe('placeChildren', () => {
  it('stacks a table: a column at gap 0, its rows filling and sharing their borders', () => {
    const rows = [box(0, 0, 50, 34), box(9, 9, 80, 34), box(5, 5, 60, 34)];
    const placed = placeChildren(frame, layout({ gap: 0, padding: 2 }), rows);

    expect(placed.children).toEqual([
      { x: 116, y: 216, width: 268, height: 34 },
      { x: 116, y: 248.5, width: 268, height: 34 },
      { x: 116, y: 281, width: 268, height: 34 },
    ]);
    // Fitted along: 3 rows less two shared borders, and the padding twice; kept across
    expect(placed.frame).toEqual({ x: 100, y: 200, width: 300, height: 34 * 3 - 3 + 32 });
  });

  it('shares only the thinner border, and none with a brick that has none', () => {
    const placed = placeChildren(frame, layout({ gap: 0, padding: 0 }), [
      box(0, 0, 50, 40, 3),
      box(0, 0, 50, 40, 1.5),
      box(0, 0, 50, 40, 0),
    ]);

    expect(placed.children.map((child) => child.y)).toEqual([200, 238.5, 278.5]);
  });

  it('aligns children of their own width at the start, the middle or the end', () => {
    const child = [box(0, 0, 100, 40)];
    const x = (children: number): number =>
      placeChildren(frame, layout({ gap: 1, padding: 1, children }), child).children[0]?.x ?? 0;

    expect([CHILDREN_START, CHILDREN_MIDDLE, CHILDREN_END].map(x)).toEqual([108, 200, 292]);
    expect(placeChildren(frame, layout({ children: CHILDREN_FILL }), child).children[0]).toEqual({
      x: 116,
      y: 216,
      width: 268,
      height: 40,
    });
  });

  it('lays a row left to right, fitted in width, its children as tall as its inside', () => {
    const placed = placeChildren(
      { x: 0, y: 0, width: 10, height: 100 },
      layout({ mode: LAYOUT_ROW, gap: 2, padding: 1 }),
      [box(0, 0, 60, 20), box(0, 0, 90, 20)],
    );

    expect(placed.children).toEqual([
      { x: 8, y: 8, width: 60, height: 84 },
      { x: 84, y: 8, width: 90, height: 84 },
    ]);
    expect(placed.frame).toEqual({ x: 0, y: 0, width: 182, height: 100 });
  });

  it('cuts a grid in equal cells, each row as tall as its tallest child', () => {
    const placed = placeChildren(
      { x: 0, y: 0, width: 216, height: 10 },
      layout({ mode: LAYOUT_GRID, columns: 2, gap: 2, padding: 1 }),
      [box(0, 0, 10, 40), box(0, 0, 10, 70), box(0, 0, 10, 40)],
    );

    expect(placed.children).toEqual([
      { x: 8, y: 8, width: 92, height: 40 },
      { x: 116, y: 8, width: 92, height: 70 },
      { x: 8, y: 94, width: 92, height: 40 },
    ]);
    expect(placed.frame).toEqual({ x: 0, y: 0, width: 216, height: 142 });
  });

  it('overlaps a grid at gap 0 by the first child border, and aligns within its cells', () => {
    const placed = placeChildren(
      { x: 0, y: 0, width: 201.5, height: 10 },
      layout({ mode: LAYOUT_GRID, columns: 2, gap: 0, padding: 0, children: CHILDREN_END }),
      [box(0, 0, 50, 40), box(0, 0, 50, 40), box(0, 0, 50, 40)],
    );

    expect(placed.children.map(({ x, y }) => [x, y])).toEqual([
      [51.5, 0],
      [151.5, 0],
      [51.5, 38.5],
    ]);
  });

  it('keeps an empty frame, never fits one under a brick side, and rounds to 1/32', () => {
    expect(placeChildren(frame, DEFAULT_LAYOUT, []).frame).toEqual(frame);
    expect(
      placeChildren(frame, layout({ padding: 0, children: CHILDREN_START }), [box(0, 0, 16, 16)])
        .frame.height,
    ).toBe(40);
    expect(
      placeChildren({ x: -0.01, y: 0.3, width: 99.99, height: 40 }, DEFAULT_LAYOUT, [
        box(0, 0, 10, 40),
      ]).children[0],
    ).toEqual({ x: 16, y: 16.3125, width: 68, height: 40 });
  });

  it('leaves the children where they are without a layout', () => {
    const children = [box(1, 2, 50, 40)];
    expect(placeChildren(frame, layout({ mode: LAYOUT_NONE }), children).children).toEqual([
      { x: 1, y: 2, width: 50, height: 40 },
    ]);
  });
});

describe('the order and the slots', () => {
  const boxes = [
    { id: 4, x: 200, y: 10, width: 80, height: 40 },
    { id: 2, x: 10, y: 12, width: 80, height: 40 },
    { id: 9, x: 100, y: 80, width: 80, height: 40 },
    { id: 1, x: 10, y: 80, width: 80, height: 40 },
    { id: 3, x: 10, y: 80, width: 80, height: 40 },
  ];

  it('reads a column top to bottom, a row left to right, a grid row by row, ties by id', () => {
    expect(readingOrder(LAYOUT_COLUMN, boxes)).toEqual([0, 1, 3, 4, 2]);
    expect(readingOrder(LAYOUT_ROW, boxes)).toEqual([1, 3, 4, 2, 0]);
    expect(readingOrder(LAYOUT_GRID, boxes)).toEqual([1, 0, 3, 4, 2]);
  });

  it('finds the slot a child dropped at a point takes', () => {
    const column = [boxes[1], boxes[3]].map((b) => b ?? boxes[0]) as typeof boxes;

    expect(slotAt(LAYOUT_COLUMN, column, 0, 0)).toBe(0);
    expect(slotAt(LAYOUT_COLUMN, column, 0, 60)).toBe(1);
    expect(slotAt(LAYOUT_COLUMN, column, 0, 500)).toBe(2);
    expect(slotAt(LAYOUT_ROW, boxes, 95, 0)).toBe(3);
    expect(slotAt(LAYOUT_GRID, boxes, 95, 100)).toBe(4);
    expect(slotAt(LAYOUT_GRID, boxes, 0, 30)).toBe(0);
  });
});
