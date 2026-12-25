// Writing first (docs/specs/one-simple-app.md, items 9 to 12): what a line written on the empty board is
// (a box, a text, a note, a value, or a table on a database page), the bricks that make it, and where
// it goes without landing on another object. Pure: no PixiJS, no page; writing-line.ts shows the line and
// applies what this gives, once per line kept, never per frame.
import {
  isDatabaseBlock,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
  textSizeCode,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { parseStyle } from '@applied/contracts/style-more';
import { withTitle } from './box-titles.js';
import { numberIn } from './box-values.js';
import { MAX_SELECTED } from './hit-test.js';
import { newBrick } from './creation.js';
import { copyOf, GAP, STACK_GAP } from './quick-connect.js';
import type { Rect } from './rect.js';
import { fitBox, fitFreeText, type Measure } from './text-layout.js';

/** What a line becomes. */
export type Written = 'box' | 'text' | 'note' | 'value' | 'table';

/** The kinds of page one writes on: the sheet of a variables page has its own lines. */
export type WritingPage = 'whiteboard' | 'database';

/** What each kind of page offers in place of the guess, in the order it is shown. */
export const OFFERED: Readonly<Record<WritingPage, readonly Written[]>> = {
  whiteboard: ['box', 'text', 'note', 'value'],
  database: ['table', 'text', 'note'],
};

/** The longest line that is an object of its own when several are pasted: 79 characters. */
const LINE_LIMIT = 80;

/** The room kept between an object made and the others, in board units. */
const APART = 12;

// The most objects gone past in one direction while a free place is looked for
const MOST_PUSHES = 500;

// "x = y": a name, one "=", then something; not "a => b", "a == b", "a <= b" nor an address
const VALUE_LINE = /^[\p{L}_][^=/<>!]*=\s*[^=>\s]/u;

// What starts the lines of a list copied from an email or a document
const BULLET = /^(?:[-*•–]\s+|\d{1,3}[.)]\s+)/u;

/**
 * guessed
 *
 * Args:    text: a line as typed; page: the kind of page; base: what a few words are there (the look of the
 *          object it follows), the page's own when left out
 * Returns: what it becomes: `x = y` a value (on a whiteboard), a line ending with "?" a note, else `base`
 */
export function guessed(
  text: string,
  page: WritingPage,
  base: Written = page === 'database' ? 'table' : 'box',
): Written {
  const line = text.trim();

  return page === 'whiteboard' && VALUE_LINE.test(line)
    ? 'value'
    : line.endsWith('?')
      ? 'note'
      : base;
}

/**
 * pastedLines
 *
 * Args:    text: a text pasted
 * Returns: its lines, bullets and numbers of a list left out, when each is to be an object: several of
 *          them, all short; undefined for a single line, sentences, cells (tabs) or more lines than a
 *          selection holds, which stay one text
 */
export function pastedLines(text: string): string[] | undefined {
  if (text.includes('\t')) {
    return undefined;
  }

  const lines = text
    .split(/\r\n?|\n/u)
    .map((line) => line.trim().replace(BULLET, ''))
    .filter((line) => line !== '');

  return lines.length > 1 &&
    lines.length <= MAX_SELECTED &&
    lines.every((line) => Array.from(line).length < LINE_LIMIT)
    ? lines
    : undefined;
}

/**
 * followable
 *
 * Args:    fields: a brick
 * Returns: whether Tab on it writes the next one: a shape with a text of its own, or a table
 */
export function followable({ shape }: Pick<BrickFields, 'shape'>): boolean {
  return (
    shape === SHAPE_RECTANGLE ||
    shape === SHAPE_ELLIPSE ||
    shape === SHAPE_DIAMOND ||
    shape === SHAPE_NOTE ||
    shape === SHAPE_TEXT ||
    isDatabaseBlock(shape)
  );
}

/**
 * writtenBrick
 *
 * Args:
 *   - kind:    what the line is; a table is not a brick made here (database/written-table.ts)
 *   - text:    the line, "" while nothing is typed
 *   - look:    the object it follows, whose look a box or a text takes; none for the page's own
 *   - measure: the font's widths, once loaded
 * Returns: the brick at 0, 0, grown to hold its text; a value of a number has its name for title, as one
 *          typed in a box
 */
