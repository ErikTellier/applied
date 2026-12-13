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

/** The borders, by value: none, thin, thick; their widths, in board units. */
export const BORDER_NONE = 0;
export const BORDER_THIN = 1;
export const BORDER_THICK = 2;
export const BORDER_WIDTHS = [0, 1.5, 3] as const;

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

/** The longest name an icon may have, in characters. */
export const MAX_ICON_NAME = 64;

/** An icon's side, in board units, when it is placed. */
export const ICON_SIDE = 64;

/** The smallest side an icon may have, in board units. */
export const MIN_ICON_SIDE = 16;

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

/** The highest shape a brick may have. */
export const MAX_SHAPE = SHAPE_ICON;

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

/** The largest size of an arrow's label: XL, as its two bits hold (docs/specs/free-text.md). */
export const MAX_LABEL_TEXT_SIZE = 3;

/** The alignments of a brick's text: centred (every brick before, so 0), left or right. */
export const ALIGN_CENTER = 0;
export const ALIGN_LEFT = 1;
export const ALIGN_RIGHT = 2;

/** The highest alignment. */
export const MAX_ALIGN = ALIGN_RIGHT;

/** The smallest and the largest side of a brick, in board units. */
export const MIN_BRICK_SIDE = 40;
export const MAX_BRICK_SIDE = 2047;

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
 * How far a brick may reach from its top-left corner, turned (docs/specs/rotation.md): the
 * diagonal of the largest brick, ceil(MAX_BRICK_SIDE × √2). It reaches right and down this far at
 * most, and left and up TURNED_OVERHANG.
 */
export const MAX_REACH = 2895;

/**
 * How far a turned brick may reach left of or above its top-left corner: half its longest side,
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
export const MAX_TEXT_LENGTH = 500;

/**
 * The longest definition of a Database page's object (docs/specs/database-editor.md): a table's,
 * an enum's or a relation's text is a JSON object starting `{"v":`, about 150 characters a column,
 * so it may be longer than a written text.
 */
export const MAX_DEFINITION_LENGTH = 20_000;

/**
 * maxTextLength
 *
 * Args:    text: a brick's or a label's text
 * Returns: the most characters it may have: MAX_DEFINITION_LENGTH for a definition (a text
 *          starting `{"v":`), MAX_TEXT_LENGTH otherwise
 */
export function maxTextLength(text: string): number {
  return text.startsWith('{"v":') ? MAX_DEFINITION_LENGTH : MAX_TEXT_LENGTH;
}

/**
 * A brick's or an arrow's role on a diagram page (docs/specs/diagram-pages.md): NO_ROLE for none,
 * an annotation, as every brick of a whiteboard, or one of its page's type's roles, up to MAX_ROLE.
 * The contracts check only the range: a role's meaning is its type's.
 */
export const NO_ROLE = 0;
export const MAX_ROLE = 255;

/**
 * Bricks
 *
 * Usage:  the bricks of a board or a chunk, as columns of the same length, in drawing order.
 * Fields:
 *   - x, y:          the top-left corner, in board units
 *   - width, height: the size, in board units (MIN_BRICK_SIDE to MAX_BRICK_SIDE)
 *   - fill:          the index of the fill in BRICK_FILLS
 *   - color:         the index of the colour in BRICK_COLORS (its border and its text)
 *   - border:        BORDER_NONE, BORDER_THIN or BORDER_THICK
 *   - dashed:        1 for a dashed border, 0 for a solid one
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
 *   - role:          its role on a diagram page, NO_ROLE to MAX_ROLE, its meaning its page's
 *                    type's; NO_ROLE for none (docs/specs/diagram-pages.md)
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
  readonly look: Uint16Array<ArrayBuffer>;
  readonly rich: Uint8Array<ArrayBuffer>;
  readonly role: Uint8Array<ArrayBuffer>;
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
    look: new Uint16Array(count),
    rich: new Uint8Array(count),
    role: new Uint8Array(count),
  };
}
