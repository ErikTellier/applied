// What the inspector shows (docs/specs/inspector.md, Key functionality 1 to 5): from the bricks
// selected, their count and name, and for each property the value they all have, or `mixed`. A
// pure function, compared by value: a move or a resize of the bricks changes its Layout values
// alone (docs/specs/inspector-figma.md, item 2: W, H, X and Y). The
// strokes selected show their width and kind (docs/specs/pencil.md), and the Pencil's own card its
// settings while the tool is on.
import type { CellsState } from './grid-desk.js';
import { firstLine } from './first-line.js';
import { lookStateOf, type LookState } from './look-state.js';
import { HEAD_NONE, ROUTE_CURVED, ROUTE_ELBOW } from '@applied/contracts/arrow';
import {
  borderHalves,
  fontFamily,
  fontWeight,
  hasStrokeColor,
  textSizeCode,
  textUnits,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
  SHAPE_GRID,
} from '@applied/contracts/brick';
import { isGraphMode, LAYOUT_GRID, type Sizes } from '@applied/contracts/layout';
import { formatMore, parseMore, type Pin } from '@applied/contracts/layout-more';
import { frameRadius, freeLookOf, NO_LOOK } from '@applied/contracts/look';
import type { BrickFields } from '@applied/contracts/change';
import { parseStyle, type TextCase, type VerticalAlign } from '@applied/contracts/style-more';
import { STROKE_MEDIUM, STROKE_PEN, strokeLook } from '@applied/contracts/stroke';
import { pointsOf } from './stroke-shape.js';
import { linesOf, stylesOf, type LineStyle } from './rich-edits.js';
import { arrowDashOf, arrowTextPxOf, arrowWidthOf, type PageArrow } from './arrows.js';
import { lineColorOf } from './gpu-layout.js';
import { effectsStateOf, type EffectsState } from './effect-state.js';
import { formOf } from './inspector-edits.js';
import { frameMore, shownAlign } from './layout-edits.js';
import { pinnable } from './pin-edits.js';
import { inLayout, type LayoutParent, offersSize, shownSizes } from './layouts.js';
import {
  pictureStateOf,
  shadowStateOf,
  type PictureState,
  type ShadowState,
} from './shadow-edits.js';

/** What the Page row asks for (docs/specs/notebook.md, item 4): Move to new page, Open. */
export type PortalAction = 'make' | 'open';

/** A property's value shared by every brick selected, or `mixed` when they differ. */
export type Common<T> = T | 'mixed';

/**
 * InspectorState
 *
 * Usage:  what the inspector card shows; undefined when nothing is selected.
 * Fields:
 *   - count:     the bricks selected
 *   - name:      the name given to the one brick, else the first line of its text, "" for none; undefined for several
 *   - fill, border, dashed, textSize, align: each property's common value, or 'mixed'
 *   - color:     the colour every brick and arrow selected has, or 'mixed'
 *                (docs/specs/diamond-and-colours.md)
 *   - strokeColor: the colour the borders are drawn in, their own or their bricks', or 'mixed'
 *                (docs/specs/stroke-colour.md)
 *   - textColor: the texts' (and the arrows'), the pictures, which have none, left out
 *   - shape:     their common shape (SHAPE_RECTANGLE to SHAPE_DIAMOND), or 'mixed' (docs/specs/ellipse.md)
 *   - notes:     whether some brick is a note, which keeps its shape (the Shape row then hidden)
 *   - texts:     whether every brick is a free text, which has no fill, border nor shape
 *                (docs/specs/free-text.md: those sections then hidden)
 *   - frames:    whether every brick is a frame, which keeps its shape and its title on the left
 *                (docs/specs/frames.md: the Shape and Align rows then hidden)
 *   - bordered:  whether some brick has a border (the style then applies)
 *   - strokes:   whether every brick is a stroke, which has a colour, a width and a kind alone
 *                (docs/specs/pencil.md: the other sections then hidden)
 *   - strokeWidth, strokeKind: the strokes' common width's index and kind, or 'mixed'
 *   - images:    whether every brick is a picture, which has a border, a colour and an angle
 *                alone (docs/specs/images.md: its own sections then)
 *   - image:     the picture's hash when one picture alone is selected
 *   - icons:     whether every brick is an icon, which has a colour alone; its name is `name`
 *                (docs/specs/icon-library.md: its own sections then)
 *   - tables:    whether every brick is a small table (docs/specs/one-simple-app.md, item 21)
 *   - cells:     what the cells chosen of one table alone have, of all of them when none is
 *   - cards:     whether every brick is a page card, which has a fill alone (its colour) and
 *                opens its page (docs/specs/page-cards-tile.md)
 *   - angle:     the common angle of the bricks other than frames, in turns, or 'mixed'
 *                (docs/specs/rotation.md: the Angle row hidden when every brick is a frame)
 *   - portal:    the page (its region) of the one card selected alone, 0 otherwise: Open in
 *                place of Move to new page (docs/specs/notebook.md, item 4)
 */
