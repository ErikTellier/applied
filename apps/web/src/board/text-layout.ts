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
// hanging indent, a divider half a line tall; its rows say where each line lies.
import {
  LINE_BULLET,
  LINE_DIVIDER,
  LINE_TITLE,
  parseLines,
  type RichLine,
} from '@applied/contracts/rich-text';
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
  SHAPE_NOTE,
  SHAPE_TEXT,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import { FACE_BOLD, faceOf } from './text-faces.js';
import {
  BLOCK_FONTS,
  BLOCK_HEADER,
  FLAG_PADDING,
  FOOTER_ROW,
  FOOTER_BADGE_PADDING,
  FOOTER_HEIGHT,
  FOOTER_ICON,
  FOOTER_ICON_GAP,
  ROW_PADDING,
  type BlockTextMeasure,
} from '../diagrams/database-layout.js';
import {
  BADGE_FONT,
  BADGE_SIZE,
  BADGE_UNIQUE,
  BLOCK_GROUP,
  blockLayout,
  FLAG_FONT,
  footerRowTop,
  GROUP_FONT,
  HEADER_FONT,
  headerTop,
  isBlockRole,
  isCardRole,
  NAME_FONT,
  ROW_LINE,
  TAB_PADDING,
  TONE_INK,
  TONE_MUTED,
  TONE_PALE,
  TONE_WHITE,
  TYPE_FONT,
} from './table-blocks.js';

/** The space between a brick's edge and its text, in board units. */
export const TEXT_PADDING = 12;

/** The space between a free text's edge and its text, in board units (docs/specs/free-text.md). */
export const FREE_TEXT_PADDING = 4;

/** A line's height, as a share of the text's size (20 units for size M, 14). */
export const LINE_HEIGHT_RATIO = 20 / 14;

/**
 * The widest a brick grows to fit its text's lines, in board units; past it the text wraps and the
 * brick grows downward (docs/specs/note.md). A brick already wider keeps its width.
 */
export const FIT_MAX_WIDTH = 400;

/** The widest an arrow's label grows before it wraps, in board units (docs/specs/arrow-text.md). */
export const LABEL_MAX_WIDTH = 200;

// The most lines a label shows: its text's 500 characters, a word a line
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

/** A divider's rule, its thickness in board units (docs/specs/rich-text.md). */
export const DIVIDER_THICKNESS = 1.5;

/**
 * TextRow
 *
 * Usage:  a rich text's displayed line (docs/specs/rich-text.md): its characters, face and font
 * size; its top from the block's top and its height, in board units; its indent (a bullet's text
 * starts past its mark), whether it draws the bullet's mark, whether it is a divider (a rule, no
 * characters), whether it is centred (a title), and its width (indent included).
 */
export interface TextRow {
  text: string;
  face: number;
  fontSize: number;
  top: number;
  height: number;
  indent: number;
  bullet: boolean;
  divider: boolean;
  centred: boolean;
  width: number;
  /** Placed at the room's right end rather than by the text's alignment (a column's type). */
  right?: boolean;
  /**
   * Its own colour over the brick's: an index of BRICK_TEXT_COLORS, or past them a block's tone
   * (table-blocks.ts, a column's type in grey, a header's name in white).
   */
  tone?: number;
  /** Its start from the room's left edge, placed there whatever the alignment (a block's part). */
  x?: number;
  /** A block's header's text, kept when the block is zoomed out (its rows' texts are not). */
  head?: boolean;
}

/**
 * TextLayout
 *
 * Usage:  a text ready to draw: its lines, its font size and line height, in board units; its
 * alignment and the room's width its lines are aligned in (0 for an arrow's label, centred on its
 * point); how far below the box's centre the lines' centre lies (0 but for a frame's title, above
 * the frame).
 */
export interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  align: number;
  room: number;
  offsetY: number;
  /** Whether its rows are a column's name and type, side by side on one line. */
  columns?: boolean;
  /** A rich text's rows, `lines` their texts; undefined for a plain text. */
  rows?: TextRow[] | undefined;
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
  if (row.x !== undefined) {
    return centreX - layout.room / 2 + row.x;
  }

  if (row.right === true) {
    return centreX + layout.room / 2 - row.width;
  }

  return row.centred ? centreX - row.width / 2 : lineStart(row.width, centreX, layout);
}

