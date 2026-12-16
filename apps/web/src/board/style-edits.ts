// What the inspector changes of a look past a brick's columns (docs/specs/inspector-looks.md): each
// brick selected has its own `styleMore` read, changed and written back, so bricks that differ keep
// what a press does not touch. A change may set the brick's columns with it, as the first fill, which
// is its colour. Pure: the engine applies what it gives, as one step of the history.
import type { BrickFields } from '@applied/contracts/change';
import { formatStyle, parseStyle, type StyleMore } from '@applied/contracts/style-more';
import type { BrickEdit } from './board-editor.js';
import { TEXTLESS, type Picked } from './inspector-edits.js';
import { refitted } from './refit.js';
import { target } from './selection.js';
import type { Measure } from './text-layout.js';

/**
 * Restyle
 *
 * Args:    style: a brick's look past its columns, not to be changed; fields: the brick's
 * Returns: the look it takes, with the columns that change with it; undefined to leave it alone
 */
export type Restyle = (
  style: StyleMore,
  fields: BrickFields,
) => { style: StyleMore; fields?: Partial<BrickFields> } | undefined;

// What of a look changes the size of its text
const LETTERING = ['spacing', 'case', 'lines'] as const;

/**
 * styleEdits
 *
 * Args:    bricks: the bricks selected; restyle: what is done to each; measure: the font's widths,
 *          once loaded, for the boxes that follow a text spaced, put in capitals or cut otherwise
 * Returns: one `update` per brick it changes, none for a locked one
 */
export function styleEdits(
  bricks: readonly Picked[],
  restyle: Restyle,
  measure?: Measure,
): BrickEdit[] {
  return bricks.flatMap(({ key, fields }): BrickEdit[] => {
    const next = fields.locked ? undefined : restyle(parseStyle(fields.styleMore), fields);

    if (!next) {
      return [];
    }

    const styleMore = formatStyle(next.style);
    const changed: Partial<BrickFields> = { ...next.fields };

    if (styleMore !== (fields.styleMore ?? '')) {
      changed.styleMore = styleMore;
      const was = parseStyle(fields.styleMore);

      if (LETTERING.some((word) => was[word] !== next.style[word]) && !TEXTLESS.has(fields.shape)) {
        Object.assign(changed, refitted(fields, { ...fields, ...changed }, measure));
      }
    }

    return Object.keys(changed).length === 0
      ? []
      : [{ op: 'update', id: target(key), fields: changed }];
  });
}
