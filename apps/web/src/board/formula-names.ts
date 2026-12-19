// The names a formula typed on a whiteboard may read, and those it reads (docs/specs/formulas.md, items
// 3, 4 and 20): what is proposed while it is typed, with the line each name is, and the names of a formula
// found in it, so that each is written in the colour its block is outlined in. Pure: the server's engine
// alone says what a formula reads once it is kept.
import type { VariableSection } from '../api/lines.js';
import type { Variable } from '../api/variables.js';

/** The colours of the names a formula reads, in the order they come, then again: never red, which says
 * a test is false. */
export const NAME_COLOURS = ['#1d4ed8', '#0f7b4f', '#7c3aed', '#b45309', '#0e7490', '#a21caf'];

// The words no name may be, as the engine reads them
const KEYWORDS = new Set(['and', 'or', 'not', 'per', 'true', 'false', 'for', 'in']);

/**
 * writtenName
 *
 * Args:    part: a line's own name, or a page's
 * Returns: it as a formula writes it: bare when it reads back so, else between quotes ('gap-small')
 */
export function writtenName(part: string): string {
  const bare = part
    .split(' ')
    .every(
      (word, at) =>
        (at > 0 && /^[0-9]+$/u.test(word)) ||
        (/^[\p{L}_][\p{L}0-9_]*$/u.test(word) && !word.startsWith('π') && !KEYWORDS.has(word)),
    );

  return bare ? part : `'${part.replaceAll("'", "''")}'`;
}

/**
 * namesOn
 *
 * Args:    home: the page a formula is typed on; lines: the project's variables; pages: its pages;
 *          sections: theirs, for the copies of calculations
 * Returns: each name that may be read, with its line: the page's own first ("Circuits"), then the other
 *          pages' by theirs ("Arm.L"); an input or a result of a copy by the copy's ("Cables.machines")
 */
export function namesOn(
  home: number,
  lines: readonly Variable[],
  pages: readonly { id: number; title: string }[],
  sections: readonly VariableSection[] = [],
): Map<string, Variable> {
  const copies = new Map(
    sections.flatMap(({ id, title, copyOf }) => (copyOf === undefined ? [] : [[id, title]])),
  );
  const titles = new Map(pages.map(({ id, title }) => [id, title]));
  const own = new Map<string, Variable>();
  const others = new Map<string, Variable>();

  for (const line of lines) {
    if (line.kind !== 'number' && line.kind !== 'test') {
      continue;
    }

    const copy = line.section === undefined ? undefined : copies.get(line.section);

    if (copy !== undefined && line.part === 'step') {
      continue;
    }

    const bare = writtenName(line.line ?? line.name);
    const name = copy === undefined ? bare : `${writtenName(copy)}.${bare}`;

    if (line.home === home) {
      // Two sections with one name: each by its section
      const section = line.name.includes('/') ? line.name.slice(0, line.name.lastIndexOf('/')) : '';
      own.set(own.has(name) && section ? `${writtenName(section)}.${name}` : name, line);
    } else {
      const title = titles.get(line.home ?? -1);

      if (title !== undefined) {
        others.set(`${writtenName(title)}.${name}`, line);
      }
    }
  }

  return new Map([...own, ...others]);
}

/**
 * InkedPart
 *
 * Usage:  a piece of a formula as it is typed: its text, and for a name the line it is and its rank
 * among those the formula reads (its colour's).
 */
export interface InkedPart {
  text: string;
  line?: Variable;
  rank?: number;
}

const inName = (character: string | undefined): boolean =>
  character !== undefined && /[\p{L}\p{N}_.]/u.test(character);

/**
 * inked
 *
 * Args:    text: a formula as typed; names: those that may be read (namesOn)
 * Returns: its pieces, the names it reads apart, the longest first ("Copper plates", not "Copper")
 */
export function inked(text: string, names: ReadonlyMap<string, Variable>): InkedPart[] {
  const known = [...names.keys()].sort((a, b) => b.length - a.length);
  const ranks = new Map<number, number>();
  const parts: InkedPart[] = [];
  let plain = '';
  let at = 0;

  while (at < text.length) {
    const name = inName(text[at - 1])
      ? undefined
      : known.find(
          (candidate) => text.startsWith(candidate, at) && !inName(text[at + candidate.length]),
        );
    const line = name === undefined ? undefined : names.get(name);

    if (name === undefined || !line) {
      plain += text[at] ?? '';
      at += 1;
      continue;
    }

    if (plain) {
      parts.push({ text: plain });
      plain = '';
    }

    const rank = ranks.get(line.id) ?? ranks.size;
    ranks.set(line.id, rank);
    parts.push({ text: name, line, rank });
    at += name.length;
  }

  if (plain) {
    parts.push({ text: plain });
  }

  return parts;
}

/** The colour of a name by its rank. */
export const nameColour = (rank: number): string =>
  NAME_COLOURS[rank % NAME_COLOURS.length] ?? '#1d4ed8';