/** The colour a column's type is drawn in: a grey of its own (table-blocks.ts). */
export const COLUMN_TYPE_TONE = TONE_MUTED;

// The blocks' measures made from the board's, one per board measure, so a block's layout (kept by
// its measure, table-blocks.ts) is not made again for a new closure
const blockMeasures = new WeakMap<Measure, BlockTextMeasure>();

/**
 * blockMeasure
 *
 * Args:    measure: the board's font's widths (at a size of 1, in a face)
 * Returns: the widths of a Database block's texts in their fonts, in board units (Inter at
 *          BLOCK_FONTS' sizes, bold for a header and a flag): what tableSize and enumSize
 *          (diagrams/database-layout.ts) measure a block with, and what it is drawn with. The
 *          same function for the same measure.
 */
export function blockMeasure(measure: Measure): BlockTextMeasure {
  let made = blockMeasures.get(measure);

  if (!made) {
    made = (text, font) =>
      measure(text, font === 'header' || font === 'flag' ? FACE_BOLD : 0) * BLOCK_FONTS[font].size;
    blockMeasures.set(measure, made);
  }

  return made;
}

/**
 * layoutBlock
 *
 * Args:    role: a table's or an enum's (table-blocks.ts); text: its definition; textSize: its
 *          brick's; width, height: its brick's; measure: the font's widths
 * Returns: the block's texts placed from its definition (docs/specs/database-editor.md, Front:
 *          Drawing), every row's top from the brick's top and its start from its left edge: the
 *          header's name in white after its icon (marked `head`, kept when zoomed out), then
 *          for each row its name in ink (grey for a timestamp), its flags' labels in white over
 *          their pills, its type at the right in grey (in the brick's own colour, the table's,
 *          when it names an enum) and a unique column's badge letter. The pills, the badges and
 *          the icons are drawn under them by the blocks (board-blocks.ts) from the same layout
 *          (table-blocks.ts). No text for a text that is not a definition: JSON is never drawn.
 */
