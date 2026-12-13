// The notebook's side of the API (docs/specs/notebook.md): the sections and pages the board's
// description carries, and the routes that change them. Each change answers the section or page
// as it is now (or the whole notebook for an arrangement); a deleted section or page is answered
// whole, so that undo gives it back with its id and its region. A note's text has routes of its
// own (docs/specs/notes.md), saved with the revision it was made from.
import type { Rect } from '../board/rect.js';

/** A section: its id, name, colour (the bricks' palette, 0 to 7) and place. */
export interface NotebookSection {
  id: number;
  name: string;
  colour: number;
  ord: number;
}

/** The view last had on a page: its centre, in the plane's units, and its zoom. */
export interface PageView {
  x: number;
  y: number;
  zoom: number;
}

/**
 * What a page is (docs/specs/notes.md, diagram-pages.md): a whiteboard of bricks, a note of
 * Markdown, or a diagram page, a whiteboard locked to a type of diagram (its `diagram`).
 */
export type PageKind = 'whiteboard' | 'note' | 'diagram';

/**
 * A diagram page's options, its type's. No type has any yet: a Database page's dialect was dropped
 * (docs/specs/database-editor.md), one list of SQL types serving every page.
 */
export type PageSettings = Record<string, unknown>;

/**
 * NotebookPage
 *
 * Usage:  a page as the description lists it: its section, the page it is indented under (0,
 * none), its place in its section, title, creation date, kind, the region of the plane its
 * bricks live in (0, the board), the view last kept on it, for a region past the board its
 * bricks' bounds (null when it holds none), a note's first characters for its cards, and
 * whether its subpages are folded in the pages list (docs/specs/page-tree.md).
 */
export interface NotebookPage {
  id: number;
  section: number;
  parent: number;
  ord: number;
  title: string;
  created: string;
  kind: PageKind;
  region: number;
  view: PageView | null;
  bounds?: Rect | null;
  excerpt?: string;
  folded?: boolean;
  /** A diagram page's type (`database`), null on the other kinds. */
  diagram?: string | null;
  settings?: PageSettings;
}

/** The sections in their order, the pages in theirs (section by section). */
export interface Notebook {
  sections: NotebookSection[];
  pages: NotebookPage[];
}

/** A deleted page as the API answers it: the page, and the subpages it held (moved up). */
export type DeletedPage = NotebookPage & {
  children: number[];
  cards?: number[];
  body?: string;
  /** A main page's views deleted with it (docs/specs/database-model-pages.md), each whole. */
  views?: DeletedPage[];
};

/** A deleted section as the API answers it: the section, with its pages and their cards. */
export type DeletedSection = NotebookSection & { pages: (NotebookPage & { cards?: number[] })[] };

/** An arrangement: every section in order, every page in order with its section and parent. */
export interface NotebookOrder {
  sections: number[];
  pages: { id: number; section: number; parent: number }[];
}

/**
 * NotebookRefused
 *
 * Usage:  thrown by a change the API refused, `status` and `message` saying why (409 for the last
 * section or page, which stay).
 */
export class NotebookRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'NotebookRefused';
  }
}

// A request of the notebook's routes: its JSON answer; throws NotebookRefused for a 4xx
async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  if (response.status >= 400 && response.status < 500) {
    const answer: unknown = await response.json().catch(() => ({}));
    const message =
      isRecord(answer) && typeof answer['message'] === 'string' ? answer['message'] : '';
    throw new NotebookRefused(response.status, message);
  }

  if (!response.ok) {
    throw new Error(`${method} ${url} answered ${String(response.status)}`);
  }

  return (await response.json()) as T;
}

/**
 * createSection, updateSection, deleteSection
 *
 * Args:    a new section's name and colour, or a deleted section given back whole; a section's id
 *          and what changes
 * Returns: the section as the API wrote it; the deleted section with its pages
 */
