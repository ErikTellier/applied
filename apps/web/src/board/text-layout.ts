// A brick's text laid out in its box (docs/specs/brick.md, Key functionality 1): a line break
// starts a line (docs/specs/text-editing.md, Key functionality 4), each line wrapped at word
// boundaries within the padding, the lines that do not fit cut, the last one ending in "…"; and
// the height a text needs to show every line. The lines are placed by whoever draws them, centred,
// left or right in the room this gives (docs/specs/free-text.md); this says which lines, and how
// tall they stand. An ellipse's text (docs/specs/ellipse.md) lies in the
// rectangle inscribed in it, of the same centre, its box's sides divided by √2. And the box a
// brick that follows its text grows to, so the text never overflows it (docs/specs/note.md). And an
// arrow's label (docs/specs/arrow-text.md): its lines wrapped at LABEL_MAX_WIDTH, its box as wide
// as its longest line. And a free text's box: as wide as its longest line unless sized by hand,
// as tall as its lines, a smaller padding so its text sits where it was clicked. And a frame's
// title (docs/specs/frames.md): one line above the frame's top-left corner, left-aligned, never
// wrapped, cut with "…" at the frame's width. A rich text (docs/specs/rich-text.md) is laid out
// line by line, each in its face and size: a title one size up and centred, a bullet with a
// hanging indent, a divider half a line tall; its rows say where each line lies. A text has a family
// and a weight, and a line height of its own (docs/specs/typography.md): its lines are measured in
// its face, as tall as its ratio says; a frame's title, one line, takes the face alone. A look may ask
// more of a text (docs/specs/inspector-looks.md, items 13 to 17; text-looks.ts): space between its
// letters, capitals, its place from top to bottom, and the most lines it shows.
import {
  FORMULA_COLOR,
  isCheckLine,
  LINE_BULLET,
  LINE_DIVIDER,
  LINE_DONE,
  LINE_FORMULA,
  LINE_NAME,
  LINE_RESULT,
  LINE_SET,
  LINE_TITLE,
  linkWords,
  parseLines,
  type RichLine,
  RUN_MARK,
  SET_MARK,
  splitRuns,
  type TextRun,
  untoned,
  withoutRuns,
  writeRun,
} from '@applied/contracts/rich-text';
import { fitSet, readSet, SET_LEAST, type SetFormula } from '@applied/contracts/set-formula';
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  FRAME_TITLE_GAP,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  MIN_TEXT_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_GRID,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
  textSizeUp,
  textUnits,
  MAX_TEXT_UNITS,
} from '@applied/contracts/brick';
import { FIGURE_NONE, figureOf, figureTextBox } from '@applied/contracts/look';
import { NO_STYLE, type StyleMore } from '@applied/contracts/style-more';
import { readGrid } from '@applied/contracts/grid';
import { drawGrid, gridFace, type GridPlaces, type GridRect, placeGrid } from './grid-layout.js';
import { codeOf, holdsPlot, holdsSurface } from './plot-code.js';
import type { PlotArea, PlotWords } from './plots.js';
import { faceOf, MATH_FACE, mediumOf, PLOT_FACE, SURFACE_FACE } from './text-faces.js';
import { drawnCase, placedDown, spacedMeasure } from './text-looks.js';

/** The space between a brick's edge and its text, in board units. */
export const TEXT_PADDING = 12;

// What that space becomes, the widest first, where a text would be cut otherwise: "MR" in a circle
// of 24 (docs/specs/layouts-without-limits.md, item 4)
const TIGHT_PADDINGS = [8, 4, 2] as const;
const LEAST_PADDING = 2;

/** The space between a free text's edge and its text, in board units (docs/specs/free-text.md). */
export const FREE_TEXT_PADDING = 4;

/** A line's height, as a share of the text's size (20 units for size M, 14). */
export const LINE_HEIGHT_RATIO = 20 / 14;

/**
 * lineRatio
 *
 * Args:    lineHeight: a brick's or an arrow's line height, in percent of its size, 0 for the default
 * Returns: a line's height, as a share of the text's size (docs/specs/typography.md)
 */
export function lineRatio(lineHeight: number): number {
  return lineHeight === 0 ? LINE_HEIGHT_RATIO : lineHeight / 100;
}

/**
 * The widest a brick grows to fit its text's lines, in board units; past it the text wraps and the
 * brick grows downward (docs/specs/note.md). A brick already wider keeps its width.
 */
export const FIT_MAX_WIDTH = 400;

/** The same for a block that shows a formula (docs/specs/formulas-for-people.md, item 37). */
const SET_MAX_WIDTH = 1200;

// A formula's size beside its text's, and the space over and under it together, as a share of the text's
// (lettering.rs, SET_SIZE and SET_SPACE)
const SET_SIZE = 1.2;
const SET_SPACE = 0.5;

// A formula's size among the words, as a share of theirs; the least space over and under it; the room kept for
// what is glued to it, a comma or a "…"; and how far their baseline is under their line's middle, about
// (lettering.rs, RUN_SIZE to RUN_DROP)
const RUN_SIZE = 1.1;
const RUN_GAP = 0.12;
const RUN_BESIDE = 1;
const RUN_DROP = 0.35;

/** The widest an arrow's label grows before it wraps, in board units (docs/specs/arrow-text.md). */
export const LABEL_MAX_WIDTH = 200;

// The most lines a label shows
const LABEL_MAX_LINES = 500;

/** Below this height on the screen, in pixels, a text is not drawn: a smudge, not a text. */
export const TEXT_MIN_PIXELS = 3;

const ELLIPSIS = '…';

// A line break, as a text field writes it (Enter)
const LINE_BREAK = '\n';

/**
 * Measure
 *
 * Usage:  the width of a string at a font size of 1 board unit (so `size × measure(s)` at `size`),
 * in a face (text-faces.ts; Inter regular when left out).
 */
export type Measure = (text: string, face?: number) => number;

/** A bullet's mark, drawn at the start of a bullet line (docs/specs/rich-text.md). */
export const BULLET = '•';

/** The side of a checkbox's square, and where its line's text starts, as shares of its size
 * (docs/specs/one-simple-app.md, item 23; lettering.rs has them too). */
export const CHECK_SIDE = 1.1;
export const CHECK_INDENT = 1.75;

/** What a link to a page, an object or a value stands on (the same spec, item 24), as shares of its words' size: the
 * space on each side of them, and its height. */