export interface InspectorState {
  count: number;
  name: string | undefined;
  fill: Common<number>;
  color: Common<number>;
  strokeColor: Common<number>;
  textColor: Common<number>;
  border: Common<number>;
  /** The borders' common width, in units (docs/specs/free-values.md). */
  borderWidth: Common<number>;
  dashed: Common<boolean>;
  /** The texts' common size code (textSizeCode): a preset's index, or a size of its own. */
  textSize: Common<number>;
  /** The texts' common size, in units (docs/specs/free-values.md). */
  textPx: Common<number>;
  /** The texts' common family and weight, indexes in FONT_FAMILIES and FONT_WEIGHTS, and their line
   * height in percent of their size, 0 for Auto (docs/specs/typography.md). */
  fontFamily: Common<number>;
  fontWeight: Common<number>;
  lineHeight: Common<number>;
  align: Common<number>;
  shape: Common<number>;
  notes: boolean;
  texts: boolean;
  frames: boolean;
  bordered: boolean;
  strokes: boolean;
  strokeWidth: Common<number>;
  strokeKind: Common<number>;
  angle: Common<number>;
  images: boolean;
  image: string | undefined;
  icons: boolean;
  tables?: boolean;
  cells?: CellsState | undefined;
  cards: boolean;
  portal: number;
  /** The frames' layout, packed (docs/specs/container-layout.md, item 9): 0 for none, or for
   * anything but frames. */
  layout: Common<number>;
  /** What the frames' layout says past it (docs/specs/layouts-without-limits.md, step 4), without
   * what they ask of the frame they are in themselves; '' for none. */
  layoutMore: Common<string>;
  /** What the looks say past the columns (docs/specs/inspector-looks.md), '' for nothing. */
  styleMore: Common<string>;
  /** The same, as the sections show it. */
  looks?: LookState | undefined;
  /** The rectangles' corners' radius in units (PILL_RADIUS for a pill), slant and points in
   * percents of the height (docs/specs/shape-settings.md, item 8; free-values.md): shown when
   * every brick is a rectangle (the radius, for frames too), today's values otherwise. */
  radius: Common<number>;
  slant: Common<number>;
  points: Common<number>;
  /** Whether every brick is a rectangle, which takes corners, a slant and points. */
  rectangles: boolean;
  /** Whether every brick has corners to round: all rectangles, or all frames. */
  rounded: boolean;
  /** The Shape place's choice they all have (docs/specs/inspector-per-element.md, item 2): an
   * index in SHAPE_FORMS, -1 for an outline of its own, or 'mixed'; `boxes` whether every brick
   * is a rectangle, an ellipse or a diamond, the only ones it turns into one another. */
  form: Common<number>;
  boxes: boolean;
  /** The fills' common opacity, in percents; undefined when some brick takes none. */
  opacity: Common<number> | undefined;
  /** The Layout section (docs/specs/inspector-figma.md, item 2): the bricks' top-left corner
   * before their turn and their size, in units, each common or 'mixed'; a stroke's left out (it
   * has no Layout section), 0 when every brick is one. */
  x: Common<number>;
  y: Common<number>;
  width: Common<number>;
  height: Common<number>;
  /** How the sides are sized (docs/specs/frame-sizing.md, items 2 and 3), for a layout's children
   * and the frames with a layout: each side SIZING_FIXED to SIZING_FILL or 'mixed', and which of
   * them every brick may take, a bit each (1 << sizing). Undefined when some brick is neither. */
  sizing?: SizingState | undefined;
  /** What they ask of their layout (docs/specs/layouts-without-limits.md, step 4): for the same
   * bricks as `sizing`. */
  child?: ChildState | undefined;
  /** Whether the bricks are absolute in their layout frames (docs/specs/layouts-without-limits.md,
   * item 8), X and Y then counted from their frame's corner; undefined unless each is in one. */
  absolute?: Common<boolean> | undefined;
  /** What the bricks follow of their frames, across and down (docs/specs/inspector-looks.md, item
   * 18); undefined unless each is a child no layout places. */
  pinAcross?: Common<Pin> | undefined;
  pinDown?: Common<Pin> | undefined;
  /** Whether the frames cut what they hold to their outline (docs/specs/layouts-without-limits.md,
   * item 12); undefined unless each is a frame. */
  clip?: Common<boolean> | undefined;
  /** Whether W and H keep their ratio by default: a picture's and an icon's do. */
  ratio: boolean;
  /** Whether the free texts' width follows their text (Auto) rather than being set by hand;
   * false for anything but free texts. */
  autoWidth: Common<boolean>;
  /** The Lines row's state (docs/specs/rich-text.md, item 5): each style pressed when every line
   * has it; undefined when some brick has no text to style. While a text is written, its lines
   * under the caret. */
  lineStyles?: Record<LineStyle, boolean> | undefined;
  /** What the texts have past their font (docs/specs/inspector-looks.md, items 13 to 17); undefined
   * when some brick takes none of it: a frame's title, a card's name, a brick without a text. */
  lettering?: LetteringState | undefined;
  /** The shadows (docs/specs/shadow-and-image-fill.md): undefined when no brick takes one. */
  shadow?: ShadowState | undefined;
  /** Their effects, that shadow the first (docs/specs/inspector-looks.md, item 9): undefined when
   * no brick takes one. */
  effects?: EffectsState | undefined;
  /** The picture filling the boxes (docs/specs/shadow-and-image-fill.md): undefined when none is
   * filled with one. */
  picture?: PictureState | undefined;
}

