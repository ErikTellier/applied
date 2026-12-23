// A page's icon (docs/specs/whiteboard-1-0.md): the pages list, the command palette and the inspector
// panel show the whiteboard's icon, a variables page's (docs/specs/variables-pages.md, item 1), a
// table of lines, or a database page's (docs/specs/database-diagram.md, item 1), a cylinder, drawn in
// the current colour.
import type { ReactElement } from 'react';

import type { PageKind } from '../api/notebook.js';
import { DATABASE_PATH } from './shell/tree-icons.js';

/**
 * PageIcon
 *
 * Args:    size: in pixels; kind: the page's, a whiteboard when not given
 * Returns: the page's icon in the current colour, hidden from screen readers (its row is named)
 */
export function PageIcon({
  size = 16,
  kind = 'whiteboard',
}: {
  size?: number;
  kind?: PageKind | undefined;
}): ReactElement {
  if (kind !== 'whiteboard') {
    return <TypedPageIcon size={size} kind={kind} />;
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth={size < 20 ? 2.2 : 1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="10" height="8" rx="1.5" />
      <circle cx="20" cy="18" r="5" />
      <path d="M8 12v6h7" />
    </svg>
  );
}

// On a grid of 24: a table, its header and its name column; a cylinder
const PATHS = {
  variables:
    'M6 4h12a2.5 2.5 0 0 1 2.5 2.5v11A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5v-11A2.5 2.5 0 0 1 6 4zM3.5 9.5h17M3.5 14.8h17M9.5 9.5V20',
  database: DATABASE_PATH,
};

/**
 * TypedPageIcon
 *
 * Args:    size: in pixels; kind: the page's
 * Returns: the icon of a page that is no plain whiteboard
 */
function TypedPageIcon({ size, kind }: { size: number; kind: keyof typeof PATHS }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={size < 20 ? 1.9 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-kind={kind}
    >
      <path d={PATHS[kind]} />
    </svg>
  );
}
