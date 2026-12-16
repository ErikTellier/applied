// The icons of the looks past the columns (docs/specs/inspector-looks.md), as the canvas draws them:
// on a grid of 24, shown at 16 px.
import type { ReactElement, ReactNode } from 'react';

function Glyph({ children }: { children: ReactNode }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** The kinds of a fill: one colour, a linear gradient, a radial one. */
export const ColourKindIcon = (): ReactElement => (
  <Glyph>
    <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" />
  </Glyph>
);
export const LinearKindIcon = (): ReactElement => (
  <Glyph>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 20V4M11 20V4M13 20V4" />
  </Glyph>
);
export const RadialKindIcon = (): ReactElement => (
  <Glyph>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <circle cx="12" cy="12" r="4" />
  </Glyph>
);

/** A list's row: shown, hidden, moved. */
export const EyeIcon = (): ReactElement => (
  <Glyph>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Glyph>
);
export const EyeClosedIcon = (): ReactElement => (
  <Glyph>
    <path d="M3 9.5C5 13 8.2 15 12 15s7-2 9-5.5M12 15v3.5M6.5 13.5 4.5 16M17.5 13.5l2 2.5" />
  </Glyph>
);
export const GripIcon = (): ReactElement => (
  <svg aria-hidden="true" width="8" height="14" viewBox="0 0 8 14" fill="currentColor">
    {[3, 7, 11].flatMap((y) =>
      [2, 6].map((x) => <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="1" />),
    )}
  </svg>
);

/** The sides a border is drawn on, the one on heavy and the others faint. */
export const SIDE_ICONS: readonly ReactElement[] = [
  ['M4 5h16', 'M4 10v9h16v-9'],
  ['M19 4v16', 'M14 4H5v16h9'],
  ['M4 19h16', 'M4 14V5h16v9'],
  ['M5 4v16', 'M10 4h9v16h-9'],
].map(([on, off]) => (
  <Glyph key={on}>
    <path d={on} strokeWidth="3" />
    <path d={off} strokeDasharray="2 3" />
  </Glyph>
));

/** A corner alone, the top left one first and clockwise. */
export const CORNER_ICONS: readonly ReactElement[] = [0, 90, 180, 270].map((turn) => (
  <Glyph key={turn}>
    <path d="M5 19v-6a8 8 0 0 1 8-8h6" transform={`rotate(${String(turn)} 12 12)`} />
  </Glyph>
));
export const CornersApartIcon = (): ReactElement => (
  <Glyph>
    <path d="M4 9V7a3 3 0 0 1 3-3h2M15 4h2a3 3 0 0 1 3 3v2M20 15v2a3 3 0 0 1-3 3h-2M9 20H7a3 3 0 0 1-3-3v-2" />
  </Glyph>
);

/** The two flips. */
export const FlipAcrossIcon = (): ReactElement => (
  <Glyph>
    <path d="M12 3v18" strokeDasharray="2 3" />
    <path d="M9 7v10H3zM15 7v10h6z" />
  </Glyph>
);
export const FlipDownIcon = (): ReactElement => (
  <Glyph>
    <path d="M3 12h18" strokeDasharray="2 3" />
    <path d="M7 9h10V3zM7 15h10v6z" />
  </Glyph>
);

/** A picture's place in its box. */
export const CropIcon = (): ReactElement => (
  <Glyph>
    <path d="M7 2v15h15M2 7h15v15" />
  </Glyph>
);

/** A gradient's stops from the last to the first. */
export const TurnRoundIcon = (): ReactElement => (
  <Glyph>
    <path d="M4 8h15l-4-4M20 16H5l4 4" />
  </Glyph>
);
