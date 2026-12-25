// The brick (docs/specs/brick.md): a rectangle, an ellipse (docs/specs/ellipse.md), a note
// (docs/specs/note.md), a diamond (docs/specs/diamond-and-colours.md), a free text
// (docs/specs/free-text.md), a frame (docs/specs/frames.md) or a stroke (docs/specs/pencil.md) with a fill, a colour, a border and
// an aligned text, the unit of a board. The bricks of a board are held as columns of the same length, brick i being the i-th
// value of each, in drawing order: the seed generates them so, the bake and the chunks read them
// so, and a million of them fit in a few typed arrays.

/**
 * The fills a brick may have, 0xRRGGBB, by index: white, grey, blue, green, yellow, orange, pink,
 * violet (the "La brique" board of the design).
 */
export const BRICK_FILLS = [
  0xffffff, 0xeceef1, 0xdce8ff, 0xddf3e4, 0xfff1c2, 0xffe6d1, 0xfde0e6, 0xece3ff,
] as const;

/**
 * The colours a brick or an arrow may have (docs/specs/diamond-and-colours.md), 0xRRGGBB, by
 * index: Ink, Grey, Blue, Green, Amber, Orange, Red, Violet. A brick's border and an arrow's line
 * and heads take the colour; a text takes its darker shade, in BRICK_TEXT_COLORS, so it reads on
 * the colour's own fill. Ink, 0, is the look every brick and arrow had before.
 */
export const BRICK_COLORS = [
  0x3b4250, 0x868e9c, 0x3366d6, 0x2f9e5b, 0xd19a1a, 0xe8590c, 0xe03131, 0x7048e8,
] as const;

/** The texts' shades of BRICK_COLORS, by the same index. */
export const BRICK_TEXT_COLORS = [
  0x1d2128, 0x5c6370, 0x2b57b8, 0x237a46, 0x8f6610, 0xb8460a, 0xb32525, 0x5a38c2,
] as const;

/** The default colour, Ink. */
export const COLOR_INK = 0;

/** The colour of a border in Ink, 0xRRGGBB. */
export const BRICK_BORDER_COLOR = BRICK_COLORS[COLOR_INK];

/** The colour of a text in Ink, 0xRRGGBB. */
export const BRICK_TEXT_COLOR = BRICK_TEXT_COLORS[COLOR_INK];

/**
 * The first id of a board's own colours (docs/specs/free-values.md): 0 to 7 are the theme's fills
 * or colours, as the field says; FIRST_BOARD_COLOR to MAX_PAINT one of the board's colours.
 */
export const FIRST_BOARD_COLOR = 8;

/** The highest fill or colour a brick or an arrow may have; PREVIEW_PAINT is never stored. */
export const MAX_PAINT = 254;

/** The paint the page draws a colour being picked in, before it is the board's (never stored). */
export const PREVIEW_PAINT = 255;

/** The colours a board may hold of its own. */
export const MAX_BOARD_COLORS = MAX_PAINT - FIRST_BOARD_COLOR + 1;

/**
 * parseHex
 *
 * Args:    text: a colour as `#RRGGBB` or `#RRGGBBAA`, either case
 * Returns: it as 0xRRGGBBAA (opaque when no alpha is given), undefined when it is not one
 * Purpose: the colours a person types and agents send by their hex (docs/specs/free-values.md).
 */
export function parseHex(text: string): number | undefined {
  const match = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text.trim());

  if (match === null) {
    return undefined;
  }

  const digits = match[1] ?? '';
  const value = Number.parseInt(digits, 16);

  return digits.length === 6 ? (value * 256 + 0xff) >>> 0 : value >>> 0;
}

/**
 * hexOf
 *
 * Args:    rgba: a colour, 0xRRGGBBAA
 * Returns: it as `#RRGGBB` when opaque, else `#RRGGBBAA`, in capitals
 */
export function hexOf(rgba: number): string {
  const opaque = (rgba & 0xff) === 0xff;
  const digits = opaque
    ? (rgba >>> 8).toString(16).padStart(6, '0')
    : (rgba >>> 0).toString(16).padStart(8, '0');

  return `#${digits.toUpperCase()}`;
}

/**
 * paintRgba
 *
 * Args:    index: a fill or a colour (0 to 255); theme: the theme's list for the field
 *          (BRICK_FILLS, BRICK_COLORS or BRICK_TEXT_COLORS); own: the board's colours by id,
 *          0xRRGGBBAA
 * Returns: the colour it paints, 0xRRGGBBAA: the theme's for 0 to 7, the board's above, opaque
 *          black for an id the board does not hold
 */
export function paintRgba(
  index: number,
  theme: readonly number[],
  own: ReadonlyMap<number, number>,
): number {
  const themed = theme[index];

  return themed === undefined ? (own.get(index) ?? 0xff) : (themed * 256 + 0xff) >>> 0;
}

/** The borders, by value: none, thin, thick; their widths, in board units. */
export const BORDER_NONE = 0;
export const BORDER_THIN = 1;
export const BORDER_THICK = 2;
export const BORDER_WIDTHS = [0, 1.5, 3] as const;