export const LINK_PAD = 0.3;
export const LINK_TALL = 1.4;

/** A divider's rule, its thickness in board units (docs/specs/rich-text.md). */
export const DIVIDER_THICKNESS = 1.5;

/**
 * A line's underline and the rule through it (docs/specs/inspector-looks.md, item 16), as shares of
 * its size: the underline's top below the baseline, the other's middle above it, and their
 * thickness, a board unit at least, as the browser draws them.
 */
export const UNDERLINE_DROP = 0.12;
export const STRIKE_RISE = 0.3;
export const RULE_SHARE = 1 / 14;

/**
 * ruleThickness
 *
 * Args:    fontSize: a line's size, in board units
 * Returns: how thick its underline is, in board units
 */
export const ruleThickness = (fontSize: number): number => Math.max(fontSize * RULE_SHARE, 1);

/**
 * RowPart
 *
 * Usage:  a part of a row that holds formulas (docs/specs/formulas-for-people.md, item 35): words, or a formula with its
 *         letters and rules and the size they are drawn at (`text` as it was typed); where it starts from the
 *         row's own text, in board units, and its width.
 */
export interface RowPart {
  text: string;
  x: number;
  width: number;
  size: number;
  set?: SetFormula | undefined;
  /** For a link, `text` being the words it shows: whether it is a web address, and whether what it led to is gone. */
  link?: { web: boolean; gone: boolean } | undefined;
}

/**
 * TextRow
 *
 * Usage:  a rich text's displayed line (docs/specs/rich-text.md): its characters, face and font
 * size; its top from the block's top and its height, in board units; its indent (a bullet's text
 * starts past its mark), whether it draws the bullet's mark, whether it is a divider (a rule, no
 * characters), whether it is centred (a title), whether a rule lies under it or
 * through it, and its width (indent included).
 */
export interface TextRow {
  text: string;
  face: number;
  fontSize: number;
  top: number;
  height: number;
  indent: number;
  bullet: boolean;
  /** Whether its checkbox is ticked; none when left out. */
  check?: boolean | undefined;
  /** For a row of a checkbox's line: the width of the widest of the neighbouring ones, which start together. */
  across?: number | undefined;
  divider: boolean;
  centred: boolean;
  underline: boolean;
  strike: boolean;
  width: number;
  /** The colour of its own it is drawn in, an index in BRICK_COLORS (a formula's grey); its brick's
   * when left out. */
  color?: number | undefined;
  /** The letters and rules of a formula set as on paper, for a size of 1 (`text` as it was typed). */
  set?: SetFormula | undefined;
  /** The words and the formulas of a row that has some among them, and how far down its words' own line starts:
   * a tall formula makes its row taller, above its words and under them. */
  parts?: RowPart[] | undefined;
  lead?: number | undefined;
  /** The height of its words' own line; the row's when it has no formula. */
  band?: number | undefined;
  /** A plot's numbers (plots.ts), each its text, where it starts and its middle, from the row's top-left
   * corner, the row being as wide as its room. */
  marks?: readonly { text: string; x: number; y: number }[] | undefined;
}

/**
 * TextLayout
 *
 * Usage:  a text ready to draw: its lines, its font size and line height, in board units; its
 * alignment and the room's width its lines are aligned in (0 for an arrow's label, centred on its
 * point); how far below the box's centre the lines' centre lies (0 but for a frame's title, above
 * the frame, a figure's, and a text set at its box's top or bottom).
 */
export interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  align: number;
  room: number;
  offsetY: number;
  /** The face a plain text's lines are drawn in (text-faces.ts); Inter 400 when left out. */
  face?: number | undefined;
  /** The space after each letter but a line's last, as a share of its size; none when left out. */
  spacing?: number | undefined;
  /** A rich text's rows, `lines` their texts; undefined for a plain text. */
  rows?: TextRow[] | undefined;
  /** The space kept between its shape's text box and the text (negative for a line wider). */
  padding?: number | undefined;
  /** A small table's fills, then its lines, drawn under its words (grid-layout.ts), from its brick's centre and within its
   * border, whose width it is given in board units. */
  rects?: ((border: number) => readonly GridRect[]) | undefined;
  /** The rows' height together, in board units: a rich text's block. */
  blockHeight?: number | undefined;
}

/**
 * blockHeightOf
 *
 * Args:    layout: a text laid out
 * Returns: the height its lines take together, in board units
 */
export function blockHeightOf(layout: TextLayout): number {
  return layout.blockHeight ?? layout.lines.length * layout.lineHeight;
}

/**
 * rowStart
 *
 * Args:    row: a rich text's row; centreX: the middle of the room; layout: its text's
 * Returns: where the row starts, its indent included: a title centred, another as the text's
 *          alignment places it
 */
export function rowStart(row: TextRow, centreX: number, layout: TextLayout): number {
  return row.centred
    ? centreX - row.width / 2
    : lineStart(row.across ?? row.width, centreX, layout);
}

/**
 * The highest a frame's title reaches above it, in board units: a line of the largest size and
 * its gap, a unit over (docs/specs/frames.md). A title, one line, takes no line height of its own.
 */
export const TITLE_REACH = Math.ceil(MAX_TEXT_UNITS * LINE_HEIGHT_RATIO + FRAME_TITLE_GAP) + 1;

/** A frame's title is drawn at least this high on the screen, in CSS pixels (docs/specs/text-sharpness.md). */
export const TITLE_MIN_PX = 11;

/** The most a frame's title grows to stay TITLE_MIN_PX high: further out, it shrinks again. */
export const TITLE_MAX_GROWTH = 4;

/**
 * titleGrowth
 *
 * Args:    textSize: a frame's title's size, an index in TEXT_SIZES; scale: the view's zoom
 * Returns: how much its title is drawn larger than its size, about its bottom-left corner, so
 *          that it stays TITLE_MIN_PX high on the screen: 1 when it is already, TITLE_MAX_GROWTH
 *          at most (docs/specs/text-sharpness.md)
 */
export function titleGrowth(textSize: number, scale: number): number {
  const shown = textSizeOf(textSize) * scale;

  return shown <= 0 ? 1 : Math.min(Math.max(TITLE_MIN_PX / shown, 1), TITLE_MAX_GROWTH);
}

