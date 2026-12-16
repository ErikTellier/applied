// The inspector's presses on a brick's pins (docs/specs/inspector-looks.md, item 18): what a child
// that no layout places follows of its frame along each axis, the word `pins` of its `layoutMore`.
// Pure: the engine applies what it gives, as one step of the history.
import { SIZING_FIXED, SIZING_HUG } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { storedSizes } from '@applied/contracts/layout';
import { formatMore, parseMore, type Pin, PINS } from '@applied/contracts/layout-more';
import type { BrickEdit } from './board-editor.js';
import type { Picked } from './inspector-edits.js';
import { shownSizes } from './layouts.js';
import { stretches } from './pins.js';
import { target } from './selection.js';

/** What a brick follows of its frame, across and down; its value an index in PINS. */
export type PinProperty = 'pinAcross' | 'pinDown';

/**
 * isPinProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is one of a brick's pins
 */
export function isPinProperty(property: string): property is PinProperty {
  return property === 'pinAcross' || property === 'pinDown';
}

/**
 * pinnable
 *
 * Args:    fields: a brick's; frame: its frame's, undefined for a brick in none
 * Returns: whether its pins say where it goes: no layout places it in its frame
 */
export const pinnable = (fields: BrickFields, frame: BrickFields | undefined): boolean =>
  frame !== undefined && ((frame.layout ?? 0) === 0 || fields.absolute === true);

/**
 * pinEdits
 *
 * Args:    bricks: the bricks selected; property: an axis; value: an index in PINS; frameOf: the
 *          fields of the frame a brick is in
 * Returns: one `update` per brick whose pins change, none for a locked one nor for one a layout
 *          places. A width that hugs its content is Fixed from then on when it is to stretch, since
 *          it would hug again otherwise; a text's height follows its lines always
 */
export function pinEdits(
  bricks: readonly Picked[],
  property: PinProperty,
  value: number,
  frameOf: (key: string) => BrickFields | undefined,
): BrickEdit[] {
  const pin: Pin | undefined = PINS[value];

  return bricks.flatMap(({ key, fields }): BrickEdit[] => {
    if (pin === undefined || fields.locked || !pinnable(fields, frameOf(key))) {
      return [];
    }

    const more = parseMore(fields.layoutMore);
    const [across, down] = more.pins ?? ['start', 'start'];
    const layoutMore = formatMore({
      ...more,
      pins: property === 'pinAcross' ? [pin, down] : [across, pin],
    });

    if (layoutMore === (fields.layoutMore ?? '')) {
      return [];
    }

    const sizes = shownSizes(fields, undefined);
    const fixes = property === 'pinAcross' && stretches(pin) && sizes.width === SIZING_HUG;

    return [
      {
        op: 'update',
        id: target(key),
        fields: {
          layoutMore,
          ...(fixes ? storedSizes({ ...sizes, width: SIZING_FIXED }) : {}),
        },
      },
    ];
  });
}
