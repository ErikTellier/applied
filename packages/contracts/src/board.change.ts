// The changes to a board's bricks and arrows (docs/specs/live-layer.md, Key functionality 1;
// docs/specs/arrows.md): a brick or an arrow created, updated or deleted, sent by the page in batches (POST /v1/board/changes) and checked
// the same way on both sides, here rather than with a schema library, so the page loads nothing
// more. Positions and sizes are rounded to the chunks' step, so a brick baked again lies exactly
// where it was drawn live.
import {
  ALIGN_CENTER,
  BORDER_THICK,
  borderOfWidth,
  MAX_BORDER_HALVES,
  MAX_TEXT_PX,
  MAX_USUAL_SIDE,
  MIN_TEXT_PX,
  textOfSize,
  textUnits,
  MAX_PAINT,
  COLOR_INK,
  MAX_ALIGN,
  MAX_BRICK_SIDE,
  MAX_GROUP_DEPTH,
  MAX_GROUP_ID,
  INSIDE_END_X,
  INSIDE_END_Y,
  INSIDE_ORIGIN,
  MAX_INSIDE_ID,
  MAX_INSIDE_SCALE,
  MIN_INSIDE_SCALE,
  MAX_LABEL_TEXT_SIZE,
  MAX_ORDER,
  isIconName,
  MAX_SHAPE,
  MAX_DEFINITION_LENGTH,
  SHAPE_TABLE,
  SHAPE_GRID,
  definitionKind,
  isDatabaseBlock,
  ORDER_TOP,
  angleOf,
  angleStep,
  MAX_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  MIN_STROKE_SIDE,
  MIN_TEXT_SIDE,
  SHAPE_RECTANGLE,
  SHAPE_FRAME,
  SHAPE_CARD,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  NO_IMAGE,
  isImageHash,
  TEXT_SIZES,
  hasImageFill,
  hasStrokeColor,
  isLineHeight,
  isShadow,
  isSizing,
  MAX_BORDER_HALVES as MAX_LINE_HALVES,
  MAX_FONT,
  MAX_IMAGE_FIT,
  MAX_LINE_HEIGHT,
  MIN_LINE_HEIGHT,
} from './board.brick.js';
import { CHUNK_STEP } from './board.chunk.js';
import { GRID_MARK, readGrid } from './board.grid.js';
import { isLayout, NO_LAYOUT } from './board.layout.js';
import { isLayoutMore } from './board.layout-more.js';
import { isStyleMore } from './board.style-more.js';
import { isLook, lookRule, NO_LOOK } from './board.look.js';
import { hasRichText } from './board.rich-text.js';
import { fromBase64, strokeRule } from './board.stroke.js';
import {
  MAX_BENDS,
  ARROW_TEXT_SIZE,
  ARROW_THICK,
  ARROW_THIN,
  HEAD_ARROW,
  HEAD_KINDS,
  HEAD_NONE,
  ROUTE_ELBOW,
  ROUTES,
  LABEL_MIDDLE,
  SIDE_W,
  type ArrowEnd,
  type ArrowFields,
} from './board.arrow.js';

/** The farthest a brick's corner may lie from the board's origin, in board units: float32 keeps
 * 1/64 unit up to there. */
export const BOARD_EXTENT = 2 ** 18;

/** The most changes a batch may hold. */
export const MAX_BATCH = 500;

/** The step positions and sizes are rounded to, in board units (the chunks' step). */
export const BRICK_STEP = CHUNK_STEP;

/**
 * BrickFields
 *
 * Usage:  a brick's values, as the API stores them and a change carries them: its top-left corner
 * and size in board units, its fill (index in BRICK_FILLS), border (BORDER_NONE to BORDER_THICK),
 * whether the border is dashed, its text, its text's size (index in TEXT_SIZES) and alignment
 * (ALIGN_CENTER to ALIGN_RIGHT; a create without one is centred, docs/specs/free-text.md), its
 * shape (SHAPE_RECTANGLE to SHAPE_TEXT; a create without one makes a rectangle), its colour (index
 * in BRICK_COLORS, docs/specs/diamond-and-colours.md; a create without one is Ink), and
 * whether it was sized by hand, so it no longer fits its text (docs/specs/note.md; a create
 * without it follows its text), and a stroke's points, as base64 (board.stroke.ts,
 * docs/specs/pencil.md; '' for any other shape, and for a create without them), and its order
 * (0 to MAX_ORDER, docs/specs/stacking-order.md; ORDER_TOP for a create without one, which takes
 * the board's top where it is applied), and the ids of the groups holding it, from the outermost to
 * the innermost (docs/specs/groups.md; none for a create without them), and how far it is turned
 * about its centre, in turns from 0 to 1, clockwise on the screen (docs/specs/rotation.md; 0 for a
 * create without one), and whether it is locked: no gesture moves, changes or deletes it
 * (docs/specs/lock.md; unlocked for a create without the flag), and an image's hash
 * (docs/specs/images.md; NO_IMAGE for any other shape, and for a create without one), and a
 * frame's inside and its scale (docs/specs/insides.md; 0 and 1, none, for any other shape, and
 * when absent: a literal of the page may leave them out), and a frame's layout, packed
 * (docs/specs/container-layout.md, board.layout.ts; NO_LAYOUT for any other shape, and when absent),
 * and its look, packed (docs/specs/shape-settings.md, board.look.ts; NO_LOOK when absent), and
 * whether its text is rich (docs/specs/rich-text.md, board.rich-text.ts; a text drawn as typed
 * when absent).
 *
 * A place lies on the board (within BOARD_EXTENT of its origin) or in an inside's region, from
 * INSIDE_ORIGIN to INSIDE_END_X and INSIDE_END_Y.
 */