export function createSection(
  body: { name: string; colour?: number } | DeletedSection,
): Promise<NotebookSection> {
  return send('POST', '/v1/sections', body);
}

export function updateSection(
  id: number,
  body: { name?: string; colour?: number },
): Promise<NotebookSection> {
  return send('PATCH', `/v1/sections/${String(id)}`, body);
}

export function deleteSection(id: number): Promise<DeletedSection> {
  return send('DELETE', `/v1/sections/${String(id)}`);
}

/**
 * createPage, updatePage, deletePage
 *
 * Args:    a new page's section, title, parent and kind, a view of a Database page (`view_of`,
 *          docs/specs/database-model-pages.md), or a deleted page given back whole; a page's id
 *          and its new title or view; for a delete, whether a main page's views go with it
 * Returns: the page as the API wrote it; the deleted page with the subpages it held
 */
export function createPage(
  body:
    | {
        section: number;
        title?: string;
        parent?: number;
        kind?: PageKind;
        diagram?: string;
      }
    | { view_of: number; title?: string }
    | NotebookPage,
): Promise<NotebookPage> {
  return send('POST', '/v1/pages', body);
}

export function updatePage(
  id: number,
  body: { title?: string; view?: PageView; folded?: boolean; settings?: PageSettings },
): Promise<NotebookPage> {
  return send('PATCH', `/v1/pages/${String(id)}`, body);
}

export function deletePage(id: number, withViews = false): Promise<DeletedPage> {
  // A main page with views is refused (409) unless its views go with it
  return send('DELETE', `/v1/pages/${String(id)}${withViews ? '?with_views=true' : ''}`);
}

/** A note's text and the revision it is at. */
export interface NoteText {
  text: string;
  revision: number;
  /** The ink drawn over it (docs/specs/ribbon-unified.md); none read as no stroke. */
  ink?: NoteStroke[];
}

/**
 * NoteStroke
 *
 * Usage:  a stroke drawn over a note: the line it follows (its start's offset in the text), its
 *         box in CSS pixels from the column's left and that line's top, its colour's index and
 *         its points (base64, as a board's stroke carries them).
 */
export interface NoteStroke {
  anchor: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  points: string;
}

/**
 * readNote
 *
 * Args:    id: a note's page
 * Returns: its text and revision
 */
export function readNote(id: number): Promise<NoteText> {
  return send('GET', `/v1/pages/${String(id)}/body`);
}

/**
 * writeNote
 *
 * Args:    id: a note's page; note: its text and the revision it was made from; keepalive: sent
 *          even as the window closes
 * Returns: the new revision when it was saved, or the note as it is now when it was made from an
 *          older revision (another window saved first); throws for any other failure
 */
export async function writeNote(
  id: number,
  note: NoteText,
  keepalive = false,
): Promise<{ saved: number } | { stale: NoteText }> {
  const response = await fetch(`/v1/pages/${String(id)}/body`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(note),
    keepalive,
  });

  if (response.status === 409) {
    return { stale: (await response.json()) as NoteText };
  }

  if (!response.ok) {
    throw new Error(`The note was not saved (${String(response.status)})`);
  }

  const answer = (await response.json()) as { revision: number };
  return { saved: answer.revision };
}

/**
 * writeOrder
 *
 * Args:    order: every section and page, arranged
 * Returns: the notebook as it is now
 */
export function writeOrder(order: NotebookOrder): Promise<Notebook> {
  return send('PUT', '/v1/notebook/order', order);
}

/**
 * keepView
 *
 * Args:    id: a page's; view: the view on it
 * Purpose: kept as the page goes (another page opened, the window closed): `keepalive` lets the
 *          request finish after the page is gone; a failure is let go, the view is a comfort
 */
