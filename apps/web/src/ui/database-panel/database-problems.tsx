// A Database page's Problems tab (docs/specs/database-editor.md, item 12, and
// docs/specs/database-design-checks.md): the errors and warnings, each with its quick fix and a ⋯
// menu (its other fixes, Ignore for its object, the check turned off for the page); the hints
// under their own heading, folded past 20; the problems ignored at the foot, each brought back by
// Stop ignoring; and the page's Checks (the naming conventions and a switch a design check), opened
// by the icon at the tab's head. Every edit goes through DatabaseEditing (problem-fixes.ts); the
// Checks are saved in the page's settings by `onChecks`.
import { useState, type ReactElement } from 'react';
import type { PageChecked, PageProblem, ProblemFix } from '../../api/notebook.js';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import { ChecksIcon, MoreIcon } from '../icons.js';
import { Select, Switch } from './fields.js';
import {
  DESIGN_CHECKS,
  checkName,
  isDesignRule,
  type CaseSetting,
  type PageChecks,
} from '../../diagrams/database-checks.js';
import { applyFix, canIgnore, ownerName, setIgnored } from './problem-fixes.js';

/** How many hints are shown before the list is folded (item 2). */
export const HINTS_SHOWN = 20;

const SEVERITY: Record<PageProblem['severity'], string> = {
  error: 'Error',
  warning: 'Warning',
  hint: 'Hint',
};

// A problem's row: its line (a click flies to it), its first fix, its menu
function ProblemRow({
  problem,
  editing,
  onPick,
  onTurnOff,
  ignored = false,
}: {
  problem: PageProblem;
  editing: DatabaseEditing | undefined;
  onPick: (problem: PageProblem) => void;
  onTurnOff: (rule: string) => void;
  ignored?: boolean;
}): ReactElement {
  const [menu, setMenu] = useState(false);
  const fixes: readonly ProblemFix[] = editing && !ignored ? (problem.fixes ?? []) : [];
  const owner = problem.owner ?? undefined;
  const name = editing && owner ? ownerName(editing, owner) : undefined;
  const ignorable = editing !== undefined && canIgnore(problem) && name !== undefined;
  const offable = !ignored && isDesignRule(problem.rule);
  const [first, ...others] = fixes;
  const fix = (chosen: ProblemFix): void => {
    setMenu(false);
    if (editing) {
      applyFix(editing, chosen);
    }
  };
  const ignore = (on: boolean): void => {
    setMenu(false);
    if (editing && owner && problem.rule !== undefined) {
      setIgnored(editing, owner, problem.rule, on);
    }
  };

  return (
    <li className="problems-row">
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
          <span className="problems-severity">{SEVERITY[problem.severity]}</span>
        </span>
      </button>
      {(first !== undefined || ignorable || offable || ignored) && (
        <div className="problems-actions">
          {first !== undefined && (
            <button
              type="button"
              className="dbp-button problems-fix"
              onClick={() => {
                fix(first);
              }}
            >
              {first.label}
            </button>
          )}
          {ignored && ignorable && (
            <button
              type="button"
              className="dbp-button problems-fix"
              onClick={() => {
                ignore(false);
              }}
            >
              Stop ignoring
            </button>
          )}
          {!ignored && (others.length > 0 || ignorable || offable) && (
            <span className="problems-more">
              <button
                type="button"
                className="problems-more-button"
                aria-label="More for this problem"
                title="More for this problem"
                aria-expanded={menu}
                onClick={() => {
                  setMenu(!menu);
                }}
              >
                <MoreIcon />
              </button>
              {menu && (
                <span className="problems-menu" role="menu">
                  {others.map((other) => (
                    <button
                      key={other.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        fix(other);
                      }}
                    >
                      {other.label}
                    </button>
                  ))}
                  {ignorable && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        ignore(true);
                      }}
                    >
                      Ignore for {name}
                    </button>
                  )}
                  {offable && problem.rule !== undefined && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenu(false);
                        if (problem.rule !== undefined) {
                          onTurnOff(problem.rule);
                        }
                      }}
                    >
                      Turn {checkName(problem.rule)} off for this page
                    </button>
                  )}
                </span>
              )}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

const CASE_OPTIONS: readonly { value: CaseSetting; text: string }[] = [
  { value: 'consistent', text: 'Consistent' },
  { value: 'snake_case', text: 'snake_case' },
  { value: 'camelCase', text: 'camelCase' },
  { value: 'PascalCase', text: 'PascalCase' },
  { value: 'off', text: 'Off' },
];

