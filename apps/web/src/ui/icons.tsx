// The interface's icons, the design's SVG paths (.design/project/P1-Epuree.dc.html): drawn in the
// current colour, hidden from screen readers (their button carries the name).
import type { ReactElement, ReactNode } from 'react';

// An icon of `view` units drawn at `size` pixels, its strokes in the current colour
function Icon({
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

export const SelectIcon = (): ReactElement => (
  <Icon>
    <path d="M5 3l11 6-5 1.5L8.5 16z" />
  </Icon>
);

export const RectangleIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="5" width="14" height="10" rx="2" />
  </Icon>
);

export const EllipseIcon = (): ReactElement => (
  <Icon>
    <ellipse cx="10" cy="10" rx="7" ry="5.5" />
  </Icon>
);

// A diamond, its corners slightly rounded as the board draws one (docs/specs/diamond-and-colours.md)
export const DiamondIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3.5L17 10l-7 6.5L3 10z" strokeLinejoin="round" />
  </Icon>
);

export const ElbowArrowIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5h6v10h7" />
    <path d="M13 12l3 3-3 3" />
  </Icon>
);

// An elbow without a head (docs/specs/arrows.md, Key functionality 2)
export const LineIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5h6v10h8" />
  </Icon>
);

export const PencilIcon = (): ReactElement => (
  <Icon>
    <path d="M3 14c2-6 4-6 5-2s3 4 5-1 3-5 4-3" />
  </Icon>
);

// The Eraser (docs/specs/ribbon-unified.md, item 17): a block tipped over a line it wipes
export const EraserIcon = (): ReactElement => (
  <Icon>
    <path d="M8.5 15.5l-4-4 7-7 5 5-5.5 5.5M6.5 9.5l5 5M8.5 15.5H16" />
  </Icon>
);

export const TextIcon = (): ReactElement => (
  <Icon>
    <path d="M5 5h10M10 5v11" />
  </Icon>
);

export const IconsIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3" width="5.5" height="5.5" rx="1.5" />
    <rect x="11.5" y="3" width="5.5" height="5.5" rx="1.5" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.5" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.5" />
  </Icon>
);

export const FrameIcon = (): ReactElement => (
  <Icon>
    <path d="M6 3v14M14 3v14M3 6h14M3 14h14" />
  </Icon>
);

export const NoteIcon = (): ReactElement => (
  <Icon>
    <path d="M4 4h12v8l-4 4H4z" />
    <path d="M12 16v-4h4" />
  </Icon>
);

export const LogoIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.6}>
    <rect x="2" y="2" width="5" height="5" rx="1" />
    <rect x="9" y="9" width="5" height="5" rx="1" />
    <path d="M7 4.5h2.5v4.5" />
  </Icon>
);

// The inspector's icons, 18 px (the design's `aside` "Inspecteur")

export const MoreIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <circle cx="4" cy="9" r="1.2" />
    <circle cx="9" cy="9" r="1.2" />
    <circle cx="14" cy="9" r="1.2" />
  </Icon>
);

export const DuplicateIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <rect x="6" y="6" width="9" height="9" rx="2" />
    <path d="M12 3.5H5A1.5 1.5 0 0 0 3.5 5v7" />
  </Icon>
);

/** Download a picture's original file (docs/specs/images.md). */
export const DownloadIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <path d="M9 3v8M5.5 7.5L9 11l3.5-3.5M3.5 14.5h11" />
  </Icon>
);

export const OrderIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <path d="M9 2.5l6.5 3.5L9 9.5 2.5 6z" />
    <path d="M2.5 9.5L9 13l6.5-3.5" />
    <path d="M2.5 12.5L9 16l6.5-3.5" />
  </Icon>
);

export const DeleteIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <path d="M3 5h12M7 5V3.5h4V5M5 5l.8 9.5a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9L13 5" />
  </Icon>
);

// The lock's padlock, shut and open (docs/specs/lock.md)
export const LockIcon = ({ open = false }: { open?: boolean }): ReactElement => (
  <Icon size={18} view={18}>
    <rect x="4" y="8" width="10" height="7.5" rx="1.5" />
    <path d={open ? 'M6.5 8V5.5a2.5 2.5 0 0 1 4.9-.7' : 'M6.5 8V5.5a2.5 2.5 0 0 1 5 0V8'} />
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

// A text's alignment: four lines, against the left, centred, or against the right
// (docs/specs/free-text.md)
export const AlignLeftIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5h12M4 8.5h8M4 12h12M4 15.5h8" />
  </Icon>
);