/** A text's letter spacing in percent (0 for none), its case, its place (the middle unless it is
 * given another) and its lines at most (0 for all). */
export interface LetteringState {
  spacing: Common<number>;
  case: Common<TextCase | 'typed'>;
  vertical: Common<VerticalAlign>;
  lines: Common<number>;
}

/** The W and H fields' menus, see InspectorState.sizing. */
export interface SizingState {
  width: Common<number>;
  height: Common<number>;
  widthOffers: number;
  heightOffers: number;
}

/**
 * ChildState
 *
 * Usage:  what a layout's children and the frames with a layout ask of it.
 * Fields:
 *   - minWidth to maxHeight: the sides they stay within, 0 for none
 *   - align:                 ALIGN_FRAME to ALIGN_FILL; left out unless each is in a Column, a Row
 *                            or a Grid
 *   - spanColumns, spanRows: the cells they take; left out unless each is in a Grid
 */
export interface ChildState {
  minWidth: Common<number>;
  maxWidth: Common<number>;
  minHeight: Common<number>;
  maxHeight: Common<number>;
  align?: Common<number>;
  spanColumns?: Common<number>;
  spanRows?: Common<number>;
}

// The most bricks whose layout frames are looked for at a selection: each is a search
const MOST_SIZED = 100;

/**
 * sizingStateOf
 *
 * Args:    bricks: the bricks selected; parentOf: the layout frame a brick is a child of
 * Returns: their sides' sizings and those they may all take; undefined when one is neither a
 *          layout's child nor a frame with a layout, or past MOST_SIZED
 */
