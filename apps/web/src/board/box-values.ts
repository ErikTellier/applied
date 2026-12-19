// The boxes a formula may read on a whiteboard (docs/specs/formulas-for-people.md, items 10, 13 and 47): a text
// that is a number is a value, "12", "3,5 kg" or "Width = 12"; the title of a box is its first line; and from
// one box the arrow keys go to the nearest in their direction. Pure: the server alone says in the end what a
// text is worth (crates/applied-server/src/boxes.rs), this says which boxes are worth asking for.
import {
  LINE_NAME,
  LINE_PLAIN,
  parseLines,
  untoned,
  writeLines,
  type RichLine,
} from '@applied/contracts/rich-text';

/** What a box holds: its title, "" for none, and its content. */
export interface BoxContent {
  title: string;
  content: string;
}

interface BoxText {
  text: string;
  rich?: boolean | undefined;
}

// A longer text is no number, and is not read
const LONGEST = 120;

// "12", "-0.5", "1 200", "3,5", "2e3", then a unit in one word: "kg", "N·m", "m/s²", "%", "µF"
const VALUE =
  /^[-+\u2212]?(?:\d{1,3}(?:[ \u00A0\u202F]\d{3})+|\d+)?(?:[.,]\d+)?(?:[eE][-+]?\d+)?(?:\s?(?:[%‰°]|[\p{L}Ω°µ][\p{L}Ω°µ\d²³⁻¹·*^/-]{0,11}))?$/u;
const NAMED = /^([\p{L}_][^=/<>]*?)\s*=\s*([^=]+)$/u;
// What a word after a number is when it is too long for a unit: "12 boxes"
const LONG_WORD = /\p{L}{4,}$/u;

/**
 * boxContent
 *
 * Args:    box: a brick's text
 * Returns: its title, when its first line is one, and the rest
 */
export function boxContent({ text, rich }: BoxText): BoxContent {
  if (rich !== true) {
    return { title: '', content: text };
  }

  const [first, ...rest] = parseLines(text);
  const titled = first?.kind === LINE_NAME;

  return {
    title: titled ? untoned(first.text).trim() : '',
    content: (titled ? rest : parseLines(text)).map((line) => untoned(line.text)).join('\n'),
  };
}

/**
 * numberIn
 *
 * Args:    box: a brick's text
 * Returns: its title and its number as it is written there, when its content is one and nothing else
 */
export function numberIn(box: BoxText): { title: string; value: string } | undefined {
  if (box.text.length > LONGEST || !/\d/u.test(box.text)) {
    return undefined;
  }

  const { title, content } = boxContent(box);
  const named = title === '' ? NAMED.exec(content.trim()) : null;
  const value = (named?.[2] ?? content).trim();

  return /^[-+\u2212.,\d]/u.test(value) &&
    /\d/u.test(value) &&
    VALUE.test(value) &&
    !LONG_WORD.test(value)
    ? { title: named?.[1]?.trim() ?? title, value }
    : undefined;
}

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
