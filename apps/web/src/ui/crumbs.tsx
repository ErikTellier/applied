// The path of portals the view is in (docs/specs/portals.md, item 7): under the title card, the
// board then each portal opened, from the outermost; a crumb goes back up to its level. Hidden on
// the board itself, where there is no path to show.
import type { ReactElement } from 'react';
import type { Crumb } from '../board/shell-store.js';

/**
 * Crumbs
 *
 * Args:    path: the portals opened, from the outermost; onGo: goes to a level (0, the board)
 * Returns: the path, a button a level but the last; nothing on the board
 */
export function Crumbs({
  path,
  onGo,
}: {
  path: Crumb[];
  onGo: (space: number) => void;
}): ReactElement | null {
  if (path.length === 0) {
    return null;
  }

  const levels = [{ id: 0, title: 'Board' }, ...path];

  return (
    <nav className="crumbs" aria-label="Levels">
      {levels.map((level, i) => (
        <span key={level.id} className="crumb">
          {i > 0 && (
            <span className="crumb-sep" aria-hidden="true">
              ›
            </span>
          )}
          {i < levels.length - 1 ? (
            <button
              type="button"
              onClick={() => {
                onGo(level.id);
              }}
            >
              {level.title === '' ? 'Untitled' : level.title}
            </button>
          ) : (
            <span className="crumb-here" aria-current="location">
              {level.title === '' ? 'Untitled' : level.title}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
