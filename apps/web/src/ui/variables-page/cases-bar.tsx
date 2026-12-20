// The cases of a variables page at its head (docs/specs/variables-pages.md, items 20 and 21): "Add a case",
// then each case, a press on which makes it the one in use, a double click (or F2) changes its name, and
// whose cross deletes it, asking again when a value would be lost with it.
import { useRef, useState, type ReactElement } from 'react';
import type { PageCase } from '../../api/lines.js';
import {
  addCase,
  differs,
  MAX_CASES,
  removeCase,
  renameCase,
  useCase as used,
  type CasesStep,
} from './cases.js';

// How long a press waits for a second one, in milliseconds
const DOUBLE_MS = 220;

/**
 * CasesBar
 *
 * Args:    page: the page's id; cases: its own, shown once there are some; onStep: an action sent, one step of the history
 * Returns: the bar
 */
export function CasesBar({
  page,
  cases,
  onStep,
}: {
  page: number;
  cases: readonly PageCase[];
  onStep: (step: CasesStep) => void;
}): ReactElement {
  const [naming, setNaming] = useState<{ id: number; text: string } | undefined>(undefined);
  const [doomed, setDoomed] = useState<number | undefined>(undefined);
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rename = (): void => {
    const step = naming && renameCase(page, cases, naming.id, naming.text);
    setNaming(undefined);

    if (step) {
      onStep(step);
    }
  };
  const remove = (one: PageCase): void => {
    if (doomed !== one.id && differs(cases, one.id)) {
      setDoomed(one.id);
      return;
    }

    setDoomed(undefined);
    onStep(removeCase(page, cases, one.id));
  };

  return (
    <div className="vp-cases" role="group" aria-label="Cases">
      {cases.map((one) =>
        naming?.id === one.id ? (
          <input
            key={one.id}
            className="vp-title-field"
            aria-label="Case name"
            value={naming.text}
            maxLength={40}
            autoFocus
            onFocus={(event) => {
              event.currentTarget.select();
            }}
            onChange={(event) => {
              setNaming({ id: one.id, text: event.target.value });
            }}
            onKeyDown={(event) => {
              event.stopPropagation();

              if (event.key === 'Enter') {
                rename();
              } else if (event.key === 'Escape') {
                setNaming(undefined);
              }
            }}
            onBlur={rename}
          />
        ) : (
          <span key={one.id} className="vp-case" data-in-use={one.inUse}>
            <button
              type="button"
              aria-pressed={one.inUse}
              title={
                one.inUse
                  ? `${one.name} is the case in use: the rest of the project reads it. Double click or F2: its name`
                  : `Use ${one.name}: the rest of the project reads it. Double click or F2: its name`
              }
              onClick={(event) => {
                clearTimeout(press.current);

                if (one.inUse) {
                  return;
                }

                // A press of the mouse waits for the second one, which changes the name alone
                press.current = setTimeout(
                  () => {
                    onStep(used(page, cases, one.id));
                  },
                  event.detail === 0 ? 0 : DOUBLE_MS,
                );
              }}
              onDoubleClick={() => {
                clearTimeout(press.current);
                setNaming({ id: one.id, text: one.name });
              }}
              onKeyDown={(event) => {
                if (event.key === 'F2') {
                  event.preventDefault();
                  setNaming({ id: one.id, text: one.name });
                }
              }}
            >
              {one.inUse && <span aria-hidden="true">✓ </span>}
              {one.name}
            </button>
            <button
              type="button"
              className="vp-case-gone"
              data-asks={doomed === one.id}
              aria-label={
                doomed === one.id
                  ? `${one.name} has values no other case has: press again to delete it`
                  : `Delete ${one.name}`
              }
              title={
                doomed === one.id
                  ? 'It has values no other case has: press again to delete it'
                  : `Delete ${one.name}`
              }
              onClick={() => {
                remove(one);
              }}
              onBlur={() => {
                setDoomed(undefined);
              }}
            >
              {doomed === one.id ? 'Delete?' : '×'}
            </button>
          </span>
        ),
      )}
      {cases.length < MAX_CASES && (
        <button
          type="button"
          className="vp-icon vp-case-add"
          aria-label="Add a case"
          title={
            cases.length === 0
              ? 'Add a case: the same formulas with other values, side by side'
              : 'Add a case'
          }
          onClick={() => {
            const step = addCase(page, cases);

            if (step) {
              onStep(step);
            }
          }}
        >
          <CasesIcon />
        </button>
      )}
    </div>
  );
}

// Columns side by side, one more at their end
export function CasesIcon(): ReactElement {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 5h5v14H4zM9 5h5v14H9zM20 9v6M17 12h6" />
    </svg>
  );
}