/**
 * titleBox
 *
 * Args:    x, y, width: a frame's top-left corner and width; textSize: its title's size, an index
 *          in TEXT_SIZES; growth: how much the title is drawn larger (titleGrowth), 1 by default
 * Returns: the box its title's line lies in, in board units: as wide as the frame, one line high
 * (grown), ending FRAME_TITLE_GAP above it (docs/specs/frames.md)
 */
export function titleBox(
  x: number,
  y: number,
  width: number,
  textSize: number,
  growth = 1,
): { x: number; y: number; width: number; height: number } {
  const height = textSizeOf(textSize) * LINE_HEIGHT_RATIO * growth;

  return { x, y: y - FRAME_TITLE_GAP - height, width, height };
}

/**
 * paddingOf
 *
 * Args:    shape: a brick's shape
 * Returns: the space between its text's box and its text, in board units
 */
export function paddingOf(shape: number): number {
  return shape === SHAPE_TEXT ? FREE_TEXT_PADDING : TEXT_PADDING;
}

/**
 * lineStart
 *
 * Args:    lineWidth: a line's width; centreX: the middle of the room; layout: its text's
 * Returns: where the line starts, in the same units: centred, or against the room's left or
 * right edge
 */
export function lineStart(lineWidth: number, centreX: number, layout: TextLayout): number {
  if (layout.align === ALIGN_LEFT) {
    return centreX - layout.room / 2;
  }

  if (layout.align === ALIGN_RIGHT) {
    return centreX + layout.room / 2 - lineWidth;
  }

  return centreX - lineWidth / 2;
}

/**
 * textBoxScale
 *
 * Args:    shape: a brick's shape
 * Returns: the share of the brick's sides its text's box takes, the same centre: 1 for a
 * rectangle, 1/√2 for an ellipse, 1/2 for a diamond (the largest rectangle of the same
 * proportions inscribed in each)
 */
function textBoxScale(shape: number): number {
  return shape === SHAPE_ELLIPSE ? Math.SQRT1_2 : shape === SHAPE_DIAMOND ? 0.5 : 1;
}

/**
 * TextShares
 *
 * Usage:  the room a brick's text lies in, as shares of its box: its width's and its height's, and
 * how far its centre is below the box's, a share of the height.
 */
export interface TextShares {
  across: number;
  down: number;
  lower: number;
}

/**
 * textSharesOf
 *
 * Args:    shape: a brick's shape; look: its packed look
 * Returns: its text's room: a figure's from its text box (docs/specs/more-shapes.md: a
 *          triangle's on its base), another shape's from textBoxScale, the same centre
 */
export function textSharesOf(shape: number, look: number): TextShares {
  if (shape === SHAPE_RECTANGLE && figureOf(look) !== FIGURE_NONE) {
    const room = figureTextBox({ x: 0, y: 0, width: 1, height: 1 }, look);
    return { across: room.width, down: room.height, lower: room.y + room.height / 2 - 0.5 };
  }

  const scale = textBoxScale(shape);
  return { across: scale, down: scale, lower: 0 };
}

/**
 * textSizeOf
 *
 * Args:    textSize: a size code (textSizeCode): an index in TEXT_SIZES, or a size of its own
 *          (docs/specs/free-values.md); every textSize below is such a code
 * Returns: the font size, in board units
 */
export function textSizeOf(textSize: number): number {
  return textUnits(textSize);
}

/**
 * readable
 *
 * Args:    textSize: an index in TEXT_SIZES; scale: screen pixels per board unit
 * Returns: whether a text of that size stands at least TEXT_MIN_PIXELS high on the screen
 */
export function readable(textSize: number, scale: number): boolean {
  return textSizeOf(textSize) * scale >= TEXT_MIN_PIXELS;
}

/**
 * layoutText
 *
 * Args:
 *   - text:          the brick's text
 *   - textSize:      its size, an index in TEXT_SIZES
 *   - width, height: the brick's size, in board units
 *   - measure:       the font's widths
 *   - shape:         the brick's shape (a rectangle when left out)
 *   - align:         its text's alignment (centred when left out)
 *   - rich:          whether its text is read as Markdown, line by line (docs/specs/rich-text.md)
 *   - look:          its packed look: a figure's text lies in its own box (docs/specs/more-shapes.md)
 *   - font:          its family and weight (fontOf), Inter 400 when left out
 *   - line:          its line height in percent of its size, 0 for the default
 *                    (docs/specs/typography.md)
 *   - style:         what its look says past its columns: its letters' spacing, its case, its place
 *                    from top to bottom, its lines at most
 *
 * Returns: the lines that fit within the padding, one at least, each no wider than the room (a
 * word wider than the room cut too); a line break starts a line, an empty line kept as a gap;
 * when some do not fit, the last line shown ends in "…". A text of spaces alone gives no line. A
 * text the padding would cut takes less of it, 2 units at least, when that shows it whole, or in an
 * ellipse or a diamond the width they have at its one line; one cut all the same keeps it all, as
 * does one that shows all the lines its look lets it.
 */
export function layoutText(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  shape = 0,
  align = ALIGN_CENTER,
  rich = false,
  look = 0,
  font = 0,
  line = 0,
  style: StyleMore = NO_STYLE,
): TextLayout {
  if (shape === SHAPE_FRAME) {
    return layoutTitle(text, textSize, width, height, measure, rich, font);
  }

  if (shape === SHAPE_GRID) {
    return layoutGrid(text, textSize, width, height, measure, font, line);
  }

  const within = (padding: number): TextLayout =>
    layoutWithin(
      padding,
      text,
      textSize,
      width,
      height,
      measure,
      shape,
      align,
      rich,
      look,
      font,
      line,
      style,
    );
  const padding = paddingOf(shape);
  const usual = within(padding);

  if (
    padding <= LEAST_PADDING ||
    shape === SHAPE_TEXT ||
    usual.lines.length >= (style.lines ?? Infinity) ||
    !isCut(usual, text, rich, style)
  ) {
    return usual;
  }

  // The least first: most texts cut are too long for any padding, and cost two layouts, not four
  const tightest = within(LEAST_PADDING);

  if (isCut(tightest, text, rich, style)) {
    // One line alone may be wider than the box inscribed in an ellipse or a diamond: as wide as
    // the shape is at the letters' top and bottom, the padding that gives it that much
    const room = lineRoom(shape, width, height, tightest.fontSize) - 2 * LEAST_PADDING;
    const inset = (width * textSharesOf(shape, look).across - room) / 2;

    if (inset < LEAST_PADDING) {
      const single = within(inset);
      return single.lines.length === 1 && !isCut(single, text, rich, style) ? single : usual;
    }

    return usual;
  }

  for (const tight of TIGHT_PADDINGS) {
    const layout = tight === LEAST_PADDING ? tightest : within(tight);

    if (tight === LEAST_PADDING || !isCut(layout, text, rich, style)) {
      return layout;
    }
  }

  /* v8 ignore next */
  return tightest;
}