export interface BrickFields {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  color: number;
  border: number;
  dashed: boolean;
  text: string;
  textSize: number;
  align: number;
  shape: number;
  handSized: boolean;
  points: string;
  order: number;
  groups: number[];
  angle: number;
  locked: boolean;
  image: string;
  inside?: number;
  insideScale?: number;
  layout?: number;
  look?: number;
  rich?: boolean;
  /** The border's own width in half units (docs/specs/free-values.md), absent or 0 for its
   * preset's: a pair borderOfWidth gives. */
  borderWidth?: number;
  /** The text's own size in board units (docs/specs/free-values.md), absent or 0 for its
   * preset's: a pair textOfSize gives. */
  textPx?: number;
  /** The values of the Figma-like POCs (docs/specs/figma-like-pocs.md, the Storage), each absent
   * or 0 (false) for today's look: the text's font (fontOf), its line height in percent (100 to
   * 200), the drop shadow, packed (packShadow), the sizing along each axis (sizingOf), how a
   * picture fills the box (IMAGE_FIT_COVER or IMAGE_FIT_CONTAIN), and a dashed border's dots
   * (`dashed` true and `dotted` true: the column's DASH_DOTTED). */
  font?: number;
  lineHeight?: number;
  shadow?: number;
  sizing?: number;
  imageFit?: number;
  dotted?: boolean;
  /** The border's own colour, a paint (docs/specs/stroke-colour.md), absent or null for one that
   * follows `color`. */
  strokeColor?: number | null;
  /** The frame holding it (docs/specs/layouts-without-limits.md, step 2): its id, or in a change
   * the reference of a frame the same batch creates; absent or null for none. The brick is its
   * child wherever it lies, and drawn over it. */
  parent?: number | string | null;
  /** Whether a layout leaves it where it is, its place kept from the frame's corner: a child that
   * takes no slot and makes the frame no larger; absent or false for one placed by the layout. */
  absolute?: boolean;
  /** Whether a frame draws what it holds, at any depth, within its outline alone (step 3); absent
   * or false for one that hides nothing, and no meaning on another brick. */
  clip?: boolean;
  /** What its layout says past its number, and what it asks of its frame's (step 4;
   * board.layout-more.ts); absent or '' for nothing. */
  layoutMore?: string;
  /** Whether it is hidden (docs/specs/layers-and-modes.md): not drawn nor met, its place kept; what
   * a hidden frame holds, at any depth, is hidden with it. Absent or false for one shown. */
  hidden?: boolean;
  /** The name it was given in the layers; absent or '' for none. A frame and a card have none: their
   * title is their name. */
  name?: string;
  /** What its look says past its other fields (docs/specs/inspector-looks.md; board.style-more.ts);
   * absent or '' for nothing. */
  styleMore?: string;
  /** A table's, an enum's or a group's definition (docs/specs/database-diagram.md;
   * board.database.ts); absent or '' for none. */
  definition?: string;
}

/**
 * brickRule
 *
 * Args:
 *   - brick: a brick as created, or as it is once updated
 *   - was:   its shape before the update, none for a create
 * Returns: why it breaks a rule no field alone can say (docs/specs/free-text.md), or undefined: a
 * free text has no fill and no border; a brick is MIN_SIDE a side at least, a free text
 * goes down to MIN_TEXT_SIDE; a free text never becomes a shape, nor a shape a free text; a
 * frame's title is one line, and a frame never becomes another shape, nor another shape a frame
 * (docs/specs/frames.md); a stroke has points, no text, no fill and no border, goes down to
 * MIN_STROKE_SIDE, and never becomes another shape, nor another shape a stroke; any other shape
 * has no points (docs/specs/pencil.md); a frame is not turned (docs/specs/rotation.md); an image
 * has a hash, no text and no fill, never becomes another shape nor another shape an image, and no
 * other shape has a hash (docs/specs/images.md); an icon has a name of its form, no fill and no
 * border, is square, and never becomes another shape nor another
 * shape an icon (docs/specs/icon-library.md); only a card has an inside, its page's region, and a
 * card always has one (docs/specs/page-cards-tile.md); only a frame has a layout
 * (docs/specs/container-layout.md); corners, a slant and points are a rectangle's, a
 * fill opacity a filled shape's (docs/specs/shape-settings.md); a stroke, an image and an icon have no rich text
 * (docs/specs/rich-text.md); a rectangle (its figures too), an ellipse and a diamond may hold a
 * picture, as their fill, and its fit (docs/specs/shadow-and-image-fill.md); only a brick with a
 * border and a text has a border's colour of its own (docs/specs/stroke-colour.md); a frame and a
 * card have no name but their title (docs/specs/layers-and-modes.md); a table and an enum have their
 * definition, no text, no fill, no border and no angle, and keep their shape; of the others, only a
 * frame may have a definition, a group's (docs/specs/database-diagram.md); a grid's text is its cells and
 * no other brick's is, it is not turned, and it keeps its shape (docs/specs/one-simple-app.md, item 21).
 * The text, the points, the angle, the image, the inside, the layout, the look, the rich flag, the
 * image fit and the border's colour are checked only when given (an update may leave them).
 */
