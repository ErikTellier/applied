// What the two searches share, Ctrl+K's palette and the tree's (docs/specs/whiteboard-shell.md, item
// 8; layers-and-modes.md, items 16 to 18): a result picked, how long a search waits after a key,
// the line of a text that holds the words, and that line with the words marked, whatever their case
// and accents (board.fold.ts).
import type { ReactElement } from 'react';
import type { Line } from './inspector/database/open-line.js';
import { foundIn } from '@applied/contracts/fold';

/** How long a search waits after a key before it asks the server, in ms. */
export const SEARCH_WAIT_MS = 120;

/**
 * Pick
 *
 * Usage:  a result picked: the page to open, the object to fly to and select, if one: its key as
 * the page names it (`#12` a brick, `a#12` an arrow) and its box.
 */
export interface Pick {
  page: number;
  object?: string;
  box?: { x: number; y: number; width: number; height: number };
  /** Of a database's table, the column to select in it. */
  column?: number;
  /** Of a database page, what has no place on the board: its line is to be open in the page's panel, or in
   * the object's when there is one. */
  line?: Line;
  /** A line that is calculated, by its number: shown where it is, on its page or in its box. */
  variable?: number;
  /** The remark whose thread is to be open there. */
  remark?: number;
}

/** What a database page holds that is no block, by its number; the extensions together have none, 0. */
export interface PageLine {
  kind: 'role' | 'function' | 'extension';
  id: number;
}

/**
 * pageLine
 *
 * Args:    kind, id: what the server says was found
 * Returns: the line of the page's panel it is on, undefined for what is on the board
 */
export const pageLine = (kind: string | undefined, id: number): PageLine | undefined =>
  kind === 'role' || kind === 'function' || kind === 'extension' ? { kind, id } : undefined;

/**
 * lineWith
 *
 * Args:    text: a text of one line or several; words: the words searched
 * Returns: its first line that holds them, else its first
 */
export function lineWith(text: string, words: string): string {
  const lines = text.split('\n');
  return lines.find((line) => foundIn(line, words) !== undefined) ?? lines[0] ?? '';
}

/**
 * besideText
 *
 * Args:    of: what a database's text is said of, if anything; place: its frame or its page, '' for none
 * Returns: what a result says of itself under or beside its text
 */
export const besideText = (of: string | undefined, place: string): string =>
  [of ?? '', place].filter((one) => one !== '').join(' · ');

/**
 * Marked
 *
 * Args:    text: a result's label; words: the words searched
 * Returns: the label, the words it matched marked
 */
export function Marked({ text, words }: { text: string; words: string }): ReactElement {
  const at = foundIn(text, words);

  if (!at) {
    return <>{text}</>;
  }

  return (
    <>
      {text.slice(0, at[0])}
      <mark className="found-mark">{text.slice(at[0], at[1])}</mark>
      {text.slice(at[1])}
    </>
  );
}
