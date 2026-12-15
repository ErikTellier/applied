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
//
// The frame and each child may be sized per axis (docs/specs/frame-sizing.md): Fixed, Hug or Fill,
// read from a brick's `sizing` by sizesOf; without any, a layout places as it did before them.
import {
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
  sizingHeight,
  sizingOf,
  sizingWidth,
} from './board.brick.js';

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
 *   - free:     true for free values (docs/specs/figma-like-pocs.md): the gap and the padding are
 *               then in board units, 0 to MAX_FREE_SPACING, not indexes; absent or false for the
 *               indexes, as every layout before
 */
export interface Layout {
  readonly mode: number;
  readonly gap: number;
  readonly padding: number;
  readonly columns: number;
  readonly children: number;
  readonly direction: number;
  readonly free?: boolean;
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
// direction (14). A layout of free values (docs/specs/figma-like-pocs.md) sets bit 31 and holds its
// gap in bits 15–22 and its padding in 23–30, in board units, its bits 2–6 then 0
const GAP_SHIFT = 2;
const FREE_GAP_SHIFT = 15;
const FREE_PADDING_SHIFT = 23;
const PADDING_SHIFT = 5;
const COLUMNS_SHIFT = 7;
const CHILDREN_SHIFT = 11;
const MODE_HIGH_SHIFT = 13;
const DIRECTION_SHIFT = 14;

/** The largest value a packed layout of indexes may have (bit 31 clear). */
export const MAX_LAYOUT_VALUE = (1 << 15) - 1;

/** The bit marking a layout of free values: its gap and padding in board units. */
export const FREE_LAYOUT = 0x8000_0000;

/** The largest free gap or padding, in board units. */
export const MAX_FREE_SPACING = 255;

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

  const shape =
    (layout.mode & 3) |
    ((layout.mode >>> 2) << MODE_HIGH_SHIFT) |
    (layout.direction << DIRECTION_SHIFT) |
    ((layout.columns - MIN_LAYOUT_COLUMNS) << COLUMNS_SHIFT) |
    (layout.children << CHILDREN_SHIFT);

  if (layout.free === true) {
    return (
      (FREE_LAYOUT |
        shape |
        ((layout.gap & 0xff) << FREE_GAP_SHIFT) |
        ((layout.padding & 0xff) << FREE_PADDING_SHIFT)) >>>
      0
    );
  }

  return shape | (layout.gap << GAP_SHIFT) | (layout.padding << PADDING_SHIFT);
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

  const shape = {
    mode: (value & 3) | (((value >>> MODE_HIGH_SHIFT) & 1) << 2),
    columns: ((value >>> COLUMNS_SHIFT) & 15) + MIN_LAYOUT_COLUMNS,
    children: (value >>> CHILDREN_SHIFT) & 3,
    direction: (value >>> DIRECTION_SHIFT) & 1,
  };

  if ((value & FREE_LAYOUT) !== 0) {
    return {
      ...shape,
      gap: (value >>> FREE_GAP_SHIFT) & 0xff,
      padding: (value >>> FREE_PADDING_SHIFT) & 0xff,
      free: true,
    };
  }

  return {
    ...shape,
    gap: (value >>> GAP_SHIFT) & 7,
    padding: (value >>> PADDING_SHIFT) & 3,
  };
}

/**
 * layoutGap, layoutPadding
 *
 * Args:    layout: a frame's layout, unpacked
 * Returns: its gap (a graph mode's from GRAPH_GAPS, another's from LAYOUT_GAPS) and its padding,
 *          in board units: a free layout's as they are, a layout of indexes' from its lists
 */
export function layoutGap(layout: Layout): number {
  if (layout.free === true) {
    return layout.gap;
  }

  return isGraphMode(layout.mode)
    ? (GRAPH_GAPS[layout.gap] ?? GRAPH_GAPS[0])
    : (LAYOUT_GAPS[layout.gap] ?? 0);
}

export function layoutPadding(layout: Layout): number {
  return layout.free === true ? layout.padding : (LAYOUT_PADDINGS[layout.padding] ?? 0);
}

/**
 * isLayout
 *
 * Args:    value: anything
 * Returns: whether it is a packed layout: NO_LAYOUT, or an integer whose mode is one of the six
 *          and whose gap and columns are within their ranges; of free values (bit 31), its bits
 *          2–6 clear (docs/specs/figma-like-pocs.md)
 */
