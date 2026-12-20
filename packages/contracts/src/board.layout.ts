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
//
// What does not fit that number (docs/specs/layouts-without-limits.md, step 4: paddings by side,
// lines, where the children are packed, a grid's columns, a child's own alignment, bounds and
// spans) comes beside it, read by parseMore (board.layout-more.ts); without any, nothing changes.
import {
  MIN_SIDE,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
  sizingHeight,
  sizingOf,
  sizingWidth,
} from './board.brick.js';
import {
  ALIGN_FILL,
  ALIGN_FRAME,
  bounded,
  JUSTIFY_BETWEEN,
  JUSTIFY_END,
  JUSTIFY_MIDDLE,
  type LayoutMore,
  MAX_GRID_COLUMNS,
  MAX_SPACING,
  NO_MORE,
  TRACK_HUG,
  TRACK_SHARED,
} from './board.layout-more.js';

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
 * Paddings
 *
 * Usage:  the space between each of a frame's edges and what it holds, in board units.
 */
export interface Paddings {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * gapOf, lineGapOf, columnsOf, paddingsOf
 *
 * Args:    layout: a frame's layout, unpacked; more: what it says past it
 * Returns: in board units, the gap between the children, the one between the lines or a grid's rows
 *          (the gap when it is not set), a grid's columns, and the paddings
 */
export function gapOf(layout: Layout, more: LayoutMore): number {
  return more.gap ?? layoutGap(layout);
}

export function lineGapOf(layout: Layout, more: LayoutMore): number {
  return more.lineGap ?? gapOf(layout, more);
}

export function columnsOf(layout: Layout, more: LayoutMore): number {
  return more.columns ?? layout.columns;
}

export function paddingsOf(layout: Layout, more: LayoutMore): Paddings {
  const padding = layoutPadding(layout);
  const [top, right, bottom, left] = more.padding ?? [padding, padding, padding, padding];
  return { top, right, bottom, left };
}

/**
 * withSpacing
 *
 * Args:    layout: a frame's layout, unpacked; more: what it says past it; spacing: its new gap, its
 *          new padding (one for the four sides, or each side's) and its new columns, what is left out
 *          kept
 * Returns: the layout with them, in its number as long as they fit it (the presets by their indexes,
 *          so a frame of today's sizes keeps its bits), past it else: one way to write each setting
 */
export function withSpacing(
  layout: Layout,
  more: LayoutMore,
  spacing: {
    readonly gap?: number | undefined;
    readonly padding?: number | Paddings | undefined;
    readonly columns?: number | undefined;
  },
): { layout: Layout; more: LayoutMore } {
  let next = layout;
  let past = more;

  if (spacing.columns !== undefined) {
    const columns = Math.max(1, Math.min(MAX_GRID_COLUMNS, Math.round(spacing.columns)));
    const packed = Math.max(MIN_LAYOUT_COLUMNS, Math.min(MAX_LAYOUT_COLUMNS, columns));
    next = { ...next, columns: packed };
    past = { ...past, columns: packed === columns ? undefined : columns };
  }

  if (spacing.gap === undefined && spacing.padding === undefined) {
    return { layout: next, more: past };
  }

  const unit = (value: number): number => Math.max(0, Math.min(MAX_SPACING, Math.round(value)));
  const gap = unit(spacing.gap ?? gapOf(next, past));
  const given = spacing.padding ?? paddingsOf(next, past);
  const { top, right, bottom, left } =
    typeof given === 'number' ? { top: given, right: given, bottom: given, left: given } : given;
  const sides = [unit(top), unit(right), unit(bottom), unit(left)] as const;
  const least = Math.min(...sides);
  const kept = least === Math.max(...sides) && least <= MAX_FREE_SPACING;
  const packedGap = Math.min(gap, MAX_FREE_SPACING);
  const packedPadding = Math.min(least, MAX_FREE_SPACING);
  const gaps: readonly number[] = isGraphMode(next.mode) ? GRAPH_GAPS : LAYOUT_GAPS;
  const presets = {
    gap: gaps.indexOf(packedGap),
    padding: LAYOUT_PADDINGS.findIndex((padding) => padding === packedPadding),
  };

  return {
    layout:
      presets.gap >= 0 && presets.padding >= 0
        ? { ...next, ...presets, free: false }
        : { ...next, gap: packedGap, padding: packedPadding, free: true },
    more: {
      ...past,
      gap: gap === packedGap ? undefined : gap,
      padding: kept ? undefined : sides,
    },
  };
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
 *         comes with its content's size, measured by the caller), the least side a Fill gives it
 *         (none: 0), and what it asks of the layout (its alignment, its bounds, its spans).
 */
export interface LayoutChild extends LayoutBox {
  readonly border: number;
  readonly sizes?: Sizes | undefined;
  readonly least?: { readonly width: number; readonly height: number } | undefined;
  readonly more?: LayoutMore | undefined;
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

/** The smallest side a layout gives its frame, in board units: a brick's. */
const MIN_FRAME_SIDE = MIN_SIDE;

type Axis = 'width' | 'height';

/**
 * placeChildren
 *
 * Args:    frame: the frame's box; layout: its layout, not LAYOUT_NONE; children: its children in
 *          their order (readingOrder); sizes: the frame's, once set (sizesOf); more: what its layout
 *          says past its number (parseMore)
 * Returns: the frame's box, and each child's. Along the layout's direction the frame fits its
 *          children (never under MIN_SIDE; past MAX_BRICK_SIDE when they are too many, which
 *          the caller refuses), or keeps its length when Fixed, never under what its children
 *          need, the ones that fill sharing what the others leave equally; across, it keeps its
 *          side (never under the least of a child that fills it), or is as wide as its widest child
 *          when it hugs. One that wraps goes to the next line when the next child does not fit, and
 *          holds every line across. The room left along a line goes where `justify` says. No box is
 *          under its least nor over its largest side. Every value is rounded to 1/32
 *          unit, the chunks' step, half away from zero as in Rust. A frame with no child keeps its
 *          box.
 * Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4;
 *          docs/specs/frame-sizing.md, items 2 and 3; docs/specs/layouts-without-limits.md, items
 *          16 to 22)
 */
export function placeChildren(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
  sizes?: Sizes,
  more: LayoutMore = NO_MORE,
): Placed {
  if (children.length === 0 || layout.mode === LAYOUT_NONE) {
    return { frame: roundBox(frame), children: children.map(roundBox) };
  }

  if (layout.mode === LAYOUT_GRID) {
    return placeGrid(frame, layout, children, sizes, more);
  }

  const gap = gapOf(layout, more);
  const pads = paddingsOf(layout, more);
  // Along: the axis children follow each other on; across: the other
  const column = layout.mode === LAYOUT_COLUMN;
  const alongAxis = column ? 'height' : 'width';
  const acrossAxis = column ? 'width' : 'height';
  const padAlong = column ? pads.top + pads.bottom : pads.left + pads.right;
  const padAcross = column ? pads.left + pads.right : pads.top + pads.bottom;
  const startAlong = column ? frame.y + pads.top : frame.x + pads.left;
  const startAcross = column ? frame.x + pads.left : frame.y + pads.top;
  const wraps = more.wrap === true;
  // One that wraps and was never sized keeps its length and holds its lines
  const hugsAcross = sizes ? sizes[acrossAxis] === SIZING_HUG : wraps;
  let fixed = sizes ? sizes[alongAxis] !== SIZING_HUG : wraps;
  let own = bounded(frame[alongAxis], more, alongAxis);
  // The most a line holds
  let limit = fixed ? own - padAlong : bounded(Infinity, more, alongAxis) - padAlong;

  // A frame that hugs is as long as its children, until one of its bounds holds it
  if (!fixed && !wraps) {
    const natural = lengthOf(children, alongAxis, gap, undefined) + padAlong;
    const held = bounded(natural, more, alongAxis);

    if (held !== natural) {
      fixed = true;
      own = held;
      limit = own - padAlong;
    }
  }

  const lines = (wraps ? linesOf(children, alongAxis, gap, limit) : [children]).map((line) => {
    const share = fixed ? shareOf(line, alongAxis, limit, gap) : undefined;
    const thick = leastRoom(line, widest(line, acrossAxis), acrossAxis, layout);
    return { line, share, length: lengthOf(line, alongAxis, gap, share), thick };
  });
  const longest = Math.max(...lines.map(({ length }) => length));
  const roomAlong = fixed ? limit : Math.max(longest, bounded(0, more, alongAxis) - padAlong);

  // Across: one line alone has the frame's inside, several are each as thick as their children
  const ownAcross = bounded(frame[acrossAxis], more, acrossAxis);
  const lineGap = lineGapOf(layout, more);
  // At gap 0 the lines overlap by the children's border, as a grid's rows
  const lineStep = lineGap - (lineGap === 0 ? (children[0]?.border ?? 0) : 0);
  const single = lines.length === 1;
  let room = 0;
  let across: number;
  let blockAt = 0;

  if (single) {
    const hugged = Math.max(widest(children, acrossAxis), MIN_FRAME_SIDE - padAcross);
    const inner = hugsAcross
      ? bounded(hugged + padAcross, more, acrossAxis) - padAcross
      : ownAcross - padAcross;
    // Never under the least side of a child that fills it
    room = leastRoom(children, inner, acrossAxis, layout);
    across = hugsAcross || room > inner ? room + padAcross : ownAcross;
  } else {
    const total = lines.reduce((sum, { thick }) => sum + thick, 0) + (lines.length - 1) * lineStep;
    const needed = Math.max(MIN_FRAME_SIDE, total + padAcross);
    across = hugsAcross ? bounded(needed, more, acrossAxis) : heldOver(ownAcross, needed);
    blockAt = Math.max(0, aligned(layout.children, across - padAcross, total));
  }

  const placed: LayoutBox[] = [];
  let lineAt = startAcross + blockAt;

  for (const { line, share, length: filled, thick } of lines) {
    const thickness = single ? room : thick;
    const { before, between } = packed(more.justify, roomAlong - filled, line.length);
    let cursor = startAlong + before;
    let previous: LayoutChild | undefined;

    for (const child of line) {
      if (previous) {
        cursor += gap - shared(previous, child, gap) + between;
      }

      const length = lengthIn(child, alongAxis, share);
      const size = fillsAcross(child, acrossAxis, layout)
        ? bounded(thickness, child.more ?? NO_MORE, acrossAxis)
        : sideOf(child, acrossAxis);
      const offset = aligned(alignOf(child, layout), thickness, size);
      // A share's end is rounded rather than its length, so the shares never add up past the frame
      const long =
        share !== undefined && child.sizes?.[alongAxis] === SIZING_FILL
          ? round32(cursor + length) - round32(cursor)
          : length;
      placed.push(
        roundBox(
          column
            ? { x: lineAt + offset, y: cursor, width: size, height: long }
            : { x: cursor, y: lineAt + offset, width: long, height: size },
        ),
      );
      cursor += length;
      previous = child;
    }

    lineAt += thickness + lineStep;
  }

  const needed = Math.max(MIN_FRAME_SIDE, (fixed ? longest : roomAlong) + padAlong);
  const along = fixed ? heldOver(own, needed) : needed;

  return {
    frame: roundBox({
      x: frame.x,
      y: frame.y,
      width: atMost(column ? across : along, more, 'width'),
      height: atMost(column ? along : across, more, 'height'),
    }),
    children: placed,
  };
}

// The children of a layout that wraps, line by line: one goes to the next line when it does not fit
// after those before it, one that fills counted at its least. Each line has one child at least
function linesOf(
  children: readonly LayoutChild[],
  axis: Axis,
  gap: number,
  limit: number,
): LayoutChild[][] {
  const lines: LayoutChild[][] = [];
  let line: LayoutChild[] = [];
  let used = 0;

  for (const child of children) {
    const previous = line[line.length - 1];
    const length = lengthIn(child, axis, 0);
    const next = previous ? used + gap - shared(previous, child, gap) + length : length;

    // Less than a step over is the sum's rounding
    if (previous && next > limit + 1 / 32) {
      lines.push(line);
      line = [child];
      used = length;
    } else {
      line.push(child);
      used = next;
    }
  }

  lines.push(line);
  return lines;
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
// (one that fills its height aside, when another does not). A child may take several columns and
// rows, the next ones going to the first cells free after it; a column may have a width of its own
function placeGrid(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutChild[],
  sizes: Sizes | undefined,
  more: LayoutMore,
): Placed {
  const gap = gapOf(layout, more);
  const lineGap = lineGapOf(layout, more);
  const pads = paddingsOf(layout, more);
  const padAcross = pads.left + pads.right;
  const columns = columnsOf(layout, more);
  const ownWidth = bounded(frame.width, more, 'width');
  const inner = ownWidth - padAcross;
  // At gap 0 the cells overlap by the children's border, the first child's for every cell
  const border = children[0]?.border ?? 0;
  const step = gap - (gap === 0 ? border : 0);
  const lineStep = lineGap - (lineGap === 0 ? border : 0);
  const cell = (inner - (columns - 1) * step) / columns;
  const cells = cellsOf(children, columns);
  // Where each column starts, from the frame's inside, and where one after the last would: only for
  // columns of their own widths, the others being all alike
  const starts = more.tracks ? startsOf(more.tracks, columns, cells, inner, step) : undefined;
  const leftOf = ({ column }: Cell): number =>
    starts ? (starts[column] ?? 0) : column * (cell + step);
  const widthOf = ({ column, across }: Cell): number =>
    starts
      ? (starts[column + across] ?? 0) - (starts[column] ?? 0) - step
      : cell * across + (across - 1) * step;
  const heights = rowsOf(cells, lineStep);
  const tops: number[] = [];
  let top = frame.y + pads.top;

  for (const height of heights) {
    tops.push(top);
    top += height + lineStep;
  }

  const placed = cells.map((at) => {
    const { child } = at;
    const room = widthOf(at);
    const width = fillsAcross(child, 'width', layout)
      ? bounded(Math.max(room, child.least?.width ?? room), child.more ?? NO_MORE, 'width')
      : sideOf(child, 'width');

    return roundBox({
      x: frame.x + pads.left + leftOf(at) + aligned(alignOf(child, layout), room, width),
      y: tops[at.row] ?? top,
      width,
      height: lengthIn(child, 'height', heightOf(at, heights, lineStep)),
    });
  });

  // The last row added its gap: take it back
  const bottom = top - lineStep;
  const needed = Math.max(MIN_FRAME_SIDE, bottom - frame.y + pads.bottom);
  const height =
    sizes === undefined || sizes.height === SIZING_HUG
      ? bounded(needed, more, 'height')
      : heldOver(bounded(frame.height, more, 'height'), needed);
  // Columns of their own widths may need more than the frame has
  const width = starts ? heldOver(ownWidth, (starts[columns] ?? 0) - step + padAcross) : ownWidth;

  return {
    frame: roundBox({
      x: frame.x,
      y: frame.y,
      width: atMost(width, more, 'width'),
      height: atMost(height, more, 'height'),
    }),
    children: placed,
  };
}

// The cells a child of a grid takes: its first row and column, and how many of each
interface Cell {
  readonly child: LayoutChild;
  readonly row: number;
  readonly column: number;
  readonly across: number;
  readonly down: number;
}

// The cells of a grid's children, in their order: one after the other, a child that takes several
// going to the first place after the one before where they are all free
function cellsOf(children: readonly LayoutChild[], columns: number): Cell[] {
  const taken = new Set<number>();
  let at = 0;

  return children.map((child) => {
    const { more } = child;
    const across = Math.min(more?.spanColumns ?? 1, columns);
    const down = more?.spanRows ?? 1;
    const places = (from: number): number[] =>
      Array.from(
        { length: across * down },
        (_, k) => from + Math.floor(k / across) * columns + (k % across),
      );

    while ((at % columns) + across > columns || places(at).some((place) => taken.has(place))) {
      at += 1;
    }

    const cell = { child, row: Math.floor(at / columns), column: at % columns, across, down };

    // Only a child over several rows takes a cell after the next child's
    if (down > 1) {
      for (const place of places(at)) {
        taken.add(place);
      }
    }

    at += across;
    return cell;
  });
}

// Where each of a grid's columns starts, from the frame's inside, and where one after the last would:
// each has its own width, its widest child's, or an equal part of what the others leave (one unit at
// least)
function startsOf(
  tracks: readonly number[],
  columns: number,
  cells: readonly Cell[],
  inner: number,
  step: number,
): number[] {
  const widths = Array.from({ length: columns }, (_, column) => {
    const track = tracks[column] ?? TRACK_SHARED;

    if (track !== TRACK_HUG) {
      return track;
    }

    const held = cells
      .filter((at) => at.column === column && at.across === 1)
      .map(({ child }) => child);
    return held.length > 0 ? widest(held, 'width') : MIN_FRAME_SIDE;
  });
  const sharing = widths.filter((width) => width === TRACK_SHARED).length;
  const left = inner - (columns - 1) * step - widths.reduce((sum, width) => sum + width, 0);
  const share = Math.max(MIN_FRAME_SIDE, left / Math.max(1, sharing));
  const starts = [0];
  let start = 0;

  for (const width of widths) {
    start += (width === TRACK_SHARED ? share : width) + step;
    starts.push(start);
  }

  return starts;
}

// The height of each of a grid's rows: its tallest child's, of those that take it alone; then the
// last row of a child over several grows when they leave it too little (one that fills takes the rows
// as the others make them, unless they are empty)
function rowsOf(cells: readonly Cell[], lineStep: number): number[] {
  const rows: LayoutChild[][] = [];

  for (const { child, row, down } of cells) {
    while (rows.length < row + down) {
      rows.push([]);
    }

    if (down === 1) {
      rows[row]?.push(child);
    }
  }

  const heights = rows.map((row) => (row.length > 0 ? widest(row, 'height') : 0));

  for (const at of cells) {
    if (at.down > 1) {
      const room = heightOf(at, heights, lineStep);
      const missing = sideOf(at.child, 'height') - room;
      const last = at.row + at.down - 1;
      const empty = room <= (at.down - 1) * lineStep;

      if (missing > 0 && (at.child.sizes?.height !== SIZING_FILL || empty)) {
        heights[last] = (heights[last] ?? 0) + missing;
      }
    }
  }

  return heights;
}

// How tall the rows a child takes are, with the gaps between them
function heightOf({ row, down }: Cell, heights: readonly number[], lineStep: number): number {
  let height = heights[row] ?? 0;

  for (let next = row + 1; next < row + down; next += 1) {
    height += lineStep + (heights[next] ?? 0);
  }

  return height;
}

// A child's side, within its bounds
function sideOf(child: LayoutChild, axis: Axis): number {
  return child.more ? bounded(child[axis], child.more, axis) : child[axis];
}

// How long a child is along an axis: what each that fills takes, never under its least, or its own
// side (always, with no share)
function lengthIn(child: LayoutChild, axis: Axis, share: number | undefined): number {
  return share === undefined || child.sizes?.[axis] !== SIZING_FILL
    ? sideOf(child, axis)
    : bounded(Math.max(share, child.least?.[axis] ?? 0), child.more ?? NO_MORE, axis);
}

// How long children following each other are, their gaps and the borders they share included
function lengthOf(
  children: readonly LayoutChild[],
  axis: Axis,
  gap: number,
  share: number | undefined,
): number {
  let length = 0;
  let previous: LayoutChild | undefined;

  for (const child of children) {
    length += previous ? gap - shared(previous, child, gap) : 0;
    length += lengthIn(child, axis, share);
    previous = child;
  }

  return length;
}

// Where the room left along a line goes: before its first child, and between each two
function packed(
  justify: number | undefined,
  left: number,
  count: number,
): { before: number; between: number } {
  if (justify === undefined || left <= 0) {
    return { before: 0, between: 0 };
  }

  return {
    before: justify === JUSTIFY_MIDDLE ? left / 2 : justify === JUSTIFY_END ? left : 0,
    between: justify === JUSTIFY_BETWEEN && count > 1 ? left / (count - 1) : 0,
  };
}

// The largest side of the children along an axis: those that fill it aside, whose side is the
// frame's, unless every one fills
function widest(children: readonly LayoutChild[], axis: Axis): number {
  const own = children.filter((child) => child.sizes?.[axis] !== SIZING_FILL);
  return Math.max(...(own.length > 0 ? own : children).map((child) => sideOf(child, axis)));
}

// A line's thickness, never under the least side of a child that fills it
function leastRoom(
  children: readonly LayoutChild[],
  room: number,
  axis: Axis,
  layout: Layout,
): number {
  return children.reduce(
    (most, child) =>
      fillsAcross(child, axis, layout) ? Math.max(most, child.least?.[axis] ?? most) : most,
    room,
  );
}

// Whether a child is as large as the frame's room across: its own setting, else the frame's, unless
// it is aligned apart
function fillsAcross(child: LayoutChild, axis: Axis, layout: Layout): boolean {
  return child.sizes ? child.sizes[axis] === SIZING_FILL : alignOf(child, layout) === CHILDREN_FILL;
}

// Where a child lies across: its own alignment (ALIGN_START to ALIGN_END are the frame's values),
// else the frame's
function alignOf({ more }: LayoutChild, layout: Layout): number {
  const align = more?.align ?? ALIGN_FRAME;
  return align === ALIGN_FRAME || align === ALIGN_FILL ? layout.children : align;
}

// What each child that fills takes of a frame's inside along the layout: the space the others, the
// gaps and the borders shared leave, in equal parts; the ones a bound holds take it, and the others
// share what that leaves
function shareOf(children: readonly LayoutChild[], axis: Axis, inner: number, gap: number): number {
  let left = inner;
  let fills: { least: number; most: number }[] = [];
  let previous: LayoutChild | undefined;

  for (const child of children) {
    if (previous) {
      left -= gap - shared(previous, child, gap);
    }

    if (child.sizes?.[axis] === SIZING_FILL) {
      fills.push({ least: lengthIn(child, axis, 0), most: lengthIn(child, axis, Infinity) });
    } else {
      left -= sideOf(child, axis);
    }

    previous = child;
  }

  for (;;) {
    const share = fills.length === 0 ? 0 : Math.max(left, 0) / fills.length;
    // What the least sides ask past the share, less what the largest ones leave of it: the side that
    // weighs more is settled, as the other may no longer be held once it is
    let over = 0;

    for (const { least, most } of fills) {
      over += Math.max(least - share, 0) - Math.max(share - most, 0);
    }

    const rest = fills.filter(({ least, most }) => (over > 0 ? least <= share : most >= share));

    if (over === 0 || rest.length === 0) {
      return share;
    }

    for (const one of fills) {
      if (!rest.includes(one)) {
        left -= over > 0 ? one.least : one.most;
      }
    }

    fills = rest;
  }
}

// A fixed frame's length: its own, or what its children need when they need more, so that none
// lies outside it (a brick outside a frame is none of its children). Less than a step over is the
// sum's rounding
function heldOver(own: number, needed: number): number {
  return needed > own + 1 / 32 ? needed : own;
}

// A frame's side, no larger than it may be: past that, what it holds goes on past its edge
function atMost(side: number, more: LayoutMore, axis: Axis): number {
  const most = axis === 'width' ? more.maxWidth : more.maxHeight;
  return most === undefined ? side : bounded(side, more, axis);
}

// How much two neighbours overlap at gap 0: the thinner of their borders, so the lines coincide
function shared(a: LayoutChild, b: LayoutChild, gap: number): number {
  return gap === 0 ? Math.min(a.border, b.border) : 0;
}

// Where a child of `size` lies within `room`, by an alignment
function aligned(align: number, room: number, size: number): number {
  if (align === CHILDREN_MIDDLE) {
    return (room - size) / 2;
  }

  if (align === CHILDREN_END) {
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
 * Flow
 *
 * Usage:  how a layout's children follow each other, past its mode: whether it wraps, whether one of
 *         a grid's children takes several rows, and how much its lines overlap (the border they share
 *         at gap 0).
 */
export interface Flow {
  readonly wraps: boolean;
  readonly spans: boolean;
  readonly overlap: number;
}

// How much a line may start before the last one's end and still be another, in board units: the
// boxes' corners and sides are each rounded to 1/32
const LINE_SLACK = 1 / 16;

const ONE_LINE: Flow = { wraps: false, spans: false, overlap: 0 };

/**
 * flowOf
 *
 * Args:    layout: a frame's, unpacked; more: what it says past it; children: what its children ask
 *          of it, with their borders
 * Returns: how they follow each other, for readingOrder
 */
export function flowOf(
  layout: Layout,
  more: LayoutMore,
  children: readonly { readonly border: number; readonly more?: LayoutMore | undefined }[],
): Flow {
  return {
    wraps: more.wrap === true,
    spans: children.some((child) => (child.more?.spanRows ?? 1) > 1),
    overlap:
      lineGapOf(layout, more) === 0
        ? children.reduce((most, { border }) => Math.max(most, border), 0)
        : 0,
  };
}

/**
 * readingOrder
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; boxes: the children's boxes, each with its id;
 *          flow: how they follow each other (flowOf), in one line when it is not given
 * Returns: the indexes of the boxes in their reading order: top to bottom in a column, left to
 *          right in a row, row by row in a grid and in a row that wraps (a box starts a new row when
 *          its top lies below the bottom of every box of the row before, or of one of them when some
 *          take several rows), column by column in a column that wraps; ties go to the lower id
 * Purpose: the children's order is where they are (the spec's open question 1): nothing is stored
 */
export function readingOrder(
  mode: number,
  boxes: readonly (LayoutBox & { readonly id: number })[],
  flow: Flow = ONE_LINE,
): number[] {
  const indexes = boxes.map((_, i) => i);
  const box = (i: number): LayoutBox & { readonly id: number } =>
    boxes[i] as LayoutBox & { id: number };
  const byId = (a: number, b: number): number => box(a).id - box(b).id;
  const byLeft = (a: number, b: number): number =>
    box(a).x - box(b).x || box(a).y - box(b).y || byId(a, b);
  const byTop = (a: number, b: number): number =>
    box(a).y - box(b).y || box(a).x - box(b).x || byId(a, b);
  const lined = mode === LAYOUT_GRID || (flow.wraps && !isGraphMode(mode));
  // The lines are rows, but for a Column that wraps
  const rowed = mode !== LAYOUT_COLUMN;

  if (!lined) {
    return indexes.sort(mode === LAYOUT_ROW ? byLeft : byTop);
  }

  const lines: number[][] = [];
  let end = -Infinity;

  for (const i of indexes.sort(rowed ? byTop : byLeft)) {
    const current = lines[lines.length - 1];
    const own = box(i);
    const start = rowed ? own.y : own.x;
    const until = start + (rowed ? own.height : own.width);

    if (!current || start >= end - flow.overlap - LINE_SLACK) {
      lines.push([i]);
      end = until;
    } else {
      current.push(i);
      end = flow.spans ? Math.min(end, until) : Math.max(end, until);
    }
  }

  return lines.flatMap((line) =>
    line.sort((a, b) => (rowed ? box(a).x - box(b).x : box(a).y - box(b).y) || byId(a, b)),
  );
}

/**
 * slotAt
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; children: the children's boxes in their order,
 *          the dragged ones left out; x, y: the pointer, in board units; wraps: whether the layout
 *          goes on several lines
 * Returns: the slot a child dropped there takes, 0 to children.length: the count of children that
 *          come before the pointer in reading order
 */
export function slotAt(
  mode: number,
  children: readonly LayoutBox[],
  x: number,
  y: number,
  wraps = false,
): number {
  if (wraps && mode !== LAYOUT_GRID) {
    return slotInLines(mode, children, x, y);
  }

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

/** How far before the child that follows it a hidden child is kept, in board units: the step places
 * are stored by, so that the order still reads from where each is. */
export const HIDDEN_STEP = 1 / 32;

/**
 * HiddenSlot
 *
 * Usage:  where a hidden child stands among those shown: its index among the hidden ones, and how
 *         many of the shown come before it.
 */
export interface HiddenSlot {
  index: number;
  slot: number;
}

/**
 * hiddenSlots
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; shown: the boxes of the children shown, in their
 *          order; hidden: the hidden ones' places
 * Returns: the hidden ones in their order, each with its slot
 * Purpose: a hidden child leaves its slot and takes it back when it is shown
 *          (docs/specs/layers-and-modes.md, item 27): the layout keeps it a HIDDEN_STEP before the
 *          child that follows it (hiddenPlaces), where it is found here; one the layout has not
 *          placed yet is read where it lies
 */
export function hiddenSlots(
  mode: number,
  shown: readonly LayoutBox[],
  hidden: readonly { readonly x: number; readonly y: number }[],
): HiddenSlot[] {
  const column = mode === LAYOUT_COLUMN;
  const along = (box: { x: number; y: number }): number => (column ? box.y : box.x);
  const across = (box: { x: number; y: number }): number => (column ? box.x : box.y);
  const reach = (hidden.length + 0.5) * HIDDEN_STEP;

  return hidden
    .map((box, index) => {
      let slot = -1;
      let nearest = reach;

      shown.forEach((child, i) => {
        const before = along(child) - along(box);

        if (
          before > 0 &&
          before < nearest &&
          Math.abs(across(child) - across(box)) < HIDDEN_STEP / 2
        ) {
          slot = i;
          nearest = before;
        }
      });

      return { index, slot: slot < 0 ? slotAt(mode, shown, box.x, box.y) : slot };
    })
    .sort(
      (a, b) =>
        a.slot - b.slot ||
        along(hidden[a.index] ?? ORIGIN) - along(hidden[b.index] ?? ORIGIN) ||
        a.index - b.index,
    );
}

const ORIGIN = { x: 0, y: 0 };

/**
 * hiddenPlaces
 *
 * Args:    mode: a layout's mode, not LAYOUT_NONE; slots: the hidden children in their order, as
 *          how many of the shown come before each; shown: the boxes the layout gave those; frame:
 *          its own box
 * Returns: the place of each hidden child: HIDDEN_STEP before the one that follows it, hidden or
 *          not; the last ones after the last child's end, in the frame's corner when none is shown
 */
export function hiddenPlaces(
  mode: number,
  slots: readonly number[],
  shown: readonly LayoutBox[],
  frame: LayoutBox,
): { x: number; y: number }[] {
  const column = mode === LAYOUT_COLUMN;
  const moved = (box: { x: number; y: number }, by: number): { x: number; y: number } =>
    column ? { x: box.x, y: box.y + by } : { x: box.x + by, y: box.y };
  const last = shown[shown.length - 1];
  const end = last ? moved(last, column ? last.height : last.width) : frame;

  return slots.map((slot, k) => {
    const next = shown[slot];

    if (next) {
      const left = slots.filter((other, n) => n >= k && other === slot).length;
      return moved(next, -left * HIDDEN_STEP);
    }

    return moved(end, (k - slots.indexOf(slot) + 1) * HIDDEN_STEP);
  });
}

// The slot in a layout on several lines: after every line before the pointer's, then after the
// children of that line whose middle the pointer is past. A line starts where a child is not after
// the one before it
function slotInLines(mode: number, children: readonly LayoutBox[], x: number, y: number): number {
  const row = mode === LAYOUT_ROW;
  const [along, across] = row ? [x, y] : [y, x];
  let start = 0;

  while (start < children.length) {
    let end = start;
    let edge = -Infinity;
    let passed = 0;
    let last = -Infinity;

    for (const child of children.slice(start)) {
      const from = row ? child.x : child.y;

      if (end > start && from <= last) {
        break;
      }

      end += 1;
      last = from;
      edge = Math.max(edge, row ? child.y + child.height : child.x + child.width);
      passed += from + (row ? child.width : child.height) / 2 < along ? 1 : 0;
    }

    if (across <= edge || end === children.length) {
      return start + passed;
    }

    start = end;
  }

  return 0;
}
