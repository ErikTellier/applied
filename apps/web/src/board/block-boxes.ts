// The boxes formulas make by themselves on a whiteboard (docs/specs/formulas-for-people.md): those of the letters
// nobody has made (item 16), of the lines of a variables page put down (item 51); and what sends a value there. Apart
// from the desk (blocks.ts), which the whiteboard's first script carries: fetched the first time one is made.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  SHOWN_FORMULA,
  SHOWN_NAME,
  SHOWN_RESULT,
  type BlockState,
  type SavedBlocks,
} from '../api/blocks.js';
import type { Variable } from '../api/variables.js';
import { mayBeConstant } from './block-pointing.js';
import type { BlockDesk, BlocksHost, Letters } from './blocks.js';
import type { Undoable } from './history.js';
import { nameOf } from './lines.js';
import { keyOf } from './live-layer.js';
import { boardVariables } from './variables.js';

// The boxes of the lines put on a whiteboard, the values in a column and the formulas at their right
const BOX_STEP_X = 260;
const BOX_STEP_Y = 100;

/**
 * boxPlaces
 *
 * Args:    lines: those put on a whiteboard, in their order
 * Returns: where each box goes, from the first value's
 */
export function boxPlaces(lines: readonly Pick<Variable, 'formula'>[]): { x: number; y: number }[] {
  const given = lines.filter(({ formula }) => formula === undefined).length;
  let [left, right] = [0, 0];

  return lines.map(({ formula }) =>
    formula === undefined
      ? { x: 0, y: BOX_STEP_Y * left++ }
      : { x: given > 0 ? BOX_STEP_X : 0, y: BOX_STEP_Y * right++ },
  );
}

// The boxes of the letters a formula waits for: how far apart, and from the formula
const LETTER_STEP = 88;
const LETTER_GAP = 64;
const LETTER_WIDTH = 176;
const LETTER_HEIGHT = 72;
// How many columns further left are looked at for room
const LETTER_COLUMNS = 6;

type Box = Pick<BrickFields, 'x' | 'y' | 'width' | 'height'>;

/**
 * letterPlaces
 *
 * Args:    formula: the block that waits for them; count: how many; others: the boxes around
 * Returns: where each letter's box goes: in one column on the formula's left, its middle on the formula's,
 *          further left when others stand there
 */
export function letterPlaces(
  formula: Box,
  count: number,
  others: readonly Box[],
): { x: number; y: number }[] {
  const tall = (count - 1) * LETTER_STEP + LETTER_HEIGHT;
  const y = Math.round(formula.y + formula.height / 2 - tall / 2);
  const column = (at: number): number =>
    Math.round(formula.x - (LETTER_GAP + LETTER_WIDTH) * (at + 1));
  const free = (x: number): boolean =>
    others.every(
      (one) =>
        one.x >= x + LETTER_WIDTH ||
        one.x + one.width <= x ||
        one.y >= y + tall ||
        one.y + one.height <= y,
    );
  const at = Array.from({ length: LETTER_COLUMNS }, (_, rank) => rank).find((rank) =>
    free(column(rank)),
  );

  return Array.from({ length: count }, (_, rank) => ({
    x: column(at ?? 0),
    y: y + rank * LETTER_STEP,
  }));
}

/**
 * putDown
 *
 * Args:    desk: the blocks' desk; host: the board; lines: those in hand; point: where, on the window; move: whether they
 *          leave their page
 * Returns: whether their boxes were drawn
 * Purpose: a box for each line, which shows it, or whose own it is from then on when it moves. One step of the history
 *          with the boxes: undone, the lines moved are back on their page before the boxes go, which would take them along
 */
export function putDown(
  desk: BlockDesk,
  host: BlocksHost,
  lines: readonly Variable[],
  point: { x: number; y: number },
  move: boolean,
): boolean {
  let keys = host.drawBoxes(point, boxPlaces(lines));

  if (!keys) {
    return false;
  }

  const first = keys;
  const fields = keys.flatMap((key) => host.fieldsOf(key) ?? []);
  let before: BlockState[] = [];
  const take = async (): Promise<void> => {
    const ids = await Promise.all((keys ?? []).map((key) => desk.saved(key)));
    const saved = await desk.send(
      ids.flatMap((id, at) => {
        const line = lines[at];

        if (id === undefined || !line) {
          return [];
        }

        return [
          move
            ? { brick: id, take: line.id }
            : { brick: id, show: line.id, shown: SHOWN_NAME | SHOWN_FORMULA | SHOWN_RESULT },
        ];
      }),
    );
    before = saved.before;
  };
  const step: Undoable = {
    undo: () => {
      void desk
        .inTurn(async () => {
          const ids = await Promise.all(first.map((key) => desk.saved(host.resolve(key))));
          await desk.send(
            before.flatMap(({ state }, at) => {
              const id = ids[at];
              return id === undefined ? [] : [{ brick: id, state }];
            }),
          );
          host.erase(first.map((key) => host.resolve(key)));
        })
        .catch(desk.refused);
    },
    redo: () => {
      void desk
        .inTurn(async () => {
          keys = host.redraw(fields, first);
          await take();
        })
        .catch(desk.refused);
    },
  };
  host.record(step);
  desk.inTurn(take).catch((error: unknown) => {
    // Refused: the lines are where they were, and no empty box is left
    host.forget(step);
    host.erase(keys ?? []);
    desk.refused(error);
  });

  return true;
}

