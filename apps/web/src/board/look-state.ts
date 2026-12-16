// What the inspector's Advanced shows of the looks past the columns (docs/specs/inspector-looks.md,
// items 1 to 8): the fills as a list, the corners one by one, the border's sides, the flip, the whole
// opacity and the crop, each common to the bricks selected or 'mixed', and undefined where one of
// them does not take it. Apart from inspector-state.ts, which holds it whole as `looks`.
import { hasImageFill, NO_IMAGE, SHAPE_ICON, SHAPE_IMAGE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { isPlainBox, type Corners } from '@applied/contracts/corners';
import { PILL_RADIUS, freeLookOf, NO_LOOK } from '@applied/contracts/look';
import {
  ALL_SIDES,
  formatStyle,
  MAX_CORNER,
  parseStyle,
  type Fill,
  type StyleMore,
} from '@applied/contracts/style-more';
import { CONTAINED, readFills } from './fill-list.js';

type Shared<T> = T | 'mixed';

/**
 * LookState
 *
 * Fields:
 *   - fills:   the fills from the lowest to the highest, 'mixed' when the lists differ
 *   - plain:   whether each is one colour at most, its picture with it: shown as they always were
 *              when they differ, the colour "Mixed" and the opacity beside it
 *   - corners: the four radii, the look's one repeated where none is set one by one; `apart` whether
 *              some brick has them set so
 *   - sides:   the border's, as SIDE_ bits
 *   - flip:    FLIP_ bits
 *   - opacity: the whole object's, in percent
 *   - crop:    'yes' for one picture that covers its box, 'contained' for one seen whole
 */
export interface LookState {
  fills: Shared<readonly Fill[]>;
  plain: boolean;
  corners: Shared<Corners> | undefined;
  apart: boolean;
  sides: Shared<number> | undefined;
  flip: Shared<number> | undefined;
  opacity: Shared<number>;
  crop: 'yes' | 'contained' | undefined;
}

// The value every one has, or 'mixed'
function shared<T>(values: readonly T[]): Shared<T> {
  const [first] = values;
  return values.every((value) => value === first) ? (first as T) : 'mixed';
}

// What is read of the first brick, when it is written the same for every one; those `alike` are known
// to be without reading them, and the first that differs ends the search: a press may have a thousand
function sharedAs<T>(
  bricks: readonly BrickFields[],
  read: (brick: BrickFields) => T,
  write: (value: T) => string,
  alike: (one: BrickFields, other: BrickFields) => boolean,
): Shared<T> {
  const [first] = bricks;

  if (!first) {
    return 'mixed';
  }

  const value = read(first);
  const written = write(value);
  return bricks.every((brick) => alike(first, brick) || write(read(brick)) === written)
    ? value
    : 'mixed';
}

/**
 * cornersOf
 *
 * Args:    fields: a rectangle's or a frame's; style: its settings past the columns
 * Returns: its four radii as they are asked for: those set one by one, or its one, a pill's being
 *          half its shorter side
 */
export function cornersOf(
  fields: Pick<BrickFields, 'look' | 'width' | 'height'>,
  style: StyleMore,
): Corners {
  if (style.corners) {
    return style.corners;
  }

  const { radius } = freeLookOf(fields.look ?? NO_LOOK);
  const drawn =
    radius === PILL_RADIUS
      ? Math.min(MAX_CORNER, Math.round(Math.min(fields.width, fields.height) / 2))
      : radius;

  return [drawn, drawn, drawn, drawn];
}

/**
 * isFlippable
 *
 * Args:    shape: a brick's
 * Returns: whether it may be flipped: a picture, an icon or a shape; not a note, a frame nor a text
 */
export const isFlippable = (shape: number): boolean =>
  hasImageFill(shape) || shape === SHAPE_IMAGE || shape === SHAPE_ICON;

/**
 * lookStateOf
 *
 * Args:    bricks: the fields of the bricks selected, one at least
 * Returns: what the inspector shows of their looks past the columns
 */
export function lookStateOf(bricks: readonly BrickFields[]): LookState {
  // Each distinct style once: most selections have one, or none
  const styles = [...new Set(bricks.map((brick) => brick.styleMore))].map(parseStyle);
  const boxes = bricks.every((brick) => isPlainBox(brick.shape, brick.look ?? NO_LOOK));

  return {
    fills: sharedAs(
      bricks,
      (brick) => readFills(brick, parseStyle(brick.styleMore)),
      (fills) => formatStyle({ fills }),
      filledAlike,
    ),
    plain: styles.every((style) => style.fills === undefined),
    corners: boxes
      ? sharedAs(
          bricks,
          (brick) => cornersOf(brick, parseStyle(brick.styleMore)),
          (corners) => corners.join(),
          corneredAlike,
        )
      : undefined,
    apart: styles.some((style) => style.corners !== undefined),
    sides: boxes ? shared(styles.map((style) => style.sides ?? ALL_SIDES)) : undefined,
    flip: bricks.every((brick) => isFlippable(brick.shape))
      ? shared(styles.map((style) => style.flip ?? 0))
      : undefined,
    opacity: shared(styles.map((style) => style.opacity ?? 100)),
    crop: cropOf(bricks),
  };
}

// Whether two bricks have the same fills, or corners, as all they are read from is the same
const filledAlike = (one: BrickFields, other: BrickFields): boolean =>
  one.fill === other.fill &&
  one.look === other.look &&
  one.image === other.image &&
  one.shape === other.shape &&
  one.styleMore === other.styleMore;
const corneredAlike = (one: BrickFields, other: BrickFields): boolean =>
  one.look === other.look &&
  one.width === other.width &&
  one.height === other.height &&
  one.styleMore === other.styleMore;

function cropOf([brick, ...others]: readonly BrickFields[]): LookState['crop'] {
  if (!brick || others.length > 0 || brick.image === NO_IMAGE) {
    return undefined;
  }

  return brick.shape === SHAPE_IMAGE
    ? 'yes'
    : !hasImageFill(brick.shape)
      ? undefined
      : brick.imageFit === CONTAINED
        ? 'contained'
        : 'yes';
}
