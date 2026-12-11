// A frame's layout (docs/specs/container-layout.md): the frame places what it holds in a column, a
// row or a grid, with a gap and a padding, and fits itself around them along that direction. The
// layout is a small number on the frame; placing its children is a pure function of the frame's box,
// that number and the children's boxes, written once here and once in Rust
// (crates/applied-contracts/src/layout.rs), so the page that edits a board and the server that
// seeds one place a table the same way. The shared fixtures (fixtures/layouts.json) hold the cases
// both test suites check.
//
// The graph modes (docs/specs/auto-layout.md): Tree, Layers and Radial place the children from the
// arrows between them (board.graph.ts). They take the mode's high bit (13) and a direction (14).

/** The layouts a frame may have: none (as every frame before), a column, a row or a grid. */
export const LAYOUT_NONE = 0;
export const LAYOUT_COLUMN = 1;
export const LAYOUT_ROW = 2;
export const LAYOUT_GRID = 3;

/** The graph modes (docs/specs/auto-layout.md): a tree, layers, rings around a centre. */
export const LAYOUT_TREE = 4;
export const LAYOUT_LAYERS = 5;
export const LAYOUT_RADIAL = 6;

/** The directions a Tree and Layers grow in: down, or right. */
export const DIRECTION_DOWN = 0;
export const DIRECTION_RIGHT = 1;

/** The gaps of the graph modes, in board units, by the same index as LAYOUT_GAPS. */
export const GRAPH_GAPS = [16, 24, 32, 48, 64] as const;

/**
 * isGraphMode
 *
 * Args:    mode: a layout's mode
 * Returns: whether it places the children from their links: Tree, Layers or Radial
 */
export function isGraphMode(mode: number): boolean {
  return mode >= LAYOUT_TREE && mode <= LAYOUT_RADIAL;
}

/** The gaps between children, in board units, by index. */
export const LAYOUT_GAPS = [0, 8, 16, 24, 32] as const;

/** The paddings between the frame's border and its children, in board units, by index. */
export const LAYOUT_PADDINGS = [0, 8, 16, 24] as const;

/** The fewest and the most columns a grid may have. */
export const MIN_LAYOUT_COLUMNS = 2;
export const MAX_LAYOUT_COLUMNS = 12;

/**
 * How the children are sized across the layout: as wide as the frame's inside (a Column), as tall
 * (a Row) or as wide as their cell (a Grid); or their own size, at the start, the middle or the end.
 */
export const CHILDREN_FILL = 0;
export const CHILDREN_START = 1;
export const CHILDREN_MIDDLE = 2;
export const CHILDREN_END = 3;

/** A frame with no layout: the value of every brick before layouts. */
export const NO_LAYOUT = 0;

/**
 * Layout
 *
 * Usage:  a frame's layout, unpacked.
 * Fields:
 *   - mode:     LAYOUT_NONE, LAYOUT_COLUMN, LAYOUT_ROW or LAYOUT_GRID
 *   - gap:      the index of the gap in LAYOUT_GAPS
 *   - padding:  the index of the padding in LAYOUT_PADDINGS
 *   - columns:  a grid's columns, MIN_LAYOUT_COLUMNS to MAX_LAYOUT_COLUMNS (kept for the others)
 *   - children: CHILDREN_FILL, CHILDREN_START, CHILDREN_MIDDLE or CHILDREN_END
 *   - direction: DIRECTION_DOWN or DIRECTION_RIGHT, for Tree and Layers (kept for the others)
 */
export interface Layout {
  readonly mode: number;
  readonly gap: number;
  readonly padding: number;
  readonly columns: number;
  readonly children: number;
  readonly direction: number;
}

/** The layout a frame gets when one is set with nothing else said: a column, gap 0, padding 16. */
export const DEFAULT_LAYOUT: Layout = {
  mode: LAYOUT_COLUMN,
  gap: 0,
  padding: 2,
  columns: MIN_LAYOUT_COLUMNS,
  children: CHILDREN_FILL,
  direction: DIRECTION_DOWN,
};

// The bits of a packed layout: the mode's low bits (0–1), the gap (2–4), the padding (5–6), the
// columns less MIN_LAYOUT_COLUMNS (7–10), the children (11–12), the mode's high bit (13) and the
// direction (14)
const GAP_SHIFT = 2;
const PADDING_SHIFT = 5;
const COLUMNS_SHIFT = 7;
const CHILDREN_SHIFT = 11;
const MODE_HIGH_SHIFT = 13;
const DIRECTION_SHIFT = 14;

/** The largest value a packed layout may have. */
export const MAX_LAYOUT_VALUE = (1 << 15) - 1;

/**
 * packLayout
 *
 * Args:    layout: a frame's layout, every field in its range
 * Returns: the number stored on the frame; NO_LAYOUT for a mode of LAYOUT_NONE, whatever its other
 *          fields say
 */