export const AlignCenterIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5h12M6 8.5h8M4 12h12M6 15.5h8" />
  </Icon>
);

export const AlignRightIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5h12M8 8.5h8M4 12h12M8 15.5h8" />
  </Icon>
);

export const CheckIcon = (): ReactElement => (
  <Icon size={14} view={16} width={1.6}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Icon>
);

// The ribbon's own (docs/specs/notebook.md, Key functionality 6 and 7): undo, redo, a zoom step,
// a frame made a diagram, the ribbon's hide chevron and its overflow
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

export const ZoomOutIcon = (): ReactElement => (
  <Icon>
    <circle cx="9" cy="9" r="5.5" />
    <path d="M13 13l4 4M6.5 9h5" />
  </Icon>
);

export const ZoomInIcon = (): ReactElement => (
  <Icon>
    <circle cx="9" cy="9" r="5.5" />
    <path d="M13 13l4 4M6.5 9h5M9 6.5v5" />
  </Icon>
);

export const DiagramIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="2" />
    <path d="M3 7.5h14M6 10.5h3v3H6zM11 10.5h3v3h-3z" />
  </Icon>
);

// A sheet with a fold and a plus: New project (docs/specs/notebook.md, step 4)
export const NewProjectIcon = (): ReactElement => (
  <Icon>
    <path d="M5 2.5h6.5L15 6v11.5H5z" />
    <path d="M11.5 2.5V6H15M10 9v6M7 12h6" />
  </Icon>
);

// An open folder: Open project
export const OpenProjectIcon = (): ReactElement => (
  <Icon>
    <path d="M2.5 15.5v-10h5l1.5 2h7v2" />
    <path d="M2.5 15.5l2.5-6h12.5l-2.5 6z" />
  </Icon>
);

// Two sheets: Save a copy
export const SaveCopyIcon = (): ReactElement => (
  <Icon>
    <path d="M7 5.5h8.5v12H7z" />
    <path d="M4.5 14.5v-12H13" />
  </Icon>
);

// Two sparks: the agents that reach the notebook (docs/specs/mcp.md)
export const AgentsIcon = (): ReactElement => (
  <Icon>
    <path d="M8.5 3l1.4 3.8 3.8 1.4-3.8 1.4-1.4 3.8-1.4-3.8-3.8-1.4 3.8-1.4z" />
    <path d="M14.5 12l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
  </Icon>
);

// A magnifier: the search
export const SearchIcon = (): ReactElement => (
  <Icon size={16}>
    <circle cx="8.5" cy="8.5" r="5" />
    <path d="M12.5 12.5l4.5 4.5" />
  </Icon>
);

// The ribbon's commands (docs/specs/ribbon-tools.md): the clipboard, the texts' styles, a
// picture, the pen's widths, the lists and the history

export const CutIcon = (): ReactElement => (
  <Icon>
    <circle cx="6" cy="14.5" r="2.5" />
    <circle cx="14" cy="14.5" r="2.5" />
    <path d="M7.5 12.5L14 3.5M12.5 12.5L6 3.5" />
  </Icon>
);

export const CopyIcon = (): ReactElement => (
  <Icon>
    <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" />
    <path d="M13 4.5V4a1 1 0 0 0-1-1H4.5a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H5" />
  </Icon>
);

export const TitleIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5h8M8 5v11M13 10h4M15 10v6" />
  </Icon>
);

export const BoldIcon = (): ReactElement => (
  <Icon width={1.8}>
    <path d="M6 4h5a3 3 0 0 1 0 6H6zM6 10h6a3 3 0 0 1 0 6H6z" />
  </Icon>
);

export const ItalicIcon = (): ReactElement => (
  <Icon>
    <path d="M9 4h6M5 16h6M12 4l-4 12" />
  </Icon>
);

export const BulletsIcon = (): ReactElement => (
  <Icon>
    <path d="M8 5.5h9M8 10h9M8 14.5h9" />
    <circle cx="4" cy="5.5" r=".6" fill="currentColor" />
    <circle cx="4" cy="10" r=".6" fill="currentColor" />
    <circle cx="4" cy="14.5" r=".6" fill="currentColor" />
  </Icon>
);

