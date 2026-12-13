// The shell's own icons (docs/specs/whiteboard-shell.md): those the inspector panel and Ctrl+K draw
// that the interface's set (ui/icons.tsx) has not, on the design canvas's 24-unit grid, drawn in
// the current colour and hidden from screen readers (their row or button carries the name).
import type { ReactElement, ReactNode } from 'react';

// An icon of the 24-unit grid drawn at `size` pixels, its strokes in the current colour
function Icon({ size = 15, children }: { size?: number; children: ReactNode }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** A frame: its title's tab over its box. */
export const FrameIcon = (): ReactElement => (
  <Icon>
    <path d="M4 8h16v12H4zM4 8V4h7v4" />
  </Icon>
);

/** Several objects selected: two boxes overlapping. */
export const SelectionIcon = (): ReactElement => (
  <Icon>
    <path d="M3 3h12v12H3zM9 9h12v12H9z" />
  </Icon>
);

/** A brick of the selection: a box. */
export const BrickIcon = (): ReactElement => (
  <Icon>
    <rect x="4" y="5" width="16" height="14" rx="2" />
  </Icon>
);

/** A text found on a board: lines of text. */
export const TextFoundIcon = (): ReactElement => (
  <Icon>
    <path d="M5 6h14M5 11h14M5 16h9" />
  </Icon>
);

/** A command: a bolt. */
export const CommandIcon = (): ReactElement => (
  <Icon>
    <path d="M13 3L5 14h6l-1 7 8-11h-6z" />
  </Icon>
);

/** The palette's field: a magnifier. */
export const FindIcon = (): ReactElement => (
  <Icon size={16}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Icon>
);
