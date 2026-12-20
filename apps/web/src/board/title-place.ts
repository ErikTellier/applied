// Where a box's title is drawn (docs/specs/page-cards-names.md, item 9): a double click on it opens the
// title, and one on the rest the value. Read from the lines as they are laid out, so that a title on two
// lines, a text at the top or the bottom of its box and a turned box are all met where they are seen.
import type { BrickFields } from '@applied/contracts/change';
import { textSizeCode } from '@applied/contracts/brick';
import { parseStyle } from '@applied/contracts/style-more';
import { boxContent } from './box-values.js';
import { unturned } from './rotation.js';
import { blockHeightOf, layoutText, type Measure, type TextLayout } from './text-layout.js';

// A height no title fills
const TALL = 1e6;

/**
 * titleHolds
 *
 * Args:    fields: a box; at: a point of the board; measure: the font's widths
 * Returns: whether the point is at the height of the box's title or above it; false for a box whose text
 *          has none
 */
export function titleHolds(
  fields: BrickFields,
  at: { x: number; y: number },
  measure: Measure,
): boolean {
  if (boxContent(fields).title === '') {
    return false;
  }

  const size = textSizeCode(fields.textSize, fields.textPx);
  const laid = (text: string, height: number): TextLayout =>
    layoutText(
      text,
      size,
      fields.width,
      height,
      measure,
      fields.shape,
      fields.align,
      true,
      fields.look ?? 0,
      fields.font ?? 0,
      fields.lineHeight ?? 0,
      parseStyle(fields.styleMore ?? ''),
    );

  const layout = laid(fields.text, fields.height);
  // The title alone, to know how many lines it takes
  const lines = laid(fields.text.split('\n')[0] ?? '', TALL).rows?.length ?? 1;
  const last = layout.rows?.[Math.min(lines, layout.rows.length) - 1];

  if (!last) {
    return false;
  }

  const middle = fields.y + fields.height / 2 + layout.offsetY;
  const { y } = unturned(at.x, at.y, { ...fields, angle: fields.angle });

  return y < middle - blockHeightOf(layout) / 2 + last.top + last.height;
}