export function writtenBrick(
  kind: Exclude<Written, 'table'>,
  text: string,
  look: BrickFields | undefined,
  measure: Measure | undefined,
): BrickFields {
  const shape = kind === 'note' ? SHAPE_NOTE : kind === 'text' ? SHAPE_TEXT : SHAPE_RECTANGLE;
  const origin = { x: 0, y: 0 };
  const follows =
    look !== undefined && kind !== 'note' && (look.shape === SHAPE_TEXT) === (kind === 'text');
  const made: BrickFields = follows
    ? { ...copyOf(look, 0, 0), locked: false }
    : { ...newBrick(origin, origin, false, shape), x: 0, y: 0 };
  delete made.rich;
  const held = kind === 'value' ? numberIn({ text }) : undefined;

  if (held) {
    made.text = withTitle({ text: held.value }, held.title);
    made.rich = true;
  } else if (text.startsWith('[] ')) {
    // The checkbox it would be in any text (docs/specs/one-simple-app.md, item 23)
    made.text = `- [ ] ${text.slice(3)}`;
    made.rich = true;
  } else {
    made.text = text;
  }

  if (!measure || text === '') {
    return made;
  }

  const code = textSizeCode(made.textSize, made.textPx);
  const rich = made.rich === true;
  const font = made.font ?? 0;
  const line = made.lineHeight ?? 0;
  const style = parseStyle(made.styleMore);
  const { width, height } = made;

  return {
    ...made,
    ...(made.shape === SHAPE_TEXT
      ? fitFreeText(made.text, code, width, made.handSized, measure, rich, font, line, style)
      : made.handSized
        ? {}
        : fitBox(
            made.text,
            code,
            width,
            height,
            measure,
            made.shape,
            rich,
            made.look ?? 0,
            font,
            line,
            style,
          )),
  };
}

/** A box of the board. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Origin
 *
 * Usage:  where a line is from: a press on the empty board (`here`, the point its first line is centred
 * on), or the object it follows, on its right or below it.
 */
export type Origin = { way: 'here'; x: number; y: number } | { way: 'right' | 'below'; box: Box };

// How high the first line of an object is, whatever its kind: the guess changes, the place does not
const FIRST_LINE = 72;

type Way = 'down' | 'up' | 'right' | 'left';
const AROUND: readonly Way[] = ['down', 'right', 'up', 'left'];
const BELOW: readonly Way[] = ['down'];

/**
 * placeFor
 *
 * Args:
 *   - origin: where the line is from
 *   - size:   the object's sides
 *   - level:  whether it is aligned by its top with the object on its left (a table), rather than by its
 *             middle
 *   - inWay:  gives the boxes meeting a rectangle, those an object may lie on (frames, strokes) left out
 * Returns: its top left corner: at the origin when it is free there, else the nearest place past what is in
 *          the way, straight down for one that follows another
 */
export function placeFor(
  origin: Origin,
  size: { width: number; height: number },
  level: boolean,
  inWay: (rect: Rect) => readonly Box[],
): { x: number; y: number } {
  if (origin.way === 'here') {
    const at = {
      x: origin.x - size.width / 2,
      y: origin.y - Math.min(size.height, FIRST_LINE) / 2,
    };
    return nearestFree(at, size, AROUND, inWay);
  }

  const { box, way } = origin;
  const at =
    way === 'below'
      ? { x: box.x, y: box.y + box.height + STACK_GAP }
      : {
          x: box.x + box.width + GAP,
          y: level ? box.y : box.y + (box.height - size.height) / 2,
        };
  return nearestFree(at, size, BELOW, inWay);
}

// The nearest free place in the ways given, each gone along past one object in the way after the other
function nearestFree(
  at: { x: number; y: number },
  { width, height }: { width: number; height: number },
  ways: readonly Way[],
  inWay: (rect: Rect) => readonly Box[],
): { x: number; y: number } {
  let best = at;
  let least = Infinity;

  for (const way of ways) {
    let { x, y } = at;

    for (let push = 0; push < MOST_PUSHES; push += 1) {
      const met = inWay({
        minX: x - APART + 1,
        minY: y - APART + 1,
        maxX: x + width + APART - 1,
        maxY: y + height + APART - 1,
      });
      const far = Math.abs(x - at.x) + Math.abs(y - at.y);

      if (far >= least) {
        break;
      }

      if (met.length === 0) {
        best = { x, y };
        least = far;
        break;
      }

      if (way === 'down') {
        y = Math.max(...met.map((box) => box.y + box.height)) + APART;
      } else if (way === 'up') {
        y = Math.min(...met.map((box) => box.y)) - height - APART;
      } else if (way === 'right') {
        x = Math.max(...met.map((box) => box.x + box.width)) + APART;
      } else {
        x = Math.min(...met.map((box) => box.x)) - width - APART;
      }
    }
  }

  return best;
}