// Every line of a text in a room, for the cells of a small table
const wrapAll = (text: string, room: number, measure: Measure): string[] =>
  wrap(text, room, measure, Infinity);

// A small table's cells (docs/specs/one-simple-app.md, item 21): its head's words and the others' as two rows of
// words placed over the whole of it, as a plot's numbers are, and what is drawn under them
function layoutGrid(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  font: number,
  line: number,
): TextLayout {
  const fontSize = textSizeOf(textSize);
  const ratio = lineRatio(line);
  const drawn = drawGrid(text, textSize, ratio, width, height, measure, wrapAll, font);
  const rows = [drawn.head, drawn.body].map((marks, i): TextRow => ({
    text: '',
    face: gridFace(font, i === 0),
    fontSize,
    top: 0,
    height: i === 0 ? 0 : height,
    indent: 0,
    bullet: false,
    divider: false,
    centred: true,
    underline: false,
    strike: false,
    width,
    marks,
  }));

  return {
    ...richLayout(rows, fontSize, fontSize * ratio, ALIGN_CENTER, width),
    padding: 0,
    rects: drawn.rects,
  };
}

/**
 * gridPlaces
 *
 * Args:    text: a grid's; textSize, width, height, measure, font, line: as layoutText's
 * Returns: where its cells lie as it is drawn (grid-layout.ts); undefined for a text that is no grid
 */
export function gridPlaces(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  font = 0,
  line = 0,
): GridPlaces | undefined {
  const grid = readGrid(text);
  return grid && placeGrid(grid, textSize, lineRatio(line), width, height, measure, wrapAll, font);
}

// How wide an ellipse or a diamond is at the top and the bottom of one line of that font size in its
// middle; 0 for the other shapes, whose text's box is their own
function lineRoom(shape: number, width: number, height: number, fontSize: number): number {
  const share = Math.min(fontSize / height, 1);

  return shape === SHAPE_ELLIPSE
    ? width * Math.sqrt(1 - share * share)
    : shape === SHAPE_DIAMOND
      ? width * (1 - share)
      : 0;
}

// Whether a text laid out lost characters to a "…": what its lines show, spaces apart, is not it
function isCut(layout: TextLayout, text: string, rich: boolean, style: StyleMore): boolean {
  if (!rich && !layout.lines.some((part) => part.endsWith(ELLIPSIS))) {
    return false;
  }

  const whole = rich
    ? styledLines(text, style).map((part) => part.text)
    : [drawnCase(text, style.case)];
  const bare = (parts: readonly string[]): string => parts.join('').replace(/\s+/gu, '');

  return bare(layout.lines) !== bare(whole);
}

// layoutText with a padding given, a frame's title apart
function layoutWithin(
  padding: number,
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  shape: number,
  align: number,
  rich: boolean,
  look: number,
  font: number,
  line: number,
  style: StyleMore,
): TextLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * lineRatio(line);
  const { across, down, lower } = textSharesOf(shape, look);
  const roomWidth = Math.max(width * across - 2 * padding, 0);
  const roomHeight = height * down - 2 * padding;
  // Its look's place from top to bottom, over its shape's (docs/specs/inspector-looks.md, item 15)
  const offsetOf = (block: number): number =>
    lower * height + placedDown(style.vertical, roomHeight, block);
  const spacing = style.spacing === undefined ? undefined : style.spacing / 100;
  const plotted = rich && holdsPlot(text);
  const code = plotted ? codeOf(text).now : undefined;

  // Its code not there yet: left out, and laid out again once it is, as a text whose font is loading
  if (plotted && !code) {
    measure('x', holdsSurface(text) ? SURFACE_FACE : PLOT_FACE);
    return richLayout([], fontSize, lineHeight, ALIGN_CENTER, width * across);
  }

  const plot = code?.wordsIn(text, width, height, fontSize, textSharesOf(shape, look), 0);

  if (plot) {
    const rows = plotRows(plot, text, height * down, textSize, measure, font);
    return {
      ...richLayout(rows, fontSize, lineHeight, ALIGN_CENTER, width * across),
      offsetY: lower * height,
      padding: 0,
    };
  }

  if (rich) {
    const rows = layoutRows(text, textSize, roomWidth, roomHeight, measure, font, line, style);
    const offsetY = offsetOf(rowsHeight(rows));
    return {
      ...richLayout(rows, fontSize, lineHeight, align, roomWidth),
      offsetY,
      padding,
      spacing,
    };
  }

  const face = faceOf(false, false, false, font);
  const faced = inFace(spacedMeasure(measure, style.spacing), face);
  const room = roomWidth / fontSize;
  const most = Math.min(
    Math.max(Math.floor(roomHeight / lineHeight + 0.001), 1),
    style.lines ?? Infinity,
  );
  const lines = wrap(drawnCase(text, style.case), room, faced, most + 1);
  const laid = (shown: string[]): TextLayout => ({
    lines: shown,
    fontSize,
    lineHeight,
    align,
    room: roomWidth,
    offsetY: offsetOf(shown.length * lineHeight),
    face,
    padding,
    spacing,
  });

  if (lines.length <= most) {
    return laid(lines);
  }

  const shown = lines.slice(0, most);
  // The last line shown, there since lines outnumber most: the fallback is never taken
  /* v8 ignore next */
  const last = shown[most - 1] ?? '';
  shown[most - 1] = fit(last, room, faced, ELLIPSIS);

  return laid(shown);
}

// The widths of a face alone: the font's own for Inter 400, as every text was measured
function inFace(measure: Measure, face: number): Measure {
  return face === 0 ? measure : (part) => measure(part, face);
}

