// The types of page's icons and pictures (docs/specs/diagram-pages.md, item 2): a small icon for
// the New page menu, the pages list and the window's rail, drawn in the current colour, and a
// picture of what a page of the type looks like for the New page window's cards. One icon per
// type, so a type shows the same everywhere; a type without a picture yet shows its icon, large.
import type { ReactElement, ReactNode } from 'react';

// Each type's icon, on a 28-unit grid
const ICONS: Record<string, ReactNode> = {
  database: (
    <>
      <rect x="3" y="5" width="22" height="18" rx="2" />
      <path d="M3 10h22M3 15h22M3 20h22" />
    </>
  ),
  class: (
    <>
      <rect x="4" y="4" width="20" height="20" rx="2" />
      <path d="M4 10h20M4 17h20" />
    </>
  ),
  object: (
    <>
      <rect x="4" y="6" width="20" height="16" rx="2" />
      <path d="M4 12h20" />
    </>
  ),
  flowchart: (
    <>
      <rect x="8" y="2" width="12" height="7" rx="2" />
      <path d="M14 9v4M14 13l7 5-7 5-7-5z" />
    </>
  ),
  activity: (
    <>
      <circle cx="14" cy="4" r="2.5" />
      <rect x="7" y="10" width="14" height="7" rx="3.5" />
      <path d="M14 6.5V10M14 17v4" />
      <circle cx="14" cy="24" r="2.5" />
    </>
  ),
  state: (
    <>
      <rect x="2" y="9" width="10" height="10" rx="4" />
      <rect x="16" y="9" width="10" height="10" rx="4" />
      <path d="M12 14h4" />
    </>
  ),
  sequence: (
    <>
      <rect x="3" y="2" width="8" height="5" rx="1" />
      <rect x="17" y="2" width="8" height="5" rx="1" />
      <path d="M7 7v19M21 7v19M7 13h14M21 19H7" strokeDasharray="2 2" />
    </>
  ),
  'use-case': (
    <>
      <circle cx="6" cy="8" r="2.5" />
      <path d="M6 10.5V17M2 13h8M6 17l-3 5M6 17l3 5" />
      <ellipse cx="20" cy="14" rx="7" ry="4" />
    </>
  ),
  timing: (
    <>
      <path d="M2 20h6V10h8v10h6V6h4" />
    </>
  ),
  'mind-map': (
    <>
      <rect x="10" y="11" width="8" height="6" rx="3" />
      <path d="M10 14H4M18 14h6M14 11V5M14 17v6" />
    </>
  ),
  component: (
    <>
      <rect x="5" y="6" width="18" height="16" rx="1" />
      <path d="M2 10h6M2 18h6" />
    </>
  ),
  deployment: (
    <>
      <path d="M4 9l4-4h16v14l-4 4H4z M4 9h16v14M20 9l4-4" />
    </>
  ),
  architecture: (
    <>
      <rect x="3" y="3" width="9" height="9" rx="2" />
      <rect x="16" y="3" width="9" height="9" rx="2" />
      <rect x="9" y="16" width="10" height="9" rx="2" />
      <path d="M7.5 12v2h13v-2M14 14v2" />
    </>
  ),
  infrastructure: (
    <>
      <path d="M8 20a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8z" />
    </>
  ),
  network: (
    <>
      <rect x="10" y="3" width="8" height="6" rx="1" />
      <rect x="2" y="19" width="8" height="6" rx="1" />
      <rect x="18" y="19" width="8" height="6" rx="1" />
      <path d="M14 9v5M6 19v-5h16v5" />
    </>
  ),
  c4: (
    <>
      <rect x="2" y="2" width="24" height="24" rx="2" />
      <rect x="7" y="7" width="14" height="14" rx="2" />
      <rect x="11" y="11" width="6" height="6" rx="1" />
    </>
  ),
  syntax: (
    <>
      <path d="M1 14h5M22 14h5" />
      <rect x="6" y="11" width="7" height="6" rx="3" />
      <rect x="15" y="11" width="7" height="6" rx="1" />
      <path d="M13 14h2M4 14c0-6 20-6 20 0" />
    </>
  ),
  whiteboard: (
    <>
      <rect x="3" y="4" width="10" height="8" rx="1.5" />
      <circle cx="20" cy="18" r="5" />
      <path d="M8 12v6h7" />
    </>
  ),
  note: (
    <>
      <path d="M6 3h12l5 5v17H6z M10 11h9M10 15h9M10 19h6" />
    </>
  ),
};