export function layoutBlock(
  role: number,
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
): TextLayout {
  const block = blockLayout(role, text, width, blockMeasure(measure));
  const rows: TextRow[] = [];

  if (block) {
    const part = (
      shown: string,
      face: number,
      size: number,
      x: number,
      top: number,
      tone: number | undefined,
      head: boolean,
    ): void => {
      if (shown === '') {
        return;
      }

      rows.push({
        text: shown,
        face,
        fontSize: size,
        top,
        height: ROW_LINE,
        indent: 0,
        bullet: false,
        divider: false,
        centred: false,
        width: measure(shown, face) * size,
        x,
        ...(tone === undefined ? {} : { tone }),
        ...(head ? { head } : {}),
      });
    };
    const header = block.header;
    // The schema's prefix, paler than the name after it
    part(
      header.prefix,
      FACE_BOLD,
      HEADER_FONT,
      header.prefixX,
      headerTop() + (BLOCK_HEADER - ROW_LINE) / 2,
      TONE_PALE,
      true,
    );
    part(
      header.name,
      FACE_BOLD,
      HEADER_FONT,
      header.nameX,
      headerTop() + (BLOCK_HEADER - ROW_LINE) / 2,
      TONE_WHITE,
      true,
    );

    // The count of hidden rows, in the table's colour over its white pill
    // (docs/specs/database-detail-levels.md, item 2)
    if (block.hidden) {
      part(
        block.hidden.label,
        FACE_BOLD,
        FLAG_FONT,
        block.hidden.x + FLAG_PADDING,
        headerTop() + (BLOCK_HEADER - ROW_LINE) / 2,
        undefined,
        true,
      );
    }

    for (const row of block.rows) {
      const parts = row.parts;
      const x = block.rowX;
      const top = row.top + (block.rowHeight - ROW_LINE) / 2;
      part(
        parts.name,
        0,
        NAME_FONT,
        x + parts.nameX,
        top,
        parts.timestamp || parts.muted === true ? TONE_MUTED : TONE_INK,
        false,
      );

      for (const pill of parts.pills) {
        part(pill.label, FACE_BOLD, FLAG_FONT, x + pill.x + FLAG_PADDING, top, TONE_WHITE, false);
      }

      // An enum's name in the brick's own colour, a type in grey
      part(
        parts.type,
        0,
        TYPE_FONT,
        x + parts.typeX,
        top,
        parts.enumType ? undefined : TONE_MUTED,
        false,
      );

      if (parts.badge === BADGE_UNIQUE) {
        const u = measure('U', FACE_BOLD) * BADGE_FONT;
        part(
          'U',
          FACE_BOLD,
          BADGE_FONT,
          x + ROW_PADDING + (BADGE_SIZE - u) / 2,
          top,
          TONE_WHITE,
          false,
        );
      }
    }

    // A table's folded footer: its summary in grey (docs/specs/database-indexes.md, item 11)
    const footer = block.footer;

    if (footer) {
      part(
        footer.summary,
        0,
        TYPE_FONT,
        block.rowX + footer.summaryX,
        footerRowTop(footer, 0) + (FOOTER_ROW - ROW_LINE) / 2,
        TONE_MUTED,
        false,
      );
    }

    // A routine's language over its header's pill, kept with the header when zoomed out
    if (block.pill) {
      part(
        block.pill.label,
        FACE_BOLD,
        FLAG_FONT,
        block.pill.x + FLAG_PADDING,
        headerTop() + (BLOCK_HEADER - ROW_LINE) / 2,
        TONE_WHITE,
        true,
      );
    }

    // A table's band's labels, in white over their badges after their icons
    if (block.band) {
      const top = block.band.top + (FOOTER_HEIGHT - ROW_LINE) / 2;

      for (const badge of block.band.badges) {
        part(
          badge.label,
          FACE_BOLD,
          FLAG_FONT,
          badge.x + FOOTER_BADGE_PADDING + FOOTER_ICON + FOOTER_ICON_GAP,
          top,
          TONE_WHITE,
          false,
        );
      }
    }
  }

  return {
    lines: rows.map((row) => row.text),
    fontSize: textSizeOf(textSize),
    lineHeight: ROW_LINE,
    align: ALIGN_LEFT,
    room: width,
    offsetY: 0,
    rows,
    // The rows placed from the brick's top: the block is the brick's height, centred on it
    blockHeight: rows.length > 0 ? height : 0,
    columns: true,
  };
}

/**
 * blockPart
 *
 * Args:    layout: a block's texts (layoutBlock); head: the header's (true) or the rows' (false)
 * Returns: the layout with that part's rows alone, each where it was: the header is kept when the
 *          block is zoomed out, the rows' texts give way to bars (board-texts.ts)
 */
export function blockPart(layout: TextLayout, head: boolean): TextLayout {
  const rows = (layout.rows ?? []).filter((row) => (row.head === true) === head);

  return { ...layout, lines: rows.map((row) => row.text), rows };
}

/**
 * The highest a frame's title reaches above it, in board units: a line of the largest size and
 * its gap, a unit over (docs/specs/frames.md).
 */
export const TITLE_REACH =
  Math.ceil(Math.max(...TEXT_SIZES) * LINE_HEIGHT_RATIO + FRAME_TITLE_GAP) + 1;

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
export function textBoxScale(shape: number): number {
  return shape === SHAPE_ELLIPSE ? Math.SQRT1_2 : shape === SHAPE_DIAMOND ? 0.5 : 1;
}

/**
 * textSizeOf
 *
 * Args:    textSize: an index in TEXT_SIZES
 * Returns: the font size, in board units
 */
