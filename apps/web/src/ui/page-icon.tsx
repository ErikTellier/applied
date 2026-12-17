// A page's icon (docs/specs/whiteboard-1-0.md): the pages list, the command palette and the inspector
// panel show the whiteboard's icon, or a variables page's (docs/specs/variables-pages.md, item 1), a
// table of lines, drawn in the current colour.
import type { ReactElement } from 'react';

import type { PageKind } from '../api/notebook.js';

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
  if (kind === 'variables') {
    return <VariablesPageIcon size={size} />;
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

/**
 * VariablesPageIcon
 *
 * Args:    size: in pixels
 * Returns: a variables page's icon: a table, its header and its name column
 */
export function VariablesPageIcon({ size = 16 }: { size?: number }): ReactElement {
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
      data-kind="variables"
    >
      <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
      <path d="M3.5 9.5h17M3.5 14.8h17M9.5 9.5V20" />
    </svg>
  );
}
