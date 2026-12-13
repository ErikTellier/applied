// A diagram page's problems (docs/specs/diagram-pages.md, items 6 and 7): the count at the foot of
// the board, red when there is an error, and the panel it opens at the right, listing each
// problem (on a Database page, the list is the side panel's Problems tab instead:
// docs/specs/database-editor.md, item 12); a click on one flies to what it is about and selects it. The panel closes with Escape
// or its ×. Marks never block: the panel says so at its foot.
import { useEffect, type ReactElement } from 'react';
import type { PageProblem } from '../api/notebook.js';

/**
 * ProblemsCount
 *
 * Args:    problems: the page's; open: whether the panel is open; onToggle: opens or closes it
 * Returns: the pill at the foot of the board: "No problems" or "n problems", red with an error,
 *          amber with warnings alone
 */
export function ProblemsCount({
  problems,
  open,
  onToggle,
}: {
  problems: readonly PageProblem[];
  open: boolean;
  onToggle: () => void;
}): ReactElement {
  const errors = problems.some((problem) => problem.severity === 'error');
  const tone = problems.length === 0 ? 'none' : errors ? 'error' : 'warning';
  const label =
    problems.length === 0
      ? 'No problems'
      : `${String(problems.length)} problem${problems.length === 1 ? '' : 's'}`;

  return (
    <button
      type="button"
      className={`problems-count problems-${tone}`}
      aria-expanded={open}
      aria-controls="problems-panel"
      onClick={onToggle}
    >
      <span className="problems-dot" aria-hidden="true" />
      {label}
    </button>
  );
}

/**
 * ProblemsPanel
 *
 * Args:    problems: the page's; onPick: a problem clicked (fly to it, select it); onClose
 * Returns: the panel: its title and count, a line a problem, and why nothing is refused
 */
export function ProblemsPanel({
  problems,
  onPick,
  onClose,
}: {
  problems: readonly PageProblem[];
  onPick: (problem: PageProblem) => void;
  onClose: () => void;
}): ReactElement {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <aside id="problems-panel" className="problems-panel" aria-label="Problems">
      <div className="problems-head">
        <span>
          Problems <span className="problems-total">{problems.length}</span>
        </span>
        <button type="button" aria-label="Close the problems" onClick={onClose}>
          ×
        </button>
      </div>
      <ProblemsList problems={problems} onPick={onPick} />
    </aside>
  );
}

/**
 * ProblemsList
 *
 * Args:    problems: the page's; onPick: a problem clicked (fly to it, select it)
 * Returns: a line a problem, its severity said, "Nothing to fix." when there is none, and why
 *          nothing is refused; the problems' panel and the Database side panel's Problems tab
 *          show it (docs/specs/database-editor.md, item 12)
 */
export function ProblemsList({
  problems,
  onPick,
}: {
  problems: readonly PageProblem[];
  onPick: (problem: PageProblem) => void;
}): ReactElement {
  return (
    <>
      {problems.length === 0 && <p className="problems-empty">Nothing to fix.</p>}
      <ul className="problems-list">
        {problems.map((problem, index) => (
          <li key={`${String(index)}-${problem.message}`}>
            <button
              type="button"
              className="problems-line"
              onClick={() => {
                onPick(problem);
              }}
            >
              <span className={`problems-dot problems-${problem.severity}`} aria-hidden="true" />
              <span>
                {problem.message}
                <span className="problems-severity">
                  {problem.severity === 'error' ? 'Error' : 'Warning'}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="problems-foot">
        Marks never block: draw on, fix when you like. Notes, texts and free shapes are annotations
        and are not checked.
      </p>
    </>
  );
}
