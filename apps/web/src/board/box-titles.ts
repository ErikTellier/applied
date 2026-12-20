// A title given to a box (docs/specs/formulas-for-people.md, item 47): its first line, or the name of the line it
// shows. Apart from the desk (blocks.ts) and box-values.ts, which the whiteboard's first script carries.
import {
  LINE_NAME,
  LINE_PLAIN,
  parseLines,
  writeLines,
  type RichLine,
} from '@applied/contracts/rich-text';
import type { BlockDesk } from './blocks.js';
import type { BoxText } from './box-values.js';

/**
 * withTitle
 *
 * Args:    box: a brick's text; title: the one it is given, "" for none
 * Returns: its text with that for its first line, rich, the rest as it was
 */
export function withTitle(box: BoxText, title: string): string {
  const lines: RichLine[] =
    box.rich === true ? parseLines(box.text) : box.text.split('\n').map((text) => plainLine(text));
  const content = lines[0]?.kind === LINE_NAME ? lines.slice(1) : lines;
  const one = title.replace(/\s+/gu, ' ').trim();

  return writeLines(one === '' ? content : [{ ...plainLine(one), kind: LINE_NAME }, ...content]);
}

const plainLine = (text: string): RichLine => ({
  kind: LINE_PLAIN,
  bold: false,
  underline: false,
  strike: false,
  italic: false,
  mono: false,
  text,
});

/**
 * entitle
 *
 * Args:    desk: the blocks' desk; key: a brick's; title: the one it is given, "" for none
 * Purpose: one step of the history, and the formulas that read it follow
 */
export function entitle(desk: BlockDesk, key: string, title: string): void {
  const fields = desk.host.fieldsOf(key);
  const shown = desk.of(key);

  if (!fields || title.trim() === desk.titleIn(key)) {
    return;
  }

  if (shown && shown.block.plain !== true) {
    void desk.set([{ key, change: { name: title.trim() } }]);
  } else {
    desk.host.write(key, withTitle(fields, title), true);
  }
}
