// The changes of the variables pages' lines (docs/specs/variables-pages.md): each sent to the server as one step of the
// history, recorded at once, not once it is answered, so that Ctrl+Z pressed meanwhile undoes it; its undo sends back
// what the lines and sections were. A slider dragged is tried without writing, then written once on release. Apart from lines.ts, which the
// whiteboard's first script carries: fetched at the first change of a line.
import { hexOf } from '@applied/contracts/brick';
import { tryLines } from '../api/line-lookups.js';
import type { CasesChange, SectionChange, VariableSection } from '../api/lines.js';
import { saveLinks, saveVariables, type Variable, type VariableChange } from '../api/variables.js';
import {
  boardCases,
  boardSections,
  inputOf,
  keepLines,
  type LineActions,
  type LinesChange,
  type LinesHost,
} from './lines.js';
import { boardVariables } from './variables.js';

// What puts a line back as it is: its name, place, order, value or formula, unit and note
function restoreOf(line: Variable): VariableChange {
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
      back.form = line.form ?? 'both';
    }

    if (line.empty === true) {
      delete back.input;
      back.empty = true;
    } else if (line.formula !== undefined) {
      back.written = line.written === true;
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
function remadeOf(line: Variable): VariableChange {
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

// A change of a line less what a later one of the same line sets again
const without = (change: VariableChange, later: VariableChange): VariableChange =>
  Object.fromEntries(Object.entries(change).filter(([key]) => key === 'id' || !(key in later)));

/**
 * lineActionsOf
 *
 * Args:    host: the board's side
 * Returns: the actions of the variables pages
 */
export function lineActionsOf(host: LinesHost): LineActions {
  // What the server is asked, one at a time and in the order it was asked
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const asked = queue.then(work);
    queue = asked.catch(() => undefined);
    return asked;
  };

  // The changes asked for and not sent yet, in that order. The page that goes gets no more answers: each leaves at once
  // then, by a request that outlives it, and none after waits (docs/specs/live-layer.md, "The page goes")
  const waiting = new Set<LinesChange>();
  let leaving = false;
  const sendAtOnce = (): void => {
    const changes = [...waiting];
    waiting.clear();

    for (const [at, change] of changes.entries()) {
      const { deleted = [], sections = [], deletedSections = [], cases, fill } = change;
      // A line changed again since: only what it holds last, as the server may read these requests in another order
      const later = changes.slice(at + 1).flatMap((next) => next.lines ?? []);
      const lines = (change.lines ?? []).flatMap((line) => {
        const kept = later
          .filter(({ id }) => id !== undefined && id === line.id)
          .reduce<VariableChange>(without, line);
        return Object.keys(kept).some((key) => key !== 'id') ? [kept] : [];
      });

      if (
        lines.length + deleted.length + sections.length + deletedSections.length > 0 ||
        cases !== undefined
      ) {
        saveVariables(
          lines,
          deleted.map(({ id }) => id),
          { set: sections, delete: deletedSections.map(({ id }) => id) },
          cases ? [cases] : [],
          fill === true,
        ).catch(() => undefined);
      }
    }
  };
  window.addEventListener('pagehide', () => {
    leaving = true;
    sendAtOnce();
  });

  // A set sent, what it answered kept
  const send = async (
    lines: readonly VariableChange[],
    deleted: readonly number[],
    sections: readonly SectionChange[],
    deletedSections: readonly number[],
    cases: readonly CasesChange[],
    fill = false,
  ): Promise<{
    created: number[];
    filled: number[];
    createdSections: number[];
    links: unknown[];
  }> => {
    const saved = await saveVariables(
      lines,
      deleted,
      { set: sections, delete: deletedSections },
      cases,
      fill,
    );
    keepLines(saved);
    return saved;
  };

  const save = (change: LinesChange): Promise<readonly number[]> => {
    const lines = change.lines ?? [];
    const deleted = change.deleted ?? [];
    const sections = change.sections ?? [];
    const deletedSections = change.deletedSections ?? [];
    let made: { undo: () => Promise<unknown>; redo: () => Promise<unknown> } | undefined;

    waiting.add(change);

    if (leaving) {
      sendAtOnce();
      return Promise.resolve([]);
    }

    const asked = inTurn(async () => {
      // Sent already, the page about to go
      if (!waiting.delete(change)) {
        return [];
      }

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
        change.fill === true,
      );
      // The cases as they are now, those made with their ids
      const casesAfter = cases ? [casesBack(cases.page)] : [];
      const created = saved.created;
      const createdSections = saved.createdSections;
      // Made again with the ids they were given, so that what follows them still finds them
      const linesAgain = [
        ...saved.filled.flatMap((id) => {
          const line = boardVariables.byId(id);
          return line ? [remadeOf(line)] : [];
        }),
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
            [...new Set([...created, ...saved.filled, ...own])],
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
      return saved.filled;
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