// The page's checks: the naming conventions, then a switch a design check
function ChecksView({
  checks,
  onChecks,
}: {
  checks: PageChecks;
  onChecks: (checks: PageChecks) => void;
}): ReactElement {
  const naming = (patch: Partial<PageChecks['naming']>): void => {
    onChecks({ ...checks, naming: { ...checks.naming, ...patch } });
  };

  return (
    <div className="dbp-section problems-checks" aria-label="Checks">
      <h3 className="dbp-heading">Naming</h3>
      <p className="problems-checks-about">
        Consistent hints the names that differ from most names of the page.
      </p>
      <div className="dbp-row">
        <Select
          label="Tables"
          value={checks.naming.tables}
          options={CASE_OPTIONS}
          onPick={(value) => {
            naming({ tables: value as CaseSetting });
          }}
        />
        <Select
          label="Columns"
          value={checks.naming.columns}
          options={CASE_OPTIONS}
          onPick={(value) => {
            naming({ columns: value as CaseSetting });
          }}
        />
      </div>
      <Select
        label="Table names"
        value={checks.naming.number}
        options={[
          { value: 'any', text: 'Singular or plural' },
          { value: 'singular', text: 'Singular' },
          { value: 'plural', text: 'Plural' },
        ]}
        onPick={(value) => {
          naming({ number: value as PageChecks['naming']['number'] });
        }}
      />
      <div className="dbp-switches">
        <Switch
          label="Foreign keys end with _id"
          on={checks.naming.fkSuffix}
          onToggle={() => {
            naming({ fkSuffix: !checks.naming.fkSuffix });
          }}
        />
      </div>
      <h3 className="dbp-heading">Checks</h3>
      <ul className="problems-check-list">
        {DESIGN_CHECKS.map(({ rule, name }) => {
          const on = !checks.off.includes(rule);

          return (
            <li key={rule}>
              <label>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    onChecks({
                      ...checks,
                      off: on
                        ? [...checks.off, rule].sort()
                        : checks.off.filter((item) => item !== rule),
                    });
                  }}
                />
                {name}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * DatabaseProblems
 *
 * Args:    checked: the page's problems, those ignored and the counts; editing: the page's (no
 *          fix nor ignore without it); onPick: a problem clicked (fly to it, select it); checks:
 *          the page's; onChecks: new checks to save
 * Returns: the Problems tab's body
 */
export function DatabaseProblems({
  checked,
  editing,
  onPick,
  checks,
  onChecks,
}: {
  checked: PageChecked;
  editing: DatabaseEditing | undefined;
  onPick: (problem: PageProblem) => void;
  checks: PageChecks;
  onChecks: (checks: PageChecks) => void;
}): ReactElement {
  const [checksOpen, setChecksOpen] = useState(false);
  const [hintsOpen, setHintsOpen] = useState(false);
  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const marked = checked.problems.filter((problem) => problem.severity !== 'hint');
  const hints = checked.problems.filter((problem) => problem.severity === 'hint');
  const listed = (problem: PageProblem, index: number): string =>
    `${String(index)}-${problem.rule ?? ''}-${problem.message}`;
  const turnOff = (rule: string): void => {
    onChecks({ ...checks, off: [...new Set([...checks.off, rule])].sort() });
  };
  const hintsShown = hints.length <= HINTS_SHOWN || hintsOpen;
  const more =
    checked.counts.error + checked.counts.warning + checked.counts.hint - checked.problems.length;

  return (
    <>
      <div className="problems-tab-head">
        <span>
          {marked.length === 0 ? 'Nothing to fix' : `${String(marked.length)} to look at`}
          {hints.length > 0 && ` · ${String(checked.counts.hint)} hints`}
        </span>
        <button
          type="button"
          className="problems-checks-button"
          aria-label="Checks"
          title="Checks"
          aria-pressed={checksOpen}
          onClick={() => {
            setChecksOpen(!checksOpen);
          }}
        >
          <ChecksIcon />
        </button>
      </div>
      {checksOpen ? (
        <ChecksView checks={checks} onChecks={onChecks} />
      ) : (
        <>
          {checked.problems.length === 0 && <p className="problems-empty">Nothing to fix.</p>}
          <ul className="problems-list">
            {marked.map((problem, index) => (
              <ProblemRow
                key={listed(problem, index)}
                problem={problem}
                editing={editing}
                onPick={onPick}
                onTurnOff={turnOff}
              />
            ))}
          </ul>
          {hints.length > 0 && (
            <>
              <button
                type="button"
                className="problems-group"
                aria-expanded={hintsShown}
                onClick={() => {
                  setHintsOpen(!hintsShown);
                }}
              >
                Hints <span className="problems-group-count">{checked.counts.hint}</span>
              </button>
              {hintsShown && (
                <ul className="problems-list problems-hints">
                  {hints.map((problem, index) => (
                    <ProblemRow
                      key={listed(problem, index)}
                      problem={problem}
                      editing={editing}
                      onPick={onPick}
                      onTurnOff={turnOff}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
          {more > 0 && <p className="problems-empty">And {String(more)} more.</p>}
          {checked.ignored.length > 0 && (
            <>
              <button
                type="button"
                className="problems-group"
                aria-expanded={ignoredOpen}
                onClick={() => {
                  setIgnoredOpen(!ignoredOpen);
                }}
              >
                {checked.counts.ignored} ignored
              </button>
              {ignoredOpen && (
                <ul className="problems-list problems-ignored">
                  {checked.ignored.map((problem, index) => (
                    <ProblemRow
                      key={listed(problem, index)}
                      problem={problem}
                      editing={editing}
                      onPick={onPick}
                      onTurnOff={turnOff}
                      ignored
                    />
                  ))}
                </ul>
              )}
            </>
          )}
          <p className="problems-foot">
            Marks never block: draw on, fix when you like. Hints are advice, never drawn on the
            board. Notes, texts and free shapes are annotations and are not checked.
          </p>
        </>
      )}
    </>
  );
}