// A frame's title: one line (a line break read as a space), left-aligned in the frame's width,
// cut with "…" where it is wider, its centre half a line and FRAME_TITLE_GAP above the frame; no
// line for a title of spaces alone
function layoutTitle(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  rich: boolean,
  font: number,
): TextLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  // A rich title is its first line's text, in its face (docs/specs/rich-text.md): one line
  const [first] = rich ? parseLines(text) : [];
  const face = first ? lineFace(first, font) : faceOf(false, false, false, font);
  const faced = inFace(tonedMeasure(measure, text), face);
  // A title's line one size up, as in a box; a divider draws nothing
  const size = first?.kind === LINE_TITLE ? textSizeOf(textSizeUp(textSize)) : fontSize;
  // A title, one line, writes a formula as it is typed
  const line = withoutRuns(first ? first.text : text.split(LINE_BREAK).join(' ')).trim();
  const room = width / size;
  const lines = line === '' ? [] : [faced(line) <= room ? line : fit(line, room, faced, ELLIPSIS)];

  if (first && lines.length > 0) {
    const shown = lines[0] ?? '';
    const row: TextRow = {
      text: shown,
      face,
      fontSize: size,
      top: 0,
      height: size * LINE_HEIGHT_RATIO,
      indent: 0,
      bullet: false,
      divider: false,
      centred: false,
      underline: first.underline,
      strike: first.strike,
      width: faced(shown) * size,
    };

    return {
      ...richLayout([row], fontSize, lineHeight, ALIGN_LEFT, width),
      offsetY: -(height / 2 + FRAME_TITLE_GAP + lineHeight / 2),
    };
  }

  return {
    lines,
    fontSize,
    lineHeight,
    align: ALIGN_LEFT,
    room: width,
    offsetY: -(height / 2 + FRAME_TITLE_GAP + lineHeight / 2),
    face,
  };
}

/**
 * textHeight
 *
 * Args:    text, textSize: the brick's text and its size; width: the brick's width, in board
 *          units; measure: the font's widths; shape: the brick's (a rectangle when left out);
 *          rich: whether its text is Markdown; look: its packed look (a figure's text box); font,
 *          line, style: its font, its line height and its look's, as layoutText's
 * Returns: the height that shows every line of the text (those its look lets it show), in board units: its lines times the line
 * height plus the padding (for an ellipse, so much for its text's box), within MIN_BRICK_SIDE and
 * MAX_BRICK_SIDE
 */
export function textHeight(
  text: string,
  textSize: number,
  width: number,
  measure: Measure,
  shape = 0,
  rich = false,
  look = 0,
  font = 0,
  line = 0,
  style: StyleMore = NO_STYLE,
): number {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * lineRatio(line);
  const { across, down } = textSharesOf(shape, look);
  const padding = paddingOf(shape);
  const least = shape === SHAPE_TEXT ? MIN_TEXT_SIDE : MIN_BRICK_SIDE;

  if (shape === SHAPE_GRID) {
    const needed = gridPlaces(text, textSize, width, 0, measure, font, line)?.needed ?? 0;
    return Math.min(Math.max(Math.ceil(needed), 1), MAX_BRICK_SIDE);
  }

  // A rich text's rows, unbounded: their heights together (docs/specs/rich-text.md)
  if (rich) {
    const roomWidth = Math.max(width * across - 2 * padding, 0);
    const rows = layoutRows(text, textSize, roomWidth, Infinity, measure, font, line, style);
    const block = Math.max(rowsHeight(rows), shape === SHAPE_TEXT ? lineHeight : 0);
    const needed = (block + 2 * padding) / down;
    return Math.min(Math.max(Math.ceil(needed), least), MAX_BRICK_SIDE);
  }

  const room = Math.max(width * across - 2 * padding, 0) / fontSize;
  // No more lines than the largest brick holds, and one past
  const limit = Math.min(Math.ceil(MAX_BRICK_SIDE / lineHeight) + 1, style.lines ?? Infinity);
  // A free text keeps one line's height when empty, and a box its smallest side
  const faced = inFace(spacedMeasure(measure, style.spacing), faceOf(false, false, false, font));
  const wrapped = wrap(drawnCase(text, style.case), room, faced, limit);
  const lines = Math.max(Math.min(wrapped.length, limit), shape === SHAPE_TEXT ? 1 : 0);
  const needed = (lines * lineHeight + 2 * padding) / down;

  return Math.min(Math.max(Math.ceil(needed), least), MAX_BRICK_SIDE);
}

/**
 * fitFreeText
 *
 * Args:
 *   - text, textSize: the free text's text and its size
 *   - width:          its width, in board units
 *   - handSized:      whether its width was set by hand
 *   - measure:        the font's widths
 *   - rich:           whether its text is Markdown
 *   - font, line:     its font and its line height, as layoutText's
 *   - style:          its look's, as layoutText's
 *
 * Returns: its box (docs/specs/free-text.md): as wide as its longest line, with no wrap (up to
 * MAX_BRICK_SIDE, past which it wraps), or the width set by hand; as tall as its lines. Smaller as
 * well as larger: a free text hugs its text
 * Purpose: a text, size or width change, not a frame
 */
export function fitFreeText(
  text: string,
  textSize: number,
  width: number,
  handSized: boolean,
  measure: Measure,
  rich = false,
  font = 0,
  line = 0,
  style: StyleMore = NO_STYLE,
): { width: number; height: number } {
  const fontSize = textSizeOf(textSize);
  const faced = inFace(spacedMeasure(measure, style.spacing), faceOf(false, false, false, font));
  let fitted = width;

  if (!handSized) {
    const longest = rich
      ? widestRow(text, textSize, measure, font, style)
      : drawnCase(text, style.case)
          .split(LINE_BREAK)
          .reduce((widest, part) => Math.max(widest, faced(part.trim()) * fontSize), 0);
    // A hundredth of a unit over, so the line measured again fits the room it gave; an empty text
    // as wide as a short word, so it can still be found and clicked
    const wanted = Math.ceil(Math.max(longest, 2 * fontSize) + 2 * FREE_TEXT_PADDING + 0.01);
    fitted = Math.min(Math.max(wanted, MIN_TEXT_SIDE), MAX_BRICK_SIDE);
  }

  return {
    width: fitted,
    height: textHeight(text, textSize, fitted, measure, SHAPE_TEXT, rich, 0, font, line, style),
  };
}