export function textSizeOf(textSize: number): number {
  return TEXT_SIZES[textSize] ?? TEXT_SIZES[1];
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
 *
 * Returns: the lines that fit within the padding, one at least, each no wider than the room (a
 * word wider than the room cut too); a line break starts a line, an empty line kept as a gap;
 * when some do not fit, the last line shown ends in "…". A text of spaces alone gives no line.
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
  role = 0,
): TextLayout {
  // A Database page's blocks (docs/specs/database-editor.md): a table or an enum laid out from
  // its definition, never as its text nor as a frame's title; a group's name in its tab
  if (isBlockRole(role)) {
    if (isCardRole(role)) {
      return layoutBlock(role, text, textSize, width, height, measure);
    }

    if (role === BLOCK_GROUP && shape === SHAPE_FRAME) {
      return layoutGroupTab(text, width, height, measure);
    }

    return { lines: [], fontSize: textSizeOf(textSize), lineHeight: 0, align, room: 0, offsetY: 0 };
  }

  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;

  if (shape === SHAPE_FRAME) {
    return layoutTitle(text, fontSize, width, height, measure, rich);
  }

  const box = textBoxScale(shape);
  const padding = paddingOf(shape);
  const roomWidth = Math.max(width * box - 2 * padding, 0);

  if (rich) {
    const rows = layoutRows(text, textSize, roomWidth, height * box - 2 * padding, measure);
    return richLayout(rows, fontSize, lineHeight, align, roomWidth);
  }

  const room = roomWidth / fontSize;
  const most = Math.max(Math.floor((height * box - 2 * padding) / lineHeight + 0.001), 1);
  const lines = wrap(text, room, measure, most + 1);

  if (lines.length <= most) {
    return { lines, fontSize, lineHeight, align, room: roomWidth, offsetY: 0 };
  }

  const shown = lines.slice(0, most);
  // The last line shown, there since lines outnumber most: the fallback is never taken
  /* v8 ignore next */
  const last = shown[most - 1] ?? '';
  shown[most - 1] = fit(last, room, measure, ELLIPSIS);

  return { lines: shown, fontSize, lineHeight, align, room: roomWidth, offsetY: 0 };
}

// A frame's title: one line (a line break read as a space), left-aligned in the frame's width,
// cut with "…" where it is wider, its centre half a line and FRAME_TITLE_GAP above the frame; no
// line for a title of spaces alone
function layoutTitle(
  text: string,
  fontSize: number,
  width: number,
  height: number,
  measure: Measure,
  rich: boolean,
): TextLayout {
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  // A rich title is its first line's text, in its face (docs/specs/rich-text.md): one line
  const [first] = rich ? parseLines(text) : [];
  const face = first ? lineFace(first) : 0;
  const faced = (part: string): number => measure(part, face);
  // A title's line one size up, as in a box; a divider draws nothing
  const size =
    first?.kind === LINE_TITLE
      ? textSizeOf(Math.min(TEXT_SIZES.indexOf(fontSize as never) + 1, TEXT_SIZES.length - 1))
      : fontSize;
  const line = (first ? first.text : text.split(LINE_BREAK).join(' ')).trim();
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
  };
}

/**
 * layoutGroupTab
 *
 * Args:    text: a table group's name; width, height: its frame's; measure: the font's widths
 * Returns: its name as a frame's title, one line above the frame's top-left corner, TAB_PADDING
 *          in, so the tab the blocks draw under it holds it (docs/specs/database-tables.md, item 8)
 */
export function layoutGroupTab(
  text: string,
  width: number,
  height: number,
  measure: Measure,
): TextLayout {
  const lineHeight = GROUP_FONT * LINE_HEIGHT_RATIO;
  const room = Math.max(width - 2 * TAB_PADDING, 0) / GROUP_FONT;
  const line = text.split(LINE_BREAK).join(' ').trim();
  const faced = (part: string): number => measure(part, FACE_BOLD);
  const shown = line === '' ? '' : faced(line) <= room ? line : fit(line, room, faced, ELLIPSIS);
  const rows: TextRow[] =
    shown === ''
      ? []
      : [
          {
            text: shown,
            face: FACE_BOLD,
            fontSize: GROUP_FONT,
            top: 0,
            height: lineHeight,
            indent: 0,
            bullet: false,
            divider: false,
            centred: false,
            width: faced(shown) * GROUP_FONT,
            x: TAB_PADDING,
          },
        ];

  return {
    lines: rows.map((row) => row.text),
    fontSize: GROUP_FONT,
    lineHeight,
    align: ALIGN_LEFT,
    room: width,
    // Its centre half a line and the gap above the frame, as a title's
    offsetY: -(height / 2 + FRAME_TITLE_GAP + lineHeight / 2),
    rows,
    blockHeight: rows.length > 0 ? lineHeight : 0,
    columns: true,
  };
}

