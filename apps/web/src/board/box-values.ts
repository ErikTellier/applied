// The boxes a formula may read on a whiteboard (docs/specs/formulas-for-people.md, items 10, 13 and 47): a text
// that is a number is a value, "12", "3,5 kg" or "Width = 12"; and the title of a box is its first line. Pure: the server alone says in the end what a
// text is worth (crates/applied-server/src/boxes.rs), this says which boxes are worth asking for.
import { LINE_NAME, parseLines, untoned } from '@applied/contracts/rich-text';

/** What a box holds: its title, "" for none, and its content. */
export interface BoxContent {
  title: string;
  content: string;
}

/** A brick's text, rich or not. */
export interface BoxText {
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