/** The widest border, in half units (docs/specs/free-values.md): 12 units. */
export const MAX_BORDER_HALVES = 24;

/** The presets' widths in half units (none, thin, thick), as BORDER_WIDTHS holds them in units. */
export const BORDER_HALVES = [0, 3, 6] as const;

/**
 * borderOfWidth
 *
 * Args:    halves: a border's width in half units, held to 0 to MAX_BORDER_HALVES
 * Returns: the brick's border and border width for it: a preset's width as that preset and a
 *          border width of 0, as a brick made before holds it; any other as the preset it is
 *          nearest (so the border shows, and a reader of the presets alone draws one near it) and
 *          its width (docs/specs/free-values.md)
 */
export function borderOfWidth(halves: number): { border: number; borderWidth: number } {
  const held = Math.min(MAX_BORDER_HALVES, Math.max(0, Math.round(halves)));
  const preset = (BORDER_HALVES as readonly number[]).indexOf(held);

  return preset >= 0
    ? { border: preset, borderWidth: 0 }
    : { border: held < 5 ? BORDER_THIN : BORDER_THICK, borderWidth: held };
}

/**
 * borderHalves
 *
 * Args:    border: a brick's border, a preset; borderWidth: its own width in half units, 0 or
 *          undefined for the preset's
 * Returns: the border's width in half units
 */
export function borderHalves(border: number, borderWidth = 0): number {
  return borderWidth !== 0 ? borderWidth : ((BORDER_HALVES as readonly number[])[border] ?? 0);
}

/**
 * isBorderWidth
 *
 * Args:    border: a brick's border; borderWidth: its own width in half units
 * Returns: whether the pair is one borderOfWidth gives: no width of its own, or one within
 *          MAX_BORDER_HALVES that is no preset's, on a brick with a border
 */
export function isBorderWidth(border: number, borderWidth: number): boolean {
  return (
    borderWidth === 0 ||
    (Number.isInteger(borderWidth) &&
      borderWidth > 0 &&
      borderWidth <= MAX_BORDER_HALVES &&
      border !== BORDER_NONE &&
      !(BORDER_HALVES as readonly number[]).includes(borderWidth))
  );
}

/**
 * The shapes a brick may have, by value: a rectangle, or the ellipse inscribed in the brick's box.
 * The box stays the brick's place and size whatever its shape.
 */
export const SHAPE_RECTANGLE = 0;
export const SHAPE_ELLIPSE = 1;
/** A note: a square-cornered slip with a shadow below it (docs/specs/note.md). */
export const SHAPE_NOTE = 2;
/** The diamond whose corners are the middles of the box's sides (docs/specs/diamond-and-colours.md). */
export const SHAPE_DIAMOND = 3;
/** A free text: no fill, no border, only its text (docs/specs/free-text.md). */
export const SHAPE_TEXT = 4;

/**
 * A frame: a titled rectangle drawn behind the other bricks, its text its title above it, that
 * carries what lies inside it (docs/specs/frames.md).
 */
export const SHAPE_FRAME = 5;

/**
 * The room between a frame's title and its top side, in board units: the title's line ends this
 * far above the frame (docs/specs/frames.md).
 */
export const FRAME_TITLE_GAP = 6;

/**
 * A stroke: a line drawn by hand with the Pencil, its points kept with it (docs/specs/pencil.md,
 * board.stroke.ts); no text, no fill, no border.
 */
export const SHAPE_STROKE = 6;

/**
 * An image: a picture the server keeps (docs/specs/images.md), named by its hash, drawn over its
 * box; no text, no fill, a border.
 */
export const SHAPE_IMAGE = 7;

/**
 * An icon: a line icon of the library (docs/specs/icon-library.md), its name its text, drawn in
 * its colour; no fill, no border, its sides equal.
 */
export const SHAPE_ICON = 8;

/**
 * A page card (docs/specs/page-cards-tile.md): a link to a page, its `inside` the page's region and
 * its text the page's title, drawn as a tile in its fill with the page's icon, name and type.
 */
export const SHAPE_CARD = 9;

/** The longest name an icon may have, in characters. */
export const MAX_ICON_NAME = 64;

/** An icon's side, in board units, when it is placed. */
export const ICON_SIDE = 64;

/**
 * isIconName
 *
 * Args:    name: an icon's
 * Returns: whether it has an icon name's form: 1 to MAX_ICON_NAME of a to z, 0 to 9 and "-" (the
 *          library may not hold it: an unknown name draws as "?")
 */
export function isIconName(name: string): boolean {
  return name.length >= 1 && name.length <= MAX_ICON_NAME && /^[a-z0-9-]+$/.test(name);
}

/** A table of a database page, and one of its enums (docs/specs/database-diagram.md): blocks of a kind
 * of their own, that draw themselves from their definition (board.database.ts); no text, no fill, no
 * border. */
export const SHAPE_TABLE = 10;
export const SHAPE_ENUM = 11;

/**
 * isDatabaseBlock
 *
 * Args:    shape: a brick's
 * Returns: whether it is a table or an enum, drawn from its definition by the database page's own code
 */
