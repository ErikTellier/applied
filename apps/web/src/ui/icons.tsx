// The interface's icons, the design's SVG paths (.design/project/P1-Epuree.dc.html): drawn in the
// current colour, hidden from screen readers (their button carries the name). Only those of the first script: one that
// only a code fetched later draws goes in action-icons.tsx, or every whiteboard would load it.
import type { ReactElement, ReactNode } from 'react';

// An icon of `view` units drawn at `size` pixels, its strokes in the current colour
export function Icon({
  size = 20,
  view = 20,
  width = 1.5,
  children,
}: {
  size?: number;
  view?: number;
  width?: number;
  children: ReactNode;
}): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${String(view)} ${String(view)}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export const AddIcon = (): ReactElement => (
  <Icon>
    <path d="M10 4v12M4 10h12" />
  </Icon>
);

export const DeleteIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <path d="M3 5h12M7 5V3.5h4V5M5 5l.8 9.5a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9L13 5" />
  </Icon>
);

// The zoom menu's icons (docs/specs/zoom-menu.md, the design's canvas "Menu de zoom")
export const ChevronIcon = ({ up = false }: { up?: boolean }): ReactElement => (
  <Icon size={14} view={16} width={1.6}>
    <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
  </Icon>
);

export const HandIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M5.5 8V3.2a1 1 0 0 1 2 0V7M7.5 7V2.5a1 1 0 0 1 2 0V7M9.5 7V3.5a1 1 0 0 1 2 0V8.5M11.5 6a1 1 0 0 1 2 0v3a5 5 0 0 1-5 5h-.6a4 4 0 0 1-3.2-1.6L2.6 9.6a1 1 0 0 1 1.5-1.3L5.5 10" />
  </Icon>
);

export const FitIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
  </Icon>
);

export const FitSelectionIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <rect x="4.5" y="4.5" width="7" height="7" rx="1" strokeDasharray="2 1.6" />
    <path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" />
  </Icon>
);

export const ZoomActualIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5L14 14M5.5 7h3M7 5.5v3" />
  </Icon>
);

export const HideIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M2 2l12 12M6.6 3.7A6.5 6.5 0 0 1 8 3.5c3.5 0 6 4.5 6 4.5a11 11 0 0 1-1.9 2.3M10.3 11.8A5.6 5.6 0 0 1 8 12.5C4.5 12.5 2 8 2 8a11 11 0 0 1 2.6-3" />
  </Icon>
);

export const ShowIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M2 8s2.5-4.5 6-4.5S14 8 14 8s-2.5 4.5-6 4.5S2 8 2 8z" />
    <circle cx="8" cy="8" r="1.8" />
  </Icon>
);

export const CheckIcon = (): ReactElement => (
  <Icon size={14} view={16} width={1.6}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Icon>
);

// The history's (docs/specs/notebook.md, Key functionality 6 and 7)
export const UndoIcon = (): ReactElement => (
  <Icon>
    <path d="M7.5 5L4 8.5 7.5 12M4 8.5h8a4 4 0 0 1 0 8h-2" />
  </Icon>
);

export const RedoIcon = (): ReactElement => (
  <Icon>
    <path d="M12.5 5L16 8.5 12.5 12M16 8.5H8a4 4 0 0 0 0 8h2" />
  </Icon>
);

export const ListsIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <path d="M8 4v12" />
  </Icon>
);

/** A window with its right column marked: the inspector shown or hidden. */
export const InspectorIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <path d="M12 4v12" />
  </Icon>
);

/** Two sliders: the switch between the simplified and the advanced settings. */
export const SlidersIcon = (): ReactElement => (
  <Icon>
    <path d="M3 7h7M14.5 7H17M3 13h2.5M10 13h7" />
    <circle cx="12.2" cy="7" r="2.2" />
    <circle cx="7.8" cy="13" r="2.2" />
  </Icon>
);

export const BackIcon = (): ReactElement => (
  <Icon>
    <path d="M12 4.5L6.5 10l5.5 5.5" />
  </Icon>
);

export const ForwardIcon = (): ReactElement => (
  <Icon>
    <path d="M8 4.5l5.5 5.5L8 15.5" />
  </Icon>
);

// The page tree's menu (docs/specs/page-tree.md): a page opened, made deeper or shallower, folded
// or unfolded with its subpages, renamed
export const OpenPageIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M11.5 9.5v4h-9v-9h4" />
  </Icon>
);

export const IndentIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M2.5 3h11M7.5 6.5h6M7.5 10h6M2.5 13.5h11M2.5 6l2.5 2.2L2.5 10.4" />
  </Icon>
);

export const OutdentIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M2.5 3h11M7.5 6.5h6M7.5 10h6M2.5 13.5h11M5 6L2.5 8.2 5 10.4" />
  </Icon>
);

export const FoldIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M4.5 2.5L8 6l3.5-3.5M4.5 13.5L8 10l3.5 3.5" />
  </Icon>
);

export const UnfoldIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d="M4.5 6L8 2.5 11.5 6M4.5 10L8 13.5l3.5-3.5" />
  </Icon>
);

export const RenameIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M10.5 2.5l3 3-8 8H2.5v-3zM9 4l3 3" />
  </Icon>
);

export const MoveToIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M2 5V3.5A1 1 0 0 1 3 2.5h3l1.5 1.5H13a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V10M1.5 7.5h7M6.5 5.5l2 2-2 2" />
  </Icon>
);
