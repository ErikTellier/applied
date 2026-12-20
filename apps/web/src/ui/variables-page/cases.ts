// The cases of a variables page (docs/specs/variables-pages.md, items 20 and 21), apart from React so that
// they are tested alone: one added, named, used or taken away, and a value changed in one. A value is the
// same in all until then: it has a place in `values` only where the cases differ. The case in use is the one
// the lines hold, which the rest of the project reads. Each action gives the page's cases whole, sent as one
// step.
import type { CasesChange, PageCase } from '../../api/lines.js';
import type { Variable, VariableChange } from '../../api/variables.js';
import { inputOf } from '../../board/lines.js';

/** The most cases a page has. */
export const MAX_CASES = 8;

/**
 * CasesStep
 *
 * Usage:  what an action sends: the page's cases, and the lines whose value is no longer a case's.
 */
export interface CasesStep {
  cases: CasesChange;
  lines?: VariableChange[];
}

type Case = CasesChange['cases'][number];

const bare = ({ id, name, inUse, values }: PageCase): Case => ({ id, name, inUse, values });

/**
 * caseInput
 *
 * Args:    line: a value given; of: a case of its page
 * Returns: its value there, as its cell takes it: "10 mm"
 */
export function caseInput(line: Variable, of: PageCase): string {
  return of.values[String(line.id)] ?? inputOf(line);
}

/**
 * freeCaseName
 *
 * Args:    names: those of the page's cases
 * Returns: the first "Case n" none has
 */
export function freeCaseName(names: readonly string[]): string {
  let at = 1;

  while (names.includes(`Case ${String(at)}`)) {
    at += 1;
  }

  return `Case ${String(at)}`;
}

/**
 * addCase
 *
 * Args:    page: a variables page's id; cases: its own
 * Returns: them with one more, whose values are those in use; a page without any has two, the first in
 *          use. Undefined when it has the most it may
 */
export function addCase(page: number, cases: readonly PageCase[]): CasesStep | undefined {
  if (cases.length >= MAX_CASES) {
    return undefined;
  }

  if (cases.length === 0) {
    return {
      cases: {
        page,
        cases: [
          { name: 'Case 1', inUse: true, values: {} },
          { name: 'Case 2', inUse: false, values: {} },
        ],
      },
    };
  }

  const used = cases.find(({ inUse }) => inUse) ?? cases[0];
  const name = freeCaseName(cases.map((one) => one.name));

  return {
    cases: {
      page,
      cases: [...cases.map(bare), { name, inUse: false, values: { ...used?.values } }],
    },
  };
}

/**
 * useCase
 *
 * Args:    page, cases: the page's; id: a case
 * Returns: them with that one in use
 */
export function useCase(page: number, cases: readonly PageCase[], id: number): CasesStep {
  return {
    cases: { page, cases: cases.map((one) => ({ ...bare(one), inUse: one.id === id })) },
  };
}

/**
 * renameCase
 *
 * Args:    page, cases: the page's; id: a case; name: its new one
 * Returns: them, undefined for a name that is empty, the same or another's
 */
export function renameCase(
  page: number,
  cases: readonly PageCase[],
  id: number,
  name: string,
): CasesStep | undefined {
  const given = name.trim().slice(0, 40);

  return given === '' || cases.some((one) => one.name === given)
    ? undefined
    : {
        cases: {
          page,
          cases: cases.map((one) => ({ ...bare(one), ...(one.id === id ? { name: given } : {}) })),
        },
      };
}

/**
 * removeCase
 *
 * Args:    page, cases: the page's; id: a case
 * Returns: the others; the case in use taken away leaves the first in use, and one left alone is no case:
 *          the lines take its values
 */
export function removeCase(page: number, cases: readonly PageCase[], id: number): CasesStep {
  const left = cases.filter((one) => one.id !== id);
  const [first] = left;

  if (left.length < 2) {
    return {
      cases: { page, cases: [] },
      lines: Object.entries(first?.values ?? {}).map(([line, input]) => ({
        id: Number(line),
        input,
      })),
    };
  }

  const used = left.some(({ inUse }) => inUse) ? undefined : first?.id;

  return {
    cases: {
      page,
      cases: left.map((one) => ({ ...bare(one), inUse: one.inUse || one.id === used })),
    },
  };
}

/**
 * setIn
 *
 * Args:    page, cases: the page's; line: a value given; id: a case; input: its value there from now on
 * Returns: them: the others keep the value they had, and a value the same in all has no place of its own
 *          any more
 */
export function setIn(
  page: number,
  cases: readonly PageCase[],
  line: Variable,
  id: number,
  input: string,
): CasesStep {
  const key = String(line.id);
  const next = cases.map((one) => ({
    ...bare(one),
    values: { ...one.values, [key]: one.id === id ? input : caseInput(line, one) },
  }));
  const same = next.every((one) => one.values[key] === input);

  return {
    cases: {
      page,
      cases: same
        ? next.map((one) => ({
            ...one,
            values: Object.fromEntries(Object.entries(one.values).filter(([at]) => at !== key)),
          }))
        : next,
    },
    ...(same ? { lines: [{ id: line.id, input }] } : {}),
  };
}

/**
 * differs
 *
 * Args:    cases: the page's; id: a case
 * Returns: whether deleting it loses a value that no other case has
 */
export function differs(cases: readonly PageCase[], id: number): boolean {
  const gone = cases.find((one) => one.id === id);

  return Object.entries(gone?.values ?? {}).some(([line, value]) =>
    cases.every((one) => one.id === id || one.values[line] !== value),
  );
}