/**
 * fitBox
 *
 * Args:
 *   - text, textSize: the brick's text and its size
 *   - width, height:  the brick's size, in board units
 *   - measure:        the font's widths
 *   - shape:          the brick's (a rectangle when left out)
 *   - rich:           whether its text is Markdown
 *   - look:           its packed look: a figure's text lies in its own box
 *   - font, line:     its font and its line height, as layoutText's
 *   - style:          its look's, as layoutText's
 *
 * Returns: the size of a brick that follows its text, never smaller than it is: as wide as the
 * text's longest line (its longest word for a note, which keeps its width), at most FIT_MAX_WIDTH
 * or the width it has, then as tall as the lines wrapped at that width; within MAX_BRICK_SIDE
 * Purpose: a text change, not a frame: each line is measured once
 */
export function fitBox(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  shape = 0,
  rich = false,
  look = 0,
  font = 0,
  line = 0,
  style: StyleMore = NO_STYLE,
): { width: number; height: number } {
  const fontSize = textSizeOf(textSize);
  const { across } = textSharesOf(shape, look);
  const note = shape === SHAPE_NOTE;

  // A small table is as tall as its rows, whatever it was; its width is its own
  if (shape === SHAPE_GRID) {
    return {
      width,
      height: textHeight(text, textSize, width, measure, shape, false, 0, font, line),
    };
  }

  // A rich text's rows unwrapped, each in its face and size (docs/specs/rich-text.md)
  let longest = rich ? widestRow(text, textSize, measure, font, style) : 0;
  const faced = inFace(spacedMeasure(measure, style.spacing), faceOf(false, false, false, font));

  for (const paragraph of rich ? [] : drawnCase(text, style.case).split(LINE_BREAK)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    const pieces = note ? words : [words.join(' ')];

    for (const piece of pieces) {
      longest = Math.max(longest, faced(piece) * fontSize);
    }
  }

  // A hundredth of a unit over, so the line measured again fits the room it gave
  if (shape === SHAPE_TEXT) {
    return fitFreeText(text, textSize, width, false, measure, rich, font, line, style);
  }

  const wanted = longest > 0 ? Math.ceil((longest + 2 * TEXT_PADDING) / across + 0.01) : 0;
  const most = rich && text.includes(SET_MARK) ? SET_MAX_WIDTH : FIT_MAX_WIDTH;
  const widest = Math.min(Math.max(most, width), MAX_BRICK_SIDE);
  const fitted = Math.max(width, Math.min(wanted, widest));

  return {
    width: fitted,
    height: Math.max(
      height,
      textHeight(text, textSize, fitted, measure, shape, rich, look, font, line, style),
    ),
  };
}

/**
 * LabelLayout
 *
 * Usage:  an arrow's label laid out: its lines, sizes, and its box (as wide as its longest line,
 * as tall as its lines), in board units.
 */
export interface LabelLayout extends TextLayout {
  width: number;
  height: number;
}

/**
 * layoutLabel
 *
 * Args:    text, textSize: the label's text and its size; measure: the font's widths; line: its line
 *          height in percent of its size, 0 for the default (docs/specs/typography.md)
 * Returns: its lines wrapped at LABEL_MAX_WIDTH (a line break starts a line, a word wider cut with
 * "…") and its box; none, and a box of 0, for a text of spaces alone
 * Purpose: a label's change, not a frame: each line is measured once
 */
export function layoutLabel(
  text: string,
  textSize: number,
  measure: Measure,
  line = 0,
): LabelLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * lineRatio(line);
  const lines = wrap(text, LABEL_MAX_WIDTH / fontSize, measure, LABEL_MAX_LINES);
  const width = lines.reduce((widest, part) => Math.max(widest, measure(part) * fontSize), 0);

  return {
    lines,
    fontSize,
    lineHeight,
    align: ALIGN_CENTER,
    room: 0,
    offsetY: 0,
    width,
    height: lines.length * lineHeight,
  };
}

// The kinds of line drawn bold whatever their own flag: a title, a block's name and its result
const isHeavy = (kind: number): boolean =>
  kind === LINE_TITLE || kind === LINE_NAME || kind === LINE_RESULT;

// The widths of a rich text's parts, its tones having none (docs/specs/formulas.md); the font's own for a
// text without any, as almost all are
function tonedMeasure(measure: Measure, text: string): Measure {
  return untoned(text) === text ? measure : (part, face) => measure(untoned(part), face);
}

// A rich text's line's face, in its brick's font: a title is bold (docs/specs/rich-text.md)
function lineFace(line: RichLine, font: number): number {
  return faceOf(line.bold || isHeavy(line.kind), line.italic, line.mono, font);
}

// The rows' height together
function rowsHeight(rows: readonly TextRow[]): number {
  const last = rows[rows.length - 1];
  return last ? last.top + last.height : 0;
}

// A rich text's layout from its rows
function richLayout(
  rows: TextRow[],
  fontSize: number,
  lineHeight: number,
  align: number,
  room: number,
): TextLayout {
  return {
    lines: rows.map((row) => row.text),
    fontSize,
    lineHeight,
    align,
    room,
    offsetY: 0,
    rows,
    blockHeight: rowsHeight(rows),
  };
}

// The widest row of a rich text, unwrapped, in board units
function widestRow(
  text: string,
  textSize: number,
  measure: Measure,
  font: number,
  style: StyleMore,
): number {
  // Those past its lines at most too: the box keeps its width while its text is written whole
  const every = { ...style, lines: undefined };

  return layoutRows(text, textSize, MAX_BRICK_SIDE * 4, Infinity, measure, font, 0, every).reduce(
    (widest, row) => Math.max(widest, row.width),
    0,
  );
}

// A rich text's lines, in the case its look draws them in
function styledLines(text: string, style: StyleMore): RichLine[] {
  const lines = parseLines(text);

  return style.case === undefined
    ? lines
    : lines.map((line) => ({
        ...line,
        // The letters of a formula are what they are
        text: splitRuns(line.text)
          .map((part) => (typeof part === 'string' ? drawnCase(part, style.case) : writeRun(part)))
          .join(''),
      }));
}

// The widths of a line's parts, its formulas' with them, each made to fit a room of its own (at a size of 1). The space
// a look adds comes after each letter but the line's last, and after no formula
function runMeasure(measure: Measure, room: number, spacing: number): Measure {
  return (text, face) => {
    if (!text.includes(RUN_MARK)) {
      return measure(text, face);
    }

    const parts = splitRuns(text);
    const width = parts.reduce((sum, part) => {
      if (typeof part === 'string') {
        return sum + measure(part, face) + spacing;
      }

      if (part.link) {
        return sum + linkIn(part, room, (words) => measure(words, face)).width;
      }

      const { scale, set } = runIn(part.set, room);
      return sum + set.width * scale;
    }, 0);

    return typeof parts[parts.length - 1] === 'string' ? width - spacing : width;
  };
}