export function sizingStateOf(
  bricks: readonly { key: string; fields: BrickFields }[],
  parentOf: (key: string) => LayoutParent | undefined,
): SizingState | undefined {
  if (bricks.length === 0 || bricks.length > MOST_SIZED) {
    return undefined;
  }

  const sizes: Sizes[] = [];
  const offers = { width: 7, height: 7 };

  for (const { key, fields } of bricks) {
    const parent = fields.shape === SHAPE_STROKE ? undefined : parentOf(key);

    if (!inLayout(fields, parent)) {
      return undefined;
    }

    sizes.push(shownSizes(fields, parent));

    for (const axis of ['width', 'height'] as const) {
      for (const sizing of [SIZING_FIXED, SIZING_HUG, SIZING_FILL]) {
        if (!offersSize(fields, parent, axis, sizing)) {
          offers[axis] &= ~(1 << sizing);
        }
      }
    }
  }

  return {
    width: common(sizes.map((size) => size.width)),
    height: common(sizes.map((size) => size.height)),
    widthOffers: offers.width,
    heightOffers: offers.height,
  };
}

/**
 * childStateOf
 *
 * Args:    bricks: the bricks selected; parentOf: the layout frame a brick is a child of
 * Returns: what they ask of their layout; undefined when sizingStateOf is
 */
export function childStateOf(
  bricks: readonly { key: string; fields: BrickFields }[],
  parentOf: (key: string) => LayoutParent | undefined,
): ChildState | undefined {
  if (bricks.length === 0 || bricks.length > MOST_SIZED) {
    return undefined;
  }

  const read = bricks.map(({ key, fields }) => ({
    fields,
    more: parseMore(fields.layoutMore),
    parent: fields.shape === SHAPE_STROKE ? undefined : parentOf(key),
  }));

  if (!read.every(({ fields, parent }) => inLayout(fields, parent))) {
    return undefined;
  }

  const aligns = read.flatMap(({ fields, parent }) =>
    parent && !isGraphMode(parent.mode) ? [shownAlign(fields, parent)] : [],
  );

  return {
    minWidth: common(read.map(({ more }) => more.minWidth ?? 0)),
    maxWidth: common(read.map(({ more }) => more.maxWidth ?? 0)),
    minHeight: common(read.map(({ more }) => more.minHeight ?? 0)),
    maxHeight: common(read.map(({ more }) => more.maxHeight ?? 0)),
    ...(aligns.length === read.length ? { align: common(aligns) } : {}),
    ...(read.every(({ parent }) => parent?.mode === LAYOUT_GRID)
      ? {
          spanColumns: common(read.map(({ more }) => more.spanColumns ?? 1)),
          spanRows: common(read.map(({ more }) => more.spanRows ?? 1)),
        }
      : {}),
  };
}

/**
 * placeStateOf
 *
 * Args:    bricks: the bricks selected; frameOf: the fields of the frame a brick is in; origin: the
 *          page's, where its X and Y count from
 * Returns: whether they are absolute in their layout frames (`absolute`, left out unless each is a
 *          child a layout may place), their common place, from the frame's corner for one that is, and
 *          their pins, left out unless each is a child no layout places
 */
export function placeStateOf(
  bricks: readonly { key: string; fields: BrickFields }[],
  frameOf: (key: string) => BrickFields | undefined,
  origin: { x: number; y: number },
): Pick<InspectorState, 'absolute' | 'pinAcross' | 'pinDown'> &
  Partial<Record<'x' | 'y', Common<number>>> {
  const placed = bricks.filter(({ fields }) => fields.shape !== SHAPE_STROKE);

  if (placed.length === 0) {
    return {};
  }

  const frames = placed.length > MOST_SIZED ? [] : placed.map(({ key }) => frameOf(key));
  const laid =
    frames.length === placed.length &&
    placed.length === bricks.length &&
    frames.every((frame) => (frame?.layout ?? 0) !== 0) &&
    placed.every(({ fields }) => !fields.locked);
  const pinned =
    frames.length === bricks.length &&
    placed.every(({ fields }, i) => !fields.locked && pinnable(fields, frames[i]))
      ? placed.map(({ fields }) => parseMore(fields.layoutMore).pins)
      : undefined;
  const from = (axis: 'x' | 'y'): Common<number> =>
    common(
      placed.map(
        ({ fields }, i) =>
          fields[axis] - ((fields.absolute === true ? frames[i] : undefined) ?? origin)[axis],
      ),
    );

  return {
    x: from('x'),
    y: from('y'),
    ...(laid ? { absolute: common(placed.map(({ fields }) => fields.absolute === true)) } : {}),
    ...(pinned
      ? {
          pinAcross: common(pinned.map((pins) => pins?.[0] ?? 'start')),
          pinDown: common(pinned.map((pins) => pins?.[1] ?? 'start')),
        }
      : {}),
  };
}