/**
 * textHeight
 *
 * Args:    text, textSize: the brick's text and its size; width: the brick's width, in board
 *          units; measure: the font's widths; shape: the brick's (a rectangle when left out)
 * Returns: the height that shows every line of the text, in board units: its lines times the line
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
): number {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const box = textBoxScale(shape);
  const padding = paddingOf(shape);
  const least = shape === SHAPE_TEXT ? MIN_TEXT_SIDE : MIN_BRICK_SIDE;

  // A rich text's rows, unbounded: their heights together (docs/specs/rich-text.md)
  if (rich) {
    const roomWidth = Math.max(width * box - 2 * padding, 0);
    const rows = layoutRows(text, textSize, roomWidth, Infinity, measure);
    const block = Math.max(rowsHeight(rows), shape === SHAPE_TEXT ? lineHeight : 0);
    const needed = (block + 2 * padding) / box;
    return Math.min(Math.max(Math.ceil(needed), least), MAX_BRICK_SIDE);
  }

  const room = Math.max(width * box - 2 * padding, 0) / fontSize;
  // No more lines than the largest brick holds, and one past
  const limit = Math.ceil(MAX_BRICK_SIDE / lineHeight) + 1;
  // A free text keeps one line's height when empty, and a box its smallest side
  const lines = Math.max(wrap(text, room, measure, limit).length, shape === SHAPE_TEXT ? 1 : 0);
  const needed = (lines * lineHeight + 2 * padding) / box;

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
): { width: number; height: number } {
  const fontSize = textSizeOf(textSize);
  let fitted = width;

  if (!handSized) {
    const longest = rich
      ? widestRow(text, textSize, measure)
      : text
          .split(LINE_BREAK)
          .reduce((widest, line) => Math.max(widest, measure(line.trim()) * fontSize), 0);
    // A hundredth of a unit over, so the line measured again fits the room it gave; an empty text
    // as wide as a short word, so it can still be found and clicked
    const wanted = Math.ceil(Math.max(longest, 2 * fontSize) + 2 * FREE_TEXT_PADDING + 0.01);
    fitted = Math.min(Math.max(wanted, MIN_TEXT_SIDE), MAX_BRICK_SIDE);
  }

  return {
    width: fitted,
    height: textHeight(text, textSize, fitted, measure, SHAPE_TEXT, rich),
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
): { width: number; height: number } {
  const fontSize = textSizeOf(textSize);
  const box = textBoxScale(shape);
  const note = shape === SHAPE_NOTE;
  // A rich text's rows unwrapped, each in its face and size (docs/specs/rich-text.md)
  let longest = rich ? widestRow(text, textSize, measure) : 0;

  for (const paragraph of rich ? [] : text.split(LINE_BREAK)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    const pieces = note ? words : [words.join(' ')];

    for (const piece of pieces) {
      longest = Math.max(longest, measure(piece) * fontSize);
    }
  }

  // A hundredth of a unit over, so the line measured again fits the room it gave
  if (shape === SHAPE_TEXT) {
    return fitFreeText(text, textSize, width, false, measure, rich);
  }

  const wanted = longest > 0 ? Math.ceil((longest + 2 * TEXT_PADDING) / box + 0.01) : 0;
  const widest = Math.min(Math.max(FIT_MAX_WIDTH, width), MAX_BRICK_SIDE);
  const fitted = Math.max(width, Math.min(wanted, widest));

  return {
    width: fitted,
    height: Math.max(height, textHeight(text, textSize, fitted, measure, shape, rich)),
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
 * Args:    text, textSize: the label's text and its size; measure: the font's widths
 * Returns: its lines wrapped at LABEL_MAX_WIDTH (a line break starts a line, a word wider cut with
 * "…") and its box; none, and a box of 0, for a text of spaces alone
 * Purpose: a label's change, not a frame: each line is measured once
 */
