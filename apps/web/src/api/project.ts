// The project's routes (docs/specs/notebook.md, step 4): what the desktop app offers the window
// (New, Open, a recent project, Save a copy, a recent one taken off the list), and the search. In a browser, outside the app, the
// project says `desktop: false` and its commands are not offered.

/**
 * ProjectInfo
 *
 * Usage:  the body of GET /v1/project: whether the desktop app is there, and its recent projects,
 * the last opened first, the one open among them marked.
 */
export interface ProjectInfo {
  desktop: boolean;
  recent: { path: string; name: string; open?: boolean }[];
}

/** A project's command handed to the desktop app. */
export type ProjectCommand = 'new' | 'open' | 'copy' | 'recent' | 'forget';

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

/**
 * Found
 *
 * Usage:  the body of GET /v1/search: the pages whose title holds the words, the bricks whose
 * text does, each with its page and its box, and the notes whose text does, with the line that
 * holds them (docs/specs/notes.md).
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
  }[];
  notes?: { page: number; line: number; text: string }[];
}

/**
 * searchProject
 *
 * Args:    words: as typed; signal: aborts a search overtaken by the next key
 * Returns: what the project holds of them
 */
export async function searchProject(words: string, signal?: AbortSignal): Promise<Found> {
  const response = await fetch(`/v1/search?q=${encodeURIComponent(words)}`, {
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    throw new Error(`GET /v1/search answered ${String(response.status)}`);
  }

  return (await response.json()) as Found;
}
