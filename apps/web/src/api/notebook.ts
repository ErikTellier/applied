// The notebook's side of the API (docs/specs/notebook.md): the sections and pages the board's
// description carries, and the routes that change them. Each change answers the section or page
// as it is now (or the whole notebook for an arrangement); a deleted section or page is answered
// whole, so that undo gives it back with its id and its region.
import type { Level } from '@applied/contracts/database';
import type { Rect } from '../board/rect.js';

/**
 * NotebookSection
 *
 * Usage:  a section (a folder of the tree): its id, name, colour (the bricks' palette, 0 to 7),
 * place in the project's one order of sections, and the folder it lies in (0 or absent, the first
 * level: docs/specs/page-tree-nesting.md). A folder is listed after its parent and that parent's
 * folders before it.
 */
export interface NotebookSection {
  id: number;
  name: string;
  colour: number;
  ord: number;
  parent?: number;
}

/** The view last had on a page: its centre, in the plane's units, and its zoom. */
export interface PageView {
  x: number;
  y: number;
  zoom: number;
}

/** A colour of a page's own: its name and its value, 0xRRGGBBAA (docs/specs/page-settings.md). */
export interface PageColour {
  name: string;
  rgba: number;
}

/**
 * PageTextStyle
 *
 * Usage:  a text style of a page (docs/specs/page-settings.md): its name, font (a brick's `font`:
 *         its family and weight), size in units and line height (0 for the default, else percent).
 */
export interface PageTextStyle {
  name: string;
  font: number;
  size: number;
  lineHeight: number;
}

/**
 * PageGuide
 *
 * Usage:  a guide of a page (docs/specs/variables-and-prefabs.md, item 8): down ('x') or across
 *         ('y'), at a place in units from the page's origin, as the inspector's X and Y count.
 */
export interface PageGuide {
  axis: 'x' | 'y';
  at: number;
}

/**
 * PageSettings
 *
 * Usage:  a page's settings (docs/specs/page-settings.md): its background (0xRRGGBBFF, 0 for none),
 * grid (0 dots, 1 none, 2 lines), grid's step (0 for the default, 20), whether gestures snap to the
 * grid, whether it is drawn in its colour variables' dark values (docs/specs/variables-and-prefabs.md,
 * item 14), its colours and its text styles in their order, and its guides (item 8).
 */
export interface PageSettings {
  background: number;
  grid: number;
  gridStep: number;
  snap: boolean;
  dark: boolean;
  colours: PageColour[];
  textStyles: PageTextStyle[];
  /** How much of its tables a database page shows (docs/specs/database-diagram.md, item 14). */
  level: Level;
  guides: PageGuide[];
  /** How many board units a millimetre is on the page (docs/specs/formulas.md, item 25). */
  mm: number;
}

/** The settings of a page that has none, as every page made before them. */
export const NO_SETTINGS: PageSettings = {
  background: 0,
  grid: 0,
  gridStep: 0,
  snap: false,
  dark: false,
  colours: [],
  textStyles: [],
  level: 'all',
  guides: [],
  mm: 1,
};

/** The most colours and text styles a page holds, and the longest name of either. */
export const MAX_PAGE_COLOURS = 24;
export const MAX_PAGE_STYLES = 12;
export const MAX_SETTING_NAME = 40;

/**
 * settingsOf
 *
 * Args:    page: a page, its settings absent from an older API
 * Returns: its settings, each there
 */
export function settingsOf(page: Partial<PageSettings>): PageSettings {
  return {
    background: page.background ?? NO_SETTINGS.background,
    grid: page.grid ?? NO_SETTINGS.grid,
    gridStep: page.gridStep ?? NO_SETTINGS.gridStep,
    snap: page.snap ?? NO_SETTINGS.snap,
    dark: page.dark ?? NO_SETTINGS.dark,
    colours: page.colours ?? NO_SETTINGS.colours,
    textStyles: page.textStyles ?? NO_SETTINGS.textStyles,
    level: page.level ?? NO_SETTINGS.level,
    guides: page.guides ?? NO_SETTINGS.guides,
    mm: page.mm ?? NO_SETTINGS.mm,
  };
}

/**
 * NotebookPage
 *
 * Usage:  a page as the description lists it: its section, the page it is indented under (0,
 * none), its place in its section, title, creation date, the region of the plane its bricks
 * live in (0, the board), the view last kept on it, for a region past the board its bricks'
 * bounds (null when it holds none), and whether its subpages are folded in the pages list
 * (docs/specs/page-tree.md), and its settings. Every page is a whiteboard
 * (docs/specs/whiteboard-1-0.md).
 */
export interface NotebookPage extends Partial<PageSettings> {
  id: number;
  section: number;
  parent: number;
  ord: number;
  title: string;
  created: string;
  region: number;
  view: PageView | null;
  bounds?: Rect | null;
  folded?: boolean;
  /** A whiteboard, a page of variables (docs/specs/variables-pages.md) or a database's (docs/specs/
   * database-diagram.md), a board too; a whiteboard when absent. */
  kind?: PageKind;
  /** How many times what a database page holds that is no block was written (docs/specs/database-behaviour.md):
   * its text is read with its database. */
  databaseRev?: number;
}

/** What a page is. */
export type PageKind = 'whiteboard' | 'variables' | 'database';

/** The sections in their order, the pages in theirs (section by section). */
export interface Notebook {
  sections: NotebookSection[];
  pages: NotebookPage[];
}

/** A deleted page as the API answers it: the page, and the subpages it held (moved up). */
export type DeletedPage = NotebookPage & {
  children: number[];
  cards?: number[];
};

/**
 * DeletedSection
 *
 * Usage:  a deleted section as the API answers it: the section, with its pages and their cards,
 * and the folders it held, each the same way.
 */
export type DeletedSection = NotebookSection & {
  pages: (NotebookPage & { cards?: number[] })[];
  sections?: DeletedSection[];
};

/**
 * NotebookOrder
 *
 * Usage:  an arrangement: every section in order with the folder it lies in, every page in order
 * with its section and parent.
 */
export interface NotebookOrder {
  sections: { id: number; parent: number }[];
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
 * Args:    a new section's name, colour and the folder it goes in (0 or none, the first level), or
 *          a deleted section given back whole; a section's id and what changes
 * Returns: the section as the API wrote it; the deleted section with its pages and its folders
 */
export function createSection(
  body: { name: string; colour?: number; parent?: number } | DeletedSection,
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
 * Args:    a new page's section, title and parent, or a deleted page given back whole; a page's
 *          id and its new title, view or settings
 * Returns: the page as the API wrote it; the deleted page with the subpages it held
 */
export function createPage(
  body:
    | {
        section: number;
        title?: string;
        parent?: number;
        kind?: PageKind;
        first?: boolean;
      }
    | NotebookPage,
): Promise<NotebookPage> {
  return send('POST', '/v1/pages', body);
}

export function updatePage(
  id: number,
  body: {
    title?: string;
    view?: PageView;
    folded?: boolean;
    database?: string;
    databaseRev?: number;
  } & Partial<PageSettings>,
): Promise<NotebookPage> {
  return send('PATCH', `/v1/pages/${String(id)}`, body);
}

export function deletePage(id: number): Promise<DeletedPage> {
  return send('DELETE', `/v1/pages/${String(id)}`);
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
