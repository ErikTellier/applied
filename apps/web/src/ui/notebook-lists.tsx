// The notebook's two lists (docs/specs/notebook.md, Key functionality 6): the sections, each with
// its colour bar, then the pages of the section open, indented by parent. Text only, the current
// ones highlighted, as OneNote's. Until sections and pages are stored (the spec's step 2), the
// project is one section, "Notes", holding one page, the board.
import type { ReactElement } from 'react';

/**
 * ListedPage
 *
 * Usage:  a page as the list shows it: its id, its title, how deep it is (0 at the top).
 */
export interface ListedPage {
  id: number;
  title: string;
  depth: number;
}

/**
 * ListedSection
 *
 * Usage:  a section as the list shows it: its id, its name, its colour (CSS).
 */
export interface ListedSection {
  id: number;
  name: string;
  colour: string;
}

/**
 * NotebookLists
 *
 * Args:    sections, pages: what to list; section, page: the current ones' ids
 * Returns: the two lists
 */
export function NotebookLists({
  sections,
  pages,
  section,
  page,
}: {
  sections: ListedSection[];
  pages: ListedPage[];
  section: number;
  page: number;
}): ReactElement {
  return (
    <nav className="notebook-lists" aria-label="Notebook">
      <ul className="notebook-sections" aria-label="Sections">
        {sections.map((entry) => (
          <li
            key={entry.id}
            className="notebook-section"
            aria-current={entry.id === section ? 'true' : undefined}
          >
            <span
              aria-hidden="true"
              className="notebook-section-bar"
              style={{ background: entry.colour }}
            />
            {entry.name}
          </li>
        ))}
      </ul>
      <ul className="notebook-pages" aria-label="Pages">
        {pages.map((entry) => (
          <li
            key={entry.id}
            className="notebook-page"
            aria-current={entry.id === page ? 'page' : undefined}
            style={{ paddingLeft: 12 + 18 * entry.depth }}
          >
            {entry.title === '' ? 'Untitled page' : entry.title}
          </li>
        ))}
      </ul>
    </nav>
  );
}
