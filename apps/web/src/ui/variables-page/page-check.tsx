// "Check this page", over a variables page's inspector (the design page's use case: a design system
// or a set of theorems checked in one press): every test of the page run, how many hold said, and
// the failing ones listed with why, each a button that goes to its line. Once pressed the list
// follows the page, so a test mended leaves it as soon as it holds. The tests' results are the
// server's, calculated again at every change, so the check reads them (line-deps.ts, checkPage).
import { useState, type ReactElement } from 'react';

import type { Variable } from '../../api/variables.js';
import { checkPage } from './line-deps.js';
import { nameOf } from '../../board/lines.js';

/**
 * PageCheckProps
 *
 * Usage:  lines: the page's lines, in the page's order; onGo: selects a line of the page.
 */
export interface PageCheckProps {
  lines: readonly Variable[];
  onGo: (id: number) => void;
}

/**
 * PageCheck
 *
 * Args:    props: PageCheckProps
 * Returns: the button, and once pressed what the check found
 */
export function PageCheck({ lines, onGo }: PageCheckProps): ReactElement {
  const [open, setOpen] = useState(false);
  const check = open ? checkPage(lines) : undefined;

  return (
    <section className="page-check" aria-label="Check this page">
      <button
        type="button"
        className="page-check-button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? 'Hide the check' : 'Check this page'}
      </button>
      {check && (
        <div role="status" className="page-check-found">
          <p className="page-check-summary" data-holds={check.failing.length === 0}>
            {summary(check.tests, check.failing.length)}
          </p>
          {check.failing.length > 0 && (
            <ul className="page-check-failing">
              {check.failing.map(({ line, why }) => (
                <li key={line.id}>
                  <button
                    type="button"
                    className="line-inspector-name"
                    title={`Go to ${nameOf(line)}`}
                    onClick={() => {
                      onGo(line.id);
                    }}
                  >
                    {nameOf(line)}
                  </button>
                  <span>{why}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

// What the check found, in words
function summary(tests: number, failing: number): string {
  if (tests === 0) {
    return 'This page has no tests yet.';
  }

  if (failing === 0) {
    return tests === 1 ? 'Its test holds.' : `All ${String(tests)} tests hold.`;
  }

  return `${String(failing)} of ${String(tests)} ${tests === 1 ? 'test fails' : 'tests fail'}:`;
}