export function layoutLabel(text: string, textSize: number, measure: Measure): LabelLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const lines = wrap(text, LABEL_MAX_WIDTH / fontSize, measure, LABEL_MAX_LINES);
  const width = lines.reduce((widest, line) => Math.max(widest, measure(line) * fontSize), 0);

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

// A rich text's line's face: a title is bold (docs/specs/rich-text.md)
function lineFace(line: RichLine): number {
  return faceOf(line.bold, line.italic, line.mono) | (line.kind === LINE_TITLE ? FACE_BOLD : 0);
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
function widestRow(text: string, textSize: number, measure: Measure): number {
  return layoutRows(text, textSize, MAX_BRICK_SIDE * 4, Infinity, measure).reduce(
    (widest, row) => Math.max(widest, row.width),
    0,
  );
}

/**
 * layoutRows
 *
 * Args:
 *   - text, textSize: a rich text and its size, an index in TEXT_SIZES
 *   - roomWidth:      the width its rows wrap in, in board units
 *   - roomHeight:     the height they fit in (Infinity for all of them)
 *   - measure:        the faces' widths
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
): TextRow[] {
  const lines = parseLines(text);

  if (lines.every((line) => line.kind !== LINE_DIVIDER && line.text.trim() === '')) {
    return [];
  }

  const baseSize = textSizeOf(textSize);
  const rows: TextRow[] = [];
  let top = 0;

  for (const line of lines) {
    if (line.kind === LINE_DIVIDER) {
      const height = (baseSize * LINE_HEIGHT_RATIO) / 2;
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
        width: roomWidth,
      });
      top += height;
      continue;
    }

    const title = line.kind === LINE_TITLE;
    const fontSize = title ? textSizeOf(Math.min(textSize + 1, TEXT_SIZES.length - 1)) : baseSize;
    const height = fontSize * LINE_HEIGHT_RATIO;
    const face = lineFace(line);
    const faced = (part: string): number => measure(part, face);
    const bullet = line.kind === LINE_BULLET;
    const indent = bullet ? faced(`${BULLET} `) * fontSize : 0;
    const room = Math.max(roomWidth - indent, 0) / fontSize;
    const wrapped = line.text.trim() === '' ? [''] : wrap(line.text, room, faced, Infinity);

    wrapped.forEach((part, i) => {
      rows.push({
        text: part,
        face,
        fontSize,
        top,
        height,
        indent,
        bullet: bullet && i === 0,
        divider: false,
        centred: title,
        width: indent + faced(part) * fontSize,
      });
      top += height;
    });
  }

  // The rows that fit, one at least; the last text shown ending in "…" when some are cut
  const shown = rows.filter((row) => row.top + row.height <= roomHeight + 0.001);
  const kept = shown.length > 0 ? shown : rows.slice(0, 1);

  if (kept.length < rows.length) {
    const last = kept[kept.length - 1];

    if (last && !last.divider) {
      const faced = (part: string): number => measure(part, last.face);
      last.text = fit(last.text, (roomWidth - last.indent) / last.fontSize, faced, ELLIPSIS);
      last.width = last.indent + faced(last.text) * last.fontSize;
    }
  }

  return kept;
}

// The text's lines in `room` (in font sizes): each paragraph wrapped at words, a word wider than
// the room cut with an ellipsis, an empty paragraph an empty line; `limit` lines at most. None
// for a text of spaces alone
function wrap(text: string, room: number, measure: Measure, limit: number): string[] {
  const lines: string[] = [];

  if (text.trim() === '') {
    return lines;
  }

  for (const paragraph of text.split(LINE_BREAK)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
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
  const characters = Array.from(text);

  while (characters.length > 1 && measure(characters.join('') + end) > room) {
    characters.pop();
  }

  return characters.join('').trimEnd() + end;
}