export function packLayout(layout: Layout): number {
  if (layout.mode === LAYOUT_NONE) {
    return NO_LAYOUT;
  }

  return (
    (layout.mode & 3) |
    ((layout.mode >>> 2) << MODE_HIGH_SHIFT) |
    (layout.direction << DIRECTION_SHIFT) |
    (layout.gap << GAP_SHIFT) |
    (layout.padding << PADDING_SHIFT) |
    ((layout.columns - MIN_LAYOUT_COLUMNS) << COLUMNS_SHIFT) |
    (layout.children << CHILDREN_SHIFT)
  );
}

/**
 * unpackLayout
 *
 * Args:    value: a packed layout, as isLayout accepts it
 * Returns: its fields; a value of NO_LAYOUT gives LAYOUT_NONE with the default's other fields, so
 *          setting a mode on a frame with none starts from them
 */
export function unpackLayout(value: number): Layout {
  if (value === NO_LAYOUT) {
    return { ...DEFAULT_LAYOUT, mode: LAYOUT_NONE };
  }

  return {
    mode: (value & 3) | (((value >>> MODE_HIGH_SHIFT) & 1) << 2),
    gap: (value >>> GAP_SHIFT) & 7,
    padding: (value >>> PADDING_SHIFT) & 3,
    columns: ((value >>> COLUMNS_SHIFT) & 15) + MIN_LAYOUT_COLUMNS,
    children: (value >>> CHILDREN_SHIFT) & 3,
    direction: (value >>> DIRECTION_SHIFT) & 1,
  };
}

/**
 * isLayout
 *
 * Args:    value: anything
 * Returns: whether it is a packed layout: NO_LAYOUT, or an integer whose mode is one of the six
 *          and whose gap and columns are within their ranges
 */
export function isLayout(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return false;
  }

  if (value === NO_LAYOUT) {
    return true;
  }

  if (value < 0 || value > MAX_LAYOUT_VALUE) {
    return false;
  }

  const layout = unpackLayout(value);
  return (
    layout.mode !== LAYOUT_NONE &&
    layout.mode <= LAYOUT_RADIAL &&
    layout.gap < LAYOUT_GAPS.length &&
    layout.columns <= MAX_LAYOUT_COLUMNS
  );
}

/**
 * LayoutBox
 *
 * Usage:  a box placed by a layout, in board units.
 */
export interface LayoutBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * LayoutChild
 *
 * Usage:  a child as the layout reads it: its box and its border's width in board units (0 for
 *         none), so neighbours at gap 0 share their border.
 */
export interface LayoutChild extends LayoutBox {
  readonly border: number;
}

/**
 * Placed
 *
 * Usage:  what a layout gives: the frame's box and each child's, in the children's order.
 */
export interface Placed {
  readonly frame: LayoutBox;
  readonly children: LayoutBox[];
}

/** The smallest side a layout gives its frame, in board units: a brick's (MIN_BRICK_SIDE). */
const MIN_FRAME_SIDE = 40;

/**
 * placeChildren
 *
 * Args:    frame: the frame's box; layout: its layout, not LAYOUT_NONE; children: its children in
 *          their order (readingOrder)
 * Returns: the frame's box, fitted to its children along the layout's direction (never under
 *          MIN_BRICK_SIDE; past MAX_BRICK_SIDE when they are too many, which the caller refuses), and
 *          each child's box. Every value is rounded to 1/32 unit, the chunks' step, half away from
 *          zero as in Rust. A frame with no child keeps its box.
 * Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4)
 */