export function brickRule(
  brick: Pick<BrickFields, 'width' | 'height' | 'fill' | 'border' | 'shape'> &
    Partial<
      Pick<
        BrickFields,
        | 'text'
        | 'points'
        | 'angle'
        | 'image'
        | 'inside'
        | 'layout'
        | 'look'
        | 'rich'
        | 'imageFit'
        | 'strokeColor'
        | 'name'
        | 'definition'
      >
    >,
  was?: number,
): string | undefined {
  const { definition } = brick;
  const block = isDatabaseBlock(brick.shape);

  if (was !== undefined && was !== brick.shape && (block || isDatabaseBlock(was))) {
    return 'a table or an enum cannot become another shape, nor another shape one';
  }

  if (definition !== undefined || (block && was === undefined)) {
    const kind = definitionKind(definition ?? '');
    const own = brick.shape === SHAPE_TABLE ? ['table'] : ['enum', 'type', 'view'];

    if (
      block ? !own.includes(kind) : kind !== '' && (kind !== 'group' || brick.shape !== SHAPE_FRAME)
    ) {
      return 'a table, an enum and a group have a definition of their kind, no other brick';
    }
  }

  if (
    block &&
    ((brick.text ?? '') !== '' ||
      brick.fill !== 0 ||
      brick.border !== 0 ||
      (brick.name ?? '') !== '' ||
      (brick.points ?? '') !== '' ||
      (brick.angle ?? 0) !== 0)
  ) {
    return 'a table and an enum have no text, name, fill, border, points nor angle';
  }

  const grid = brick.shape === SHAPE_GRID;

  if (was !== undefined && (was === SHAPE_GRID) !== grid) {
    return 'a grid cannot become another shape, nor another shape a grid';
  }

  if (brick.text !== undefined && brick.text.startsWith(GRID_MARK) !== grid) {
    return "a grid's text is its cells, no other brick's is";
  }

  if (grid && (brick.angle ?? 0) !== 0) {
    return 'a grid is not turned';
  }

  // A picture fills a box's shapes too (docs/specs/shadow-and-image-fill.md): a box of
  // those shapes may hold a hash, and an image fit
  if (brick.imageFit !== undefined && brick.imageFit !== 0 && !hasImageFill(brick.shape)) {
    return 'only a rectangle, an ellipse or a diamond has an image fit';
  }

  if ((brick.name ?? '') !== '' && (brick.shape === SHAPE_FRAME || brick.shape === SHAPE_CARD)) {
    return 'a frame and a page card have their title for a name';
  }

  if ((brick.strokeColor ?? null) !== null && !hasStrokeColor(brick.shape)) {
    return 'this brick has no colour of its own for its border';
  }

  if (brick.inside !== undefined && brick.inside !== 0 && brick.shape !== SHAPE_CARD) {
    return 'only a card has an inside';
  }

  if (brick.shape === SHAPE_CARD && (brick.inside ?? 0) === 0) {
    return 'a card has an inside';
  }

  if (brick.layout !== undefined && brick.layout !== NO_LAYOUT && brick.shape !== SHAPE_FRAME) {
    return 'only a frame has a layout';
  }

  if (brick.look !== undefined && brick.look !== NO_LOOK) {
    const refused = lookRule(brick.shape, brick.look);

    if (refused !== undefined) {
      return refused;
    }
  }

  if (brick.rich === true && !hasRichText(brick.shape)) {
    return 'this brick has no rich text';
  }

  const image = brick.shape === SHAPE_IMAGE;

  if (was !== undefined && (was === SHAPE_IMAGE) !== image) {
    return 'an image cannot become another shape, nor another shape an image';
  }

  if (image) {
    if (brick.image === NO_IMAGE) {
      return 'an image has a hash';
    }

    if (brick.text !== undefined && brick.text !== '') {
      return 'an image has no text';
    }

    if (brick.points !== undefined && brick.points !== '') {
      return 'only a stroke has points';
    }

    if (brick.fill !== 0) {
      return 'an image has no fill';
    }

    return undefined;
  }

  if (brick.image !== undefined && brick.image !== NO_IMAGE && !hasImageFill(brick.shape)) {
    return 'only an image, a rectangle, an ellipse or a diamond has a hash';
  }

  const icon = brick.shape === SHAPE_ICON;

  if (was !== undefined && (was === SHAPE_ICON) !== icon) {
    return 'an icon cannot become another shape, nor another shape an icon';
  }

  if (icon) {
    if (brick.text !== undefined && !isIconName(brick.text)) {
      return 'an icon is named by 1 to 64 of a-z, 0-9 and -';
    }

    if (brick.points !== undefined && brick.points !== '') {
      return 'only a stroke has points';
    }

    if (brick.fill !== 0 || brick.border !== 0) {
      return 'an icon has no fill and no border';
    }

    if (brick.width !== brick.height) {
      return 'an icon is square';
    }

    return undefined;
  }

  const free = brick.shape === SHAPE_TEXT;
  const frame = brick.shape === SHAPE_FRAME;
  const stroke = brick.shape === SHAPE_STROKE;

  if (frame && brick.angle !== undefined && brick.angle !== 0) {
    return 'a frame is not turned';
  }

  if (was !== undefined && (was === SHAPE_STROKE) !== stroke) {
    return 'a stroke cannot become another shape, nor another shape a stroke';
  }

  if (stroke) {
    if (brick.points === '') {
      return 'a stroke has points';
    }

    if (brick.text !== undefined && brick.text !== '') {
      return 'a stroke has no text';
    }

    return brick.fill !== 0 || brick.border !== 0
      ? 'a stroke has no fill and no border'
      : undefined;
  }

  if (brick.points !== undefined && brick.points !== '') {
    return 'only a stroke has points';
  }

  if (was !== undefined && (was === SHAPE_TEXT) !== free) {
    return 'a free text cannot become a shape, nor a shape a free text';
  }

  // A frame and a page card turn into one another (docs/specs/page-cards-tile.md, item 9: Ctrl+Alt+F
  // on a frame, its undo, a page deleted), into no other shape
  const framed = (shape: number): boolean => shape === SHAPE_FRAME || shape === SHAPE_CARD;

  if (was !== undefined && framed(was) !== framed(brick.shape)) {
    return 'a frame cannot become another shape, nor another shape a frame';
  }

  if (frame && brick.text?.includes(String.fromCharCode(10)) === true) {
    return "a frame's title is one line";
  }

  if (free && (brick.fill !== 0 || brick.border !== 0)) {
    return 'a free text has no fill and no border';
  }

  return free && (brick.width < MIN_TEXT_SIDE || brick.height < MIN_TEXT_SIDE)
    ? 'a free text is 16 a side at least'
    : undefined;
}

/**
 * BrickChange
 *
 * Usage:  one change of a batch. A create names its brick by `ref`, a reference of the page's
 * own until the API gives its id; an update carries the fields it changes only.
 */
export type BrickChange =
  | { op: 'create'; ref: string; brick: BrickFields }
  | { op: 'update'; id: number; fields: Partial<BrickFields> }
  | { op: 'delete'; id: number };

/**
 * ChangedArrow
 *
 * Usage:  an arrow's fields as a change carries them: an end's brick is an id, the reference of a
 * brick created earlier in the same batch, or null.
 */
export type ChangedArrow = ArrowFields<number | string | null>;

/**
 * ArrowChange
 *
 * Usage:  a change of an arrow, in the same batches as the bricks' (`kind: 'arrow'`): a create
 * names it by `ref`; an update carries the fields it changes only, an end whole.
 */
