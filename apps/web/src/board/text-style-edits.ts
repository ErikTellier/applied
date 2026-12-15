// A page's text style applied to the texts selected (docs/specs/page-settings.md, item 5): its
// family, weight, size and line height copied into each brick that holds a text, with no link kept
// to the style. One `update` a brick, so one step of the history sets the four values. The size goes
// through the Text section's own edit, so a brick that follows its text grows as it does there.
// Pure: the engine applies what it gives.
import { SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { PageTextStyle } from '../api/notebook.js';
import type { BrickEdit } from './board-editor.js';
import { inspectorEdits, type Picked } from './inspector-edits.js';
import { target } from './selection.js';
import type { Measure } from './text-layout.js';

// The bricks without a text of a style: a frame's title is its name, not a text of the page
const WITHOUT_TEXT: readonly number[] = [SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE];

/**
 * textStyleEdits
 *
 * Args:    bricks: the bricks selected; style: the page's text style; measure: the font's widths,
 *          once loaded
 * Returns: the changes giving each text the style's four values, [] when each has them already
 */
export function textStyleEdits(
  bricks: readonly Picked[],
  style: PageTextStyle,
  measure: Measure | undefined,
): BrickEdit[] {
  return bricks
    .filter(({ fields }) => !WITHOUT_TEXT.includes(fields.shape))
    .flatMap((brick) => {
      const [sized] = inspectorEdits([brick], 'textPx', style.size, measure);
      const fields: Partial<BrickFields> = {
        ...(sized?.op === 'update' ? sized.fields : {}),
        ...((brick.fields.font ?? 0) === style.font ? {} : { font: style.font }),
        ...((brick.fields.lineHeight ?? 0) === style.lineHeight
          ? {}
          : { lineHeight: style.lineHeight }),
      };

      return Object.keys(fields).length === 0
        ? []
        : [{ op: 'update' as const, id: target(brick.key), fields }];
    });
}