export const ImageIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <circle cx="7.5" cy="8" r="1.3" />
    <path d="M3 14l4-3.5 3 2.5 3-3 4 3.5" />
  </Icon>
);

export const ListsIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <path d="M8 4v12" />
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

/**
 * WidthIcon
 *
 * Args:    width: the line's thickness in the icon's units
 * Returns: a line as thick as a pen's width, for its button
 */
export const WidthIcon = ({ width }: { width: number }): ReactElement => (
  <Icon width={width}>
    <path d="M4 10h12" />
  </Icon>
);

/**
 * SwatchIcon
 *
 * Args:    color: the swatch's colour, a CSS colour; wide: a highlighter's flat stroke
 * Returns: a dot of the colour (a band for a highlighter), with a hairline so a pale one shows
 */
export const SwatchIcon = ({
  color,
  wide = false,
}: {
  color: string;
  wide?: boolean;
}): ReactElement => (
  <svg aria-hidden="true" width={20} height={20} viewBox="0 0 20 20">
    {wide ? (
      <rect x="3" y="7" width="14" height="6" rx="2" fill={color} stroke="rgb(29 33 40 / 15%)" />
    ) : (
      <circle cx="10" cy="10" r="6.5" fill={color} stroke="rgb(29 33 40 / 15%)" />
    )}
  </svg>
);

// A line in a monospaced font (docs/specs/rich-text.md): code's brackets
export const MonoIcon = (): ReactElement => (
  <Icon>
    <path d="M7 6l-4 4 4 4M13 6l4 4-4 4" />
  </Icon>
);

// A heading's size: an H and a small 1
export const HeadingIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5v10M11 5v10M4 10h7M14.5 8.5l2-1.5v8" />
  </Icon>
);

// The fill's opacity: a disc half filled
export const OpacityIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
  </Icon>
);

// The angle: a corner and its arc
export const AngleIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M3 13h10M3 13l7-8M8 13a5 5 0 0 0-1.3-3.4" />
  </Icon>
);

// The text's colour: an A over a bar of that colour (docs/specs/selection-tab.md, revision 3)
export const TextColourIcon = ({ color }: { color: string }): ReactElement => (
  <svg aria-hidden="true" width={18} height={18} viewBox="0 0 18 18">
    <path
      d="M5 12l4-9 4 9M6.4 9h5.2"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <rect x="3" y="14" width="12" height="3" rx="1" fill={color} stroke="rgb(29 33 40 / 15%)" />
  </svg>
);

// The layout modes, drawn as what they do (docs/specs/container-layout.md, auto-layout.md)
export const LayoutFreeIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="11" width="5" height="5" rx="1" />
    <rect x="11" y="3" width="6" height="6" rx="1" />
    <rect x="12" y="12.5" width="3.5" height="3.5" rx="0.8" />
  </Icon>
);

export const LayoutColumnIcon = (): ReactElement => (
  <Icon>
    <rect x="5" y="3" width="10" height="3.5" rx="1" />
    <rect x="5" y="8.25" width="10" height="3.5" rx="1" />
    <rect x="5" y="13.5" width="10" height="3.5" rx="1" />
  </Icon>
);

export const LayoutRowIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="6" width="4" height="8" rx="1" />
    <rect x="8" y="6" width="4" height="8" rx="1" />
    <rect x="13.5" y="6" width="4" height="8" rx="1" />
  </Icon>
);

export const LayoutGridIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3" width="6" height="6" rx="1" />
    <rect x="11" y="3" width="6" height="6" rx="1" />
    <rect x="3" y="11" width="6" height="6" rx="1" />
    <rect x="11" y="11" width="6" height="6" rx="1" />
  </Icon>
);

export const LayoutTreeIcon = (): ReactElement => (
  <Icon>
    <rect x="8" y="2.5" width="4" height="3.5" rx="0.8" />
    <rect x="2.5" y="14" width="4" height="3.5" rx="0.8" />
    <rect x="13.5" y="14" width="4" height="3.5" rx="0.8" />
    <path d="M10 6v4M4.5 14v-4h11v4" />
  </Icon>
);

