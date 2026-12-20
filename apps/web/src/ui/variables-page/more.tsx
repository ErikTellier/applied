// "More", the one closed line an inspector keeps what is seldom used under (docs/specs/formulas-for-people.md,
// item 52). Opened once, it stays open from one value to the next, and the next time: kept in this browser.
// What it holds is not drawn while it is closed, nor asked of the server.
import { useState, type ReactElement, type ReactNode } from 'react';
import { ChevronIcon } from '../icons.js';

const MORE_KEY = 'applied.formula-more';

function kept(): boolean {
  try {
    return localStorage.getItem(MORE_KEY) === 'open';
  } catch {
    return false;
  }
}

/**
 * More
 *
 * Args:    children: what is seldom used
 * Returns: the line that opens it, and it under the line once open
 */
export function More({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(kept);

  return (
    <div className="line-more" data-open={open}>
      <button
        type="button"
        className="line-more-line"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);

          try {
            localStorage.setItem(MORE_KEY, open ? 'closed' : 'open');
          } catch {
            // Not kept: closed the next time
          }
        }}
      >
        <span>More</span>
        <ChevronIcon />
      </button>
      {open && children}
    </div>
  );
}
