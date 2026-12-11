// The Page card menu (docs/specs/notebook.md, item 4): the pages a card may show, by section, and
// New page. A pick draws a card of it at the view's centre. The page shown and the project's first
// page (the board itself, region 0, which has no card) are not listed. Escape or a click outside
// closes it, as the icon library's card.
import { useEffect, useRef, type ReactElement } from 'react';
import type { Notebook } from '../api/notebook.js';

/**
 * PageCardMenu
 *
 * Args:    notebook: the project's sections and pages; page: the id of the page shown;
 *          onPick: a page's id, or 'new'; onClose: closed without a pick
 * Returns: the menu, floating under the ribbon
 */
export function PageCardMenu({
  notebook,
  page,
  onPick,
  onClose,
}: {
  notebook: Notebook;
  page: number;
  onPick: (id: number | 'new') => void;
  onClose: () => void;
}): ReactElement {
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    menu.current?.querySelector('button')?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    const onDown = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);

  const groups = notebook.sections
    .map((section) => ({
      section,
      pages: notebook.pages.filter(
        (candidate) =>
          candidate.section === section.id && candidate.region > 0 && candidate.id !== page,
      ),
    }))
    .filter((group) => group.pages.length > 0);

  return (
    <div ref={menu} role="menu" aria-label="Page card" className="page-card-menu">
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onPick('new');
        }}
      >
        New page
      </button>
      {groups.map(({ section, pages }) => (
        <div key={section.id} role="group" aria-label={section.name}>
          <div className="page-card-menu-section">{section.name}</div>
          {pages.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onPick(candidate.id);
              }}
            >
              {candidate.title}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