// The value every one has, or 'mixed'
function common<T>(values: readonly T[]): Common<T> {
  const [first] = values;
  return values.every((value) => value === first) ? (first as T) : 'mixed';
}

/**
 * inspectorStateOf
 *
 * Args:    bricks: the fields of the bricks selected (those the page holds); arrows: the arrows
 *          selected with them, whose colour the Colour section shows and sets too
 * Returns: what the inspector shows, undefined for none
 */
export function inspectorStateOf(
  bricks: readonly BrickFields[],
  arrows: readonly PageArrow[] = [],
): InspectorState | undefined {
  if (bricks.length === 0) {
    return undefined;
  }

  return {
    count: bricks.length,
    name:
      bricks.length === 1
        ? ([bricks[0]?.name, firstLine(bricks[0]?.text ?? '').trim()].find(Boolean) ?? '')
        : undefined,
    fill: common(bricks.map((brick) => brick.fill)),
    color: common([...bricks.map((brick) => brick.color), ...arrows.map((arrow) => arrow.color)]),
    ...coloursOf(bricks, arrows),
    border: common(bricks.map((brick) => brick.border)),
    // In units, a half unit apart (docs/specs/free-values.md)
    borderWidth: common(bricks.map((brick) => borderHalves(brick.border, brick.borderWidth) / 2)),
    dashed: common(bricks.map((brick) => brick.dashed)),
    // The size code: a preset's index, or a size of its own, which presses no preset; and the
    // size in units (docs/specs/free-values.md)
    textSize: common(bricks.map((brick) => textSizeCode(brick.textSize, brick.textPx))),
    textPx: common(bricks.map((brick) => textUnits(textSizeCode(brick.textSize, brick.textPx)))),
    fontFamily: common(bricks.map((brick) => fontFamily(brick.font ?? 0))),
    fontWeight: common(bricks.map((brick) => fontWeight(brick.font ?? 0))),
    lineHeight: common(bricks.map((brick) => brick.lineHeight ?? 0)),
    align: common(bricks.map((brick) => brick.align)),
    shape: common(bricks.map((brick) => brick.shape)),
    form: common(bricks.map(formOf)),
    boxes: bricks.every(
      ({ shape, width, height }) => formOf({ shape, width, height, look: NO_LOOK }) >= 0,
    ),
    notes: bricks.some((brick) => brick.shape === SHAPE_NOTE),
    texts: bricks.every((brick) => brick.shape === SHAPE_TEXT),
    frames: bricks.every((brick) => brick.shape === SHAPE_FRAME),
    bordered: bricks.some((brick) => brick.border > 0),
    strokes: bricks.every((brick) => brick.shape === SHAPE_STROKE),
    ...strokesLook(bricks.filter((brick) => brick.shape === SHAPE_STROKE)),
    angle: common(
      bricks.filter((brick) => brick.shape !== SHAPE_FRAME).map((brick) => brick.angle),
    ),
    images: bricks.every((brick) => brick.shape === SHAPE_IMAGE),
    image: bricks.length === 1 && bricks[0]?.shape === SHAPE_IMAGE ? bricks[0].image : undefined,
    icons: bricks.every((brick) => brick.shape === SHAPE_ICON),
    ...(bricks.every((brick) => brick.shape === SHAPE_GRID) ? { tables: true } : {}),
    cards: bricks.every((brick) => brick.shape === SHAPE_CARD),
    layout: bricks.every((brick) => brick.shape === SHAPE_FRAME && (brick.inside ?? 0) === 0)
      ? common(bricks.map((brick) => brick.layout ?? 0))
      : 0,
    layoutMore: common(
      // Most have none: nothing to read then
      bricks.map(({ layoutMore }) =>
        layoutMore ? formatMore(frameMore(parseMore(layoutMore))) : '',
      ),
    ),
    styleMore: common(bricks.map((brick) => brick.styleMore ?? '')),
    looks: lookStateOf(bricks),
    portal: bricks.length === 1 && bricks[0]?.shape === SHAPE_CARD ? (bricks[0].inside ?? 0) : 0,
    ...looksOf(bricks),
    ...boxesOf(bricks),
    lineStyles: bricks.some((brick) => TEXTLESS.has(brick.shape))
      ? undefined
      : stylesOf(bricks.flatMap((brick) => linesOf(brick))),
    lettering: letteringOf(bricks),
    shadow: shadowStateOf(bricks),
    effects: effectsStateOf(bricks),
    picture: pictureStateOf(bricks),
  };
}

