// Dates in a note's text (docs/specs/notes.md, functionality 3): "@2026-11-15" shows as a pill
// (Today, Tomorrow, Sat, Nov 15…); "@" typed opens a menu of dates (today, tomorrow, next week, a
// weekday, or one typed in full) that writes the day picked, so that the text keeps the day and
// not a word meaning another tomorrow.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { inCode, type SlashQuery } from './slash.js';

// "@" then a day, not in a word nor an e-mail address
export const INLINE_DATE = /(?<![\w@])@(\d{4}-\d{2}-\d{2})(?![\w-])/g;

/**
 * dayKey
 *
 * Args:    date: any date
 * Returns: its day as written in a note, YYYY-MM-DD in the local time
 * Purpose: the day a date pill writes
 */
export function dayKey(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * dayOf
 *
 * Args:    text: a day written YYYY-MM-DD
 * Returns: its date at local midnight; null when the day does not exist (2026-02-30)
 * Purpose: only real days are drawn as pills
 */
export function dayOf(text: string): Date | null {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (found === null) {
    return null;
  }
  const date = new Date(Number(found[1]), Number(found[2]) - 1, Number(found[3]));
  return date.getMonth() === Number(found[2]) - 1 && date.getDate() === Number(found[3])
    ? date
    : null;
}

/**
 * addDays
 *
 * Args:    date: a date; days: how many days on (back when negative)
 * Returns: the date that many days on, at local midnight
 * Purpose: tomorrow, next week and the weekdays of the menu
 */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * daysFrom
 *
 * Args:    day: a day written YYYY-MM-DD; now: the present
 * Returns: the days from today to it, negative before it; 0 for a day that does not exist
 * Purpose: today's and past pills set apart
 */
export function daysFrom(day: string, now = new Date()): number {
  const date = dayOf(day);
  if (date === null) {
    return 0;
  }
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((date.getTime() - start.getTime()) / 86_400_000);
}

/**
 * dateLabel
 *
 * Args:    day: a day written YYYY-MM-DD; now: the present
 * Returns: the day as read: Yesterday, Today, Tomorrow, else its weekday, month and day, the year
 *          only when it is not this one
 * Purpose: the text of a date pill
 */
export function dateLabel(day: string, now = new Date()): string {
  const date = dayOf(day);
  if (date === null) {
    return day;
  }
  const near: Partial<Record<number, string>> = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
  const name = near[daysFrom(day, now)];
  if (name !== undefined) {
    return name;
  }
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export interface InlineDate {
  from: number;
  to: number;
  date: string;
}

// In a link or an image (its text or its address), drawn as the link it is
function inLink(tree: ReturnType<typeof syntaxTree>, pos: number): boolean {
  for (let node = tree.resolveInner(pos, 1); ; node = node.parent) {
    if (node.name === 'Link' || node.name === 'Image' || node.name === 'Autolink') {
      return true;
    }
    if (node.parent === null) {
      return false;
    }
  }
}

/**
 * inlineDates
 *
 * Args:    state: the editor's state; from, to: the range looked at
 * Returns: the dates written in its lines, those in code or links left out
 * Purpose: the dates the live preview draws as pills
 */
export function inlineDates(state: EditorState, from = 0, to = state.doc.length): InlineDate[] {
  const found: InlineDate[] = [];
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  const tree = ensureSyntaxTree(state, state.doc.line(last).to, 50) ?? syntaxTree(state);
  for (let number = first; number <= last; number += 1) {
    const line = state.doc.line(number);
    for (const match of line.text.matchAll(INLINE_DATE)) {
      const start = line.from + match.index;
      const date = match[1] ?? '';
      if (dayOf(date) !== null && !inCode(state, start + 1, tree) && !inLink(tree, start + 1)) {
        found.push({ from: start, to: start + match[0].length, date });
      }
    }
  }
  return found;
}

/**
 * dateQueryAt
 *
 * Args:    state: the editor's state
 * Returns: the "@query" the cursor is at the end of (at the start of a line or after a space or a
 *          bracket), out of code; null when there is none
 * Purpose: the menu of the dates opens and narrows as the user types
 */
export function dateQueryAt(state: EditorState): SlashQuery | null {
  const { main } = state.selection;
  if (!main.empty) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const before = state.sliceDoc(line.from, main.head);
  const found = /(?:^|[\s([])@([\p{L}\p{N}-]{0,12}(?: [\p{L}]{0,8})?)$/u.exec(before);
  if (found === null) {
    return null;
  }
  const query = found[1] ?? '';
  const from = main.head - query.length - 1;
  return inCode(state, from) ? null : { from, query };
}

export interface DateChoice {
  label: string;
  date: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * dateChoices
 *
 * Args:    query: what was typed after "@"; now: the present
 * Returns: a day typed in full first, then the named days whose words start with the query (the
 *          weekdays only once a letter is typed)
 * Purpose: the menu of the dates
 */
export function dateChoices(query: string, now = new Date()): DateChoice[] {
  const wanted = query.trim().toLowerCase();
  const day = (date: Date): string => dayKey(date);
  const named: DateChoice[] = [
    { label: 'Today', date: day(now) },
    { label: 'Tomorrow', date: day(addDays(now, 1)) },
    { label: 'Yesterday', date: day(addDays(now, -1)) },
    { label: 'Next week', date: day(addDays(now, 7)) },
  ];
  if (wanted === '') {
    return named;
  }
  // The next one, a week on for today's
  const weekdays = WEEKDAYS.map((label, index) => ({
    label,
    date: day(addDays(now, ((index - now.getDay() + 6) % 7) + 1)),
  }));
  const matching = [...named, ...weekdays].filter((choice) =>
    choice.label
      .toLowerCase()
      .split(' ')
      .some((_, index, words) => words.slice(index).join(' ').startsWith(wanted)),
  );
  const typed = dayOf(wanted) === null ? [] : [{ label: dateLabel(wanted, now), date: wanted }];
  return [...typed, ...matching];
}