export function isDatabaseBlock(shape: number): boolean {
  return shape === SHAPE_TABLE || shape === SHAPE_ENUM;
}

/** The longest definition of a table, an enum, a group or a relation, in characters. */
export const MAX_DEFINITION_LENGTH = 100_000;

/**
 * definitionKind
 *
 * Args:    definition: a brick's or an arrow's definition, '' for none
 * Returns: its kind ('table', 'enum', 'type', 'group' or 'relation'), '' for none
 * Purpose: read from its first characters, always written the same, so that the first script checks a
 *          change without the code that reads a definition whole (board.database.ts)
 */
export function definitionKind(definition: string): string {
  return /^\{"kind":"([a-z]+)"[,}]/.exec(definition)?.[1] ?? '';
}

/** A small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22): its cells, its columns
 * and their fills are its text (board.grid.ts); a box, never turned. Not a database's table. */
export const SHAPE_GRID = 12;

/** The highest shape a brick may have. */
export const MAX_SHAPE = SHAPE_GRID;

/** No image: the hash of a brick that is not one. */
export const NO_IMAGE = '';

/**
 * isImageHash
 *
 * Args:    value: a string
 * Returns: whether it is an image's hash: the SHA-256 of its bytes, 64 lowercase hexadecimal digits
 */
export function isImageHash(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/**
 * The text sizes, by value: S, M, L, XL, then H3, H2, H1 and Display for titles
 * (docs/specs/free-text.md); their font sizes, in board units.
 */
export const TEXT_SIZES = [12, 14, 18, 24, 32, 48, 64, 96] as const;

/** The smallest text size of its own, in board units (docs/specs/free-values.md). */
export const MIN_TEXT_PX = 8;

/** The largest text size of its own, in board units (docs/specs/layouts-without-limits.md). */
export const MAX_TEXT_UNITS = 512;

// Up to here a text's own size is its code, a unit a step; past it, a code is a step of 4 units, so
// the largest size still fits the byte a chunk and the GPU hold it in
const UNIT_TEXT_PX = 128;
const LARGE_TEXT_STEP = 4;

/** The highest code of a text's own size: MAX_TEXT_UNITS's. */
export const MAX_TEXT_PX = UNIT_TEXT_PX + (MAX_TEXT_UNITS - UNIT_TEXT_PX) / LARGE_TEXT_STEP;

/**
 * textSizeCode
 *
 * Args:    textSize: a brick's text size, an index in TEXT_SIZES; textPx: its own size's
 *          code (textOfSize), 0 for its preset's
 * Returns: its size code: an index in TEXT_SIZES (0 to 7), or its own size's (8 to MAX_TEXT_PX).
 *          The two ranges never meet, so a function that took an index takes the code
 *          (docs/specs/free-values.md)
 */
export function textSizeCode(textSize: number, textPx = 0): number {
  return textPx !== 0 ? textPx : textSize;
}

/**
 * textUnits
 *
 * Args:    code: a text's size code (textSizeCode)
 * Returns: its font size, in board units: its preset's (M for no such preset), or its own
 */
export function textUnits(code: number): number {
  if (code > UNIT_TEXT_PX) {
    return UNIT_TEXT_PX + (code - UNIT_TEXT_PX) * LARGE_TEXT_STEP;
  }

  return code >= TEXT_SIZES.length ? code : (TEXT_SIZES[code] ?? TEXT_SIZES[1]);
}

/**
 * textBand
 *
 * Args:    code: a text's size code (textSizeCode)
 * Returns: the preset it is drawn with on the screen, an index in TEXT_SIZES: its own, or for a
 *          size of its own the largest preset at or below it (S below S)
 * Purpose: the texts are drawn in a layer a preset, shown once its size is readable
 */
export function textBand(code: number): number {
  if (code < TEXT_SIZES.length) {
    return code;
  }

  let band = 0;

  for (let i = 1; i < TEXT_SIZES.length; i++) {
    band = (TEXT_SIZES[i] ?? 0) <= code ? i : band;
  }

  return band;
}

/**
 * textSizeUp
 *
 * Args:    code: a text's size code (textSizeCode)
 * Returns: the code a size up, for a rich text's title line (docs/specs/rich-text.md): the next
 *          preset, or the first preset above a size of its own; the largest stays the largest
 */
export function textSizeUp(code: number): number {
  if (code < TEXT_SIZES.length) {
    return Math.min(code + 1, TEXT_SIZES.length - 1);
  }

  return TEXT_SIZES.find((size) => size > code) ?? code;
}

/**
 * textOfSize
 *
 * Args:    px: a text size in board units, held to MIN_TEXT_PX to MAX_TEXT_UNITS, past 128 to a
 *          multiple of 4
 * Returns: the pair a brick stores: a preset's size as that preset, another as its own size's code
 *          with the preset of its band (docs/specs/free-values.md)
 */
export function textOfSize(px: number): { textSize: number; textPx: number } {
  const units = Math.min(MAX_TEXT_UNITS, Math.max(MIN_TEXT_PX, Math.round(px)));
  const held =
    units > UNIT_TEXT_PX
      ? UNIT_TEXT_PX + Math.round((units - UNIT_TEXT_PX) / LARGE_TEXT_STEP)
      : units;
  const preset = (TEXT_SIZES as readonly number[]).indexOf(held);

  return preset >= 0 ? { textSize: preset, textPx: 0 } : { textSize: textBand(held), textPx: held };
}

/**
 * heldTextUnits
 *
 * Args:    px: a text size asked for, in board units
 * Returns: the size a text given it has: within its limits, past 128 a multiple of 4
 */
export function heldTextUnits(px: number): number {
  const { textSize, textPx } = textOfSize(px);

  return textUnits(textSizeCode(textSize, textPx));
}

/**
 * isTextPx
 *
 * Args:    textPx: a brick's own text size's code
 * Returns: whether it may be stored: 0, or a whole code from MIN_TEXT_PX to MAX_TEXT_PX that is
 *          no preset's
 */
export function isTextPx(textPx: number): boolean {
  return (
    textPx === 0 ||
    (Number.isInteger(textPx) &&
      textPx >= MIN_TEXT_PX &&
      textPx <= MAX_TEXT_PX &&
      !(TEXT_SIZES as readonly number[]).includes(textPx))
  );
}

/**
 * The families a text may be set in (docs/specs/figma-like-pocs.md, the Storage), by value: a
 * brick's `font` holds one in its bits 0-1. Inter, 0, is the face every text had before.
 */
export const FONT_FAMILIES = ['Inter', 'Source Serif 4', 'JetBrains Mono', 'Caveat'] as const;

/** The weights a text may have, by value: a brick's `font` holds one in its bits 2-3. */
export const FONT_WEIGHTS = [400, 500, 600, 700] as const;

/** The font of every text before: Inter 400. */
export const DEFAULT_FONT = 0;

/** The highest `font`: its bits 4-7 are free, so they are 0. */
export const MAX_FONT = 15;

/**
 * fontOf, fontFamily, fontWeight
 *
 * Usage:  a text's font packed in one byte from its family and weight (indexes in FONT_FAMILIES
 *         and FONT_WEIGHTS), and back.
 */
export function fontOf(family: number, weight: number): number {
  return (family & 3) | ((weight & 3) << 2);
}

export function fontFamily(font: number): number {
  return font & 3;
}

export function fontWeight(font: number): number {
  return (font >>> 2) & 3;
}

/**
 * The line heights a text may have of its own, in percent of its size (docs/specs/figma-like-pocs.md):
 * 0 is the default (20/14 of the size), else MIN_LINE_HEIGHT to MAX_LINE_HEIGHT.
 */
export const DEFAULT_LINE_HEIGHT = 0;
export const MIN_LINE_HEIGHT = 100;
export const MAX_LINE_HEIGHT = 200;

/**
 * isLineHeight
 *
 * Args:    value: a brick's or an arrow's line height
 * Returns: whether it may be stored: 0, or a whole percent from MIN_LINE_HEIGHT to MAX_LINE_HEIGHT
 */
export function isLineHeight(value: number): boolean {
  return (
    value === DEFAULT_LINE_HEIGHT ||
    (Number.isInteger(value) && value >= MIN_LINE_HEIGHT && value <= MAX_LINE_HEIGHT)
  );
}

/**
 * A brick's drop shadow (docs/specs/figma-like-pocs.md), packed in 32 bits: its x offset (bits
 * 0-7) and y offset (8-15) as int8 in board units, MIN_SHADOW_OFFSET to MAX_SHADOW_OFFSET, its
 * blur (16-23) in board units, 0 to MAX_SHADOW_BLUR, and its colour (24-31), a paint id (0 to
 * MAX_PAINT: the theme's colours, then the board's own, its alpha in the colour). 0 is none.
 */
export const NO_SHADOW = 0;
export const MIN_SHADOW_OFFSET = -64;
export const MAX_SHADOW_OFFSET = 63;
export const MAX_SHADOW_BLUR = 64;

/**
 * Shadow
 *
 * Usage:  a drop shadow, unpacked: its offsets and blur in board units, its colour a paint id.
 */
export interface Shadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly color: number;
}

