// The variables pages' sections and the changes of their lines (docs/specs/variables-pages.md,
// step 1): the sections the description gives, kept for the page as the variables are
// (variables.ts), and each change of the page sent to the server as one step of the project's
// history. A change is recorded at once, not once it is answered, so that Ctrl+Z pressed meanwhile
// undoes it; its undo sends back what the lines and sections were. A slider dragged is tried
// without writing (tryLines), then written once on release: one step.
//
// Kept small: the whiteboard's first script carries it, the page's own code is loaded with it.
import {
  tryLines,
  type ArrowLine,
  type CasesChange,
  type LineResult,
  type PageCase,
  type SectionChange,
  type VariableSection,
} from '../api/lines.js';
import { saveLinks, saveVariables, type Variable, type VariableChange } from '../api/variables.js';
import { asSeen } from './formula-pieces.js';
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
}

/**
 * LineActions
 *
 * Usage:  what the variables page does with its lines (engine.lines).
 */
export interface LineActions {
  /** A change sent, one step of the history; resolves once answered, rejects with its refusal. */
  save: (change: LinesChange) => Promise<void>;
  /** Values or formulas tried, in a case of their page, nothing written: the results they change. */
  trial: (
    lines: readonly { id: number; input: string }[],
    within?: number,
  ) => Promise<Map<number, LineResult>>;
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

/** A line's formula as it is read, without its "=" nor the signs its pieces hide. */
export const formulaOf = (line: Variable): string =>
  asSeen(line.typed?.replace(/^=\s*/u, '') ?? line.formula ?? '');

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
 * typedInput
 *
 * Args:    line: a variable; typed: what was typed in its cell of "Value or formula"; unit: the unit beside
 *          it, the one it has when left out
 * Returns: what to send for it: a number typed alone over a given value keeps that value's unit,
 *          anything else goes as typed
 * Purpose: the cell shows the number in a box with its unit beside, so typing 40 over "10 nF"
 *          means 40 nF; sending "40" alone would make it a plain number and break every formula
 *          that reads it.
 */
export function typedInput(
  line: Variable,
  typed: string,
  unit = line.formula === undefined ? (line.unit ?? '') : '',
): string {
  const text = typed.trim();

  if (
    line.kind === 'number' &&
    !text.startsWith('=') &&
    unit.trim() !== '' &&
    BARE_NUMBER.test(text)
  ) {
    return `${text} ${unit.trim()}`;
  }

  return text;
}

/**
 * apart
 *
 * Args:    input: a value as its cell takes it, "10 nF"
 * Returns: its number and its unit, "" for none; a formula whole
 */
export function apart(input: string): { number: string; unit: string } {
  const [, number, unit] = /^([-+\u2212]?[\d.,]+(?:[eE][-+]?\d+)?) (\S.*)$/u.exec(input) ?? [];
  return number === undefined || unit === undefined
    ? { number: input, unit: '' }
    : { number, unit };
}

// What puts a line back as it is: its name, place, order, value or formula, unit and note
export function restoreOf(line: Variable): VariableChange {
  const back: VariableChange = {
    id: line.id,
    name: line.name,
    ord: line.ord,
    note: line.note ?? null,
  };

  if (line.section !== undefined) {
    back.section = line.section;
  }

  if (line.title !== undefined) {
    back.title = line.title;
  }

  // A copy's line says which it follows: given back whole, where a change of its name is refused
  if (line.source !== undefined) {
    back.source = line.source;
  }

  if (line.kind === 'textStyle') {
    back.value = line.style ?? { font: 0, size: 16, lineHeight: 0 };
  } else if (line.kind === 'colour') {
    back.value = hexOf(line.rgba ?? 0xff);
    back.dark = line.dark === undefined ? null : hexOf(line.dark);
  } else {
    back.input = inputOf(line);
    back.unit = line.unit ?? null;

    if (line.kind === 'number') {
      back.loose = line.loose === true;
    }
  }

  return back;
}

// The marks of a line and its tolerance, those of them a change touches
function marksOf(line: Variable, change: VariableChange): VariableChange {
  return {
    ...('tolerance' in change ? { tolerance: line.tolerance ?? null } : {}),
    ...('part' in change ? { part: line.part ?? null } : {}),
    ...('given' in change ? { given: line.given ?? null } : {}),
    ...('perArrow' in change ? { perArrow: line.perArrow === true } : {}),
  };
}

// A page's cases as they are set back
const casesBack = (page: number): CasesChange => ({
  page,
  cases: boardCases
    .all()
    .filter((one) => one.page === page)
    .map(({ id, name, inUse, values }) => ({ id, name, inUse, values })),
});

// A line made again as it was before its deletion: its id, kind, page and colour kept
export function remadeOf(line: Variable): VariableChange {
  return {
    ...restoreOf(line),
    kind: line.kind,
    ...(line.home === undefined ? {} : { home: line.home }),
    ...(line.colour === undefined ? {} : { colour: line.colour }),
    ...(line.page === undefined ? {} : { page: line.page }),
    ...(line.tolerance === undefined ? {} : { tolerance: line.tolerance }),
    ...(line.part === undefined ? {} : { part: line.part }),
    ...(line.given === undefined ? {} : { given: line.given }),
    ...(line.perArrow === undefined ? {} : { perArrow: line.perArrow }),
  };
}

// What puts a section back as it is
const sectionBack = (section: VariableSection): SectionChange => ({
  id: section.id,
  page: section.page,
  title: section.title,
  ord: section.ord,
  calculation: section.calculation,
  prefabs: section.prefabs,
  ...(section.copyOf === undefined ? {} : { copyOf: section.copyOf }),
});

/**
 * lineActions
 *
 * Args:    host: the board's side
 * Returns: the actions of the variables pages
 */
export function lineActions(host: LinesHost): LineActions {
  // What the server is asked, one at a time and in the order it was asked
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const asked = queue.then(work);
    queue = asked.catch(() => undefined);
    return asked;
  };

