// The dock's and the tool's bar's icons (docs/specs/whiteboard-shell.md, §3 and §4), the design
// canvas's SVG paths ("Applied interface", page 2): one path each on a 24-unit grid, drawn in the
// current colour and hidden from screen readers (their button carries the name). Kept apart from
// ui/icons.tsx, whose icons are the ribbon's 20-unit ones.
import type { ReactElement } from 'react';

/**
 * PathIcon
 *
 * Args:    d: the path, on a 24-unit grid; size: in pixels; width: the stroke's, in grid units
 * Returns: the path drawn in the current colour, rounded ends and joins
 */
export function PathIcon({
  d,
  size = 17,
  width = 1.8,
}: {
  d: string;
  size?: number;
  width?: number;
}): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

/** The paths, by what they show. */
export const PATHS = {
  // The dock
  plus: 'M12 5v14M5 12h14',
  select: 'M5 3l13 8-6 1.5L9 19z',
  hand: 'M8 12V5a2 2 0 014 0v6M12 11V4a2 2 0 014 0v8M16 12V7a2 2 0 014 0v7a7 7 0 01-14 0v-3a2 2 0 014 0',
  draw: 'M3 17c2-5 4.5-8 6.5-7s-.5 5.5 1.5 6.5 3.5-6 5.5-6.5 1.5 3 4.5 2',
  eraser: 'M8 19h12M5 14L14 5l6 6-8 8H8zM9.5 9.5l6 6',
  arrow: 'M5 19L19 5M10 5h9v9',
  text: 'M5 5h14M12 5v14',
  frame: 'M7 3v18M17 3v18M3 7h18M3 17h18',
  note: 'M4 4h16v11l-5 5H4zM15 20v-5h5',
  // A database page's own (the same as database/icons.ts's, which come with the page)
  table: 'M4 5h16v14H4zM4 10h16M10 10v9',
  relation: 'M4 4h5v5H4zM15 15h5v5h-5zM9 6.5h3.5v11H15',
  // Everything else
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  icon: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  pageCard: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  // The shapes
  rectangle: 'M4 6h16v12H4z',
  ellipse: 'M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  rounded: 'M8 6h8a6 6 0 010 12H8a6 6 0 010-12z',
  slanted: 'M7 6h14l-4 12H3z',
  pointed: 'M7 6h10l4 6-4 6H7l-4-6z',
  // Lines
  solid: 'M4 12h16',
  dashed: 'M4 12h3M10 12h4M17 12h3',
  noLine: 'M5 19L19 5',
  // An arrow's path and heads
  straight: 'M5 19L19 5',
  elbow: 'M5 19V12h14V5',
  curve: 'M5 19C5 9 19 15 19 5',
  noHead: 'M4 12h16',
  endHead: 'M4 12h16M15 7l5 5-5 5',
  bothHeads: 'M4 12h16M15 7l5 5-5 5M9 7l-5 5 5 5',
  crowFoot: 'M4 12h16M20 6l-6 6 6 6',
  // A text's alignment
  alignLeft: 'M4 6h16M4 12h10M4 18h14',
  alignCentre: 'M4 6h16M7 12h10M4 18h16',
  alignRight: 'M4 6h16M10 12h10M6 18h14',
  // A frame's formats
  free: 'M4 4h16v16H4z',
  slide: 'M3 6h18v12H3z',
  a4: 'M7 3h10v18H7z',
  phone: 'M8 3h8v18H8zM11 18h2',
  desktop: 'M3 4h18v12H3zM9 20h6M12 16v4',
} as const;

/**
 * SwatchDot
 *
 * Args:    color: a CSS colour; wide: a highlighter's flat band rather than a dot
 * Returns: the colour's dot, with a hairline so a pale one shows
 */
export function SwatchDot({
  color,
  wide = false,
}: {
  color: string;
  wide?: boolean;
}): ReactElement {
  return (
    <span className={wide ? 'shell-swatch wide' : 'shell-swatch'} style={{ background: color }} />
  );
}

/**
 * WidthLine
 *
 * Args:    width: the line's thickness, in grid units
 * Returns: a line as thick as a pen's width, for its button
 */
export function WidthLine({ width }: { width: number }): ReactElement {
  return <PathIcon d="M5 12h14" size={16} width={width} />;
}