/**
 * packShadow, unpackShadow
 *
 * Usage:  a shadow packed in the brick's 32 bits, its fields in their ranges, and back.
 */
export function packShadow(shadow: Shadow): number {
  return (
    ((shadow.x & 0xff) |
      ((shadow.y & 0xff) << 8) |
      ((shadow.blur & 0xff) << 16) |
      ((shadow.color & 0xff) << 24)) >>>
    0
  );
}

export function unpackShadow(value: number): Shadow {
  return {
    x: (value << 24) >> 24,
    y: (value << 16) >> 24,
    blur: (value >>> 16) & 0xff,
    color: value >>> 24,
  };
}

/**
 * isShadow
 *
 * Args:    value: anything
 * Returns: whether it is a packed shadow: an integer of 32 bits whose offsets, blur and colour are
 *          in their ranges (0, none, is one)
 */
export function isShadow(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    return false;
  }

  const shadow = unpackShadow(value);
  return (
    shadow.x >= MIN_SHADOW_OFFSET &&
    shadow.x <= MAX_SHADOW_OFFSET &&
    shadow.y >= MIN_SHADOW_OFFSET &&
    shadow.y <= MAX_SHADOW_OFFSET &&
    shadow.blur <= MAX_SHADOW_BLUR &&
    shadow.color <= MAX_PAINT
  );
}

