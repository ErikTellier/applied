// The project's routes (docs/specs/notebook.md, step 4): what the desktop app offers the window
// (New, Open, a recent project, Save a copy, the example, a recent one taken off the list), and the search. In a browser, outside the app, the
// project says `desktop: false` and its commands are not offered. The desktop app also says its
// version and where its update stands, and is asked to check or to install it
// (docs/specs/releases.md).

/**
 * ProjectInfo
 *
 * Usage:  the body of GET /v1/project: whether the desktop app is there, and its recent projects,
 * the last opened first, the one open among them marked.
 */
export interface ProjectInfo {
  desktop: boolean;
  recent: { path: string; name: string; open?: boolean }[];
  version?: string;
  update?: AppUpdate;
}

/**
 * AppUpdate
 *
 * Usage:  where the desktop app's update stands: not checked yet, being checked, the latest
 * already, a newer version downloading, one ready to install with its notes, or the check failed.
 */
export interface AppUpdate {
  state: 'unknown' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed';
  version?: string;
  notes?: string;
}

/** A project's command handed to the desktop app: 'check' and 'update' are its update's. */
export type ProjectCommand =
  'new' | 'open' | 'copy' | 'example' | 'recent' | 'forget' | 'check' | 'update';

/**
 * fetchProject
 *
 * Returns: the project's commands offered; none when the API cannot say
 */
export async function fetchProject(): Promise<ProjectInfo> {
  try {
    const response = await fetch('/v1/project');
    return response.ok ? ((await response.json()) as ProjectInfo) : { desktop: false, recent: [] };
  } catch {
    return { desktop: false, recent: [] };
  }
}

/**
 * projectCommand
 *
 * Args:    command: what to ask; path: a recent project's file, for 'recent' and 'forget'
 * Purpose: handed to the desktop app, which shows its dialogs and may open another project (the
 *          window then loads it); nothing comes back
 */
export async function projectCommand(command: ProjectCommand, path?: string): Promise<void> {
  await fetch(`/v1/project/${command}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(path === undefined ? {} : { path }),
  });
}

/** A page a new project starts with. */
export interface NewPage {
  title: string;
  kind: 'whiteboard' | 'database' | 'variables';
}

/**
 * makeProject
 *
 * Args:    name: the new project's, "" when it is not named yet; pages: those it starts with
 * Purpose: handed to the desktop app, which asks where its file goes, the name filled in, then opens it
 */
export async function makeProject(name: string, pages: readonly NewPage[]): Promise<void> {
  await fetch('/v1/project/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, pages }),
  });
}

/**
 * Found
 *
 * Usage:  the body of GET /v1/search: the pages whose title holds the words, the bricks whose
 * text does, each with its page and its box.
 */
export interface Found {
  pages: { id: number; title: string }[];
  bricks: {
    id: number;
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    page: number;
    /** Of a database page, what has no place on it, a "role", a "function", an "extension": it has no box, and its
     * `id` is its number in the page. */
    kind?: string;
    /** What a database's text is said of ("auth.session"), and the column it is about. */
    of?: string;
    column?: number;
  }[];
}

/**
 * FoundInTree
 *
 * Usage:  an object the tree's search found: a brick by its text, an arrow by its label, with its
 * page, its box and, on the page shown, the title of the frame it is in, if any.
 */
export interface FoundInTree {
  /** A "role", a "function" or an "extension" of a database page has no place on it: neither box nor frame. */
  kind: 'brick' | 'arrow' | 'role' | 'function' | 'extension';
  id: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  page: number;
  frame?: string;
  /** What a database's text is said of ("auth.session"), and the column it is about. */
  of?: string;
  column?: number;
}

/**
 * TreeFound
 *
 * Usage:  the body of GET /v1/search for a page (docs/specs/layers-and-modes.md, item 17): three
 * groups, each with its first results and whether there are more: the pages by title, the objects
 * of the page shown, those of the others.
 */
export interface TreeFound {
  pages: { found: { id: number; title: string }[]; more: boolean };
  here: { found: FoundInTree[]; more: boolean };
  elsewhere: { found: FoundInTree[]; more: boolean };
}

// What a search's address answers
async function found<T>(address: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(address, { ...(signal ? { signal } : {}) });

  if (!response.ok) {
    throw new Error(`GET /v1/search answered ${String(response.status)}`);
  }

  return (await response.json()) as T;
}

/**
 * searchProject
 *
 * Args:    words: as typed; signal: aborts a search overtaken by the next key
 * Returns: what the project holds of them, for Ctrl+K
 */
export const searchProject = (words: string, signal?: AbortSignal): Promise<Found> =>
  found<Found>(`/v1/search?q=${encodeURIComponent(words)}`, signal);

/**
 * searchTree
 *
 * Args:    words: as typed; page: the page shown; signal: aborts a search overtaken by the next key
 * Returns: what the project holds of them, parted by the page shown, for the tree's search
 */
export const searchTree = (words: string, page: number, signal?: AbortSignal): Promise<TreeFound> =>
  found<TreeFound>(`/v1/search?q=${encodeURIComponent(words)}&page=${String(page)}`, signal);