/**
 * makeConstant
 *
 * Args:    desk: the blocks' desk; host: the board; keys: bricks that hold a value or a formula
 * Purpose: "Make it a constant" (item 51): their lines go to the variables page last used, made when there is
 *          none, and the bricks go on showing them; one step of the history
 */
export async function makeConstant(
  desk: BlockDesk,
  host: BlocksHost,
  keys: readonly string[],
): Promise<void> {
  const chosen = keys.filter((key) => mayBeConstant(desk, key));

  if (chosen.some((key) => (desk.titleIn(key) ?? '') === '')) {
    host.notice('Give it a title first: a constant is read by its name.');
    return;
  }

  try {
    const page = await host.constantsPage();

    if (await desk.set(chosen.map((key) => ({ key, change: { constant: page.id } })))) {
      const [first = ''] = chosen;
      host.notice(
        chosen.length === 1
          ? `${desk.titleOf(host.idOf(host.resolve(first)))} is on the page ${page.title}.`
          : `${String(chosen.length)} constants are on the page ${page.title}.`,
      );
    }
  } catch (error) {
    desk.refused(error);
  }
}

/**
 * writeOnly
 *
 * Args:    desk: the blocks' desk; host: the board; key: a block with a formula; on: whether it is only written, or calculates
 * Purpose: the inspector's "Only written" (docs/specs/formulas-for-people.md, items 16 and 31): the boxes it
 *          made for its letters go with it when nobody filled them and nothing else reads them
 */
export function writeOnly(desk: BlockDesk, host: BlocksHost, key: string, on: boolean): void {
  const line = desk.of(key)?.line;
  const lines = boardVariables.all();
  const left = on
    ? (line?.result?.fill ?? []).flatMap((id) => {
        const one = boardVariables.byId(id);
        const brick = one?.empty === true ? one.blocks?.find(({ own }) => own)?.brick : undefined;
        const read = lines.some(({ id: by, reads }) => by !== line?.id && reads?.includes(id));
        const fields = brick === undefined ? undefined : host.fieldsOf(keyOf(brick));
        return one && brick !== undefined && fields && !read
          ? [{ key: keyOf(brick), fields, name: nameOf(one) }]
          : [];
      })
    : [];

  void desk.set([{ key, change: { written: on } }], {
    fill: !on,
    drops: {
      keys: left.map((one) => one.key),
      fields: left.map(({ fields }) => fields),
      names: left.map(({ name }) => name),
    },
  });
}

/**
 * makeLetters
 *
 * Args:    desk: the blocks' desk; host: the board; brick: the formula's; letters: those it reads and nobody has made;
 *          start: the value each starts with
 * Returns: their boxes, on its left, each to fill when it starts with none; undefined when there is no place for them
 */
export async function makeLetters(
  desk: BlockDesk,
  host: BlocksHost,
  { brick, letters: names, start }: SavedBlocks['missing'][number],
): Promise<Letters | undefined> {
  const formula = host.fieldsOf(keyOf(brick));

  if (!formula) {
    return undefined;
  }

  const others = host.inView().flatMap((key) => {
    const fields = key === keyOf(brick) ? undefined : host.fieldsOf(key);
    return fields && fields.shape !== SHAPE_FRAME ? [fields] : [];
  });
  const keys = host.drawAt(letterPlaces(formula, names.length, others));

  if (!keys) {
    return undefined;
  }

  const fields = keys.flatMap((key) => host.fieldsOf(key) ?? []);

  try {
    await name(desk, keys, names, start);
  } catch (error) {
    // Refused: no empty box is left
    host.erase(keys);
    throw error;
  }

  return { keys, fields, names, start };
}

// Boxes made values, to fill unless they start with one, each with its name
async function name(
  desk: BlockDesk,
  keys: readonly string[],
  names: readonly string[],
  start: string | undefined,
): Promise<void> {
  const ids = await Promise.all(keys.map((key) => desk.saved(key)));
  await desk.send(
    ids.flatMap((id, at) =>
      id === undefined
        ? []
        : [
            {
              brick: id,
              name: names[at] ?? '',
              ...(start === undefined ? { empty: true as const } : { input: start }),
            },
          ],
    ),
  );
}

/** The boxes of letters taken off the board. */
export function erase(host: BlocksHost, letters: Letters): void {
  host.erase(letters.keys.map((key) => host.resolve(key)));
}

/** Those taken off, back with their names. */
export async function remake(desk: BlockDesk, host: BlocksHost, letters: Letters): Promise<void> {
  const keys = host.redraw(letters.fields, letters.keys);

  if (keys) {
    await name(desk, keys, letters.names, letters.start);
  }
}

/** The keyboard to the first letter to fill, unless the person is already at something else. */
export function fillFirst(
  desk: BlockDesk,
  host: BlocksHost,
  formula: string,
  letters: Letters,
): void {
  const [to] = letters.keys;
  const selected = host.selected();
  const idle = !desk.draft && selected.every((key) => host.resolve(key) === host.resolve(formula));

  if (to !== undefined && idle) {
    host.open(to);
  }
}
