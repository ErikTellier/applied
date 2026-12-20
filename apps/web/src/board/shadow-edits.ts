// The shadows' presets and the picture in the inspector's Fill section, apart from the page
// (docs/specs/shadow-and-image-fill.md): what the bricks selected share, and the changes a press makes,
// one `update` a brick that takes it. A list of effects is edited by effect-edits.ts. Pure
// functions: the engine applies what they give.
import {
  hasImageFill,
  NO_IMAGE,
  NO_SHADOW,
  unpackShadow,
  type Shadow,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { formatStyle } from '@applied/contracts/style-more';
import type { BrickEdit } from './board-editor.js';
import { pictureOver } from './fill-list.js';
import { target } from './selection.js';
import { holdsShadow } from './shadows.js';

/** A shadow to start from (docs/specs/shadow-and-image-fill.md, item 1), its colour 0xRRGGBBAA. */
export interface ShadowPreset {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly rgba: number;
}

const MEDIUM: ShadowPreset = { label: 'Medium', x: 0, y: 4, blur: 12, rgba: 0x1d212626 };

/** The presets: the ink at 10, 15 and 20 %. */
export const SHADOW_PRESETS: readonly ShadowPreset[] = [
  { label: 'Small', x: 0, y: 1, blur: 3, rgba: 0x1d21261a },
  MEDIUM,
  { label: 'Large', x: 0, y: 12, blur: 32, rgba: 0x1d212633 },
];

/** The preset + gives: Medium. */
export const FIRST_PRESET = MEDIUM;

/** What the Fill section sets of a box's picture: its fit (0 covers, 1 contains), or none any
 * more. The picture itself is a file, sent first (fillWithPicture, board-engine.ts). */
export type PictureProperty = 'imageFit' | 'imageNone';

/**
 * isPictureProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is the Fill section's picture's
 */
export function isPictureProperty(property: string): property is PictureProperty {
  return property === 'imageFit' || property === 'imageNone';
}

// A brick selected: its key and its fields
interface Picked {
  key: string;
  fields: BrickFields;
}

/** Gives a paint's colour, 0xRRGGBBAA, as a line's is drawn (the palette's colours row). */
export type PaintColour = (paint: number) => number;

/**
 * pictureEdits
 *
 * Args:    bricks: the bricks selected; property, value: the fit, or none any more
 * Returns: one `update` per box filled with a picture that changes: without it, its fill's colour
 *          comes back
 */
export function pictureEdits(
  bricks: readonly Picked[],
  property: PictureProperty,
  value: number,
): BrickEdit[] {
  return bricks
    .filter(({ fields }) => hasImageFill(fields.shape) && fields.image !== NO_IMAGE)
    .filter(({ fields }) => property === 'imageNone' || (fields.imageFit ?? 0) !== value)
    .map(({ key }) => ({
      op: 'update',
      id: target(key),
      fields: property === 'imageNone' ? { image: NO_IMAGE, imageFit: 0 } : { imageFit: value },
    }));
}

/**
 * fillPictureEdits
 *
 * Args:    bricks: the bricks; hash: a picture the server has
 * Returns: one `update` per box it fills: those unlocked that do not have it yet, their fit kept
 */
export function fillPictureEdits(bricks: readonly Picked[], hash: string): BrickEdit[] {
  return bricks
    .filter(({ fields }) => hasImageFill(fields.shape) && !fields.locked && fields.image !== hash)
    .map(({ key, fields }) => {
      // Over the fills that would hide it (docs/specs/inspector-looks.md, item 3)
      const style = pictureOver(fields);

      return {
        op: 'update',
        id: target(key),
        fields: { image: hash, ...(style ? { styleMore: formatStyle(style) } : {}) },
      };
    });
}

/** A value the bricks share, or 'mixed' (as inspector-state.ts's Common). */
type Shared<T> = T | 'mixed';

/**
 * ShadowState, PictureState
 *
 * Usage:  what the inspector shows of the shadows (`none` when no brick has one, each value the
 *         one of those that have) and of the pictures filling boxes.
 */
export interface ShadowState {
  none: boolean;
  x: Shared<number>;
  y: Shared<number>;
  blur: Shared<number>;
  color: Shared<number>;
}

export interface PictureState {
  hash: string;
  fit: Shared<number>;
}

// The value every one has, or 'mixed'
function shared<T>(values: readonly T[]): Shared<T> {
  const [first] = values;
  return values.every((value) => value === first) ? (first as T) : 'mixed';
}

/**
 * shadowStateOf
 *
 * Args:    bricks: the bricks selected
 * Returns: their shadows as the Shadow section shows them; undefined when none of them takes one
 */
export function shadowStateOf(bricks: readonly BrickFields[]): ShadowState | undefined {
  const holders = bricks.filter((brick) => holdsShadow(brick.shape));

  if (holders.length === 0) {
    return undefined;
  }

  const shadows = holders
    .filter((brick) => (brick.shadow ?? NO_SHADOW) !== NO_SHADOW)
    .map((brick) => unpackShadow(brick.shadow ?? NO_SHADOW));
  const of = (read: (shadow: Shadow) => number): Shared<number> =>
    shadows.length === 0 ? 0 : shared(shadows.map(read));

  return {
    none: shadows.length === 0,
    x: of((shadow) => shadow.x),
    y: of((shadow) => shadow.y),
    blur: of((shadow) => shadow.blur),
    color: of((shadow) => shadow.color),
  };
}

/**
 * pictureStateOf
 *
 * Args:    bricks: the bricks selected
 * Returns: the picture filling them ('mixed' when they differ, or when some have none) and its
 *          fit; undefined when none is filled with one, or when one of them is no box
 */
export function pictureStateOf(bricks: readonly BrickFields[]): PictureState | undefined {
  const boxes = bricks.every((brick) => hasImageFill(brick.shape));
  const filled = bricks.filter((brick) => brick.image !== NO_IMAGE);

  return boxes && filled.length > 0
    ? {
        hash: shared(bricks.map((brick) => brick.image)),
        fit: shared(filled.map((brick) => brick.imageFit ?? 0)),
      }
    : undefined;
}
