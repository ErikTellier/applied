// Bricks through the system clipboard (docs/specs/copy-paste.md): the bricks copied written as a
// JSON document marked as bricks in the clipboard's plain text, read back through the contracts'
// checks; the copies of a paste laid out as the originals, the centre of their bounding box at a
// point, within the board's extent; a text from elsewhere pasted as one brick holding it. Pure
// functions: the engine applies what they give.
import { MAX_BRICK_SIDE, MAX_TEXT_LENGTH } from '@applied/contracts/brick';
import { BOARD_EXTENT, parseFields, type BrickFields } from '@applied/contracts/change';
import type { Point } from './camera.js';
import type { EditChange } from './board-editor.js';
import { newBrick } from './creation.js';
import { drawingOrder, type Picked } from './inspector-edits.js';
import { textHeight, type Measure } from './text-layout.js';

/** The mark of a clipboard document holding bricks. */
export const CLIPBOARD_TYPE = 'applied/bricks';

/** The version of that document. */
export const CLIPBOARD_VERSION = 1;

type Created = EditChange & { op: 'create' };

/**
 * toClipboard
 *
 * Args:    bricks: the bricks copied
 * Returns: the clipboard's text: their fields, in their drawing order
 */
export function toClipboard(bricks: readonly Picked[]): string {
  return JSON.stringify({
    type: CLIPBOARD_TYPE,
    version: CLIPBOARD_VERSION,
    bricks: [...bricks].sort(drawingOrder).map(({ fields }) => fields),
  });
}

/**
 * fromClipboard
 *
 * Args:    text: the clipboard's plain text
 * Returns: the bricks of a document marked as bricks, of this version, each checked by
 * parseFields (one refused left out); undefined when it holds none
 */
export function fromClipboard(text: string): BrickFields[] | undefined {
  let document: unknown;

  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (
    typeof document !== 'object' ||
    document === null ||
    !('type' in document) ||
    document.type !== CLIPBOARD_TYPE ||
    !('version' in document) ||
    document.version !== CLIPBOARD_VERSION ||
    !('bricks' in document) ||
    !Array.isArray(document.bricks)
  ) {
    return undefined;
  }

  const bricks = (document.bricks as unknown[]).flatMap((brick, i) => {
    try {
      return [parseFields(brick, `bricks[${String(i)}]`, true)];
    } catch {
      return [];
    }
  });

  return bricks.length > 0 ? bricks : undefined;
}

/**
 * pasted
 *
 * Args:    bricks: the bricks of the clipboard; at: the board point under the pointer (or the
 *          view's centre); ref: gives a reference of the page
 * Returns: one create a brick, in their order, moved together so the centre of their bounding box
 * is at `at`, then shifted as little as needed for every corner to lie within the board's extent
 */
export function pasted(bricks: readonly BrickFields[], at: Point, ref: () => string): Created[] {
  if (bricks.length === 0) {
    return [];
  }

  const minX = Math.min(...bricks.map((brick) => brick.x));
  const minY = Math.min(...bricks.map((brick) => brick.y));
  const maxX = Math.max(...bricks.map((brick) => brick.x + brick.width));
  const maxY = Math.max(...bricks.map((brick) => brick.y + brick.height));
  const lastX = Math.max(...bricks.map((brick) => brick.x));
  const lastY = Math.max(...bricks.map((brick) => brick.y));
  const highest = BOARD_EXTENT - MAX_BRICK_SIDE;
  const within = (shift: number, low: number, high: number): number =>
    Math.min(Math.max(shift, -BOARD_EXTENT - low), highest - high);
  const dx = within(at.x - (minX + maxX) / 2, minX, lastX);
  const dy = within(at.y - (minY + maxY) / 2, minY, lastY);

  return bricks.map((brick) => ({
    op: 'create' as const,
    ref: ref(),
    brick: { ...brick, x: brick.x + dx, y: brick.y + dy },
  }));
}

/**
 * pastedText
 *
 * Args:    text: a text from elsewhere; at: the board point under the pointer; ref: gives a
 *          reference of the page; measure: the font's widths, once loaded
 * Returns: the create of a brick as a click with Rectangle draws it, centred at `at`, holding the
 * text cut at MAX_TEXT_LENGTH code points, its height grown to show it; undefined for a text of
 * spaces alone
 */
export function pastedText(
  text: string,
  at: Point,
  ref: () => string,
  measure: Measure | undefined,
): Created | undefined {
  if (text.trim() === '') {
    return undefined;
  }

  const kept = Array.from(text.replace(/\r\n?/gu, '\n')).slice(0, MAX_TEXT_LENGTH).join('');
  const brick = newBrick(at, at, false);
  const height = measure
    ? Math.max(brick.height, textHeight(kept, brick.textSize, brick.width, measure))
    : brick.height;

  return {
    op: 'create',
    ref: ref(),
    brick: { ...brick, text: kept, height, y: at.y - height / 2 },
  };
}