export function placeChildren(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
): Placed {
  if (children.length === 0 || layout.mode === LAYOUT_NONE) {
    return { frame: roundBox(frame), children: children.map(roundBox) };
  }

  const gap = LAYOUT_GAPS[layout.gap] ?? 0;
  const padding = LAYOUT_PADDINGS[layout.padding] ?? 0;

  if (layout.mode === LAYOUT_GRID) {
    return placeGrid(frame, layout, children, gap, padding);
  }

  // Along: the axis children follow each other on; across: the other
  const column = layout.mode === LAYOUT_COLUMN;
  const across = (column ? frame.width : frame.height) - padding * 2;
  const startAlong = (column ? frame.y : frame.x) + padding;
  const startAcross = (column ? frame.x : frame.y) + padding;
  const placed: LayoutBox[] = [];
  let cursor = startAlong;
  let previous: LayoutChild | undefined;

  for (const child of children) {
    if (previous) {
      cursor += gap - shared(previous, child, gap);
    }

    const length = column ? child.height : child.width;
    const size = layout.children === CHILDREN_FILL ? across : column ? child.width : child.height;
    const offset = aligned(layout.children, across, size);
    placed.push(
      roundBox(
        column
          ? { x: startAcross + offset, y: cursor, width: size, height: length }
          : { x: cursor, y: startAcross + offset, width: length, height: size },
      ),
    );
    cursor += length;
    previous = child;
  }

  const along = Math.max(MIN_FRAME_SIDE, cursor - startAlong + padding * 2);

  return {
    frame: roundBox(
      column
        ? { x: frame.x, y: frame.y, width: frame.width, height: along }
        : { x: frame.x, y: frame.y, width: along, height: frame.height },
    ),
    children: placed,
  };
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
function placeGrid(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
  gap: number,
  padding: number,
): Placed {
  const columns = layout.columns;
  const inner = frame.width - padding * 2;
  // At gap 0 the cells overlap by the children's border, the first child's for every cell
  const overlap = gap === 0 ? (children[0]?.border ?? 0) : 0;
  const cell = (inner - (columns - 1) * (gap - overlap)) / columns;
  const placed: LayoutBox[] = [];
  let top = frame.y + padding;

  for (let start = 0; start < children.length; start += columns) {
    const row = children.slice(start, start + columns);
    const height = Math.max(...row.map((child) => child.height));

    row.forEach((child, i) => {
      const width = layout.children === CHILDREN_FILL ? cell : child.width;
      const left = frame.x + padding + i * (cell + gap - overlap);
      placed.push(
        roundBox({
          x: left + aligned(layout.children, cell, width),
          y: top,
          width,
          height: child.height,
        }),
      );
    });

    top += height + gap - overlap;
  }

  // The last row added its gap: take it back
  const bottom = top - (gap - overlap);

  return {
    frame: roundBox({
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: Math.max(MIN_FRAME_SIDE, bottom - frame.y + padding),
    }),
    children: placed,
  };
}

// How much two neighbours overlap at gap 0: the thinner of their borders, so the lines coincide
function shared(a: LayoutChild, b: LayoutChild, gap: number): number {
  return gap === 0 ? Math.min(a.border, b.border) : 0;
}

// Where a child of `size` lies within `room`, by the children's setting
function aligned(children: number, room: number, size: number): number {
  if (children === CHILDREN_MIDDLE) {
    return (room - size) / 2;
  }

  if (children === CHILDREN_END) {
    return room - size;
  }

  return 0;
}

// A value rounded to 1/32 unit, half away from zero (Rust's f64::round)
function round32(value: number): number {
  const scaled = value * 32;
  return (Math.sign(scaled) * Math.round(Math.abs(scaled))) / 32;
}

function roundBox(box: LayoutBox): LayoutBox {
  return {
    x: round32(box.x),
    y: round32(box.y),
    width: round32(box.width),
    height: round32(box.height),
  };
}

/**
 * readingOrder
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; boxes: the children's boxes, each with its id
 * Returns: the indexes of the boxes in their reading order: top to bottom in a column, left to
 *          right in a row, row by row in a grid (a box starts a new row when its top lies below the
 *          bottom of every box of the row before); ties go to the lower id
 * Purpose: the children's order is where they are (the spec's open question 1): nothing is stored
 */
export function readingOrder(
  mode: number,
  boxes: readonly (LayoutBox & { readonly id: number })[],
): number[] {
  const indexes = boxes.map((_, i) => i);
  const box = (i: number): LayoutBox & { readonly id: number } =>
    boxes[i] as LayoutBox & { id: number };
  const byId = (a: number, b: number): number => box(a).id - box(b).id;

  if (mode === LAYOUT_ROW) {
    return indexes.sort((a, b) => box(a).x - box(b).x || box(a).y - box(b).y || byId(a, b));
  }

  const byTop = indexes.sort((a, b) => box(a).y - box(b).y || box(a).x - box(b).x || byId(a, b));

  if (mode !== LAYOUT_GRID) {
    return byTop;
  }

  const rows: number[][] = [];
  let bottom = -Infinity;

  for (const i of byTop) {
    const current = rows[rows.length - 1];

    if (!current || box(i).y >= bottom) {
      rows.push([i]);
      bottom = box(i).y + box(i).height;
    } else {
      current.push(i);
      bottom = Math.max(bottom, box(i).y + box(i).height);
    }
  }

  return rows.flatMap((row) => row.sort((a, b) => box(a).x - box(b).x || byId(a, b)));
}

/**
 * slotAt
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; children: the children's boxes in their order,
 *          the dragged ones left out; x, y: the pointer, in board units
 * Returns: the slot a child dropped there takes, 0 to children.length: the count of children that
 *          come before the pointer in reading order
 */
export function slotAt(mode: number, children: readonly LayoutBox[], x: number, y: number): number {
  let before = 0;

  for (const child of children) {
    const middleX = child.x + child.width / 2;
    const middleY = child.y + child.height / 2;
    const ahead =
      mode === LAYOUT_COLUMN
        ? middleY < y
        : mode === LAYOUT_ROW
          ? middleX < x
          : child.y + child.height < y || (child.y <= y && middleX < x);

    if (ahead) {
      before += 1;
    }
  }

  return before;
}