export function keepView(id: number, view: PageView): void {
  void fetch(`/v1/pages/${String(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ view }),
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * parseNotebook
 *
 * Args:    value: the description's `notebook`
 * Returns: the notebook; undefined when it is not of that shape (an API older than the notebook)
 */
export function parseNotebook(value: unknown): Notebook | undefined {
  if (
    !isRecord(value) ||
    !Array.isArray(value['sections']) ||
    !Array.isArray(value['pages']) ||
    !value['sections'].every(
      (section) =>
        isRecord(section) &&
        Number.isInteger(section['id']) &&
        typeof section['name'] === 'string' &&
        Number.isInteger(section['colour']),
    ) ||
    !value['pages'].every(
      (page) =>
        isRecord(page) &&
        Number.isInteger(page['id']) &&
        Number.isInteger(page['section']) &&
        Number.isInteger(page['parent']) &&
        Number.isInteger(page['region']) &&
        typeof page['title'] === 'string',
    )
  ) {
    return undefined;
  }

  return value as unknown as Notebook;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * ProblemOwner
 *
 * Usage:  the object a problem's ignore is kept on (docs/specs/database-design-checks.md, item
 * 23): a table's or an enum's brick, a column of a table, or a relation's arrow.
 */
export type ProblemOwner = { brick: number; column?: number } | { arrow: number };

/**
 * ProblemFix
 *
 * Usage:  a quick fix (docs/specs/database-design-checks.md, item 25): its label, its edit by ids
 * (a rename, a column's or a relation's fields, a relation deleted), and the edit_database
 * operation agents apply for it.
 */
export type ProblemFix = { label: string; op?: unknown } & (
  | { kind: 'rename'; brick: number; column?: number; to: string }
  | {
      kind: 'set_column';
      brick: number;
      column: number;
      patch: { type?: string; unique?: boolean; notNull?: boolean };
    }
  | {
      kind: 'set_relation';
      arrow: number;
      patch: { cardinality?: string; onDelete?: string; onUpdate?: string };
    }
  | { kind: 'delete_relation'; arrow: number }
);

/**
 * PageProblem
 *
 * Usage:  a broken rule of a diagram page (docs/specs/diagram-pages.md, item 6): its severity,
 * its message, and the bricks and arrows it is about, by id (the first is where a click flies);
 * its rule's id, its owner and its fixes (docs/specs/database-design-checks.md).
 */
export interface PageProblem {
  severity: 'error' | 'warning' | 'hint';
  message: string;
  bricks: number[];
  arrows: number[];
  /** The page the problem is on, when it is another page of the model (a view's main page). */
  page?: number;
  rule?: string;
  owner?: ProblemOwner | null;
  fixes?: ProblemFix[];
}

/**
 * PageChecked
 *
 * Usage:  a page's problems as its type's rules find them, errors then warnings then hints, those
 * ignored on their objects apart, and the counts (the lists are cut at 1 000).
 */
export interface PageChecked {
  problems: PageProblem[];
  ignored: PageProblem[];
  counts: { error: number; warning: number; hint: number; ignored: number };
}

/**
 * pageChecked
 *
 * Args:    id: a page's
 * Returns: its problems, those ignored and the counts, as its type's rules find them in what is
 *          saved; none for a whiteboard or a note
 */
export async function pageChecked(id: number): Promise<PageChecked> {
  const answer = await send<Partial<PageChecked>>('GET', `/v1/pages/${String(id)}/problems`);
  const problems = answer.problems ?? [];
  const ignored = answer.ignored ?? [];
  const count = (severity: PageProblem['severity']): number =>
    problems.filter((problem) => problem.severity === severity).length;

  return {
    problems,
    ignored,
    counts: answer.counts ?? {
      error: count('error'),
      warning: count('warning'),
      hint: count('hint'),
      ignored: ignored.length,
    },
  };
}

/**
 * pageProblems
 *
 * Args:    id: a page's
 * Returns: its problems, errors first, as its type's rules find them in what is saved; none for
 *          a whiteboard or a note
 */
export async function pageProblems(id: number): Promise<PageProblem[]> {
  return (await pageChecked(id)).problems;
}
