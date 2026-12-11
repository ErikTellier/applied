// A board's title (docs/specs/interface-shell.md, Key functionality 6): shown in the top bar and
// as the page's title, put by the page (PUT /v1/board/title) and checked the same way on both
// sides: trimmed, 1 to MAX_TITLE_LENGTH characters.

/** The most characters (code points) a title holds. */
export const MAX_TITLE_LENGTH = 100;

/** The name of a project never named (the board's title, docs/specs/notebook.md). */
export const DEFAULT_TITLE = 'My notebook';

/** The name of a project's first section. */
export const DEFAULT_SECTION_NAME = 'Notes';

/** The title of a page made without one. */
export const DEFAULT_PAGE_TITLE = 'Untitled page';

/** The title of a card whose page was deleted (docs/specs/notebook.md, item 4). */
export const DELETED_PAGE_TITLE = 'Deleted page';

/**
 * TitleError
 *
 * Usage:  thrown by parseTitle, its message saying why the title is refused.
 */
export class TitleError extends Error {
  override readonly name = 'TitleError';
}

/**
 * parseTitle
 *
 * Args:    body: a request's body, `{ title }`
 * Returns: the title trimmed; throws TitleError when it is not a string, is empty once trimmed,
 * or holds more than MAX_TITLE_LENGTH characters
 */
export function parseTitle(body: unknown): string {
  const title: unknown =
    typeof body === 'object' && body !== null ? (body as { title?: unknown }).title : undefined;

  if (typeof title !== 'string') {
    throw new TitleError('title: not a string');
  }

  const trimmed = title.trim();

  if (trimmed === '') {
    throw new TitleError('title: empty');
  }

  if (Array.from(trimmed).length > MAX_TITLE_LENGTH) {
    throw new TitleError(`title: longer than ${String(MAX_TITLE_LENGTH)} characters`);
  }

  return trimmed;
}
