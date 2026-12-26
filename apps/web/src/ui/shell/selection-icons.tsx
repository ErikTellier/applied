// The selection bar's and the context menu's own icons (docs/specs/whiteboard-shell.md, items 5 and
// 6), the design canvas's paths (Main.dc.html, its `D` table and its menu): align and
// distribute, group, the clipboard, the order. Drawn in the current colour on a 24-unit grid,
// hidden from screen readers (their button carries the name). The interface's other icons are
// in ui/icons.tsx.
import type { ReactElement } from 'react';

// An icon of one path, 16 pixels, on a 24-unit grid
function PathIcon({ d, size = 16 }: { d: string; size?: number }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

// An icon component drawing one path
const pathIcon = (d: string) => (): ReactElement => <PathIcon d={d} />;

/** Align the left edges. */
export const AlignLeftEdgesIcon = pathIcon('M4 4v16M8 8h10M8 16h6');
/** Align the centres, across. */
export const AlignCentresIcon = pathIcon('M12 4v16M6 8h12M8 16h8');
/** Align the right edges. */
export const AlignRightEdgesIcon = pathIcon('M20 4v16M6 8h10M10 16h6');
/** Align the tops. */
export const AlignTopsIcon = pathIcon('M4 4h16M8 8v10M16 8v6');
/** Align the middles, down. */
export const AlignMiddlesIcon = pathIcon('M4 12h16M8 6v12M16 8v8');
/** Align the bottoms. */
export const AlignBottomsIcon = pathIcon('M4 20h16M8 6v10M16 10v6');
/** Distribute across. */
export const DistributeAcrossIcon = pathIcon('M4 4v16M20 4v16M10 8h4v8h-4z');
/** Distribute down. */
export const DistributeDownIcon = pathIcon('M4 4h16M4 20h16M8 10h8v4H8z');
/** Tidy up: four squares in rows and columns. */
export const TidyIcon = pathIcon('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z');
/** Group. */
export const GroupIcon = pathIcon('M4 4h7v7H4zM13 13h7v7h-7zM14 4h6v6M4 14v6h6');
/** Ungroup: the two squares apart, no frame. */
export const UngroupIcon = pathIcon('M4 4h7v7H4zM13 13h7v7h-7z');
/** More: three dots. */
export const MoreDotsIcon = pathIcon('M5 12h.01M12 12h.01M19 12h.01');
/** Cut. */
export const CutMenuIcon = pathIcon('M6 6l12 12M6 18L18 6');
/** Copy. */
export const CopyMenuIcon = pathIcon('M8 8h12v12H8zM4 16V4h12');
/** Copy look: a brush over a square (docs/specs/variables-and-prefabs.md, item 7). */
export const CopyLookIcon = pathIcon('M4 4h9v9H4zM14 20l6-6M17 11l3 3M13 17l1.5 1.5');
/** Paste look: a brush with a drop under it. */
export const PasteLookIcon = pathIcon('M5 4h14v6H5zM12 10v4M10 14h4v6h-4z');
/** Rulers: a set square's edge, marked (the same spec, item 8). */
export const RulersIcon = pathIcon('M4 20V4h4v12h12v4zM4 8h2M4 12h2M12 16v2M16 16v2');
/** Paste: a clipboard. */
export const PasteIcon = pathIcon('M9 4h6v3H9zM7 5H5v15h14V5h-2');
/** Copy the link: two rings. */
export const LinkIcon = pathIcon(
  'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
);
/** Duplicate. */
export const DuplicateMenuIcon = pathIcon('M4 4h11v11H4zM9 9h11v11H9z');
/** Bring to front. */
export const FrontIcon = pathIcon('M12 4v12M7 9l5-5 5 5M5 20h14');
/** Send to back. */
export const SendBackIcon = pathIcon('M12 20V8M7 15l5 5 5-5M5 4h14');
/** The order's submenu: two sheets. */
export const OrderMenuIcon = pathIcon('M4 9h11v11H4zM9 4h11v11');
/** Lock. */
export const LockMenuIcon = pathIcon('M6 11h12v9H6zM9 11V7a3 3 0 016 0v4');
/** Unlock: the shackle open. */
export const UnlockMenuIcon = pathIcon('M6 11h12v9H6zM9 11V7a3 3 0 016 0');
/** Move to a new page: a page and an arrow into it. */
export const NewPageMenuIcon = pathIcon('M6 3h8l4 4v14H6zM14 3v4h4M9 14h6M12 11l3 3-3 3');
/** Make a prefab: a diamond over a box, the original its copies follow. */
export const PrefabMenuIcon = pathIcon('M12 3l4 4-4 4-4-4zM5 14h14v7H5z');
/** A constant: a line of a table. */
export const ConstantIcon = pathIcon('M4 5h16v14H4zM4 10h16M10 10v9');
/** Delete: a bin. */
export const DeleteMenuIcon = pathIcon('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13');
/** Select all: a dashed box. */
export const SelectAllIcon = pathIcon(
  'M4 4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4M4 7V4',
);
/** Zoom to fit: four corners. */
export const ZoomFitIcon = pathIcon('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5');