export const LayoutLayersIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="3" width="3.5" height="3.5" rx="0.8" />
    <rect x="8.25" y="3" width="3.5" height="3.5" rx="0.8" />
    <rect x="14" y="3" width="3.5" height="3.5" rx="0.8" />
    <rect x="5" y="13.5" width="3.5" height="3.5" rx="0.8" />
    <rect x="11.5" y="13.5" width="3.5" height="3.5" rx="0.8" />
    <path d="M4.5 6.5l2 7M10 6.5l-3 7M10 6.5l3 7M15.5 6.5l-2 7" />
  </Icon>
);

export const LayoutRadialIcon = (): ReactElement => (
  <Icon>
    <rect x="8.25" y="8.25" width="3.5" height="3.5" rx="0.8" />
    <rect x="8.25" y="2" width="3.5" height="3" rx="0.8" />
    <rect x="8.25" y="15" width="3.5" height="3" rx="0.8" />
    <rect x="2" y="8.25" width="3" height="3.5" rx="0.8" />
    <rect x="15" y="8.25" width="3" height="3.5" rx="0.8" />
  </Icon>
);

// A layout's spacing between its bricks, and its margin inside the frame's edge
export const SpacingIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <rect x="2" y="4" width="4" height="8" rx="1" />
    <rect x="10" y="4" width="4" height="8" rx="1" />
    <path d="M7.5 8h1" />
  </Icon>
);

export const MarginIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <rect x="2" y="2" width="12" height="12" rx="1.5" />
    <rect x="5" y="5" width="6" height="6" rx="1" />
  </Icon>
);

// A layout's children aligned across it: stretched, to the start, the middle, the end
export const AlignStretchIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M3 2v12M13 2v12" />
    <rect x="5" y="4.5" width="6" height="3" rx="0.8" />
    <rect x="5" y="9" width="6" height="3" rx="0.8" />
  </Icon>
);

export const AlignStartIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M3 2v12" />
    <rect x="5" y="4.5" width="5" height="3" rx="0.8" />
    <rect x="5" y="9" width="8" height="3" rx="0.8" />
  </Icon>
);

export const AlignMiddleIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M8 2v12" />
    <rect x="5.5" y="4.5" width="5" height="3" rx="0.8" />
    <rect x="4" y="9" width="8" height="3" rx="0.8" />
  </Icon>
);

export const AlignEndIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M13 2v12" />
    <rect x="6" y="4.5" width="5" height="3" rx="0.8" />
    <rect x="3" y="9" width="8" height="3" rx="0.8" />
  </Icon>
);

// The pages' kinds (docs/specs/page-tree.md): a note is a sheet with lines of text, a whiteboard
// a frame holding a shape joined to a line
export const NoteKindIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <path d="M4 1.5h5.5l3 3v10H4z" />
    <path d="M6 7.5h4.5M6 10h4.5M6 12.5h3" />
  </Icon>
);

export const WhiteboardKindIcon = (): ReactElement => (
  <Icon size={16} view={16} width={1.3}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
    <rect x="4.5" y="5.5" width="3.5" height="3" rx="0.6" />
    <path d="M8 7h2.5v3.5" />
  </Icon>
);

// The page tree's chevron: points right, turned down by its row when the page is unfolded
export const TreeChevronIcon = (): ReactElement => (
  <Icon size={14} view={16} width={1.7}>
    <path d="M6 3.5l4.5 4.5L6 12.5" />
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

// A note's commands (docs/specs/notes.md, item 5): line kinds, marks and blocks
export const ParagraphIcon = (): ReactElement => (
  <Icon>
    <path d="M11 4v12M14 4v12M15.5 4H9a3.5 3.5 0 0 0 0 7h2" />
  </Icon>
);

export const Heading1Icon = (): ReactElement => (
  <Icon>
    <path d="M3.5 5v10M10 5v10M3.5 10H10M14 8.5l2-1.5v8" />
  </Icon>
);

export const Heading2Icon = (): ReactElement => (
  <Icon>
    <path d="M3 5v10M9 5v10M3 10h6M12.5 9a2 2 0 0 1 4 .3c0 1.7-4 3.2-4 5.7h4" />
  </Icon>
);

export const Heading3Icon = (): ReactElement => (
  <Icon>
    <path d="M3 5v10M9 5v10M3 10h6M12.5 8h4l-2.2 2.6a2.2 2.2 0 1 1-1.9 3.5" />
  </Icon>
);

export const NumberedIcon = (): ReactElement => (
  <Icon>
    <path d="M8 5.5h9M8 10h9M8 14.5h9M3.5 4.5l1-.5v3M3 11.3a1 1 0 0 1 2 .2c0 .8-2 1.4-2 2.5h2" />
  </Icon>
);

export const TaskIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3.5" width="5" height="5" rx="1" />
    <path d="M4.2 6l1 1 1.7-2M11 6h6M3 11.5h5v5H3zM11 14h6" />
  </Icon>
);