  // A set sent, what it answered kept
  const send = async (
    lines: readonly VariableChange[],
    deleted: readonly number[],
    sections: readonly SectionChange[],
    deletedSections: readonly number[],
    cases: readonly CasesChange[],
  ): Promise<{ created: number[]; createdSections: number[]; links: unknown[] }> => {
    const saved = await saveVariables(
      lines,
      deleted,
      { set: sections, delete: deletedSections },
      cases,
    );
    keepLines(saved);
    return saved;
  };

  const save = (change: LinesChange): Promise<void> => {
    const lines = change.lines ?? [];
    const deleted = change.deleted ?? [];
    const sections = change.sections ?? [];
    const deletedSections = change.deletedSections ?? [];
    let made: { undo: () => Promise<unknown>; redo: () => Promise<unknown> } | undefined;

    const asked = inTurn(async () => {
      // What the lines and sections changed were
      const before = lines.flatMap((line) => {
        const known = line.id === undefined ? undefined : boardVariables.byId(line.id);
        return known ? [{ ...restoreOf(known), ...marksOf(known, line) }] : [];
      });
      // A page's cases with the values its lines hold, which a change of the one in use replaces
      const { cases } = change;
      const casesBefore = cases ? [casesBack(cases.page)] : [];

      for (const id of new Set(
        [...(cases?.cases ?? []), ...(casesBefore[0]?.cases ?? [])].flatMap(({ values }) =>
          Object.keys(values).map(Number),
        ),
      )) {
        const known = boardVariables.byId(id);

        if (known && !before.some((line) => line.id === id)) {
          before.push(restoreOf(known));
        }
      }

      const sectionsBefore = sections.flatMap((section) => {
        const known = section.id === undefined ? undefined : boardSections.byId(section.id);
        return known ? [sectionBack(known)] : [];
      });
      const saved = await send(
        lines,
        deleted.map((line) => line.id),
        sections,
        deletedSections.map((section) => section.id),
        cases ? [cases] : [],
      );
      // The cases as they are now, those made with their ids
      const casesAfter = cases ? [casesBack(cases.page)] : [];
      const created = saved.created;
      const createdSections = saved.createdSections;
      // Made again with the ids they were given, so that what follows them still finds them
      const linesAgain = [
        ...lines.filter((line) => line.id !== undefined),
        ...lines
          .filter((line) => line.id === undefined)
          .flatMap((line, at) => {
            const id = created[at];
            return id === undefined ? [] : [{ ...line, id }];
          }),
      ];
      const sectionsAgain = [
        ...sections.filter((section) => section.id !== undefined),
        ...sections
          .filter((section) => section.id === undefined)
          .flatMap((section, at) => {
            const id = createdSections[at];
            return id === undefined ? [] : [{ ...section, id }];
          }),
      ];
      const cut = saved.links;
      // A copy placed has lines of its own, made with it: taken away with it
      const own = boardVariables
        .all()
        .filter((line) => line.section !== undefined && createdSections.includes(line.section))
        .map((line) => line.id);
      const ownLines = own.flatMap((id) => {
        const line = boardVariables.byId(id);
        return line?.source === undefined ? [] : [remadeOf(line)];
      });

      made = {
        undo: async () => {
          await send(
            [...before, ...deleted.map(remadeOf)],
            [...new Set([...created, ...own])],
            [...sectionsBefore, ...deletedSections.map(sectionBack)],
            createdSections,
            casesBefore,
          );

          if (cut.length > 0) {
            await saveLinks(cut as Parameters<typeof saveLinks>[0]);
          }
        },
        redo: () =>
          send(
            [...linesAgain, ...ownLines],
            deleted.map((line) => line.id),
            sectionsAgain,
            deletedSections.map((section) => section.id),
            casesAfter,
          ),
      };
    });
    const turn = (way: 'undo' | 'redo') => (): void => {
      void inTurn(async () => {
        await made?.[way]();
      }).catch((error: unknown) => {
        host.notice(error instanceof Error ? error.message : 'The variables were not kept.');
      });
    };
    const step = { undo: turn('undo'), redo: turn('redo') };
    host.record(step);
    // Recorded at once, in the order typed; one refused did nothing, and leaves no step
    asked.catch(() => {
      host.forget(step);
    });

    return asked;
  };

  return {
    save,
    trial: (lines, within) => tryLines(lines, within),
  };
}
