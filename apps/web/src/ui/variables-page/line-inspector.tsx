// The inspector of a variables page's line (docs/specs/variables-pages.md, items 7 to 9 and 11): its
// formula and result, "Try a range" (the curve against a value it depends on, with the slider), a
// test over a range as a grid of its cases, "Depends on" and "Used by". The page (variables-page.tsx)
// gives it the line selected and what it needs to go to a name or change a value; the curve is asked
// of the server, whose engine calculates the page, so that the two cannot disagree.
//
// This file is the contract between the page and its inspector; the inspector itself fills it.
import type { ReactElement } from 'react';
import type { NotebookPage } from '../../api/notebook.js';
import type { VariableSection } from '../../api/lines.js';
import type { Variable } from '../../api/variables.js';

/**
 * LineInspectorProps
 *
 * Usage:  line: the line selected; lines: every variable of the project (with their results);
 * sections and pages: to name where a line is; onGo: selects a line, opening its page when it is on
 * another; onSet: a value given changed by the slider, `final` false while it is dragged (a trial,
 * nothing written) and true on release (one step of the history); onSelectUses: selects the objects
 * that follow a line, on their page.
 */
export interface LineInspectorProps {
  line: Variable;
  lines: readonly Variable[];
  sections: readonly VariableSection[];
  pages: readonly NotebookPage[];
  onGo: (id: number) => void;
  onSet: (id: number, input: string, final: boolean) => void;
  onSelectUses: (variable: number) => void;
}

/**
 * LineInspector
 *
 * Args:    props: LineInspectorProps
 * Returns: the inspector of the line selected
 */
export function LineInspector({ line }: LineInspectorProps): ReactElement {
  return (
    <aside className="line-inspector" aria-label="Line">
      <h2>{line.line ?? line.name}</h2>
      {line.formula && <p className="line-inspector-formula">{line.formula}</p>}
      {line.result?.text && <p className="line-inspector-result">{line.result.text}</p>}
    </aside>
  );
}