export const StrikeIcon = (): ReactElement => (
  <Icon>
    <path d="M3 10h14M13.5 6.5c-.4-1.4-1.8-2.5-3.5-2.5-2 0-3.5 1.1-3.5 2.6 0 1.1.8 1.9 2 2.4M7 13.5c.4 1.5 1.8 2.5 3.5 2.5 2 0 3.5-1.2 3.5-2.8" />
  </Icon>
);

export const HighlightIcon = (): ReactElement => (
  <Icon>
    <path d="M12.5 3.5l4 4-7 7H5.5v-4zM3 17h14" />
  </Icon>
);

export const InlineCodeIcon = (): ReactElement => (
  <Icon>
    <path d="M7.5 6l-4 4 4 4M12.5 6l4 4-4 4" />
  </Icon>
);

export const LinkIcon = (): ReactElement => (
  <Icon>
    <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1" />
  </Icon>
);

export const TableIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <path d="M3 8h14M3 12h14M8 4v12M12.5 4v12" />
  </Icon>
);

export const CodeBlockIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
    <path d="M8 8l-2 2 2 2M12 8l2 2-2 2" />
  </Icon>
);

export const FormulaIcon = (): ReactElement => (
  <Icon>
    <path d="M15 4H6l5 6-5 6h9" />
  </Icon>
);

export const CalloutIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="4" width="15" height="12" rx="2" />
    <path d="M6 7.5v5M9 8.5h5.5M9 11.5h4" />
  </Icon>
);

export const DividerIcon = (): ReactElement => (
  <Icon>
    <path d="M3 10h14M5 5.5h10M5 14.5h10" strokeOpacity={0.4} />
    <path d="M3 10h14" />
  </Icon>
);

export const DateIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4.5" width="14" height="12" rx="2" />
    <path d="M3 8.5h14M7 3v3M13 3v3" />
  </Icon>
);

export const PageLinkIcon = (): ReactElement => (
  <Icon>
    <path d="M5 2.5h6l3.5 3.5v4M5 2.5v15h4" />
    <path d="M12 15.5a2 2 0 0 0 2.8 0l1.4-1.4a2 2 0 0 0-2.8-2.8M14 13.5" />
  </Icon>
);

// The app's version and its update (docs/specs/releases.md): an arrow going round
export const UpdateIcon = (): ReactElement => (
  <Icon>
    <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3" />
  </Icon>
);

// A Database page's tools (docs/specs/diagram-pages.md, item 17): a table (a header over rows), a
// relation (a crow's foot to a bar), an enum (a short list) and a table group (two tables in a
// tinted box)
export const DatabaseTableIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3.5" width="14" height="13" rx="1.5" />
    <path d="M3 7.5h14M3 11h14" />
  </Icon>
);

export const RelationIcon = (): ReactElement => (
  <Icon>
    <path d="M3 10h14M3 6.5l3.5 3.5L3 13.5M15 6.5v7" />
  </Icon>
);

export const EnumIcon = (): ReactElement => (
  <Icon>
    <rect x="4" y="3.5" width="12" height="13" rx="1.5" />
    <path d="M7 8h6M7 11h6M7 14h4" />
  </Icon>
);

// A Database page's views (docs/specs/database-schemas-views.md, item 19): a view (a table seen
// through an eye), a materialized one (stacked sheets), a schema (a folder tree), the query
// (code brackets), a read (a dashed link) and the columns taken from a read (a list and a plus)
export const DatabaseViewIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3.5" width="14" height="13" rx="1.5" strokeDasharray="2.5 1.5" />
    <path d="M5.5 11c1.2-2 2.7-3 4.5-3s3.3 1 4.5 3c-1.2 2-2.7 3-4.5 3s-3.3-1-4.5-3z" />
    <circle cx="10" cy="11" r="1.2" />
  </Icon>
);

export const MaterializedIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3l7 3.5-7 3.5-7-3.5z" />
    <path d="M3 10l7 3.5 7-3.5M3 13.5l7 3.5 7-3.5" />
  </Icon>
);