// The Stroke's and the Text's colours (docs/specs/stroke-colour.md): the borders drawn, or those
// that would be when none is, and the texts'; a selection without any of them has its bricks' colour
function coloursOf(
  bricks: readonly BrickFields[],
  arrows: readonly PageArrow[],
): { strokeColor: Common<number>; textColor: Common<number> } {
  const able = bricks.filter((brick) => hasStrokeColor(brick.shape) || brick.shape === SHAPE_IMAGE);
  const drawn = able.filter((brick) => brick.border > 0);
  const lined = [drawn, able, bricks].find((some) => some.length > 0) ?? bricks;
  const written = [...bricks.filter((brick) => brick.shape !== SHAPE_IMAGE), ...arrows];

  return {
    strokeColor: common(lined.map(lineColorOf)),
    textColor: common((written.length > 0 ? written : bricks).map(({ color }) => color)),
  };
}

// The Layout section's values: the bricks' boxes, the strokes' left out
function boxesOf(bricks: readonly BrickFields[]): {
  x: Common<number>;
  y: Common<number>;
  width: Common<number>;
  height: Common<number>;
  ratio: boolean;
  autoWidth: Common<boolean>;
} {
  const boxed = bricks.filter((brick) => brick.shape !== SHAPE_STROKE);
  const of = (read: (brick: BrickFields) => number): Common<number> =>
    boxed.length === 0 ? 0 : common(boxed.map(read));

  return {
    x: of((brick) => brick.x),
    y: of((brick) => brick.y),
    width: of((brick) => brick.width),
    height: of((brick) => brick.height),
    ratio: bricks.every((brick) => brick.shape === SHAPE_IMAGE || brick.shape === SHAPE_ICON),
    autoWidth: bricks.every((brick) => brick.shape === SHAPE_TEXT)
      ? common(bricks.map((brick) => !brick.handSized))
      : false,
  };
}

// The shapes with no text to style
const TEXTLESS: ReadonlySet<number> = new Set([SHAPE_STROKE, SHAPE_IMAGE, SHAPE_ICON, SHAPE_GRID]);

// What the texts have past their font, none when some brick has none of it
function letteringOf(bricks: readonly BrickFields[]): LetteringState | undefined {
  if (
    bricks.some(({ shape }) => TEXTLESS.has(shape) || shape === SHAPE_FRAME || shape === SHAPE_CARD)
  ) {
    return undefined;
  }

  // Each distinct style once: most selections have one, or none
  const styles = [...new Set(bricks.map((brick) => brick.styleMore))].map(parseStyle);

  return {
    spacing: common(styles.map((style) => style.spacing ?? 0)),
    case: common(styles.map((style) => style.case ?? 'typed')),
    vertical: common(styles.map((style) => style.vertical ?? 'middle')),
    lines: common(styles.map((style) => style.lines ?? 0)),
  };
}

// The shapes whose fill may be seen through (lookRule)
const FILLED: ReadonlySet<number> = new Set([
  SHAPE_RECTANGLE,
  SHAPE_ELLIPSE,
  SHAPE_DIAMOND,
  SHAPE_NOTE,
  SHAPE_FRAME,
]);

