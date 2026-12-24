// What the shell's inspector panel says of the page when nothing is selected
// (docs/specs/whiteboard-shell.md, item 5): its kind, its folder (its section), when it was made
// and last edited, how many objects it holds and the pages its cards lead to. Pure, so its rows
// are unit tested without a page; the facts the notebook does not hold (the edit time, the count,
// the cards' pages) are given by the caller, and a fact not given is left out rather than guessed.
import type { Notebook, NotebookPage } from '../../api/notebook.js';

/**
 * PageFacts
 *
 * Usage:  what the engine knows of the page shown beyond the notebook, each optional: when it was
 * last edited (an ISO time), how many objects it holds, or what of a database it does in words, and the ids of the pages its cards show.
 */
export interface PageFacts {
  edited?: string | undefined;
  objects?: number | undefined;
  holds?: string | undefined;
  linksTo?: readonly number[] | undefined;
}

/**
 * InfoRow
 *
 * Usage:  one row of the page's facts: its label, its value as text, and for Links to the pages,
 * each to open.
 */
interface InfoRow {
  label: string;
  value: string;
  pages?: { id: number; title: string }[];
}

/**
 * PageInfo
 *
 * Usage:  the panel's head and rows for a page: its kind's name ("Whiteboard", "Database"), its title, and
 * its rows in order.
 */
export interface PageInfo {
  kind: string;
  title: string;
  rows: InfoRow[];
}

// A time as the API gives it ("2026-12-11T09:30:00.000Z", or without its zone), undefined when it
// is not one
function timeOf(iso: string): Date | undefined {
  if (iso === '') {
    return undefined;
  }

  const text = iso.replace(' ', 'T');
  const time = new Date(/Z$|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

// Whether two times fall on the same local day
const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * whenText
 *
 * Args:    iso: a time as the API gives it; now: the time now
 * Returns: the time as the panel says it: "Just now" within a minute, "Today, 10:42",
 *          "Yesterday, 18:05", else its day ("2 Dec 2026"); empty when it is not a time
 */
export function whenText(iso: string, now: Date): string {
  const time = timeOf(iso);

  if (!time) {
    return '';
  }

  const ago = now.getTime() - time.getTime();

  if (ago >= 0 && ago < 60_000) {
    return 'Just now';
  }

  const clock = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);

  if (sameDay(time, now)) {
    return `Today, ${clock}`;
  }

  if (sameDay(time, yesterday)) {
    return `Yesterday, ${clock}`;
  }

  return time.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * countText
 *
 * Args:    count: a whole number
 * Returns: it with its thousands apart, as the panel shows a count: "1 000 000"
 */
export const countText = (count: number): string =>
  String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** What a database page holds, each by its key. */
type Held = Record<'tables' | 'views' | 'types', { readonly size: number }>;

/**
 * holdsOf
 *
 * Args:    held: a database page's model
 * Returns: "40 tables, 18 views, 6 types", the views and the types left out when there are none
 */
export const holdsOf = ({ tables, views, types }: Held): string =>
  [
    { count: tables.size, one: 'table' },
    { count: views.size, one: 'view' },
    { count: types.size, one: 'type' },
  ]
    .filter(({ count, one }) => count > 0 || one === 'table')
    .map(({ count, one }) => `${String(count)} ${one}${count === 1 ? '' : 's'}`)
    .join(', ');

/**
 * pageInfo
 *
 * Args:    page: the page shown; notebook: its sections and pages; facts: what the engine adds;
 *          now: the time now
 * Returns: the page's head and rows: Folder, Created, then Edited, Objects and Links to when
 *          known (a card's page that is gone, or the page itself, left out; each page once)
 */
export function pageInfo(
  page: NotebookPage,
  notebook: Notebook,
  facts: PageFacts,
  now: Date,
): PageInfo {
  const rows: InfoRow[] = [];
  const folder = notebook.sections.find((section) => section.id === page.section);

  if (folder) {
    rows.push({ label: 'Folder', value: folder.name });
  }

  const created = whenText(page.created, now);

  if (created !== '') {
    rows.push({ label: 'Created', value: created });
  }

  const edited = facts.edited === undefined ? '' : whenText(facts.edited, now);

  if (edited !== '') {
    rows.push({ label: 'Edited', value: edited });
  }

  if (facts.holds !== undefined) {
    rows.push({ label: 'Holds', value: facts.holds });
  } else if (facts.objects !== undefined) {
    rows.push({ label: 'Objects', value: countText(facts.objects) });
  }

  const linked = [...new Set(facts.linksTo ?? [])]
    .filter((id) => id !== page.id)
    .flatMap((id) => {
      const target = notebook.pages.find((candidate) => candidate.id === id);
      return target ? [{ id: target.id, title: target.title }] : [];
    });

  if (linked.length > 0) {
    rows.push({
      label: 'Links to',
      value: linked.map((target) => target.title).join(', '),
      pages: linked,
    });
  }

  return {
    kind: page.kind === 'database' ? 'Database' : 'Whiteboard',
    title: page.title,
    rows,
  };
}