export const SchemaIcon = (): ReactElement => (
  <Icon>
    <path d="M3 4.5h4l1.2 1.5H12v3H3z" />
    <path d="M5 9.5v5.5h3M5 12h3" />
    <rect x="8.5" y="10.5" width="8" height="3" rx="0.8" />
    <rect x="8.5" y="14" width="8" height="3" rx="0.8" />
  </Icon>
);

export const QueryIcon = (): ReactElement => (
  <Icon>
    <path d="M7 5.5L3 10l4 4.5M13 5.5l4 4.5-4 4.5M11 4.5l-2 11" />
  </Icon>
);

export const ReadLinkIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="7" width="5" height="6" rx="1" />
    <path d="M7.5 10h6" strokeDasharray="2 1.5" />
    <circle cx="15.5" cy="10" r="2" />
  </Icon>
);

export const ColumnsFromIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5h9M3 9h9M3 13h5M14 11v6M11 14h6" />
  </Icon>
);

export const TableGroupIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="2.5" width="15" height="15" rx="2" strokeDasharray="2 2" />
    <rect x="5" y="6" width="4.5" height="8" rx="1" />
    <rect x="11" y="6" width="4.5" height="8" rx="1" />
  </Icon>
);

// A Database page's selection tabs (docs/specs/diagram-pages.md, item 17)
export const AddRowIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3.5" width="14" height="9" rx="1.5" />
    <path d="M3 8h14M10 14.5v4M8 16.5h4" />
  </Icon>
);

export const KeyIcon = (): ReactElement => (
  <Icon>
    <circle cx="6.5" cy="10" r="3.5" />
    <path d="M10 10h7.5M15 10v3M17.5 10v2" />
  </Icon>
);

export const UniqueIcon = (): ReactElement => (
  <Icon>
    <circle cx="10" cy="10" r="7" />
    <path d="M9 7.5l1.5-1v7" />
  </Icon>
);

// A table's indexes and checks (docs/specs/database-indexes.md, item 19): bars narrowing (an
// index), the same with a dot (unique), a shield with a tick (a check), fx (a generated column),
// a list ticked (an index's method), an arrow down over bars (descending)
export const IndexIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5.5h12M4 10h8.5M4 14.5h5" />
  </Icon>
);

export const UniqueIndexIcon = (): ReactElement => (
  <Icon>
    <path d="M4 5.5h7M4 10h5M4 14.5h3" />
    <circle cx="14.5" cy="11" r="3" />
    <path d="M14 10l.8-.5v3" />
  </Icon>
);

export const TableCheckIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3l6 2.5V10c0 3.5-2.6 5.8-6 7-3.4-1.2-6-3.5-6-7V5.5z" />
    <path d="M7.3 10l2 2 3.5-3.7" />
  </Icon>
);

export const GeneratedIcon = (): ReactElement => (
  <Icon>
    <path d="M9 4.5c-1.8-.4-3 .4-3.2 2.2L4.8 15.5M3.5 9h5" />
    <path d="M11 9l5 6M16 9l-5 6" />
  </Icon>
);

export const IndexMethodIcon = (): ReactElement => (
  <Icon>
    <path d="M8 5.5h8.5M8 10h8.5M8 14.5h8.5" />
    <path d="M3.5 5.5l1 1 1.8-2" />
  </Icon>
);

export const DescendingIcon = (): ReactElement => (
  <Icon>
    <path d="M5.5 4v12M3 13.5l2.5 2.5 2.5-2.5" />
    <path d="M10.5 5.5h6M10.5 10h4.5M10.5 14.5h3" />
  </Icon>
);

export const NullableIcon = (): ReactElement => (
  <Icon>
    <circle cx="10" cy="10" r="6.5" />
    <path d="M5.5 14.5l9-9" />
  </Icon>
);

export const IncrementIcon = (): ReactElement => (
  <Icon>
    <path d="M4 15h4v-4h4V7h4M13 4h3v3" />
  </Icon>
);

export const MoveUpIcon = (): ReactElement => (
  <Icon>
    <path d="M10 16V4M5.5 8.5L10 4l4.5 4.5" />
  </Icon>
);

export const MoveDownIcon = (): ReactElement => (
  <Icon>
    <path d="M10 4v12M5.5 11.5L10 16l4.5-4.5" />
  </Icon>
);