// The bricks' common outline (a frame's corners) and opacity (docs/specs/shape-settings.md, item 8)
function looksOf(bricks: readonly BrickFields[]): {
  radius: Common<number>;
  slant: Common<number>;
  points: Common<number>;
  rectangles: boolean;
  rounded: boolean;
  opacity: Common<number> | undefined;
  clip?: Common<boolean>;
} {
  const rectangles = bricks.every((brick) => brick.shape === SHAPE_RECTANGLE);
  const frames = bricks.every((brick) => brick.shape === SHAPE_FRAME);
  const looks = bricks.map((brick) => freeLookOf(brick.look ?? NO_LOOK));

  return {
    rectangles,
    rounded: rectangles || frames,
    ...(frames ? { clip: common(bricks.map((brick) => brick.clip === true)) } : {}),
    radius: rectangles
      ? common(looks.map((look) => look.radius))
      : frames
        ? common(looks.map((look) => frameRadius(look.radius)))
        : 8,
    slant: rectangles ? common(looks.map((look) => look.slant)) : 0,
    points: rectangles ? common(looks.map((look) => look.points)) : 0,
    opacity: bricks.every((brick) => FILLED.has(brick.shape))
      ? common(looks.map((look) => look.opacity))
      : undefined,
  };
}

// The strokes' common width and kind, read from their points' header
function strokesLook(strokes: readonly BrickFields[]): {
  strokeWidth: Common<number>;
  strokeKind: Common<number>;
} {
  if (strokes.length === 0) {
    return { strokeWidth: STROKE_MEDIUM, strokeKind: STROKE_PEN };
  }

  const looks = strokes.map((stroke) => strokeLook(pointsOf(stroke.points)));

  return {
    strokeWidth: common(looks.map((look) => look.width)),
    strokeKind: common(looks.map((look) => look.kind)),
  };
}

/**
 * PencilInspectorState
 *
 * Usage:  what the inspector card shows while the Pencil is on (docs/specs/pencil.md): the colour,
 * the width's index and the kind its next line takes.
 */
interface PencilInspectorState {
  kind: 'pencil';
  color: number;
  width: number;
  strokeKind: number;
}

/**
 * ArrowInspectorState
 *
 * Usage:  what the inspector card shows for arrows selected without bricks (docs/specs/arrows.md,
 * Key functionality 10).
 * Fields:
 *   - kind:   'arrows'
 *   - count:  the arrows selected
 *   - lines:  whether every one is a line (no head)
 *   - width, dashed, start, end, route: each one's common value, or 'mixed' (width: their lines',
 *             in board units; dashed: LINE_SOLID, LINE_DASHED or LINE_DOTTED; start, end: that
 *             end's head, HEAD_NONE to HEAD_ZERO_OR_MANY; route: ROUTE_ELBOW to ROUTE_CURVED,
 *             docs/specs/arrow-heads-and-curves.md)
 *   - shaped: whether one at least has a route shaped by hand (docs/specs/arrow-shaping.md)
 *   - textPx: their labels' common size in board units, or 'mixed' (docs/specs/arrow-text.md,
 *             docs/specs/arrow-free-values.md)
 *   - color:  their common colour, or 'mixed' (docs/specs/diamond-and-colours.md)
 */
export interface ArrowInspectorState {
  kind: 'arrows';
  count: number;
  lines: boolean;
  width: Common<number>;
  dashed: Common<number>;
  start: Common<number>;
  end: Common<number>;
  route: Common<number>;
  shaped: boolean;
  textPx: Common<number>;
  color: Common<number>;
  /** Whether the free end follows the anchored one (docs/specs/free-anchors.md, item 3); left
   * out unless every arrow has exactly one end anchored. */
  follows?: Common<boolean> | undefined;
}

/**
 * GroupingState
 *
 * Usage:  what the inspector shows of groups (docs/specs/groups.md): "Group · Ctrl+G" for several
 *         objects, "Ungroup · Ctrl+Shift+G" and the count of what it holds for a group.
 */
export interface GroupingState {
  grouping?: 'group' | 'ungroup' | undefined;
  groupSummary?: string | undefined;
  /** Whether the selection holds a locked object (docs/specs/lock.md): the look rows hidden,
   * Unlock shown. */
  locked?: boolean | undefined;
  /** Whether all of the selection is hidden on its own (docs/specs/layers-and-modes.md): its menu
   * then offers Show. */
  hidden?: boolean | undefined;
}

