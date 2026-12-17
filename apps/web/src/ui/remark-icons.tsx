// The remarks' icons (docs/specs/variables-and-prefabs.md, step 7), drawn as the interface's own
// (ui/icons.tsx): in the current colour, hidden from screen readers (their button carries the name
// and the key).
import type { ReactElement, ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** A speech bubble: a remark, and "Add remark". */
export const RemarkIcon = (): ReactElement => (
  <Icon>
    <path d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" />
  </Icon>
);

/** A bubble crossed: the marks hidden. */
export const RemarksHiddenIcon = (): ReactElement => (
  <Icon>
    <path d="M5 3.5h8a1 1 0 0 1 1 1v6a1 1 0 0 1-.6.9M10.5 11.5H7l-3 2.5v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 .6-.9M2 2l12 12" />
  </Icon>
);

/** A tick: Done. */
export const DoneIcon = (): ReactElement => (
  <Icon>
    <path d="M3 8.5l3 3 7-7" />
  </Icon>
);

/** An arrow back: open again. */
export const ReopenIcon = (): ReactElement => (
  <Icon>
    <path d="M4 6h6.5a3 3 0 0 1 0 6H7M6.5 3.5L4 6l2.5 2.5" />
  </Icon>
);

/** A bin: delete. */
export const DeleteRemarkIcon = (): ReactElement => (
  <Icon>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
  </Icon>
);

/** A cross: close. */
export const CloseRemarkIcon = (): ReactElement => (
  <Icon>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);

/** A paper plane: send. */
export const SendRemarkIcon = (): ReactElement => (
  <Icon>
    <path d="M2.5 8L13.5 3l-3 10.5-2.5-4.5zM8 9l5.5-6" />
  </Icon>
);