export const UngroupTablesIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="2.5" width="15" height="15" rx="2" strokeDasharray="2 2" />
    <path d="M7 7l6 6M13 7l-6 6" />
  </Icon>
);

// A Database page's arrangements (docs/specs/diagram-pages.md, item 17)

/** Arrange every table: tables in layers, left to right, joined by their relations. */
export const ArrangeTablesIcon = (): ReactElement => (
  <Icon>
    <rect x="2" y="3" width="5" height="6" rx="1" />
    <rect x="13" y="3" width="5" height="5" rx="1" />
    <rect x="13" y="12" width="5" height="5" rx="1" />
    <path d="M7 6h3v8.5h3M10 5.5h3" />
  </Icon>
);

// A Database page's detail levels and focus (docs/specs/database-detail-levels.md)

/** Full detail: a table's header and every row. */
export const DetailFullIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="2.5" width="14" height="15" rx="2" />
    <path d="M3 6.5h14M6 9.5h8M6 12h8M6 14.5h8" />
  </Icon>
);

/** Keys: the header, a key's row, the others gone but a count. */
export const DetailKeysIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="4.5" width="14" height="11" rx="2" />
    <path d="M3 8.5h14M6 12h8" />
    <circle cx="6" cy="12" r="0.6" />
  </Icon>
);

/** Header: a table's name alone. */
export const DetailHeaderIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="7" width="14" height="6" rx="2" />
    <path d="M6 10h6" />
  </Icon>
);

/** A column hidden by its table's level: an eye struck through. */
export const EyeOffIcon = (): ReactElement => (
  <Icon>
    <path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z" />
    <circle cx="10" cy="10" r="2" />
    <path d="M4 16 16 4" />
  </Icon>
);

/** Focus on neighbours: a table lit among faded ones, joined to them. */
export const FocusIcon = (): ReactElement => (
  <Icon>
    <rect x="7" y="7" width="6" height="6" rx="1" />
    <path d="M7 10H4M13 10h3M10 7V4M10 13v3" />
    <circle cx="3" cy="10" r="1" strokeDasharray="1 1" />
    <circle cx="17" cy="10" r="1" strokeDasharray="1 1" />
  </Icon>
);

// A model's views (docs/specs/database-model-pages.md, items 2, 3 and 8)

/** Add from model: a table, and a plus beside it. */
export const AddFromModelIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="4" width="9" height="12" rx="1.5" />
    <path d="M2.5 8h9M15.5 7v6M12.5 10h6" />
  </Icon>
);

/** Remove from page: a table, and a minus beside it. */
export const RemoveFromPageIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="4" width="9" height="12" rx="1.5" />
    <path d="M2.5 8h9M12.5 10h6" />
  </Icon>
);

/** Add related tables: a table, linked to two others. */
export const AddRelatedIcon = (): ReactElement => (
  <Icon>
    <rect x="2" y="7" width="6" height="6" rx="1" />
    <rect x="13" y="2.5" width="5" height="5" rx="1" />
    <rect x="13" y="12.5" width="5" height="5" rx="1" />
    <path d="M8 10h2.5V5h2.5M10.5 10v5h2.5" />
  </Icon>
);

/** A view of a model: a page with an eye on it. */
export const ViewPageIcon = (): ReactElement => (
  <Icon>
    <path d="M5 2.5h7l3.5 3.5v4M5 2.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h4" />
    <path d="M10.5 14.5c1.2-2 2.6-3 4-3s2.8 1 4 3c-1.2 2-2.6 3-4 3s-2.8-1-4-3z" />
    <circle cx="14.5" cy="14.5" r="1" />
  </Icon>
);

// A Database page's selection tabs (docs/specs/database-editor.md, item 19)

/** Swap direction: two arrows, one each way. */
export const SwapIcon = (): ReactElement => (
  <Icon>
    <path d="M3.5 7h13M13 3.5L16.5 7 13 10.5M16.5 13h-13M7 9.5L3.5 13 7 16.5" />
  </Icon>
);

/** Add column pair: two columns side by side, joined at two rows (docs/specs/
 * database-relations-plus.md, item 11). */
export const ColumnPairIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="3" width="5.5" height="14" rx="1.2" />
    <rect x="12" y="3" width="5.5" height="14" rx="1.2" />
    <path d="M8 7.5h4M8 12.5h4" />
  </Icon>
);