/**
 * runIn
 *
 * Args:    places: a formula among the words; room: its line's, at a size of 1 of the words
 * Returns: it as its room lets it be, and its size as a share of theirs
 */
export function runIn(places: string, room: number): { scale: number; set: SetFormula } {
  const { scale, set } = fitSet(
    readSet(places),
    Math.max(room - RUN_BESIDE, RUN_BESIDE) / RUN_SIZE,
  );
  return { scale: scale * RUN_SIZE, set };
}

// A link among the words: those it shows, cut when its line's room (at a size of 1) is less, and its width, with the
// space on each side of them
function linkIn(
  run: TextRun,
  room: number,
  measure: (part: string) => number,
): { words: string; width: number } {
  const pad = run.link?.kind === 'web' ? 0 : LINK_PAD;
  const most = Math.max(room - RUN_BESIDE - 2 * pad, RUN_BESIDE);
  const whole = linkWords(run);
  const words = measure(whole) <= most ? whole : fit(whole, most, measure, ELLIPSIS);
  return { words, width: measure(words) + 2 * pad };
}

// What a row with formulas among its words takes: its parts, and its height, taller when one of them is
function runRow(
  text: string,
  fontSize: number,
  band: number,
  room: number,
  measure: (part: string) => number,
  spacing: number,
): Pick<TextRow, 'height' | 'parts' | 'lead' | 'band'> {
  const parts: RowPart[] = [];
  const up = band / 2 + RUN_DROP * fontSize;
  let over = up;
  let under = band - up;
  let x = 0;

  for (const part of splitRuns(text)) {
    if (typeof part === 'string') {
      const width = (measure(part) + spacing) * fontSize;
      parts.push({ text: part, x, width, size: fontSize });
      x += width;
      continue;
    }

    if (part.link) {
      const { kind, gone = false } = part.link;
      const { words, width: wide } = linkIn(part, room, measure);
      const width = wide * fontSize;
      parts.push({ text: words, x, width, size: fontSize, link: { web: kind === 'web', gone } });
      x += width;
      continue;
    }

    const { scale, set } = runIn(part.set, room);
    const size = scale * fontSize;
    const width = set.width * size;
    parts.push({ text: part.text, x, width, size, set });
    over = Math.max(over, set.ascent * size + RUN_GAP * fontSize);
    under = Math.max(under, set.descent * size + RUN_GAP * fontSize);
    x += width;
  }

  return { height: over + under, parts, lead: over - up, band };
}

/**
 * layoutRows
 *
 * Args:
 *   - text, textSize: a rich text and its size, an index in TEXT_SIZES
 *   - roomWidth:      the width its rows wrap in, in board units
 *   - roomHeight:     the height they fit in (Infinity for all of them)
 *   - measure:        the faces' widths
 *   - font, lineHeight: its font and its line height, as layoutText's
 *   - style:          its look's, as layoutText's: the rows past its lines at most are cut too
 *
 * Returns: its rows (docs/specs/rich-text.md): each line in its face, a title one size up, wrapped
 *          at words in the room (a bullet's within its indent, its wrapped rows under its text),
 *          a divider half a line tall; the rows that do not fit cut, the last text shown ending in
 *          "…", one row kept at least. None for a text with no character and no divider
 */
export function layoutRows(
  text: string,
  textSize: number,
  roomWidth: number,
  roomHeight: number,
  measure: Measure,
  font = 0,
  lineHeight = 0,
  style: StyleMore = NO_STYLE,
): TextRow[] {
  const lines = styledLines(text, style);
  const running = text.includes(RUN_MARK);
  const toned = tonedMeasure(spacedMeasure(measure, style.spacing), text);
  const spacing = (style.spacing ?? 0) / 100;

  if (running && splitRuns(text).some((part) => typeof part !== 'string' && !part.link)) {
    // Asks for the formulas' font, which no width is measured in: the text waits for it
    measure('x', MATH_FACE);
  }

  if (lines.every((line) => line.kind !== LINE_DIVIDER && line.text.trim() === '')) {
    return [];
  }

  const baseSize = textSizeOf(textSize);
  const ratio = lineRatio(lineHeight);
  const rows: TextRow[] = [];
  let top = 0;

  for (const line of lines) {
    if (line.kind === LINE_DIVIDER) {
      const height = (baseSize * ratio) / 2;
      rows.push({
        text: '',
        face: 0,
        fontSize: baseSize,
        top,
        height,
        indent: 0,
        bullet: false,
        divider: true,
        centred: false,
        underline: false,
        strike: false,
        width: roomWidth,
      });
      top += height;
      continue;
    }

    if (line.kind === LINE_SET) {
      const row = setRow(line, baseSize, ratio, roomWidth, roomHeight, top);
      // Asks for its font, which no width is measured in: the text waits for it
      measure('x', MATH_FACE);
      rows.push(row);
      top += row.height;
      continue;
    }

    const title = line.kind === LINE_TITLE;
    const larger = title || line.kind === LINE_RESULT;
    const fontSize = larger ? textSizeOf(textSizeUp(textSize)) : baseSize;
    const height = fontSize * ratio;
    const face = lineFace(line, font);
    const bare = (part: string): number => toned(part, face);
    const bullet = line.kind === LINE_BULLET;
    // The space after a letter comes after the mark's own space too
    const check = isCheckLine(line.kind);
    const indent = check
      ? CHECK_INDENT * fontSize
      : bullet
        ? (bare(`${BULLET} `) + (style.spacing ?? 0) / 100) * fontSize
        : 0;
    const room = Math.max(roomWidth - indent, 0) / fontSize;
    const faced = running ? runMeasure(bare, room, spacing) : bare;
    const wrapped = line.text.trim() === '' ? [''] : wrap(line.text, room, faced, Infinity);

    wrapped.forEach((part, i) => {
      const row: TextRow = {
        text: part,
        face,
        fontSize,
        top,
        height,
        indent,
        bullet: bullet && i === 0,
        ...(check && i === 0 ? { check: line.kind === LINE_DONE } : {}),
        ...(check ? { across: 0 } : {}),
        divider: false,
        centred: title,
        underline: line.underline,
        strike: line.strike,
        width: indent + faced(part) * fontSize,
        ...(line.kind === LINE_FORMULA || line.kind === LINE_DONE ? { color: FORMULA_COLOR } : {}),
        ...(part.includes(RUN_MARK) ? runRow(part, fontSize, height, room, bare, spacing) : {}),
      };
      rows.push(row);
      top += row.height;
    });
  }

  // The rows that fit, one at least; the last text shown ending in "…" when some are cut
  const shown = rows.filter(
    (row, i) => row.top + row.height <= roomHeight + 0.001 && i < (style.lines ?? Infinity),
  );
  const kept = shown.length > 0 ? shown : rows.slice(0, 1);

  if (kept.length < rows.length) {
    const last = kept[kept.length - 1];

    if (last && !last.divider && !last.set) {
      const bare = (part: string): number => toned(part, last.face);
      const room = (roomWidth - last.indent) / last.fontSize;
      const faced = running ? runMeasure(bare, room, spacing) : bare;
      last.text = fit(last.text, room, faced, ELLIPSIS);
      last.width = last.indent + faced(last.text) * last.fontSize;

      if (last.parts) {
        const { parts } = runRow(last.text, last.fontSize, last.band ?? 0, room, bare, spacing);
        last.parts = parts;
      }
    }
  }

  placeChecks(kept);
  return kept;
}