export function isLayout(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return false;
  }

  if (value === NO_LAYOUT) {
    return true;
  }

  const free = value >= FREE_LAYOUT && value <= 0xffff_ffff;

  // A free layout's index bits (the gap's and the padding's, 2–6) stay clear
  const indexBits = ((7 << GAP_SHIFT) | (3 << PADDING_SHIFT)) >>> 0;

  if (free ? (value & indexBits) !== 0 : value < 0 || value > MAX_LAYOUT_VALUE) {
    return false;
  }

  const layout = unpackLayout(value);
  return (
    layout.mode !== LAYOUT_NONE &&
    layout.mode <= LAYOUT_RADIAL &&
    (free || layout.gap < LAYOUT_GAPS.length) &&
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
 * Sizes
 *
 * Usage:  how a brick is sized along each axis, once someone set it (docs/specs/frame-sizing.md):
 *         SIZING_FIXED, SIZING_HUG or SIZING_FILL.
 */
export interface Sizes {
  readonly width: number;
  readonly height: number;
}

// Hug both ways: what Fixed both ways is stored as too, on a brick sized by hand
const HUG_BOTH = sizingOf(SIZING_HUG, SIZING_HUG);

/**
 * sizesOf, storedSizes
 *
 * Args:    sizing: a brick's, as stored; handSized: whether it was sized by hand;
 *          (storedSizes) width, height: SIZING_FIXED to SIZING_FILL
 * Returns: (sizesOf) how it is sized, or undefined for a sizing of 0: never set, so the layouts'
 *          own defaults (a frame hugs along its direction, a child takes the frame's Children
 *          setting across); (storedSizes) the two fields a brick stores for them
 * Purpose: 0 is every brick before, which must lay out as it did, so Fixed both ways needs a value
 *          of its own: Hug both ways on a brick sized by hand, which says nothing else, as such a
 *          brick no longer follows its content
 */
export function sizesOf(sizing: number | undefined, handSized: boolean): Sizes | undefined {
  if (sizing === undefined || sizing === 0) {
    return undefined;
  }

  return sizing === HUG_BOTH && handSized
    ? { width: SIZING_FIXED, height: SIZING_FIXED }
    : { width: sizingWidth(sizing), height: sizingHeight(sizing) };
}

export function storedSizes({ width, height }: Sizes): { sizing: number; handSized: boolean } {
  const fixed = width === SIZING_FIXED && height === SIZING_FIXED;
  const hugs = width === SIZING_HUG && height === SIZING_HUG;

  return { sizing: fixed ? HUG_BOTH : sizingOf(width, height), handSized: !hugs };
}

/**
 * LayoutChild
 *
 * Usage:  a child as the layout reads it: its box and its border's width in board units (0 for
 *         none), so neighbours at gap 0 share their border; its sizes once set (a child that hugs
 *         comes with its content's size, measured by the caller), and the least side a Fill gives
 *         it (none: 0).
 */
export interface LayoutChild extends LayoutBox {
  readonly border: number;
  readonly sizes?: Sizes | undefined;
  readonly least?: { readonly width: number; readonly height: number } | undefined;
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
 *          their order (readingOrder); sizes: the frame's, once set (sizesOf)
 * Returns: the frame's box, and each child's. Along the layout's direction the frame fits its
 *          children (never under MIN_BRICK_SIDE; past MAX_BRICK_SIDE when they are too many, which
 *          the caller refuses), or keeps its length when Fixed, never under what its children
 *          need, the ones that fill sharing what the others leave equally; across, it keeps its
 *          side (never under the least of a child that fills it), or is as wide as its widest child
 *          when it hugs. Every value is rounded to 1/32
 *          unit, the chunks' step, half away from zero as in Rust. A frame with no child keeps its
 *          box.
 * Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4;
 *          docs/specs/frame-sizing.md, items 2 and 3)
 */
export function placeChildren(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
  sizes?: Sizes,
): Placed {
  if (children.length === 0 || layout.mode === LAYOUT_NONE) {
    return { frame: roundBox(frame), children: children.map(roundBox) };
  }

  const gap = layoutGap(layout);
  const padding = layoutPadding(layout);

  if (layout.mode === LAYOUT_GRID) {
    return placeGrid(frame, layout, children, gap, padding, sizes);
  }

  // Along: the axis children follow each other on; across: the other
  const column = layout.mode === LAYOUT_COLUMN;
  const alongAxis = column ? 'height' : 'width';
  const acrossAxis = column ? 'width' : 'height';
  const inner =
    sizes?.[acrossAxis] === SIZING_HUG
      ? Math.max(widest(children, acrossAxis), MIN_FRAME_SIDE - padding * 2)
      : frame[acrossAxis] - padding * 2;
  // Never under the least side of a child that fills it
  const room = children.reduce(
    (most, child) =>
      fillsAcross(child, acrossAxis, layout)
        ? Math.max(most, child.least?.[acrossAxis] ?? most)
        : most,
    inner,
  );
  const startAlong = (column ? frame.y : frame.x) + padding;
  const startAcross = (column ? frame.x : frame.y) + padding;
  // Undefined: the frame hugs its children, and one that fills keeps its own length, as there is
  // no space left to share
  const share =
    sizes === undefined || sizes[alongAxis] === SIZING_HUG
      ? undefined
      : shareOf(children, alongAxis, frame[alongAxis] - padding * 2, gap);
  const placed: LayoutBox[] = [];
  let cursor = startAlong;
  let previous: LayoutChild | undefined;

  for (const child of children) {
    if (previous) {
      cursor += gap - shared(previous, child, gap);
    }

    const shares = share !== undefined && child.sizes?.[alongAxis] === SIZING_FILL;
    const length = shares ? Math.max(share, child.least?.[alongAxis] ?? 0) : child[alongAxis];
    const size = fillsAcross(child, acrossAxis, layout) ? room : child[acrossAxis];
    const offset = aligned(layout.children, room, size);
    // A share's end is rounded rather than its length, so the shares never add up past the frame
    const long = shares ? round32(cursor + length) - round32(cursor) : length;
    placed.push(
      roundBox(
        column
          ? { x: startAcross + offset, y: cursor, width: size, height: long }
          : { x: cursor, y: startAcross + offset, width: long, height: size },
      ),
    );
    cursor += length;
    previous = child;
  }

  const needed = Math.max(MIN_FRAME_SIDE, cursor - startAlong + padding * 2);
  const along = share === undefined ? needed : heldOver(frame[alongAxis], needed);
  const across =
    sizes?.[acrossAxis] === SIZING_HUG || room > inner ? room + padding * 2 : frame[acrossAxis];

  return {
    frame: roundBox(
      column
        ? { x: frame.x, y: frame.y, width: across, height: along }
        : { x: frame.x, y: frame.y, width: along, height: across },
    ),
    children: placed,
  };
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
// (one that fills its height aside, when another does not)
function placeGrid(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
  gap: number,
  padding: number,
  sizes: Sizes | undefined,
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
    const height = widest(row, 'height');

    row.forEach((child, i) => {
      const width = fillsAcross(child, 'width', layout)
        ? Math.max(cell, child.least?.width ?? cell)
        : child.width;
      const left = frame.x + padding + i * (cell + gap - overlap);
      placed.push(
        roundBox({
          x: left + aligned(layout.children, cell, width),
          y: top,
          width,
          height:
            child.sizes?.height === SIZING_FILL
              ? Math.max(height, child.least?.height ?? 0)
              : child.height,
        }),
      );
    });

    top += height + gap - overlap;
  }

  // The last row added its gap: take it back
  const bottom = top - (gap - overlap);
  const needed = Math.max(MIN_FRAME_SIDE, bottom - frame.y + padding);

  return {
    frame: roundBox({
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height:
        sizes === undefined || sizes.height === SIZING_HUG
          ? needed
          : heldOver(frame.height, needed),
    }),
    children: placed,
  };
}

// The largest side of the children along an axis: those that fill it aside, whose side is the
// frame's, unless every one fills
function widest(children: readonly LayoutChild[], axis: 'width' | 'height'): number {
  const own = children.filter((child) => child.sizes?.[axis] !== SIZING_FILL);
  return Math.max(...(own.length > 0 ? own : children).map((child) => child[axis]));
}

// Whether a child is as large as the frame's room across: its own setting, else the frame's
function fillsAcross(child: LayoutChild, axis: 'width' | 'height', layout: Layout): boolean {
  return child.sizes ? child.sizes[axis] === SIZING_FILL : layout.children === CHILDREN_FILL;
}

// What each child that fills takes of a frame's inside along the layout: the space the others, the
// gaps and the borders shared leave, in equal parts; the ones under their least side take it, and
// the others share what that leaves
function shareOf(
  children: readonly LayoutChild[],
  axis: 'width' | 'height',
  inner: number,
  gap: number,
): number {
  let left = inner;
  let fills: number[] = [];
  let previous: LayoutChild | undefined;

  for (const child of children) {
    if (previous) {
      left -= gap - shared(previous, child, gap);
    }

    if (child.sizes?.[axis] === SIZING_FILL) {
      fills.push(child.least?.[axis] ?? 0);
    } else {
      left -= child[axis];
    }

    previous = child;
  }

  for (;;) {
    const share = fills.length === 0 ? 0 : Math.max(left, 0) / fills.length;
    const held = fills.filter((least) => least <= share);

    if (held.length === fills.length) {
      return share;
    }

    for (const least of fills) {
      left -= least > share ? least : 0;
    }

    fills = held;
  }
}

// A fixed frame's length: its own, or what its children need when they need more, so that none
// lies outside it (a brick outside a frame is none of its children). Less than a step over is the
// sum's rounding
function heldOver(own: number, needed: number): number {
  return needed > own + 1 / 32 ? needed : own;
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
