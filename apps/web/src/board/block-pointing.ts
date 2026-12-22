// What a press or an arrow key points at while a formula is typed (docs/specs/formulas-for-people.md, items 10 to
// 14): what each box of the whiteboard writes in it. Apart from the desk (blocks.ts), which the whiteboard's first script
// carries: this comes with the editor.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { Variable } from '../api/variables.js';
import { isArrowKey } from './arrows.js';
import { copyLines, mayCalculate, type BlockDesk } from './blocks.js';
import { numberIn } from './box-values.js';
import { firstLine } from './first-line.js';
import { linkText } from './formula-names.js';
import { pieceOf } from './formula-pieces.js';
import { keyOf } from './live-layer.js';
import { boardVariables } from './variables.js';

/** A box on the plane. */
export interface PlacedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * nearestBox
 *
 * Args:    from: where one is; boxes: those it may go to; way: the arrow key's
 * Returns: the rank of the nearest in that direction, one straight ahead before one aside; undefined for
 *          none
 */
export function nearestBox(
  from: PlacedBox,
  boxes: readonly PlacedBox[],
  way: 'left' | 'right' | 'up' | 'down',
): number | undefined {
  const across = way === 'left' || way === 'right';
  const sign = way === 'right' || way === 'down' ? 1 : -1;
  const middle = (box: PlacedBox): [number, number] => [
    box.x + box.width / 2,
    box.y + box.height / 2,
  ];
  const [fromX, fromY] = middle(from);
  let best: number | undefined;
  let least = Infinity;

  boxes.forEach((box, at) => {
    const [x, y] = middle(box);
    const ahead = (across ? x - fromX : y - fromY) * sign;
    const aside = Math.abs(across ? y - fromY : x - fromX);
    // In the quarter that way, what is aside counting double
    const far = ahead + aside * 2;

    if (ahead > 0 && aside <= ahead * 2 && far < least) {
      best = at;
      least = far;
    }
  });

  return best;
}

/**
 * linkOf
 *
 * Args:    desk: the blocks' desk; key: a brick's; names: those a formula may read here (namesOn)
 * Returns: what a press on it writes in a formula, undefined when it holds no value: its line's name, a
 *          copy's first result, or a piece for a box whose text is a number
 */
export function linkOf(
  desk: BlockDesk,
  key: string,
  names: ReadonlyMap<string, Variable>,
): string | undefined {
  const copy = desk.copyOf(key);
  const line = copy ? copyLines(copy.id, 'result')[0] : desk.of(key)?.line;

  if (line) {
    return linkText(line, names);
  }

  const fields = isArrowKey(key) ? undefined : desk.host.fieldsOf(key);
  const id = desk.host.idOf(key);
  const held = fields && mayCalculate(fields) && id !== undefined ? numberIn(fields) : undefined;

  return held && id !== undefined
    ? pieceOf('brick', id, held.title === '' ? held.value : held.title)
    : undefined;
}

/** The title of a frame, that a function takes for all the values it holds. */
export function frameOf(desk: BlockDesk, key: string): string | undefined {
  const fields = isArrowKey(key) ? undefined : desk.host.fieldsOf(key);
  return fields?.shape === SHAPE_FRAME && fields.text.trim() !== ''
    ? firstLine(fields.text)
    : undefined;
}

/**
 * arriving
 *
 * Args:    desk: the blocks' desk; key: a block's; names: as linkOf's
 * Returns: the boxes whose arrows arrive at it, each with what it writes in a formula: those with a value, from top
 *          to bottom then left to right, as a frame's values are read. The arrows' own order changes as each is saved
 */
export function arriving(
  desk: BlockDesk,
  key: string,
  names: ReadonlyMap<string, Variable>,
): { key: string; link: string }[] {
  return desk.host
    .arriving(key)
    .flatMap((from) => {
      const link = linkOf(desk, from, names);
      const { x = Infinity, y = Infinity } = desk.host.fieldsOf(from) ?? {};
      return link === undefined ? [] : [{ key: from, link, x, y }];
    })
    .sort((a, b) => (a.y === b.y ? 0 : a.y - b.y) || (a.x === b.x ? 0 : a.x - b.x))
    .map(({ key: from, link }) => ({ key: from, link }));
}

/**
 * nearest
 *
 * Args:    desk: the blocks' desk; from: a brick's key; way: an arrow key's; names: as linkOf's
 * Returns: the nearest box in view that way with a value, and what it writes; undefined for none
 */
export function nearest(
  desk: BlockDesk,
  from: string,
  way: 'left' | 'right' | 'up' | 'down',
  names: ReadonlyMap<string, Variable>,
): { key: string; link: string } | undefined {
  const start = desk.host.fieldsOf(from);
  const boxes = desk.host.inView().flatMap((key) => {
    const fields = key === from || key === desk.draft?.key ? undefined : desk.host.fieldsOf(key);
    const link = fields && linkOf(desk, key, names);
    return fields && link !== undefined ? [{ key, link, fields }] : [];
  });
  const at =
    start &&
    nearestBox(
      start,
      boxes.map(({ fields }) => fields),
      way,
    );

  return at === undefined ? undefined : boxes[at];
}

/**
 * emptyAfter
 *
 * Args:    desk: the blocks' desk; line: the one being typed
 * Returns: the box of the value to fill that comes after it, in a formula that waits for both; undefined when it
 *          is no value to fill, or the last one
 */
export function emptyAfter(desk: BlockDesk, line: Variable | undefined): string | undefined {
  if (line?.empty !== true) {
    return undefined;
  }

  const { id } = line;
  const waited = boardVariables.all().find(({ result }) => result?.fill?.includes(id));
  const order = waited?.result?.fill ?? [];

  return order.slice(order.indexOf(id) + 1).flatMap((one) => {
    const brick = boardVariables.byId(one)?.blocks?.find(({ own }) => own)?.brick;
    const key = brick === undefined ? undefined : keyOf(brick);
    return key !== undefined && desk.host.fieldsOf(key) ? [key] : [];
  })[0];
}

// The most objects selected whose values are offered to become constants
const CONSTANTS_MOST = 200;

/** What a box is worth, in words: its line's, else its own number. */
export function valueOf(desk: BlockDesk, key: string): string | undefined {
  const copy = desk.copyOf(key);
  const line = copy ? copyLines(copy.id, 'result')[0] : desk.of(key)?.line;
  const fields = desk.host.fieldsOf(key);
  return line ? (line.result?.text ?? line.input) : fields && numberIn(fields)?.value;
}

/** Whether a brick's value or formula may go to a variables page: one that lives on this whiteboard. */
export function mayBeConstant(desk: BlockDesk, key: string): boolean {
  if (isArrowKey(key) || desk.copyOf(key)) {
    return false;
  }

  const shown = desk.of(key);
  return shown ? shown.block.own : valueOf(desk, key) !== undefined;
}

/** Those of the selection that may: not read for a large one, which is no set of values. */
export function constantsIn(desk: BlockDesk): string[] {
  const keys = desk.host.selected();
  return keys.length > CONSTANTS_MOST ? [] : keys.filter((key) => mayBeConstant(desk, key));
}