/**
 * How a brick is sized along an axis (docs/specs/figma-like-pocs.md): its own size (fixed), its
 * content's (hug), or its frame's room (fill). A brick's `sizing` holds the width's in bits 0-1
 * and the height's in bits 2-3; 0 is fixed both ways, as every brick before.
 */
export const SIZING_FIXED = 0;
export const SIZING_HUG = 1;
export const SIZING_FILL = 2;

/** The highest `sizing`: fill both ways. */
export const MAX_SIZING = SIZING_FILL | (SIZING_FILL << 2);

/**
 * sizingOf, sizingWidth, sizingHeight
 *
 * Usage:  a brick's sizing packed from its width's and height's (SIZING_FIXED to SIZING_FILL),
 *         and back.
 */
export function sizingOf(width: number, height: number): number {
  return (width & 3) | ((height & 3) << 2);
}

export function sizingWidth(sizing: number): number {
  return sizing & 3;
}

export function sizingHeight(sizing: number): number {
  return (sizing >>> 2) & 3;
}

/**
 * isSizing
 *
 * Args:    value: a brick's sizing
 * Returns: whether it may be stored: each axis SIZING_FIXED to SIZING_FILL, bits 4-7 clear
 */
export function isSizing(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SIZING &&
    sizingWidth(value) <= SIZING_FILL &&
    sizingHeight(value) <= SIZING_FILL
  );
}

/**
 * How a picture fills a box (docs/specs/figma-like-pocs.md): cropped to cover it (0, the
 * default), or whole inside it (1).
 */
export const IMAGE_FIT_COVER = 0;
export const IMAGE_FIT_CONTAIN = 1;
export const MAX_IMAGE_FIT = IMAGE_FIT_CONTAIN;

/**
 * The lines a border or an arrow may be drawn with, as the `dashed` column holds them: solid,
 * dashed, dotted (docs/specs/figma-like-pocs.md). A change carries them as `dashed` (a boolean)
 * and `dotted` (a boolean, a dashed line's dots).
 */
export const DASH_SOLID = 0;
export const DASH_DASHED = 1;
export const DASH_DOTTED = 2;

/**
 * hasImageFill
 *
 * Args:    shape: a brick's
 * Returns: whether a picture may fill it (docs/specs/shadow-and-image-fill.md): a box's shape, a
 *          rectangle, its figures (a rectangle's look) included, an ellipse or a diamond
 */
export function hasImageFill(shape: number): boolean {
  return shape === SHAPE_RECTANGLE || shape === SHAPE_ELLIPSE || shape === SHAPE_DIAMOND;
}

/** A border with no colour of its own (docs/specs/stroke-colour.md), in the columns: it follows the
 * brick's colour. 255, never a colour stored; a change and the API say null. */
export const NO_STROKE_COLOR = 255;

/**
 * hasStrokeColor
 *
 * Args:    shape: a brick's
 * Returns: whether its border may have a colour apart from its text's
 *          (docs/specs/stroke-colour.md): a brick with both, a box's shape, a note or a frame; the
 *          others have one colour, `color`
 */
export function hasStrokeColor(shape: number): boolean {
  return (
    shape === SHAPE_RECTANGLE ||
    shape === SHAPE_ELLIPSE ||
    shape === SHAPE_DIAMOND ||
    shape === SHAPE_NOTE ||
    shape === SHAPE_FRAME ||
    shape === SHAPE_GRID
  );
}

/** The largest size of an arrow's label: XL, as its two bits hold (docs/specs/free-text.md). */
export const MAX_LABEL_TEXT_SIZE = 3;

/** The alignments of a brick's text: centred (every brick before, so 0), left or right. */
export const ALIGN_CENTER = 0;
export const ALIGN_LEFT = 1;
export const ALIGN_RIGHT = 2;

/** The highest alignment. */
export const MAX_ALIGN = ALIGN_RIGHT;

/** The side a box's text grows it to at least, in board units, and a picture lands at. */
export const MIN_BRICK_SIDE = 40;

/**
 * The smallest side a brick may have, in board units (docs/specs/layouts-without-limits.md): given
 * by an agent or typed; a free text's is MIN_TEXT_SIDE.
 */
export const MIN_SIDE = 1;

/** The smallest side a handle or a drag gives a brick: under it, it could not be caught again. */
export const MIN_HAND_SIDE = 8;

/**
 * The largest side of a brick, in board units (docs/specs/layouts-without-limits.md): under a
 * chunk's, so a brick reaches no further than the chunk after its own.
 */
export const MAX_BRICK_SIDE = 32_000;

/**
 * The largest side of most bricks, in board units: the one a chunk holds in a uint16, by 1/32 of a
 * unit. A larger brick is listed apart, and the places looked around for the others stay small.
 */
export const MAX_USUAL_SIDE = 2047;