/**
 * PageTypeIcon
 *
 * Args:    id: the type's (a diagram type's id, or `whiteboard`, `note`); size: in pixels
 * Returns: its icon in the current colour, hidden from screen readers (its row is named)
 */
export function PageTypeIcon({ id, size = 16 }: { id: string; size?: number }): ReactElement {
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
      {ICONS[id] ?? ICONS['whiteboard']}
    </svg>
  );
}

// The pictures there are, on a 176 by 104 grid
const PICTURES: Record<string, ReactNode> = {
  database: (
    <>
      <rect x="14" y="16" width="58" height="58" rx="4" fill="#fff" stroke="#c8cdd4" />
      <rect x="14" y="16" width="58" height="13" rx="4" fill="#3e63dd" />
      <path d="M20 38h30M20 48h36M20 58h26" stroke="#c8cdd4" strokeWidth="3" />
      <rect x="104" y="30" width="58" height="58" rx="4" fill="#fff" stroke="#c8cdd4" />
      <rect x="104" y="30" width="58" height="13" rx="4" fill="#30a46c" />
      <path d="M110 52h30M110 62h36M110 72h26" stroke="#c8cdd4" strokeWidth="3" />
      <path
        d="M72 38h16v14h16M98 46l6 6-6 6M76 34v8"
        stroke="#6b7380"
        strokeWidth="1.5"
        fill="none"
      />
    </>
  ),
  whiteboard: (
    <>
      <rect x="20" y="18" width="50" height="34" rx="5" fill="#dbe6ff" stroke="#3e63dd" />
      <circle cx="128" cy="62" r="22" fill="#fff4d6" stroke="#f5a524" />
      <path d="M70 35h30v27h6" stroke="#6b7380" strokeWidth="1.5" fill="none" />
      <path d="M24 80c14-10 28 8 44-2s22-6 30 0" stroke="#8e4ec6" strokeWidth="2.5" fill="none" />
    </>
  ),
  note: (
    <>
      <rect x="40" y="10" width="96" height="88" rx="3" fill="#fff" stroke="#e1e4e8" />
      <path d="M50 24h50" stroke="#1f2328" strokeWidth="5" />
      <path d="M50 40h74M50 50h70M50 60h60M54 74h56M54 84h48" stroke="#c8cdd4" strokeWidth="3" />
    </>
  ),
  flowchart: (
    <>
      <rect x="62" y="8" width="52" height="18" rx="9" fill="#fff" stroke="#30a46c" />
      <path d="M88 26v10M88 66v10" stroke="#6b7380" />
      <path d="M88 36l22 15-22 15-22-15z" fill="#e9f7ef" stroke="#30a46c" />
      <rect x="62" y="76" width="52" height="18" rx="3" fill="#fff" stroke="#30a46c" />
    </>
  ),
  sequence: (
    <>
      <rect x="20" y="8" width="40" height="14" rx="3" fill="#fff" stroke="#30a46c" />
      <rect x="116" y="8" width="40" height="14" rx="3" fill="#fff" stroke="#30a46c" />
      <path d="M40 22v76M136 22v76" stroke="#9aa1ab" strokeDasharray="3 3" />
      <path d="M40 40h94M130 36l4 4-4 4" stroke="#3d444d" fill="none" />
      <path d="M136 62H42M46 58l-4 4 4 4" stroke="#3d444d" strokeDasharray="4 3" fill="none" />
    </>
  ),
  'mind-map': (
    <>
      <rect x="64" y="42" width="48" height="20" rx="10" fill="#30a46c" />
      <path
        d="M64 52c-14 0-14-30-30-30M64 52c-14 0-14 30-30 30M112 52c14 0 14-30 30-30M112 52c14 0 14 30 30 30"
        stroke="#30a46c"
        fill="none"
        strokeWidth="1.5"
      />
    </>
  ),
};

/**
 * PageTypePicture
 *
 * Args:    id: the type's
 * Returns: a picture of a page of the type, or its icon, large, on the same grey
 */
export function PageTypePicture({ id }: { id: string }): ReactElement {
  const picture = PICTURES[id];

  if (picture === undefined) {
    return (
      <div className="page-type-picture page-type-picture-icon" aria-hidden="true">
        <PageTypeIcon id={id} size={44} />
      </div>
    );
  }

  return (
    <svg className="page-type-picture" aria-hidden="true" viewBox="0 0 176 104">
      {picture}
    </svg>
  );
}
