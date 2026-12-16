// The inspector's Shadow section and the picture in its Fill section, apart from the page
// (docs/specs/shadow-and-image-fill.md): what the bricks selected share, the changes a press makes,
// one `update` a brick that takes it, and the colours a press needs. A shadow's colour is a paint
// of the board with its opacity in it (docs/specs/free-values.md), so a colour or an opacity
// chosen is numbered by the server first: shadowColours() says which, the engine numbers them,
// then shadowEdits() writes them. Pure functions: the engine applies what they give.
import {
  hasImageFill,
  NO_IMAGE,
  NO_SHADOW,
  packShadow,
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

/** The presets: the ink at 10, 15 and 20 %. */
export const SHADOW_PRESETS: readonly ShadowPreset[] = [
  { label: 'Small', x: 0, y: 1, blur: 3, rgba: 0x1d21261a },
  { label: 'Medium', x: 0, y: 4, blur: 12, rgba: 0x1d212626 },
  { label: 'Large', x: 0, y: 12, blur: 32, rgba: 0x1d212633 },
];

/** The preset + gives: Medium. */
export const FIRST_PRESET = 1;

/** What the Shadow section sets: a preset by its index, a side of the offset or the blur in
 * units, the colour as a paint, its opacity in percents, or none any more. */
export type ShadowProperty =
  | 'shadowPreset'
  | 'shadowX'
  | 'shadowY'
  | 'shadowBlur'
  | 'shadowColor'
  | 'shadowOpacity'
  | 'shadowNone';

/** What the Fill section sets of a box's picture: its fit (0 covers, 1 contains), or none any
 * more. The picture itself is a file, sent first (fillWithPicture, board-engine.ts). */
export type PictureProperty = 'imageFit' | 'imageNone';

const SHADOW_PROPERTIES: ReadonlySet<string> = new Set([
  'shadowPreset',
  'shadowX',
  'shadowY',
  'shadowBlur',
  'shadowColor',
  'shadowOpacity',
  'shadowNone',
] satisfies ShadowProperty[]);

/**
 * isShadowProperty, isPictureProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is the Shadow section's, or the Fill section's picture's
 */
export function isShadowProperty(property: string): property is ShadowProperty {
  return SHADOW_PROPERTIES.has(property);
}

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
 * shadowColours
 *
 * Args:    bricks: the bricks selected; property, value: what is pressed; colour: the palette
 * Returns: by brick, the colour its shadow takes, 0xRRGGBBAA; none for a brick whose colour stays.
 *          An opaque colour chosen keeps the shadow's opacity, one seen through brings its own;
 *          an opacity keeps the shadow's colour
 */
export function shadowColours(
  bricks: readonly Picked[],
  property: ShadowProperty,
  value: number,
  colour: PaintColour,
): Map<string, number> {
  const colours = new Map<string, number>();

  for (const { key, fields } of bricks) {
    const packed = fields.shadow ?? NO_SHADOW;

    if (!holdsShadow(fields.shape)) {
      continue;
    }

    if (property === 'shadowPreset') {
      const preset = SHADOW_PRESETS[value];

      if (preset) {
        colours.set(key, preset.rgba);
      }
    } else if (packed !== NO_SHADOW) {
      const now = colour(unpackShadow(packed).color);

      if (property === 'shadowColor') {
        const chosen = colour(value);
        const alpha = (chosen & 0xff) === 0xff ? now & 0xff : chosen & 0xff;
        colours.set(key, ((chosen & 0xffffff00) | alpha) >>> 0);
      } else if (property === 'shadowOpacity') {
        const share = Math.min(100, Math.max(0, value)) / 100;
        colours.set(key, ((now & 0xffffff00) | Math.round(share * 255)) >>> 0);
      }
    }
  }

  return colours;
}

/**
 * shadowEdits
 *
 * Args:
 *   - bricks:          the bricks selected
 *   - property, value: what is pressed
 *   - paints:          by brick, the paint of the colour shadowColours() gave it, once numbered
 *
 * Returns: one `update` per brick whose shadow changes: a preset gives one to every brick that
 *          takes it, any other setting changes those that have one
 */
export function shadowEdits(
  bricks: readonly Picked[],
  property: ShadowProperty,
  value: number,
  paints: ReadonlyMap<string, number> = new Map(),
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    const packed = fields.shadow ?? NO_SHADOW;
    const next = holdsShadow(fields.shape)
      ? shadowAfter(packed, property, value, paints.get(key))
      : packed;

    if (next !== packed) {
      changes.push({ op: 'update', id: target(key), fields: { shadow: next } });
    }
  }

  return changes;
}

// A shadow once a setting is pressed, packed
function shadowAfter(
  packed: number,
  property: ShadowProperty,
  value: number,
  paint: number | undefined,
): number {
  if (property === 'shadowPreset') {
    const preset = SHADOW_PRESETS[value];
    return preset && paint !== undefined
      ? packShadow({ x: preset.x, y: preset.y, blur: preset.blur, color: paint })
      : packed;
  }

  if (property === 'shadowNone' || packed === NO_SHADOW) {
    return NO_SHADOW;
  }

  const now = unpackShadow(packed);
  const whole = Math.round(value);

  switch (property) {
    case 'shadowX':
      return packShadow({ ...now, x: whole });
    case 'shadowY':
      return packShadow({ ...now, y: whole });
    case 'shadowBlur':
      return packShadow({ ...now, blur: whole });
    case 'shadowColor':
    case 'shadowOpacity':
      return paint === undefined ? packed : packShadow({ ...now, color: paint });
  }
}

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
