// Copy and paste a look (docs/specs/variables-and-prefabs.md, item 7): Ctrl+Alt+C takes the look of
// the object selected alone (its fills, its stroke, its corners, its effects, its text's style),
// Ctrl+Alt+V puts it on every object selected, in one step. The look is taken in parts, and each
// part is put on an object only where the object can hold it (brickRule): a free text takes no
// fill, a stroke nothing but a colour, an ellipse no corners. What is not a look (the place, the
// size, the text itself, the shape, the lock, the name) is never copied. A box that follows its
// text fits the new lettering. Pure: the engine keeps the look copied and applies what this gives.
import { hasImageFill, NO_IMAGE } from '@applied/contracts/brick';
import { brickRule, type BrickFields } from '@applied/contracts/change';
import { isPlainBox } from '@applied/contracts/corners';
import { freeLookOf, NO_LOOK, packFreeLook } from '@applied/contracts/look';
import { formatStyle, parseStyle, type StyleMore } from '@applied/contracts/style-more';
import type { BrickEdit } from './board-editor.js';
import { TEXTLESS, type Picked } from './inspector-edits.js';
import { refitted } from './refit.js';
import { target } from './selection.js';
import type { Measure } from './text-layout.js';

/**
 * CopiedLook
 *
 * Usage:  the look taken from one brick, as Ctrl+Alt+V puts it on others.
 * Fields:
 *   - fields:  its columns that are a look (fill, colours, border, shadow, picture, lettering)
 *   - radius, opacity: its corners' radius and its fill's opacity, from its packed look
 *   - style:   what its look says past its columns
 */
export interface CopiedLook {
  readonly fields: Readonly<Partial<BrickFields>>;
  readonly radius: number;
  readonly opacity: number;
  readonly style: StyleMore;
}

// The look's parts, each put whole or not at all on a brick
const PAINT = ['fill'] as const;
const COLOUR = ['color'] as const;
const BORDER = ['border', 'dashed', 'dotted', 'borderWidth', 'strokeColor'] as const;
const SHADOW = ['shadow'] as const;
const PICTURE = ['image', 'imageFit'] as const;
const LETTERING = ['font', 'textSize', 'textPx', 'lineHeight'] as const;

/**
 * copyLook
 *
 * Args:    fields: the brick whose look is copied
 * Returns: its look
 */
export function copyLook(fields: BrickFields): CopiedLook {
  const { radius, opacity } = freeLookOf(fields.look ?? NO_LOOK);
  const style = parseStyle(fields.styleMore);
  const pictured = hasImageFill(fields.shape) && fields.image !== NO_IMAGE;

  return {
    fields: {
      fill: fields.fill,
      color: fields.color,
      border: fields.border,
      dashed: fields.dashed,
      dotted: fields.dotted ?? false,
      borderWidth: fields.borderWidth ?? 0,
      strokeColor: fields.strokeColor ?? null,
      shadow: fields.shadow ?? 0,
      font: fields.font ?? 0,
      textSize: fields.textSize,
      textPx: fields.textPx ?? 0,
      lineHeight: fields.lineHeight ?? 0,
      ...(pictured ? { image: fields.image, imageFit: fields.imageFit ?? 0 } : {}),
    },
    radius,
    opacity,
    style: {
      fills: style.fills,
      corners: style.corners,
      sides: style.sides,
      opacity: style.opacity,
      effects: style.effects,
      spacing: style.spacing,
      case: style.case,
    },
  };
}

/**
 * pasteLookEdits
 *
 * Args:    bricks: the bricks selected; look: the look copied; measure: the font's widths, once
 *          loaded, for the boxes that follow their text
 * Returns: one `update` per brick whose look changes, none for a locked one
 */