/**
 * The smallest side of a free text, in board units: under a line of size S and its padding, so a
 * text of one line is never refused (docs/specs/free-text.md).
 */
export const MIN_TEXT_SIDE = 16;

/**
 * The smallest side of a stroke, in board units: a dot, or a straight line, is as thin as that
 * (docs/specs/pencil.md).
 */
export const MIN_STROKE_SIDE = 1;

/**
 * The highest order a brick may have (docs/specs/stacking-order.md): the orders run from 0 to it,
 * 2^22 of them, the depth buffer's half (the frames take the other half).
 */
export const MAX_ORDER = 2 ** 22 - 1;

/** The step between the orders given in turn: a free one always lies between two of them. */
export const ORDER_STEP = 2;

/**
 * Where a board's orders start when they are numbered (a migration, a seed, a renumbering): a
 * quarter of the range up, so bricks sent to the back have room as those brought to the front do.
 */
export const ORDER_START = 2 ** 20;

/** A create's order when it gives none: the top, chosen where the change is applied. */
export const ORDER_TOP = -1;

/**
 * The steps of a turn a brick's angle is kept in (docs/specs/rotation.md): its changes give the
 * angle in turns, from 0 inclusive to 1 exclusive, rounded to 1/ANGLE_STEPS; a chunk holds it as
 * a u16 of steps.
 */
export const ANGLE_STEPS = 65_536;

/**
 * angleStep, angleOf
 *
 * Usage:  an angle in turns rounded to its step (0 to ANGLE_STEPS - 1, a whole turn back to 0),
 *         and a step back in turns.
 */
