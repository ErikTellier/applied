// The page tree's own icons (docs/specs/whiteboard-shell.md, §2), the design canvas's paths on a
// 24-unit grid: a folder, tinted with its section's colour; the header's search and +; and the
// rows' "⋯" and +. Drawn in the current colour unless given one, hidden from screen readers
// (their button carries the name).
import type { ReactElement, ReactNode } from 'react';

// An icon of the canvas's 24-unit grid drawn at `size` pixels
function TreeIcon({
  size,
  width,
  color = 'currentColor',
  children,
}: {
  size: number;
  width: number;
  color?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/**
 * FolderIcon
 *
 * Args:    color: the folder's tint, its section's colour; size: in pixels (14 in the menus, 16 on
 *          a row); filled: drawn full, for a folder folded (docs/specs/page-tree-nesting.md)
 * Returns: a folder
 */
export const FolderIcon = ({
  color,
  size = 14,
  filled = false,
}: {
  color: string;
  size?: number;
  filled?: boolean;
}): ReactElement => (
  <TreeIcon size={size} width={1.9} color={color}>
    <path d="M3 6h6l2 2h10v11H3z" fill={filled ? color : 'none'} />
  </TreeIcon>
);

/** The header's search (Ctrl+K), 16 px. */
export const TreeSearchIcon = (): ReactElement => (
  <TreeIcon size={16} width={1.8}>
    <path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5" />
  </TreeIcon>
);

/**
 * TreePlusIcon
 *
 * Args:    size: in pixels (16 in the header, 14 on a row)
 * Returns: a +
 */
export const TreePlusIcon = ({ size = 16 }: { size?: number }): ReactElement => (
  <TreeIcon size={size} width={1.8}>
    <path d="M12 5v14M5 12h14" />
  </TreeIcon>
);

/** A row's "⋯", 14 px. */
export const TreeMoreIcon = (): ReactElement => (
  <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="currentColor">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

/** The chevron of a folder or a page with subpages: points right, turned down when open. */
export const TreeFoldIcon = (): ReactElement => (
  <TreeIcon size={12} width={2}>
    <path d="M9 6l6 6-6 6" />
  </TreeIcon>
);

/** The header's chevron after the project's name: it opens a menu. */
export const TreeMenuIcon = (): ReactElement => (
  <TreeIcon size={12} width={2}>
    <path d="M6 9l6 6 6-6" />
  </TreeIcon>
);

/** The New page menu's whiteboard, 15 px. */
export const BoardKindIcon = (): ReactElement => (
  <TreeIcon size={15} width={1.8}>
    <path d="M4 4h16v16H4zM8 9h4v4H8zM14 13h3" />
  </TreeIcon>
);

/** The New page menu's variables page, 15 px: a table (docs/specs/variables-pages.md, item 1). */
export const VariablesKindIcon = (): ReactElement => (
  <TreeIcon size={15} width={1.8}>
    <path d="M4 4h16v16H4zM4 9.5h16M4 14.8h16M9.5 9.5V20" />
  </TreeIcon>
);

/** A database, a cylinder of two storeys, on a grid of 24: its icon here and in the tree
 * (docs/specs/database-diagram.md, item 1). */
export const DATABASE_PATH =
  'M4.5 6c0-3.7 15-3.7 15 0s-15 3.7-15 0v12c0 3.7 15 3.7 15 0V6M4.5 12c0 3.7 15 3.7 15 0';

/** The New page menu's database page, 15 px. */
export const DatabaseKindIcon = (): ReactElement => (
  <TreeIcon size={15} width={1.8}>
    <path d={DATABASE_PATH} />
  </TreeIcon>
);

/** The New page menu's folder, 15 px, in the current colour. */
export const NewFolderIcon = (): ReactElement => (
  <TreeIcon size={15} width={1.8}>
    <path d="M3 6h6l2 2h10v11H3z" />
  </TreeIcon>
);
