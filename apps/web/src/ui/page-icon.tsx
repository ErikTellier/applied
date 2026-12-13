// A page's icon (docs/specs/whiteboard-1-0.md): every page is a whiteboard, so the pages list, the
// command palette and the inspector panel show the one whiteboard icon, drawn in the current
// colour.
import type { ReactElement } from 'react';

/**
 * PageIcon
 *
 * Args:    size: in pixels
 * Returns: the whiteboard's icon in the current colour, hidden from screen readers (its row is
 *          named)
 */
export function PageIcon({ size = 16 }: { size?: number }): ReactElement {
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
