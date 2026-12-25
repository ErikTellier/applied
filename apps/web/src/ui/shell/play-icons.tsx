// The icons of Play and the links (docs/specs/variables-and-prefabs.md, step 5), drawn as the shell's
// others are (ui/icons.tsx): 20 px, a 1.5 px line in the text's colour.
import type { ReactElement, ReactNode } from 'react';

function Glyph({ children }: { children: ReactNode }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width={20}
      height={20}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** Play: a triangle. */
export const PlayIcon = (): ReactElement => (
  <Glyph>
    <path d="M6.5 4.5v11l9-5.5z" />
  </Glyph>
);

/** A link: two rings. */
export const LinkIcon = (): ReactElement => (
  <Glyph>
    <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" />
  </Glyph>
);

/** The first screen: a flag. */
export const FlagIcon = (): ReactElement => (
  <Glyph>
    <path d="M5.5 17V3.5M5.5 4h8.5l-2 3 2 3H5.5" />
  </Glyph>
);