/** On delete: a bin, and the arrow of what follows. */
export const OnDeleteIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5h9M6 5V3.5h3V5M4.5 5l.7 10h4.6l.7-10M13 12h5M16 10l2 2-2 2" />
  </Icon>
);

/** On update: a pen, and the arrow of what follows. */
export const OnUpdateIcon = (): ReactElement => (
  <Icon>
    <path d="M3 15l1-3.5 7-7 2.5 2.5-7 7zM13 14h5M16 12l2 2-2 2" />
  </Icon>
);

/** Make a join table: two tables joined through a third between them. */
export const JoinTableIcon = (): ReactElement => (
  <Icon>
    <rect x="1.5" y="4" width="4.5" height="12" rx="1" />
    <rect x="14" y="4" width="4.5" height="12" rx="1" />
    <rect x="7.75" y="7" width="4.5" height="6" rx="1" />
    <path d="M6 10h1.75M12.25 10H14" />
  </Icon>
);

/** Edit: a row opened in the side panel. */
export const EditColumnIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
    <path d="M12.5 4v12M14 8h2M14 11h2M5 10h5" />
  </Icon>
);

/** Name, or a constraint's name: a text cursor in a field. */
export const NameIcon = (): ReactElement => (
  <Icon>
    <rect x="2" y="6" width="16" height="8" rx="1.5" />
    <path d="M10 4v12M8.5 4h3M8.5 16h3M4.5 10h3" />
  </Icon>
);

/** A table's or a relation's note: a page with lines. */
export const NoteTextIcon = (): ReactElement => (
  <Icon>
    <path d="M5 2.5h7l3.5 3.5v11.5H5z" />
    <path d="M7.5 9h5.5M7.5 12h5.5M7.5 15h3" />
  </Icon>
);

/** Problems: a triangle with its mark. */
export const ProblemsIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3L2.5 16.5h15z" />
    <path d="M10 8v4M10 14.2v.3" />
  </Icon>
);

// A Database page's sequences, functions and a table's parts (docs/specs/database-routines.md): a
// sequence (1, 2, 3 down a list), a function (an f in a box), a trigger (a bolt), a partitioning
// (stacked layers) and row security (a shield), as the blocks draw them
export const SequenceIcon = (): ReactElement => (
  <Icon>
    <path d="M9 5h8M9 10h8M9 15h8M4 4.5h1v3M4 9.5h2l-2 2h2M4 14h1.5a.8.8 0 0 1 0 1.5H4.5h1a.8.8 0 0 1 0 1.5H4" />
  </Icon>
);

export const FunctionIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3" width="14" height="14" rx="2" />
    <path d="M12 6.5h-.5a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 1-1.5 1.5H8M7.5 10h5" />
  </Icon>
);

export const TriggerIcon = (): ReactElement => (
  <Icon>
    <path d="M11 2.5L4.5 11H10l-1 6.5L15.5 9H10z" />
  </Icon>
);

export const PartitionIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3l7 3.5-7 3.5-7-3.5zM3 10l7 3.5 7-3.5M3 13.5l7 3.5 7-3.5" />
  </Icon>
);

export const RowSecurityIcon = (): ReactElement => (
  <Icon>
    <path d="M10 2.5l6 2.5v4.5c0 4-2.7 6.7-6 8-3.3-1.3-6-4-6-8V5z" />
  </Icon>
);

export const PolicyIcon = (): ReactElement => (
  <Icon>
    <path d="M10 2.5l6 2.5v4.5c0 4-2.7 6.7-6 8-3.3-1.3-6-4-6-8V5z" />
    <path d="M7.5 10l2 2 3.5-3.5" />
  </Icon>
);

export const ProcedureIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="3" width="14" height="14" rx="2" />
    <path d="M8.5 7v6l5-3z" />
  </Icon>
);

// The Database Problems tab's Checks (docs/specs/database-design-checks.md, item 21): sliders
export const ChecksIcon = (): ReactElement => (
  <Icon size={18} view={18}>
    <path d="M3 5h12M3 9h12M3 13h12" />
    <circle cx="6" cy="5" r="1.6" fill="currentColor" />
    <circle cx="12" cy="9" r="1.6" fill="currentColor" />
    <circle cx="8" cy="13" r="1.6" fill="currentColor" />
  </Icon>
);