/** What the inspector card shows: for bricks, for arrows alone, or the Pencil's settings. */
export type ShownInspector =
  (InspectorState & GroupingState) | (ArrowInspectorState & GroupingState) | PencilInspectorState;

/**
 * groupSummary
 *
 * Args:    boxes, strokes, arrows: how many of each a group holds
 * Returns: the count the inspector shows under "Group", such as "2 boxes, 1 arrow"
 */
export function groupSummary(boxes: number, strokes: number, arrows: number): string {
  const parts: [number, string, string][] = [
    [boxes, 'box', 'boxes'],
    [strokes, 'stroke', 'strokes'],
    [arrows, 'arrow', 'arrows'],
  ];

  return parts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${String(count)} ${count === 1 ? one : many}`)
    .join(', ');
}

/**
 * arrowInspectorStateOf
 *
 * Args:    arrows: the fields of the arrows selected
 * Returns: what the inspector shows for them, undefined for none
 */
export function arrowInspectorStateOf(
  arrows: readonly PageArrow[],
): ArrowInspectorState | undefined {
  if (arrows.length === 0) {
    return undefined;
  }

  return {
    kind: 'arrows',
    count: arrows.length,
    lines: arrows.every((arrow) => arrow.startHead === HEAD_NONE && arrow.endHead === HEAD_NONE),
    width: common(arrows.map(arrowWidthOf)),
    dashed: common(arrows.map(arrowDashOf)),
    start: common(arrows.map((arrow) => arrow.startHead)),
    end: common(arrows.map((arrow) => arrow.endHead)),
    route: common(arrows.map((arrow) => arrow.route)),
    // "Auto route" shows on a shaped elbow and on a curve with points; a straight arrow has none
    shaped: arrows.some(
      (arrow) =>
        arrow.bends.length > 0 && (arrow.route === ROUTE_ELBOW || arrow.route === ROUTE_CURVED),
    ),
    textPx: common(arrows.map(arrowTextPxOf)),
    color: common(arrows.map((arrow) => arrow.color)),
    ...followsOf(arrows),
  };
}

// The "Follows its brick" row's value, for arrows each with exactly one end anchored
function followsOf(arrows: readonly PageArrow[]): { follows?: Common<boolean> } {
  const held = (end: PageArrow['start']): boolean =>
    end.brick !== null || (end.arrow !== undefined && end.arrow !== null);
  const one = arrows.every((arrow) => held(arrow.start) !== held(arrow.end));

  return one
    ? {
        follows: common(
          arrows.map((arrow) => (held(arrow.start) ? arrow.end : arrow.start).carried === true),
        ),
      }
    : {};
}

/**
 * sameInspectorState
 *
 * Args:    a, b: two states
 * Returns: whether they show the same
 */
export function sameInspectorState(
  a: ShownInspector | undefined,
  b: ShownInspector | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }

  // Plain values, records and lists, the fills' stops the deepest: the same keys with the same values
  // show the same
  return sameRecord(
    a as unknown as Record<string, unknown>,
    b as unknown as Record<string, unknown>,
  );
}

// Two records, or lists, with the same keys and values; those inside compared alike
function sameRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const left = a[key];
      const right = b[key];

      if (
        left !== right &&
        typeof left === 'object' &&
        left !== null &&
        typeof right === 'object' &&
        right !== null
      ) {
        return sameRecord(left as Record<string, unknown>, right as Record<string, unknown>);
      }

      return left === right;
    })
  );
}

/**
 * InspectorStore
 *
 * Usage:  what the inspector card shows, undefined while it is hidden; `get` and `subscribe`
 *         fit useSyncExternalStore; `set` notifies only when what it shows changes.
 */
export class InspectorStore {
  private state: ShownInspector | undefined;
  private readonly listeners = new Set<() => void>();

  readonly get = (): ShownInspector | undefined => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: ShownInspector | undefined): void {
    if (sameInspectorState(this.state, next)) {
      return;
    }

    this.state = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
