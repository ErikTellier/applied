// The words of a note's text as read (link addresses, images, comments, formulas and Markdown
// marks left out), and the minutes they take to read: shown under a note's title, as workbench
// did, so that its length is known at a glance.
import { INLINE_MATH } from './math.js';

// Words read in a minute, an average for reading on a screen
const WORDS_PER_MINUTE = 220;

/**
 * wordCount
 *
 * Args:    markdown: a note's text
 * Returns: the words it holds as read
 * Purpose: the count shown for a note
 */
export function wordCount(markdown: string): number {
  const text = markdown
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/^\s*\$\$[\s\S]*?\$\$\s*$/gm, ' ')
    .replace(INLINE_MATH, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ');
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/**
 * readingMinutes
 *
 * Args:    words: a count of words
 * Returns: the minutes they take to read on a screen, at least one once there is a word
 * Purpose: the reading time shown for a note
 */
export function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/**
 * wordCountLabel
 *
 * Args:    words: a count of words
 * Returns: the count and the reading time as shown: "120 words · 1 min read"
 * Purpose: the line under a note's title
 */
export function wordCountLabel(words: number): string {
  return `${String(words)} word${words === 1 ? '' : 's'} · ${String(readingMinutes(words))} min read`;
}