export function pasteLookEdits(
  bricks: readonly Picked[],
  look: CopiedLook,
  measure?: Measure,
): BrickEdit[] {
  return bricks.flatMap(({ key, fields }): BrickEdit[] => {
    const changed = fields.locked ? {} : lookChanges(fields, look);

    if (Object.keys(changed).length === 0) {
      return [];
    }

    const after = { ...fields, ...changed };
    const lettered =
      LETTERING.some((name) => name in changed) ||
      parseStyle(fields.styleMore).spacing !== parseStyle(after.styleMore).spacing ||
      parseStyle(fields.styleMore).case !== parseStyle(after.styleMore).case;

    if (lettered && !TEXTLESS.has(fields.shape)) {
      Object.assign(changed, refitted(fields, after, measure));
    }

    return [{ op: 'update', id: target(key), fields: changed }];
  });
}

/**
 * lookChanges
 *
 * Args:    fields: a brick's; look: the look copied
 * Returns: the fields that change for it to take what of the look it can hold
 */
export function lookChanges(fields: BrickFields, look: CopiedLook): Partial<BrickFields> {
  let next: BrickFields = fields;

  // A part kept when the brick with it breaks no rule
  const take = (part: Partial<BrickFields>): void => {
    const tried = { ...next, ...part };

    if (brickRule(tried, fields.shape) === undefined) {
      next = tried;
    }
  };
  const partOf = (names: readonly (keyof BrickFields)[]): Partial<BrickFields> =>
    Object.fromEntries(
      names.filter((name) => name in look.fields).map((name) => [name, look.fields[name]]),
    );

  take(partOf(COLOUR));
  take(partOf(PAINT));
  take(partOf(BORDER));
  take(partOf(SHADOW));

  if (hasImageFill(fields.shape) && 'image' in look.fields) {
    take(partOf(PICTURE));
  }

  if (!TEXTLESS.has(fields.shape)) {
    take(partOf(LETTERING));
  }

  // The corners' radius on a rectangle, the fill's opacity on any shape that takes it
  const own = freeLookOf(fields.look ?? NO_LOOK);
  take({ look: packFreeLook({ ...own, radius: look.radius, opacity: look.opacity }) });

  if (next.look !== packFreeLook({ ...own, radius: look.radius, opacity: look.opacity })) {
    take({ look: packFreeLook({ ...own, opacity: look.opacity }) });
  }

  next = { ...next, styleMore: styleFor(next, look.style) };
  return changedFields(fields, next);
}

// The brick's look past its columns with the copied one's put on it: its own crop, flip and text's
// placing kept; corners and sides on a plain box alone, lettering on a text, a picture among the
// fills only where the brick holds one
function styleFor(fields: BrickFields, copied: StyleMore): string {
  const own = parseStyle(fields.styleMore);
  const boxed = isPlainBox(fields.shape, fields.look ?? NO_LOOK);
  const lettered = !TEXTLESS.has(fields.shape);
  const pictured = hasImageFill(fields.shape) && fields.image !== NO_IMAGE;
  const fills = copied.fills?.filter((fill) => fill.kind !== 'picture' || pictured);
  const style: StyleMore = {
    ...own,
    fills: fills && fills.length > 0 ? fills : undefined,
    opacity: copied.opacity,
    effects: copied.effects,
    ...(boxed ? { corners: copied.corners, sides: copied.sides } : {}),
    ...(lettered ? { spacing: copied.spacing, case: copied.case } : {}),
  };

  return formatStyle(style);
}

// The fields of `next` that differ from the brick's
function changedFields(fields: BrickFields, next: BrickFields): Partial<BrickFields> {
  const changed: Record<string, unknown> = {};
  const before = fields as unknown as Record<string, unknown>;
  const after = next as unknown as Record<string, unknown>;

  for (const name of Object.keys(after)) {
    if (!sameValue(before[name], after[name])) {
      changed[name] = after[name];
    }
  }

  return changed as Partial<BrickFields>;
}

// Two values alike, an absent one read as its default
function sameValue(one: unknown, other: unknown): boolean {
  const plain = (value: unknown): unknown =>
    value === undefined || value === null || value === false || value === '' ? 0 : value;
  return plain(one) === plain(other);
}