export type ArrowChange =
  | { op: 'create'; kind: 'arrow'; ref: string; arrow: ChangedArrow }
  | { op: 'update'; kind: 'arrow'; id: number; fields: Partial<ChangedArrow> }
  | { op: 'delete'; kind: 'arrow'; id: number };

/**
 * BoardChange
 *
 * Usage:  one change of a batch: a brick's (no `kind`) or an arrow's.
 */
export type BoardChange = BrickChange | ArrowChange;

/**
 * isArrowChange
 *
 * Args:    change: a change of a batch
 * Returns: whether it is an arrow's
 */
export function isArrowChange(change: BoardChange): change is ArrowChange {
  return 'kind' in change;
}

/**
 * ChangeError
 *
 * Usage:  thrown by parseChanges: `path` names the value refused (`3.fields.width`), the message
 * says why.
 */
export class ChangeError extends Error {
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path}: ${reason}`);
    this.name = 'ChangeError';
  }
}

// Each field's check: the value rounded or kept, or a ChangeError
const FIELDS: { [K in keyof BrickFields]-?: (value: unknown, path: string) => BrickFields[K] } = {
  x: (value, path) => placed(value, path, MAX_USUAL_SIDE, INSIDE_END_X),
  y: (value, path) => placed(value, path, MAX_USUAL_SIDE, INSIDE_END_Y),
  width: (value, path) => rounded(value, path, MIN_STROKE_SIDE, MAX_BRICK_SIDE),
  height: (value, path) => rounded(value, path, MIN_STROKE_SIDE, MAX_BRICK_SIDE),
  fill: (value, path) => integer(value, path, MAX_PAINT),
  border: (value, path) => integer(value, path, BORDER_THICK),
  dashed: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  text: (value, path) => {
    if (typeof value !== 'string') {
      throw new ChangeError(path, 'not a string');
    }

    // A grid's cells (docs/specs/one-simple-app.md, item 21): checked whole, longer than a text may be
    if (value.startsWith(GRID_MARK)) {
      if (!readGrid(value)) {
        throw new ChangeError(path, 'not a grid');
      }

      return value;
    }

    // In code points, as the server counts (a Rust char)
    if (Array.from(value).length > MAX_TEXT_LENGTH) {
      throw new ChangeError(path, `longer than ${String(MAX_TEXT_LENGTH)} characters`);
    }

    return value;
  },
  textSize: (value, path) => integer(value, path, TEXT_SIZES.length - 1),
  align: (value, path) => integer(value, path, MAX_ALIGN),
  shape: (value, path) => integer(value, path, MAX_SHAPE),
  color: (value, path) => integer(value, path, MAX_PAINT),
  handSized: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  points: (value, path) => {
    if (typeof value !== 'string') {
      throw new ChangeError(path, 'not a string');
    }

    if (value === '') {
      return value;
    }

    const bytes = fromBase64(value);

    if (!bytes) {
      throw new ChangeError(path, 'not base64');
    }

    const rule = strokeRule(bytes);

    if (rule !== undefined) {
      throw new ChangeError(path, rule);
    }

    return value;
  },
  order: (value, path) => integer(value, path, MAX_ORDER),
  groups: (value, path) => groupsOf(value, path),
  angle: (value, path) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 1) {
      throw new ChangeError(path, 'not an angle from 0 to 1 (a turn)');
    }

    // Kept to its step, as a chunk holds it
    return angleOf(angleStep(value));
  },
  locked: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  image: (value, path) => {
    if (typeof value !== 'string' || (value !== NO_IMAGE && !isImageHash(value))) {
      throw new ChangeError(path, "not an image's hash");
    }

    return value;
  },
  inside: (value, path) => integer(value, path, MAX_INSIDE_ID),
  insideScale: (value, path) => {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < MIN_INSIDE_SCALE ||
      value > MAX_INSIDE_SCALE
    ) {
      throw new ChangeError(
        path,
        `not a scale from ${String(MIN_INSIDE_SCALE)} to ${String(MAX_INSIDE_SCALE)}`,
      );
    }

    // Kept to a float32, as a chunk holds it
    return Math.fround(value);
  },
  layout: (value, path) => {
    if (!isLayout(value)) {
      throw new ChangeError(path, 'not a layout');
    }

    return value;
  },
  look: (value, path) => {
    if (!isLook(value)) {
      throw new ChangeError(path, 'not a look');
    }

    return value;
  },
  rich: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  borderWidth: (value, path) => integer(value, path, MAX_BORDER_HALVES),
  textPx: (value, path) => {
    const px = integer(value, path, MAX_TEXT_PX);

    if (px !== 0 && px < MIN_TEXT_PX) {
      throw new ChangeError(
        path,
        `not 0 nor an integer from ${String(MIN_TEXT_PX)} to ${String(MAX_TEXT_PX)}`,
      );
    }

    return px;
  },
  font: (value, path) => integer(value, path, MAX_FONT),
  lineHeight: (value, path) => lineHeightOf(value, path),
  shadow: (value, path) => {
    if (!isShadow(value)) {
      throw new ChangeError(
        path,
        'not a shadow: x and y -64 to 63, a blur 0 to 64 and a paint 0 to 254, packed',
      );
    }

    return value;
  },
  sizing: (value, path) => {
    const sizing = integer(value, path, 255);

    if (!isSizing(sizing)) {
      throw new ChangeError(path, 'not a sizing: 0 to 2 a side, the width in bits 0-1');
    }

    return sizing;
  },
  imageFit: (value, path) => integer(value, path, MAX_IMAGE_FIT),
  dotted: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  strokeColor: (value, path) => (value === null ? null : integer(value, path, MAX_PAINT)),
  parent: (value, path) =>
    value === null
      ? null
      : typeof value === 'string'
        ? reference(value, path)
        : brickId(value, path),
  absolute: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  clip: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  layoutMore: (value, path) => {
    if (!isLayoutMore(value)) {
      throw new ChangeError(path, "not a layout's settings");
    }

    return value;
  },
  hidden: hiddenOf,
  name: nameOf,
  styleMore: (value, path) => {
    if (!isStyleMore(value)) {
      throw new ChangeError(path, "not a look's settings");
    }

    return value;
  },
  definition: (value, path) =>
    definitionOf(value, path, ['table', 'enum', 'type', 'view', 'group']),
};

// A definition of one of the kinds given, '' for none. Its kind and length alone: what it holds is
// checked by the server (crates/applied-contracts/src/database.rs), whose code is not worth its weight
// in the first script, where every change is checked
function definitionOf(value: unknown, path: string, kinds: readonly string[]): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_DEFINITION_LENGTH ||
    (value !== '' && !kinds.includes(definitionKind(value)))
  ) {
    throw new ChangeError(path, 'not a definition');
  }

  return value;
}

// Whether an object is hidden (docs/specs/layers-and-modes.md)
function hiddenOf(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ChangeError(path, 'not a boolean');
  }

  return value;
}

// An object's name: one line of MAX_NAME_LENGTH characters at most, '' for none
function nameOf(value: unknown, path: string): string {
  if (
    typeof value !== 'string' ||
    value.includes('\n') ||
    Array.from(value).length > MAX_NAME_LENGTH
  ) {
    throw new ChangeError(path, `not a line of ${String(MAX_NAME_LENGTH)} characters at most`);
  }

  return value;
}

// A line height (docs/specs/figma-like-pocs.md): 0 for the default, else 100 to 200 percent
function lineHeightOf(value: unknown, path: string): number {
  const height = integer(value, path, MAX_LINE_HEIGHT);

  if (!isLineHeight(height)) {
    throw new ChangeError(
      path,
      `not 0 nor an integer from ${String(MIN_LINE_HEIGHT)} to ${String(MAX_LINE_HEIGHT)}`,
    );
  }

  return height;
}

/**
 * groupsOf
 *
 * Args:    value: a brick's or an arrow's groups as received; path: where they lie
 * Returns: them, checked: a list of MAX_GROUP_DEPTH group ids at most (1 to MAX_GROUP_ID), none
 * twice (docs/specs/groups.md)
 */
function groupsOf(value: unknown, path: string): number[] {
  if (
    !Array.isArray(value) ||
    value.length > MAX_GROUP_DEPTH ||
    value.some(
      (id) => typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > MAX_GROUP_ID,
    )
  ) {
    throw new ChangeError(
      path,
      `not a list of ${String(MAX_GROUP_DEPTH)} group ids at most, from 1 to ${String(MAX_GROUP_ID)}`,
    );
  }

  const ids = value as number[];

  if (new Set(ids).size !== ids.length) {
    throw new ChangeError(path, 'a group twice');
  }

  return [...ids];
}

const FIELD_NAMES = Object.keys(FIELDS) as (keyof BrickFields)[];

/**
 * parseChanges
 *
 * Args:    body: a batch as received, `{ changes: [...] }`
 * Returns: its changes, checked, positions and sizes rounded to BRICK_STEP
 * Purpose: throws a ChangeError naming the first value refused: a batch empty or over MAX_BATCH,
 * an unknown operation or field, a value of the wrong type or out of the brick's limits, an id
 * that is not a positive integer
 */
export function parseChanges(body: unknown): BoardChange[] {
  const changes = isRecord(body) ? body.changes : undefined;

  if (!Array.isArray(changes)) {
    throw new ChangeError('changes', 'not a list');
  }

  if (changes.length === 0 || changes.length > MAX_BATCH) {
    throw new ChangeError('changes', `not 1 to ${String(MAX_BATCH)} changes`);
  }

  return changes.map((change: unknown, index) => parseChange(change, String(index)));
}

/**
 * parseFields
 *
 * Args:
 *   - value: the fields as received
 *   - path:  where they lie, for the errors
 *   - all:   whether every field is required (a create) or any (an update, one at least)
 * Returns: the fields, checked and rounded
 */
export function parseFields(value: unknown, path: string, all: true): BrickFields;
export function parseFields(value: unknown, path: string, all: false): Partial<BrickFields>;
export function parseFields(value: unknown, path: string, all: boolean): Partial<BrickFields> {
  if (!isRecord(value)) {
    throw new ChangeError(path, 'not an object');
  }

  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(FIELDS, key)) {
      throw new ChangeError(`${path}.${key}`, 'unknown field');
    }
  }

  const fields: Partial<Record<keyof BrickFields, unknown>> = {};

  // An update gives a few fields of the 45, and an undo of 1 000 bricks reads 1 000 updates in a frame
  const names = all ? FIELD_NAMES : (Object.keys(value) as (keyof BrickFields)[]);

  for (const name of names) {
    if (value[name] === undefined) {
      // A create without a shape makes a rectangle, as every brick was before ellipses
      if (all && name === 'shape') {
        fields.shape = SHAPE_RECTANGLE;
        continue;
      }

      // A create without a colour is Ink, as every brick was before (diamond-and-colours.md)
      if (all && name === 'color') {
        fields.color = COLOR_INK;
        continue;
      }

      // A create without an alignment is centred, as every brick was before (free-text.md)
      if (all && name === 'align') {
        fields.align = ALIGN_CENTER;
        continue;
      }

      // A create without the flag follows its text, as every brick did before (note.md)
      if (all && name === 'handSized') {
        fields.handSized = false;
        continue;
      }

      // A create without points is not a stroke, as every brick was before (pencil.md)
      if (all && name === 'points') {
        fields.points = '';
        continue;
      }

      // A create without an order goes on top (stacking-order.md)
      if (all && name === 'order') {
        fields.order = ORDER_TOP;
        continue;
      }

      // A create without groups is in none (groups.md)
      if (all && name === 'groups') {
        fields.groups = [];
        continue;
      }

      // A create without an angle is not turned (rotation.md)
      if (all && name === 'angle') {
        fields.angle = 0;
        continue;
      }

      // A create without the flag is not locked (lock.md)
      if (all && name === 'locked') {
        fields.locked = false;
        continue;
      }

      // A create without an image is not one (images.md)
      if (all && name === 'image') {
        fields.image = NO_IMAGE;
        continue;
      }

      // A create without an inside has none, at scale 1: the fields stay absent, so the batches
      // of the page before insides read as they did (insides.md)
      if (name === 'inside' || name === 'insideScale') {
        continue;
      }

      // A create without a layout has none, the field absent as the inside's (container-layout.md)
      if (name === 'layout') {
        continue;
      }

      // Nor a look: today's look (shape-settings.md); nor the rich flag: a text drawn as typed
      // (rich-text.md)
      // nor a border's own width nor a text's own size: their preset's (free-values.md)
      if (name === 'look' || name === 'rich' || name === 'borderWidth' || name === 'textPx') {
        continue;
      }

      // Nor the POCs' values: today's look (figma-like-pocs.md)
      if (
        name === 'font' ||
        name === 'lineHeight' ||
        name === 'shadow' ||
        name === 'sizing' ||
        name === 'imageFit' ||
        name === 'dotted' ||
        // Nor a border's colour of its own: it follows the brick's (stroke-colour.md)
        name === 'strokeColor' ||
        // Nor a frame: it lies on the board (layouts-without-limits.md)
        name === 'parent' ||
        name === 'absolute' ||
        // Nor a clip: it hides nothing
        name === 'clip' ||
        name === 'layoutMore' ||
        // Nor a look past its other fields (inspector-looks.md)
        name === 'styleMore' ||
        // Nor a definition (database-diagram.md)
        name === 'definition' ||
        // Nor hidden, nor a name of its own (layers-and-modes.md)
        name === 'hidden' ||
        name === 'name'
      ) {
        continue;
      }

      if (all) {
        throw new ChangeError(`${path}.${name}`, 'missing');
      }

      continue;
    }

    fields[name] = FIELDS[name](value[name], `${path}.${name}`);
  }

  if (Object.keys(fields).length === 0) {
    throw new ChangeError(path, 'no field');
  }

  // A width of its own sets the border with it, a preset's as that preset; a width of 0 keeps the
  // border given, its preset's; a border alone clears the width (docs/specs/free-values.md)
  if (typeof fields.borderWidth === 'number' && fields.borderWidth !== 0) {
    Object.assign(fields, borderOfWidth(fields.borderWidth));
  } else if (fields.borderWidth === undefined && fields.border !== undefined && !all) {
    fields.borderWidth = 0;
  }

  // As the border: a text's own size sets its band with it, a preset's as that preset; a size of
  // 0 keeps the size given; a size alone clears its own (docs/specs/free-values.md)
  if (typeof fields.textPx === 'number' && fields.textPx !== 0) {
    Object.assign(fields, textOfSize(textUnits(fields.textPx)));
  } else if (fields.textPx === undefined && fields.textSize !== undefined && !all) {
    fields.textPx = 0;
  }

  // Dots are a dashed line's: dotted sets the dash; a dash given alone clears the dots
  // (docs/specs/figma-like-pocs.md)
  if (fields.dotted === true) {
    fields.dashed = true;
  } else if (fields.dotted === undefined && fields.dashed !== undefined && !all) {
    fields.dotted = false;
  }

  // A create with no border's colour leaves the field out, as every other value of today's look
  if (all && fields.strokeColor === null) {
    delete fields.strokeColor;
  }

  // Nor one in no frame, or placed by its layout as every other child
  if (all && fields.parent === null) {
    delete fields.parent;
  }

  if (all && fields.absolute === false) {
    delete fields.absolute;
  }

  if (all && fields.clip === false) {
    delete fields.clip;
  }

  if (all && fields.layoutMore === '') {
    delete fields.layoutMore;
  }

  if (all && fields.styleMore === '') {
    delete fields.styleMore;
  }

  if (all && fields.definition === '') {
    delete fields.definition;
  }

  if (all) {
    withoutLayer(fields);
  }

  const rule = all ? brickRule(fields as BrickFields) : undefined;

  if (rule !== undefined) {
    throw new ChangeError(path, rule);
  }

  return fields as Partial<BrickFields>;
}

// A create shown and with no name leaves both fields out, as every object before the layers
function withoutLayer(fields: { hidden?: unknown; name?: unknown }): void {
  if (fields.hidden === false) {
    delete fields.hidden;
  }

  if (fields.name === '') {
    delete fields.name;
  }
}

// One change of a batch, checked
function parseChange(change: unknown, path: string): BoardChange {
  if (!isRecord(change)) {
    throw new ChangeError(path, 'not an object');
  }

  if (change.kind !== undefined) {
    if (change.kind !== 'arrow') {
      throw new ChangeError(`${path}.kind`, 'not arrow');
    }

    return parseArrowChange(change, path);
  }

  switch (change.op) {
    case 'create': {
      only(change, path, ['op', 'ref', 'brick']);

      return {
        op: 'create',
        ref: reference(change.ref, `${path}.ref`),
        brick: parseFields(change.brick, `${path}.brick`, true),
      };
    }
    case 'update':
      only(change, path, ['op', 'id', 'fields']);

      return {
        op: 'update',
        id: brickId(change.id, `${path}.id`),
        fields: parseFields(change.fields, `${path}.fields`, false),
      };
    case 'delete':
      only(change, path, ['op', 'id']);

      return { op: 'delete', id: brickId(change.id, `${path}.id`) };
    default:
      throw new ChangeError(`${path}.op`, 'not create, update or delete');
  }
}

// One change of an arrow, checked
function parseArrowChange(change: Received, path: string): ArrowChange {
  switch (change.op) {
    case 'create':
      only(change, path, ['op', 'kind', 'ref', 'arrow']);

      return {
        op: 'create',
        kind: 'arrow',
        ref: reference(change.ref, `${path}.ref`),
        arrow: parseArrowFields(change.arrow, `${path}.arrow`, true),
      };
    case 'update':
      only(change, path, ['op', 'kind', 'id', 'fields']);

      return {
        op: 'update',
        kind: 'arrow',
        id: brickId(change.id, `${path}.id`),
        fields: parseArrowFields(change.fields, `${path}.fields`, false),
      };
    case 'delete':
      only(change, path, ['op', 'kind', 'id']);

      return { op: 'delete', kind: 'arrow', id: brickId(change.id, `${path}.id`) };
    default:
      throw new ChangeError(`${path}.op`, 'not create, update or delete');
  }
}

const ARROW_FIELDS = [
  'start',
  'end',
  'width',
  'dashed',
  'heads',
  'startHead',
  'endHead',
  'route',
  'bends',
  'text',
  'textSize',
  'labelAt',
  'color',
  'groups',
  'locked',
  'lineWidth',
  'textPx',
  'lineHeight',
  'dotted',
  'order',
  'hidden',
  'name',
  'definition',
] as const;

/**
 * parseArrowFields
 *
 * Args:
 *   - value: an arrow's fields as received
 *   - path:  where they lie, for the errors
 *   - all:   whether every field is required (a create) or any (an update, one at least)
 * Returns: the fields, checked, places rounded to BRICK_STEP
 */
export function parseArrowFields(value: unknown, path: string, all: true): ChangedArrow;
export function parseArrowFields(value: unknown, path: string, all: false): Partial<ChangedArrow>;
export function parseArrowFields(
  value: unknown,
  path: string,
  all: boolean,
): Partial<ChangedArrow> {
  if (!isRecord(value)) {
    throw new ChangeError(path, 'not an object');
  }

  only(value, path, [...ARROW_FIELDS]);
  const fields: Partial<ChangedArrow> = {};

  for (const name of ARROW_FIELDS) {
    const received = value[name];
    const at = `${path}.${name}`;

    if (received === undefined) {
      // The heads' bits of a page opened before the heads' kinds (arrow-heads-and-curves.md) are
      // never required; a create without heads or a route has none and is an elbow (below)
      if (
        name === 'heads' ||
        (all && (name === 'startHead' || name === 'endHead' || name === 'route'))
      ) {
        continue;
      }

      // A create without a label has none, as every arrow before (arrow-text.md)
      if (all && name === 'text') {
        fields.text = '';
        continue;
      }

      if (all && name === 'textSize') {
        fields.textSize = ARROW_TEXT_SIZE;
        continue;
      }

      if (all && name === 'labelAt') {
        fields.labelAt = LABEL_MIDDLE;
        continue;
      }

      // A create without a colour is Ink, as every arrow was before (diamond-and-colours.md)
      if (all && name === 'color') {
        fields.color = COLOR_INK;
        continue;
      }

      // A create without groups is in none (groups.md)
      if (all && name === 'groups') {
        fields.groups = [];
        continue;
      }

      // A create without the flag is not locked (lock.md)
      if (all && name === 'locked') {
        fields.locked = false;
        continue;
      }

      // Nor the POCs' values: today's look, the fields absent (figma-like-pocs.md)
      // nor a place of its own in the bricks' order: over them all (layouts-without-limits.md)
      if (
        name === 'lineWidth' ||
        name === 'textPx' ||
        name === 'lineHeight' ||
        name === 'dotted' ||
        name === 'order' ||
        name === 'hidden' ||
        name === 'name' ||
        name === 'definition'
      ) {
        continue;
      }

      if (all) {
        throw new ChangeError(at, 'missing');
      }

      continue;
    }

    switch (name) {
      case 'text':
        fields.text = FIELDS.text(received, at);
        break;
      case 'textSize':
        fields.textSize = integer(received, at, MAX_LABEL_TEXT_SIZE);
        break;
      case 'color':
        // The theme's or the board's own (docs/specs/free-values.md)
        fields.color = integer(received, at, MAX_PAINT);
        break;
      case 'groups':
        fields.groups = groupsOf(received, at);
        break;
      case 'locked':
        fields.locked = FIELDS.locked(received, at);
        break;
      case 'labelAt':
        if (
          typeof received !== 'number' ||
          !Number.isFinite(received) ||
          received < 0 ||
          received > 1
        ) {
          throw new ChangeError(at, 'not a number from 0 to 1');
        }

        fields.labelAt = received;
        break;
      case 'start':
      case 'end':
        fields[name] = parseEnd(received, at);
        break;
      case 'width':
        if (received !== ARROW_THIN && received !== ARROW_THICK) {
          throw new ChangeError(at, `not ${String(ARROW_THIN)} or ${String(ARROW_THICK)}`);
        }

        fields.width = received;
        break;
      case 'dashed':
        if (typeof received !== 'boolean') {
          throw new ChangeError(at, 'not a boolean');
        }

        fields.dashed = received;
        break;
      // The POCs' values (docs/specs/figma-like-pocs.md): the line's own width in half units (0
      // keeps Thin or Thick), the label's own size (0, or 8 to 128 units) and line height, dots
      case 'lineWidth':
        fields.lineWidth = integer(received, at, MAX_LINE_HALVES);
        break;
      case 'textPx':
        // Any whole size: a label's presets are its own, S to XL
        fields.textPx = FIELDS.textPx(received, at) ?? 0;
        break;
      case 'lineHeight':
        fields.lineHeight = lineHeightOf(received, at);
        break;
      case 'dotted':
        fields.dotted = FIELDS.dotted(received, at) ?? false;
        break;
      // Its place among the bricks, null for over them all (docs/specs/layouts-without-limits.md)
      case 'order':
        fields.order = received === null ? null : integer(received, at, MAX_ORDER);
        break;
      case 'hidden':
        fields.hidden = hiddenOf(received, at);
        break;
      case 'name':
        fields.name = nameOf(received, at);
        break;
      case 'definition':
        fields.definition = definitionOf(received, at, ['relation']);
        break;
      case 'heads': {
        // Bit 0 a head at the start, bit 1 at the end: Arrow heads, unless named apart
        const bits = integer(received, at, 3);
        fields.startHead ??= bits & 1 ? HEAD_ARROW : HEAD_NONE;
        fields.endHead ??= bits & 2 ? HEAD_ARROW : HEAD_NONE;
        break;
      }
      case 'startHead':
      case 'endHead':
        fields[name] = integer(received, at, HEAD_KINDS - 1);
        break;
      case 'route':
        fields.route = integer(received, at, ROUTES - 1);
        break;
      case 'bends':
        if (
          !Array.isArray(received) ||
          received.length % 2 !== 0 ||
          received.length > MAX_BENDS * 2
        ) {
          throw new ChangeError(at, `not a list of x, y pairs, ${String(MAX_BENDS)} at most`);
        }

        fields.bends = received.map((place: unknown, k) =>
          placed(place, `${at}.${String(k)}`, 0, k % 2 === 0 ? INSIDE_END_X : INSIDE_END_Y),
        );
        break;
    }
  }

  // A create over every brick leaves the order out, as every arrow before
  if (all && fields.order === null) {
    delete fields.order;
  }

  if (all && fields.definition === '') {
    delete fields.definition;
  }

  if (all) {
    withoutLayer(fields);
    fields.startHead ??= HEAD_NONE;
    fields.endHead ??= HEAD_NONE;
    fields.route ??= ROUTE_ELBOW;
  }

  // As a brick's border: dotted sets the dash, a dash given alone clears the dots
  if (fields.dotted === true) {
    fields.dashed = true;
  } else if (fields.dotted === undefined && fields.dashed !== undefined && !all) {
    fields.dotted = false;
  }

  // Both ends given: a carried end needs the other anchored (an update of one end alone is
  // checked by the server against the arrow it changes)
  if (fields.start && fields.end) {
    checkCarried(fields.start, fields.end, path);
  }

  if (Object.keys(fields).length === 0) {
    throw new ChangeError(path, 'no field');
  }

  return fields;
}

// An arrow's end, checked
function parseEnd(value: unknown, path: string): ArrowEnd<number | string | null> {
  if (!isRecord(value)) {
    throw new ChangeError(path, 'not an object');
  }

  only(value, path, ['brick', 'side', 'at', 'x', 'y', 'arrow', 'carried']);
  const brick = value.brick;
  const at = value.at;

  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > 1) {
    throw new ChangeError(`${path}.at`, 'not a number from 0 to 1');
  }

  const end: ArrowEnd<number | string | null> = {
    brick:
      brick === null
        ? null
        : typeof brick === 'string'
          ? reference(brick, `${path}.brick`)
          : brickId(brick, `${path}.brick`),
    side: integer(value.side, `${path}.side`, SIDE_W),
    at,
    x: placed(value.x, `${path}.x`, 0, INSIDE_END_X),
    y: placed(value.y, `${path}.y`, 0, INSIDE_END_Y),
  };

  // An end on another arrow (docs/specs/free-anchors.md): on it, not on a brick, side 0
  if (value.arrow !== undefined && value.arrow !== null) {
    if (end.brick !== null) {
      throw new ChangeError(`${path}.arrow`, 'an end on both a brick and an arrow');
    }

    if (end.side !== 0) {
      throw new ChangeError(`${path}.side`, 'not 0 for an end on an arrow');
    }

    end.arrow =
      typeof value.arrow === 'string'
        ? reference(value.arrow, `${path}.arrow`)
        : brickId(value.arrow, `${path}.arrow`);
  }

  // A carried end is free: its place is an offset from the other end
  if (value['carried'] !== undefined) {
    if (typeof value['carried'] !== 'boolean') {
      throw new ChangeError(`${path}.carried`, 'not a boolean');
    }

    if (value['carried']) {
      if (end.brick !== null || end.arrow !== undefined) {
        throw new ChangeError(`${path}.carried`, 'a carried end anchored');
      }

      end.carried = true;
    }
  }

  return end;
}

/**
 * checkCarried
 *
 * Args:    start, end: an arrow's two ends; path: where they are, for the error
 * Returns: nothing
 * Purpose: throws a ChangeError for two carried ends, or a carried end whose other end is free
 *          (docs/specs/free-anchors.md): a carried end keeps its offset from an anchored end
 */
export function checkCarried<B>(start: ArrowEnd<B>, end: ArrowEnd<B>, path: string): void {
  for (const [carried, other, name] of [
    [start, end, 'start'],
    [end, start, 'end'],
  ] as const) {
    if (carried.carried === true) {
      const anchored =
        (other.brick !== null && other.brick !== undefined) ||
        (other.arrow !== null && other.arrow !== undefined);

      if (!anchored) {
        throw new ChangeError(`${path}.${name}.carried`, 'carried by an end not anchored');
      }
    }
  }
}

function reference(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    throw new ChangeError(path, 'not a reference of 1 to 64 characters');
  }

  return value;
}

// Refuses any key but those listed
function only(value: Record<string, unknown>, path: string, keys: string[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      throw new ChangeError(`${path}.${key}`, 'unknown field');
    }
  }
}

function brickId(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ChangeError(path, 'not a brick id');
  }

  return value;
}

function rounded(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ChangeError(path, 'not a number');
  }

  const result = Math.round(value / BRICK_STEP) * BRICK_STEP;

  if (result < min || result > max) {
    throw new ChangeError(path, `not within ${String(min)} and ${String(max)}`);
  }

  return result;
}

// A coordinate rounded to BRICK_STEP, on the board (within BOARD_EXTENT, less `reach`: a brick's
// side) or in the insides' regions (from INSIDE_ORIGIN to `end`, less `reach`;
// docs/specs/insides.md)
function placed(value: unknown, path: string, reach: number, end: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ChangeError(path, 'not a number');
  }

  const result = Math.round(value / BRICK_STEP) * BRICK_STEP;

  if (
    (result < -BOARD_EXTENT || result > BOARD_EXTENT - reach) &&
    (result < INSIDE_ORIGIN || result > end - reach)
  ) {
    throw new ChangeError(
      path,
      `not within ${String(-BOARD_EXTENT)} and ${String(BOARD_EXTENT - reach)}, nor in an inside`,
    );
  }

  return result;
}

function integer(value: unknown, path: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new ChangeError(path, `not an integer from 0 to ${String(max)}`);
  }

  return value;
}

// An object as received: the keys a batch knows, any other refused by name
interface Received extends Record<string, unknown> {
  changes?: unknown;
  op?: unknown;
  ref?: unknown;
  brick?: unknown;
  arrow?: unknown;
  kind?: unknown;
  side?: unknown;
  at?: unknown;
  x?: unknown;
  y?: unknown;
  id?: unknown;
  fields?: unknown;
}

function isRecord(value: unknown): value is Received {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
