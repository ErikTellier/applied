// The icons of what is fetched on first use (the inspector, the menus, the commands, the project's own), drawn as
// icons.tsx draws those of the first script, which does not carry these.
import type { ReactElement } from 'react';
import { Icon } from './icons.js';

// A dot in a ring: the session recorded (docs/specs/session-recorder.md)
export const RecordIcon = (): ReactElement => (
  <Icon>
    <circle cx="10" cy="10" r="6.5" />
    <circle cx="10" cy="10" r="2.8" fill="currentColor" />
  </Icon>
);

// Lines after their dots: the sessions recorded
export const SessionsIcon = (): ReactElement => (
  <Icon>
    <path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.8 5.5h.01M3.8 10h.01M3.8 14.5h.01" />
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

export const RemarkIcon = (): ReactElement => (
  <Icon>
    <path d="M3.5 4.5h13v9H9.5L6 17v-3.5H3.5z" />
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

// The lock's padlock, shut and open (docs/specs/lock.md)
export const LockIcon = ({ open = false }: { open?: boolean }): ReactElement => (
  <Icon size={18} view={18}>
    <rect x="4" y="8" width="10" height="7.5" rx="1.5" />
    <path d={open ? 'M6.5 8V5.5a2.5 2.5 0 0 1 4.9-.7' : 'M6.5 8V5.5a2.5 2.5 0 0 1 5 0V8'} />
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

export const UnderlineIcon = (): ReactElement => (
  <Icon>
    <path d="M6 3.5v6a4 4 0 0 0 8 0v-6M5 16.5h10" />
  </Icon>
);

export const StrikeIcon = (): ReactElement => (
  <Icon>
    <path d="M3.5 10h13M13.5 6.2A3.6 3.6 0 0 0 10 3.8c-4 0-4.4 3.6-1.8 5M6.5 13.6A3.6 3.6 0 0 0 10 16.2c3.6 0 4.6-2.6 3.2-4.6" />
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

/** A small table (docs/specs/one-simple-app.md, item 21): its head and its cells. */
export const SmallTableIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
    <path d="M2.5 6.5h11M2.5 9.75h11M7 6.5V13" />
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

// The app's version and its update (docs/specs/releases.md): an arrow going round
export const UpdateIcon = (): ReactElement => (
  <Icon>
    <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3" />
  </Icon>
);

// The Shape place's choices, drawn as their outlines (docs/specs/more-shapes.md)
export const FormRectangleIcon = (): ReactElement => (
  <Icon>
    <rect x="3" y="5" width="14" height="10" rx="1.5" />
  </Icon>
);

export const FormEllipseIcon = (): ReactElement => (
  <Icon>
    <ellipse cx="10" cy="10" rx="7" ry="5" />
  </Icon>
);

export const FormDiamondIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3.5 17 10l-7 6.5L3 10Z" />
  </Icon>
);

export const FormTerminalIcon = (): ReactElement => (
  <Icon>
    <rect x="2.5" y="6" width="15" height="8" rx="4" />
  </Icon>
);

export const FormInputIcon = (): ReactElement => (
  <Icon>
    <path d="M6 5.5h11.5L14 14.5H2.5Z" />
  </Icon>
);

export const FormPreparationIcon = (): ReactElement => (
  <Icon>
    <path d="M5.5 5.5h9L18 10l-3.5 4.5h-9L2 10Z" />
  </Icon>
);

export const FormDotIcon = (): ReactElement => (
  <Icon>
    <circle cx="10" cy="10" r="3" fill="currentColor" />
  </Icon>
);

export const FormTriangleIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3.5 17 16H3Z" />
  </Icon>
);

export const FormStarIcon = (): ReactElement => (
  <Icon>
    <path d="M10 3.3 11.71 8.55 17.23 8.55 12.76 11.8 14.47 17.05 10 13.8 5.53 17.05 7.24 11.8 2.77 8.55 8.29 8.55Z" />
  </Icon>
);

export const FormCrossIcon = (): ReactElement => (
  <Icon>
    <path d="M7.5 3h5v4.5H17v5h-4.5V17h-5v-4.5H3v-5h4.5Z" />
  </Icon>
);

export const FormArrowIcon = (): ReactElement => (
  <Icon>
    <path d="M2.5 7.5h8.5V4l6.5 6-6.5 6v-3.5H2.5Z" />
  </Icon>
);

export const FormCalloutIcon = (): ReactElement => (
  <Icon>
    <path d="M3 4h14v9.5H9l-4 3 .5-3H3Z" />
  </Icon>
);

export const FormDocumentIcon = (): ReactElement => (
  <Icon>
    <path d="M3 4h14v11c-2.5-1.8-4.5-1.8-7 0s-4.5 1.8-7 0Z" />
  </Icon>
);

export const FormCylinderIcon = (): ReactElement => (
  <Icon>
    <ellipse cx="10" cy="5.5" rx="6" ry="2" />
    <path d="M4 5.5v9c0 1.1 2.7 2 6 2s6-.9 6-2v-9" />
  </Icon>
);

export const FormCloudIcon = (): ReactElement => (
  <Icon>
    <path d="M6 15.5a3 3 0 0 1-.6-5.9 4.2 4.2 0 0 1 8.1-1.3 3.4 3.4 0 0 1 1.3 6.6 1.5 1.5 0 0 1-.8.6Z" />
  </Icon>
);