export function angleStep(turns: number): number {
  return ((Math.round(turns * ANGLE_STEPS) % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS;
}

export function angleOf(step: number): number {
  return step / ANGLE_STEPS;
}

/**
 * How far a brick of MAX_USUAL_SIDE at most may reach from its top-left corner, turned
 * (docs/specs/rotation.md): its diagonal, ceil(MAX_USUAL_SIDE × √2). It reaches right and down this
 * far at most, and left and up TURNED_OVERHANG. A larger brick's reach is its chunk's own to know.
 */
export const MAX_REACH = 2895;

/**
 * How far a turned brick of MAX_USUAL_SIDE at most may reach left of or above its top-left corner: half its longest side,
 * as a long thin brick turned a quarter of a turn does (docs/specs/rotation.md).
 */
export const TURNED_OVERHANG = 1024;

/**
 * The deepest a brick or an arrow may lie in groups (docs/specs/groups.md): its `groups`, the ids
 * of the groups holding it from the outermost to the innermost, hold this many at most.
 */
export const MAX_GROUP_DEPTH = 16;

/** The highest id a group may have: the ids run from 1 to it (0 is none). */
export const MAX_GROUP_ID = 2 ** 31 - 1;

/**
 * Where the insides lie (docs/specs/insides.md): a frame's inside is a region of the same plane,
 * far from the board's own bricks, so the chunks, the hit test and every tool work in it as on the
 * board. The regions are squares of INSIDE_SIDE units, INSIDE_COLUMNS a row, from INSIDE_ORIGIN on
 * both axes: the board's own bricks lie before it.
 */
export const INSIDE_ORIGIN = 2 ** 30;

/** The side of an inside's region, in board units. */
export const INSIDE_SIDE = 2 ** 20;

/** The regions a row holds. */
export const INSIDE_COLUMNS = 1024;

/**
 * How far into its region an inside's frame corner maps: room above and left of it, so what is
 * drawn there stays in the region.
 */
export const INSIDE_PAD = 2 ** 18;

/**
 * The smallest and the largest scale of a frame's inside: units outside a unit inside. At the
 * smallest, the largest frame's inside (MAX_BRICK_SIDE / scale) still fits in its region.
 */
export const MIN_INSIDE_SCALE = 1 / 256;
export const MAX_INSIDE_SCALE = 16;

/** The highest id an inside may have: the ids run from 1 to it (0 is none). */
export const MAX_INSIDE_ID = MAX_GROUP_ID;

/**
 * Where the regions end, on each axis: the last column's and the last row's far side. A place in
 * an inside lies from INSIDE_ORIGIN to there.
 */
export const INSIDE_END_X = INSIDE_ORIGIN + INSIDE_COLUMNS * INSIDE_SIDE;
export const INSIDE_END_Y = INSIDE_ORIGIN + Math.ceil(MAX_INSIDE_ID / INSIDE_COLUMNS) * INSIDE_SIDE;

/**
 * insideOrigin
 *
 * Args:    id: an inside's, 1 to MAX_INSIDE_ID
 * Returns: the point of its region its frame's top-left corner maps to; a point q of the frame
 *          maps to origin + (q - frame's corner) / scale
 */
export function insideOrigin(id: number): { x: number; y: number } {
  return {
    x: INSIDE_ORIGIN + ((id - 1) % INSIDE_COLUMNS) * INSIDE_SIDE + INSIDE_PAD,
    y: INSIDE_ORIGIN + Math.floor((id - 1) / INSIDE_COLUMNS) * INSIDE_SIDE + INSIDE_PAD,
  };
}

/**
 * insideAt
 *
 * Args:    x, y: a board point
 * Returns: the id of the inside whose region holds it, 0 for the board itself
 */
export function insideAt(x: number, y: number): number {
  if (!(x >= INSIDE_ORIGIN && y >= INSIDE_ORIGIN)) {
    return 0;
  }

  const column = Math.floor((x - INSIDE_ORIGIN) / INSIDE_SIDE);

  if (column >= INSIDE_COLUMNS) {
    return 0;
  }

  const id = Math.floor((y - INSIDE_ORIGIN) / INSIDE_SIDE) * INSIDE_COLUMNS + column + 1;
  return id <= MAX_INSIDE_ID ? id : 0;
}

/** The longest text of a brick, in characters (code points). */
export const MAX_TEXT_LENGTH = 5000;

/** The longest name of a brick or of an arrow, in characters (docs/specs/layers-and-modes.md). */
export const MAX_NAME_LENGTH = 200;

/**
 * Bricks
 *
 * Usage:  the bricks of a board or a chunk, as columns of the same length, in drawing order.
 * Fields:
 *   - x, y:          the top-left corner, in board units
 *   - width, height: the size, in board units (MIN_SIDE to MAX_BRICK_SIDE)
 *   - fill:          the index of the fill in BRICK_FILLS
 *   - color:         the index of the colour in BRICK_COLORS (its text, and its border unless it
 *                    has a colour of its own)
 *   - strokeColor:   its border's own colour, NO_STROKE_COLOR for one that follows `color`
 *                    (docs/specs/stroke-colour.md)
 *   - border:        BORDER_NONE, BORDER_THIN or BORDER_THICK
 *   - dashed:        DASH_SOLID, DASH_DASHED or DASH_DOTTED: its border's line
 *   - textSize:      the index of the text's size in TEXT_SIZES
 *   - align:         ALIGN_CENTER, ALIGN_LEFT or ALIGN_RIGHT
 *   - shape:         SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_NOTE, SHAPE_DIAMOND, SHAPE_TEXT or
 *                    SHAPE_FRAME
 *   - handSized:     1 for a brick resized by hand, which no longer fits its text; 0 otherwise
 *   - text:          the text, MAX_TEXT_LENGTH characters at most
 *   - points:        a stroke's points (board.stroke.ts), empty for any other shape
 *   - order:         its place in the board's stacking order, 0 to MAX_ORDER, the higher drawn
 *                    over (docs/specs/stacking-order.md)
 *   - groups:        the ids of the groups holding it, from the outermost to the innermost, none
 *                    for a brick in no group (docs/specs/groups.md)
 *   - angle:         how far it is turned about its centre, in 1/ANGLE_STEPS of a turn, clockwise
 *                    on the screen (docs/specs/rotation.md)
 *   - image:         an image's hash, NO_IMAGE for any other shape (docs/specs/images.md)
 *   - imageAverage:  an image's average colour, 0xRRGGBB, drawn while its picture loads; 0 for
 *                    any other shape
 *   - inside:        a frame's inside's id, 0 for none and for any other shape
 *                    (docs/specs/insides.md)
 *   - insideScale:   its scale, units outside a unit inside; 1 when it has none
 *   - layout:        a frame's layout, packed (board.layout.ts), 0 for none and for any other
 *                    shape (docs/specs/container-layout.md)
 *   - look:          its look, packed (board.look.ts): a rectangle's corners, slant and points, a
 *                    filled shape's fill opacity; 0 for today's look (docs/specs/shape-settings.md)
 *   - rich:          1 for a brick whose text is read as rich text (board.rich-text.ts,
 *                    docs/specs/rich-text.md), 0 for a text drawn as typed
 *   - borderWidth:   its border's own width in half units, 0 for its preset's
 *                    (docs/specs/free-values.md)
 *   - textPx:        its text's own size in board units, 0 for its preset's
 *                    (docs/specs/free-values.md)
 *   - font:          its text's family and weight (fontOf), 0 for Inter 400
 *   - lineHeight:    its text's line height in percent of its size, 0 for the default
 *   - shadow:        its drop shadow, packed (packShadow), 0 for none
 *   - sizing:        its sizing along each axis (sizingOf), 0 for fixed both ways
 *   - imageFit:      how its picture fills it, IMAGE_FIT_COVER or IMAGE_FIT_CONTAIN
 *                    (the last five: docs/specs/figma-like-pocs.md, the Storage)
 *   - parent:        the id of the frame holding it, 0 for none (docs/specs/layouts-without-limits.md)
 *   - absolute:      1 for a child that takes no place in its frame's layout, 0 otherwise
 *   - clip:          1 for a frame that clips what it holds, 0 otherwise
 *   - layoutMore:    what its layout says past its number, and what it asks of its frame's
 *                    (board.layout-more.ts), '' for none
 *   - hidden:        1 for a brick hidden, 0 otherwise (docs/specs/layers-and-modes.md)
 *   - name:          the name it was given in the layers, '' for none
 *   - styleMore:     what its look says past these columns (board.style-more.ts), '' for nothing
 *   - definitions:   the definitions of the tables, the enums and the groups (board.database.ts), by
 *                    their bricks' indexes: the few that have one, not a column of them all
 *
 * x and y are float64: a brick in an inside lies past INSIDE_ORIGIN, where a float32 no longer
 * holds a 1/32 unit.
 */
export interface Bricks {
  readonly x: Float64Array<ArrayBuffer>;
  readonly y: Float64Array<ArrayBuffer>;
  readonly width: Float32Array<ArrayBuffer>;
  readonly height: Float32Array<ArrayBuffer>;
  readonly fill: Uint8Array<ArrayBuffer>;
  readonly color: Uint8Array<ArrayBuffer>;
  readonly strokeColor: Uint8Array<ArrayBuffer>;
  readonly border: Uint8Array<ArrayBuffer>;
  readonly dashed: Uint8Array<ArrayBuffer>;
  readonly textSize: Uint8Array<ArrayBuffer>;
  readonly align: Uint8Array<ArrayBuffer>;
  readonly shape: Uint8Array<ArrayBuffer>;
  readonly handSized: Uint8Array<ArrayBuffer>;
  /** 1 for a locked brick (docs/specs/lock.md), 0 otherwise. */
  readonly locked: Uint8Array<ArrayBuffer>;
  readonly text: string[];
  readonly points: Uint8Array[];
  readonly order: Uint32Array<ArrayBuffer>;
  readonly groups: (readonly number[])[];
  readonly angle: Uint16Array<ArrayBuffer>;
  readonly image: string[];
  readonly imageAverage: Uint32Array<ArrayBuffer>;
  readonly inside: Uint32Array<ArrayBuffer>;
  readonly insideScale: Float32Array<ArrayBuffer>;
  readonly layout: Uint32Array<ArrayBuffer>;
  readonly look: Uint32Array<ArrayBuffer>;
  readonly rich: Uint8Array<ArrayBuffer>;
  readonly borderWidth: Uint8Array<ArrayBuffer>;
  readonly textPx: Uint8Array<ArrayBuffer>;
  readonly font: Uint8Array<ArrayBuffer>;
  readonly lineHeight: Uint8Array<ArrayBuffer>;
  readonly shadow: Uint32Array<ArrayBuffer>;
  readonly sizing: Uint8Array<ArrayBuffer>;
  readonly imageFit: Uint8Array<ArrayBuffer>;
  readonly parent: Uint32Array<ArrayBuffer>;
  readonly absolute: Uint8Array<ArrayBuffer>;
  readonly clip: Uint8Array<ArrayBuffer>;
  readonly layoutMore: string[];
  readonly hidden: Uint8Array<ArrayBuffer>;
  readonly name: string[];
  readonly styleMore: string[];
  readonly definitions: Map<number, string>;
}

// The points of a brick that is not a stroke, shared
const NO_POINTS = new Uint8Array(0);

/** The groups of a brick or an arrow in none, shared: never written to. */
export const NO_GROUPS: readonly number[] = Object.freeze([]);

/**
 * allocateBricks
 *
 * Args:    count: the number of bricks, a non-negative integer
 * Returns: `count` bricks, every value zero and every text empty, for a writer to fill in place
 * Purpose: throws when the count is not a non-negative integer
 */
export function allocateBricks(count: number): Bricks {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Not a brick count: ${String(count)}`);
  }

  return {
    x: new Float64Array(count),
    y: new Float64Array(count),
    width: new Float32Array(count),
    height: new Float32Array(count),
    fill: new Uint8Array(count),
    color: new Uint8Array(count),
    strokeColor: new Uint8Array(count).fill(NO_STROKE_COLOR),
    border: new Uint8Array(count),
    dashed: new Uint8Array(count),
    textSize: new Uint8Array(count),
    align: new Uint8Array(count),
    shape: new Uint8Array(count),
    handSized: new Uint8Array(count),
    locked: new Uint8Array(count),
    text: Array.from({ length: count }, () => ''),
    points: Array.from({ length: count }, () => NO_POINTS),
    order: new Uint32Array(count),
    groups: Array.from({ length: count }, () => NO_GROUPS),
    angle: new Uint16Array(count),
    image: Array.from({ length: count }, () => NO_IMAGE),
    imageAverage: new Uint32Array(count),
    inside: new Uint32Array(count),
    insideScale: new Float32Array(count).fill(1),
    layout: new Uint32Array(count),
    look: new Uint32Array(count),
    rich: new Uint8Array(count),
    borderWidth: new Uint8Array(count),
    textPx: new Uint8Array(count),
    font: new Uint8Array(count),
    lineHeight: new Uint8Array(count),
    shadow: new Uint32Array(count),
    sizing: new Uint8Array(count),
    imageFit: new Uint8Array(count),
    parent: new Uint32Array(count),
    absolute: new Uint8Array(count),
    clip: new Uint8Array(count),
    layoutMore: new Array<string>(count).fill(''),
    hidden: new Uint8Array(count),
    name: new Array<string>(count).fill(''),
    styleMore: new Array<string>(count).fill(''),
    definitions: new Map(),
  };
}
