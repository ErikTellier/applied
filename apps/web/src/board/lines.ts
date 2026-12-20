// The variables pages' sections and the changes of their lines (docs/specs/variables-pages.md,
// step 1): the sections the description gives, kept for the page as the variables are
// (variables.ts), and what their cells show and take. Each change of the page is sent by line-actions.ts.
//
// Kept small: the whiteboard's first script carries it, the page's own code is loaded with it.
import type {
  ArrowLine,
  CasesChange,
  PageCase,
  SectionChange,
  TriedLine,
  VariableSection,
} from '../api/lines.js';
import type { TrialResults } from '../api/line-lookups.js';
import type { Variable, VariableChange } from '../api/variables.js';
import type { Undoable } from './history.js';
import { boardVariables } from './variables.js';
import { hexOf } from '@applied/contracts/brick';

/**
 * Kept
 *
 * Usage:  a list the server keeps, as the page knows it, for the components (subscribe, all).
 */
export class Kept<T> {
  protected list: readonly T[] = [];
  private readonly listeners = new Set<() => void>();

  /**
   * set
   *
   * Args:    list: the description's, or an answer's
   * Returns: nothing; the components told when it changed
   */
  set(list: readonly T[]): void {
    if (
      list === this.list ||
      (list.length === 0 && this.list.length === 0) ||
      JSON.stringify(list) === JSON.stringify(this.list)
    ) {
      return;
    }

    this.list = list;

    for (const listener of this.listeners) {
      listener();
    }
  }

  /** All of it, the same list until something changes. */
  all(): readonly T[] {
    return this.list;
  }

  /**
   * subscribe
   *
   * Args:    listener: called when the sections change
   * Returns: what stops it
   */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The list as a component reads it (useSyncExternalStore). */
  readonly get = (): readonly T[] => this.list;
}

/**
 * SectionsList
 *
 * Usage:  the variables pages' sections, by page then order, and those of the copies of calculations.
 */
export class SectionsList extends Kept<VariableSection> {
  /** A section, undefined when there is none. */
  byId(id: number): VariableSection | undefined {
    return this.list.find((section) => section.id === id);
  }

  /** The copy of a calculation a block shows. */
  ofBrick(brick: number | undefined): VariableSection | undefined {
    return brick === undefined
      ? undefined
      : this.list.find((section) => section.copyOf !== undefined && section.brick === brick);
  }
}

/**
 * ArrowLines
 *
 * Usage:  what the arrows carry (docs/specs/formulas.md, step 4); `knew` says of an arrow gone since
 *         whether it carried something, for the undo that makes it again.
 */
export class ArrowLines extends Kept<ArrowLine> {
  private readonly known = new Set<number>();

  override set(list: readonly ArrowLine[]): void {
    super.set(list);

    for (const { arrow } of list) {
      this.known.add(arrow);
    }
  }

  /** What an arrow carries, undefined for nothing. */
  byId(arrow: number | undefined): ArrowLine | undefined {
    return arrow === undefined ? undefined : this.list.find((one) => one.arrow === arrow);
  }

  knew(arrow: number): boolean {
    return this.known.has(arrow);
  }
}

/** The project's variables sections: one board is open at a time. */
export const boardSections = new SectionsList();

/** What the arrows carry, and the variables pages' cases. */
export const boardArrows = new ArrowLines();
export const boardCases = new Kept<PageCase>();

/**
 * keepLines
 *
 * Args:    saved: an answer's variables, sections, arrows and cases
 * Purpose: what the page knows of them, replaced whole
 */
export function keepLines(saved: {
  variables: readonly Variable[];
  sections: readonly VariableSection[];
  arrows: readonly ArrowLine[];
  cases: readonly PageCase[];
}): void {
  boardSections.set(saved.sections);
  boardCases.set(saved.cases);
  boardVariables.set(saved.variables);
  boardArrows.set(saved.arrows);
}

/**
 * LinesHost
 *
 * Usage:  what the lines' changes need of the board: the history, and a message shown.
 */
export interface LinesHost {
  record: (step: Undoable) => void;
  forget: (step: Undoable) => void;
  notice: (message: string) => void;
}

/**
 * LinesChange
 *
 * Usage:  one change of a variables page, one step: lines made or changed, lines deleted, sections
 * made or changed, empty sections deleted, and a page's cases set whole.
 */
export interface LinesChange {
  lines?: readonly VariableChange[];
  deleted?: readonly Variable[];
  sections?: readonly SectionChange[];
  deletedSections?: readonly VariableSection[];
  cases?: CasesChange;
  /** Whether the letters of its formulas that nobody has made become values to fill, above each. */
  fill?: boolean;
}

/**
 * LineActions
 *
 * Usage:  what the variables page does with its lines (engine.lines).
 */
export interface LineActions {
  /** A change sent, one step of the history; resolves once answered with the values to fill it made,
   * rejects with its refusal. */
  save: (change: LinesChange) => Promise<readonly number[]>;
  /** Values or formulas tried, in a case of their page, nothing written: the results they change. */
  trial: (lines: readonly TriedLine[], within?: number) => Promise<TrialResults>;
}

/**
 * inputOf
 *
 * Args:    line: a variable
 * Returns: what its cell of "Value or formula" shows to be changed: "10 nF", "= Rf * C", "#FF6B3D"
 */
export function inputOf(line: Variable): string {
  if (line.input !== undefined) {
    return line.input;
  }

  if (line.formula !== undefined) {
    return `= ${line.formula}`;
  }

  if (line.kind === 'colour') {
    const light = hexOf(line.rgba ?? 0xff);
    return line.dark === undefined || line.dark === line.rgba
      ? light
      : `${light} / ${hexOf(line.dark)}`;
  }

  if (line.kind === 'number') {
    const number = String(line.number ?? 0);
    return line.unit ? `${number} ${line.unit}` : number;
  }

  return '';
}

/**
 * fieldOf
 *
 * Args:    line: a variable
 * Returns: what a field shows to change it: as inputOf, with ";" between values and the names that say
 *          nothing as pieces
 */
export const fieldOf = (line: Variable): string => line.typed ?? inputOf(line);

/**
 * nameOf
 *
 * Args:    line: a variable
 * Returns: what it is called: the title a person gave it, its own name, or for a block without any what it
 *          shows ("36")
 */
export const nameOf = (line: Variable): string =>
  line.title === undefined
    ? (line.line ?? line.name)
    : line.title || (line.result?.text ?? line.input ?? line.name);

// A number alone, as typed in a value's box: "12", "-0.5", "1,5", "2e3"
export const BARE_NUMBER = /^[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?$/;

/**
 * lineActions
 *
 * Args:    host: the board's side
 * Returns: the actions of the variables pages, their code (line-actions.ts) fetched at the first one
 */
export function lineActions(host: LinesHost): LineActions {
  let code: Promise<LineActions> | undefined;
  const actions = (): Promise<LineActions> =>
    (code ??= import('./line-actions.js').then((file) => file.lineActionsOf(host)));

  return {
    save: async (change) => (await actions()).save(change),
    trial: async (lines, within) => (await actions()).trial(lines, within),
  };
}