// Neighbouring checkboxes start together, whatever the alignment: each of their rows is told how wide the widest is
function placeChecks(rows: TextRow[]): void {
  let from = 0;

  while (from < rows.length) {
    let to = from;
    let across = 0;

    for (let row = rows[to]; row?.across !== undefined; row = rows[to]) {
      across = Math.max(across, row.width);
      to += 1;
    }

    for (const row of rows.slice(from, to)) {
      row.across = across;
    }

    from = to + 1;
  }
}

// A plot's rows (docs/specs/plots-and-algebra.md, items 6 and 15b): its block's title over it, then its numbers, placed
// along its axes. What the engine of the board draws is not here (board-plots.ts)
function plotRows(
  { area, words }: { area: PlotArea; words: readonly PlotWords[] },
  text: string,
  roomHeight: number,
  textSize: number,
  measure: Measure,
  font: number,
): TextRow[] {
  const rows: TextRow[] = [];
  const bare = {
    indent: 0,
    bullet: false,
    divider: false,
    centred: true,
    underline: false,
    strike: false,
  };
  const top = roomHeight - area.height;
  const title = parseLines(text).find((line) => line.kind === LINE_NAME && line.text !== '');

  if (title && top > 0) {
    const face = lineFace(title, font);
    const faced = inFace(tonedMeasure(measure, text), face);
    const fontSize = textSizeOf(textSize);
    const room = (area.width - 2 * TEXT_PADDING) / fontSize;
    const shown = faced(title.text) <= room ? title.text : fit(title.text, room, faced, ELLIPSIS);
    const width = faced(shown) * fontSize;
    rows.push({ ...bare, text: shown, face, fontSize, top: 0, height: top, width });
  }

  // Each face's words over the whole of the plot: those before the last take no room of their own
  words.forEach(({ size, medium, italic, marks }, i) => {
    const face = medium ? mediumOf(font, italic) : faceOf(false, italic, false, font);
    const faced = inFace(measure, face);
    rows.push({
      ...bare,
      text: '',
      face,
      fontSize: size,
      top,
      height: i < words.length - 1 ? 0 : area.height,
      width: area.width,
      marks: marks.map(({ text: said, x, y, anchor }) => ({
        text: said,
        x: x - anchor * faced(said) * size,
        y,
      })),
    });
  });

  return rows;
}

// A formula's row (docs/specs/formulas-for-people.md, item 37): as large as its room lets it be, its height its own
function setRow(
  line: RichLine,
  baseSize: number,
  ratio: number,
  roomWidth: number,
  roomHeight: number,
  top: number,
): TextRow {
  const size = baseSize * SET_SIZE;
  const whole = readSet(line.set ?? '');
  const tall = (set: SetFormula, at: number): number =>
    (set.ascent + set.descent) * at + SET_SPACE * baseSize;
  const low = Math.min(Math.max(roomHeight / tall(whole, size), SET_LEAST), 1);
  const { scale, set } = fitSet(whole, roomWidth / size);
  const fontSize = size * Math.min(scale, low);

  return {
    text: line.text,
    face: MATH_FACE,
    fontSize,
    top,
    height: Math.max(tall(set, fontSize), baseSize * ratio),
    indent: 0,
    bullet: false,
    divider: false,
    centred: false,
    underline: false,
    strike: false,
    width: set.width * fontSize,
    set,
  };
}

// A line's words, a formula among them never broken
const wordsOf = (line: string): string[] =>
  line.includes(RUN_MARK)
    ? (line.match(/(?:\u{E006}[^\u{E007}]*\u{E007}|\S)+/gu) ?? [])
    : line.split(/\s+/u).filter((word) => word.length > 0);

// The text's lines in `room` (in font sizes): each paragraph wrapped at words, a word wider than
// the room cut with an ellipsis, an empty paragraph an empty line; `limit` lines at most. None
// for a text of spaces alone
function wrap(text: string, room: number, measure: Measure, limit: number): string[] {
  const lines: string[] = [];

  if (text.trim() === '') {
    return lines;
  }

  for (const paragraph of text.split(LINE_BREAK)) {
    const words = wordsOf(paragraph);
    let line = '';

    for (const word of words) {
      const joined = line ? `${line} ${word}` : word;

      if (measure(joined) <= room) {
        line = joined;
        continue;
      }

      if (line) {
        lines.push(line);
      }

      line = measure(word) <= room ? word : fit(word, room, measure, ELLIPSIS);

      if (lines.length >= limit) {
        return lines;
      }
    }

    lines.push(line);

    if (lines.length >= limit) {
      return lines;
    }
  }

  return lines;
}

// `text` and `end`, the text shortened (one character kept at least) until they fit in `room`
function fit(text: string, room: number, measure: Measure, end: string): string {
  // A formula goes whole
  const characters = splitRuns(text).flatMap((part) =>
    typeof part === 'string' ? Array.from(part) : [writeRun(part)],
  );

  while (characters.length > 1 && measure(characters.join('') + end) > room) {
    characters.pop();
  }

  return characters.join('').trimEnd() + end;
}
