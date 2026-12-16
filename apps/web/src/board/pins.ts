// What a child no layout places does when its frame is given another size (docs/specs/
// inspector-looks.md, item 18): each axis follows its frame's start, its end, both (the child
// stretches), its middle, or its whole side (the child is scaled with it), as the word `pins` of its
// `layoutMore` says. The layouts (layouts.ts) ask it of every batch that gives a frame another size,
// at any depth; the server does the same for an agent's change (agents/pins.rs), by the contracts'
// pinSide. The start is the default and moves nothing: a frame of before, made wider from its left,
// leaves its children where they are on the board.
//
// A gesture is many batches, and a child stretched below its least side would come back from it
// another: each child's place is kept as it was when its frame was first given another size
// (PinOrigins), for as long as the gesture lasts, and worked out from there at each batch.
import { MAX_BRICK_SIDE, SHAPE_ICON, SHAPE_STROKE, SIZING_HUG } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { LayoutBox, Sizes } from '@applied/contracts/layout';
import { type LayoutMore, type Pin, pinSide } from '@applied/contracts/layout-more';
import { minSideOf } from '@applied/contracts/look';

/**
 * PinOrigin
 *
 * Usage:  a child as it was before its frame's size changed: its frame and that frame's size, its
 *         place from the frame's corner, and its size.
 */
export interface PinOrigin {
  readonly frame: string;
  readonly room: { readonly width: number; readonly height: number };
  readonly box: LayoutBox;
}

/** The children's places before, by key: a gesture's, or a batch's alone. */
export type PinOrigins = Map<string, PinOrigin>;

/**
 * stretches
 *
 * Args:    pin: what a child follows along an axis
 * Returns: whether its side changes with its frame's
 */
export const stretches = (pin: Pin): boolean => pin === 'both' || pin === 'scaled';

/**
 * pinnedBox
 *
 * Args:
 *   - fields:   a pinned child's, as it is now
 *   - more:     its settings, its pins among them
 *   - origin:   it and its frame before the frame's size changed
 *   - room:     its frame's box now
 *   - sizes:    how each of its sides is sized (shownSizes): one that hugs is not stretched
 *   - heightIn: its text's height in a width, undefined for a child that does not hug its height
 *
 * Returns: its box now, on the board
 */
export function pinnedBox(
  fields: BrickFields,
  more: LayoutMore,
  origin: PinOrigin,
  room: LayoutBox,
  sizes: Sizes,
  heightIn: (width: number) => number | undefined,
): LayoutBox {
  const [across, down] = more.pins ?? ['start', 'start'];
  // An icon is square and a stroke is its points: both are moved, never stretched
  const still = fields.shape === SHAPE_ICON || fields.shape === SHAPE_STROKE;
  const least = minSideOf(fields.shape);

  const along = (
    axis: 'width' | 'height',
    pin: Pin,
    own: number | undefined,
  ): { at: number; side: number } => {
    const wide = axis === 'width';
    const side = origin.box[axis];
    const placed = pinSide(
      pin,
      wide ? origin.box.x : origin.box.y,
      side,
      origin.room[axis],
      room[axis],
      {
        own:
          own ??
          (still || !stretches(pin) || sizes[axis] === SIZING_HUG ? fields[axis] : undefined),
        least: Math.max(Math.min(least, side), (wide ? more.minWidth : more.minHeight) ?? 0),
        most: (wide ? more.maxWidth : more.maxHeight) ?? MAX_BRICK_SIDE,
      },
    );

    // The start moves nothing: the child stays where it is on the board
    return pin === 'start'
      ? { at: wide ? fields.x : fields.y, side: placed.side }
      : { at: placed.at + (wide ? room.x : room.y), side: placed.side };
  };

  const x = along('width', across, undefined);
  // A text's height is its lines' in the width it was just given
  const y = along('height', down, heightIn(x.side));

  return { x: x.at, y: y.at, width: x.side, height: y.side };
}
