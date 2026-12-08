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

export const ElbowArrowIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5h6v10h7" />
    <path d="M13 12l3 3-3 3" />
  </Icon>
);

export const LineIcon = (): ReactElement => (
  <Icon>
    <path d="M4 16L16 4" />
  </Icon>
);

export const PencilIcon = (): ReactElement => (
  <Icon>
    <path d="M3 14c2-6 4-6 5-2s3 4 5-1 3-5 4-3" />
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
