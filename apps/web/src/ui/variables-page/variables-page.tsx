// A variables page (docs/specs/variables-pages.md, items 2 to 6, 12 and 13): its sections, each a
// table of lines with the columns Name, Value or formula, Result and Note, and the field at its end
// that adds one; the line selected's inspector beside them (line-inspector.tsx). It is HTML, loaded
// with the first variables page opened, so that a whiteboard's first script does not carry it.
//
// A given value is in a box with its unit beside, a formula is text with its names in blue, a
// result is bold, a test True or False on green or red, a colour its two swatches. The keyboard goes
// as in a spreadsheet: the arrows between the cells, Enter to change one, Tab to the next, Escape to
// give up, Delete to delete the lines selected, Ctrl+C and Ctrl+V to copy and paste them as text.
// Lines and sections are put in order by a drag, a line to another section the same way. Each
// change is one step of the project's history (board/lines.ts); a value being typed is tried, so
// that its results show before it is kept.
//
// A line typed in the field at the end of a section is taken at once: the field is emptied and the
// line shown as being added until the server answers, so that lines typed one after the other
// fast are all kept, in order; one refused is said, and put back in the field when it is empty.
//
// A long page holds only the rows in view (cells.ts, rowsInView), with the height of the others
// standing for them, so that a page of 1 000 lines opens as fast as a short one. Each row drawn is
// measured, the others are guessed; the cursor's row, the one being changed and the one dragged are
// drawn wherever they are, so that the keyboard, a field and a drag outlive a scroll.
//
// A page with cases has a column a case in place of the value and the result (cases.ts): a formula is
// read under its name, its results side by side. A section may be a calculation (docs/specs/formulas.md,
// step 4), placed from its head; a copy of one is folded to its inputs and its results; a section may
// show the project's prefabs.
import { typedInput, apart, formulaOf } from '../../board/line-cells.js';
import { rangeWords } from '../../api/line-lookups.js';
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import { hexOf } from '@applied/contracts/brick';
import type { TrialResults } from '../../api/line-lookups.js';
import {
  resultWords,
  waiting,
  type LineResult,
  type PageCase,
  type VariableSection,
} from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Prefab, PrefabList } from '../../api/prefabs.js';
import type { Variable, VariableChange } from '../../api/variables.js';
import { inked, nameColour, namesOn } from '../../board/formula-names.js';
import {
  boardCases,
  boardSections,
  inputOf,
  type LineActions,
  nameOf,
  fieldOf,
} from '../../board/lines.js';
import { askedLine, onLineAsked } from '../../board/variables-home.js';
import { boardVariables } from '../../board/variables.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import { MoreDotsIcon } from '../shell/selection-icons.js';
import { CasesBar, CasesIcon } from './cases-bar.js';
import { addCase, caseInput, setIn } from './cases.js';
import { ColumnEdges } from './column-edges.js';
import {
  columnsIn,
  fittedWidths,
  keepWidths,
  keptWidths,
  type HandWidths,
} from './column-widths.js';
import {
  caseOf,
  columnsOf,
  formulaTokens,
  linesText,
  moveCursor,
  readPasted,
  refusalWords,
  rowsInView,
  type Column,
  type Cursor,
} from './cells.js';
import { FormulaField } from './formula-field.js';
import { once } from './once.js';
import { SetView } from './set-formula.js';
import { useDrawn, useSets } from './use-sets.js';
import { usePagePointing, type PagePointing } from './page-pointing.js';
import { choicesOf, type Choice } from './proposals.js';
import { UnitField } from './unit-field.js';
import { LineInspector, type LineInspectorProps } from './line-inspector.js';
import { literalList, listInput, pastedColumn } from './list-column.js';
import { ListEditor, ListValue, Spark } from './list-view.js';
import { InspectorButton } from '../shell/panel-buttons.js';
import { LineBar } from './line-bar.js';
import { MoveToIcon, PlaceIcon, SectionPrefabs } from './section-prefabs.js';
import './variables-page.css';

/**
 * VariablesPageProps
 *
 * Usage:  page: the variables page shown; pages: every page of the project; actions: the lines'
 * changes (engine.lines); onUndo, onRedo: the project's history; onGoLine: a line of
 * another page shown there;
 * onSelectUses: the objects that follow a line opened on their page and selected; hand: the calculation
 * in hand, a copy of it placed on the next whiteboard or here, and how it is taken, or lines put on the last
 * whiteboard; prefabs: the
 * project's, the one in hand, how one is taken and how its original is shown; panel: that of the line
 * selected, closed until it is asked for (docs/specs/one-simple-app.md, item 6).
 */
export interface VariablesPageProps {
  page: NotebookPage;
  pages: readonly NotebookPage[];
  actions: LineActions;
  onUndo: () => void;
  onRedo: () => void;
  onGoLine: (id: number) => void;
  onSelectUses: LineInspectorProps['onSelectUses'];
  hand: {
    section: VariableSection | undefined;
    take: (section: VariableSection | undefined) => void;
    takeLines: (lines: readonly Variable[], move: boolean) => void;
  };
  /** The panel of the line selected: whether it is shown, and what hides it. */
  panel: { shown: boolean; onHide: () => void };
  prefabs: {
    list: PrefabList | undefined;
    placing: number | undefined;
    onGo: (prefab: Prefab) => void;
    onPlace: (prefab: number | undefined) => void;
  };
}

// A row of the page: a line and its section
interface Row {
  line: Variable;
  section: VariableSection;
}

// The cell being changed, and what is typed in it, a value's unit beside it; typedOver: started by a key typed over what it held, so
// that the next one comes after it
interface Editing {
  id: number;
  column: Column;
  text: string;
  unit: string;
  typedOver: boolean;
}

// A section by its id, or by its title for one that a page without any is offered (the first line typed
// makes them all)
type Place = number | string;

// A line typed in a field and sent, shown until the server answers
interface Adding {
  key: number;
  section: Place;
  text: string;
}

// The sections a page without any is offered (docs/specs/formulas-for-people.md, item 48), with what their
// fields say is typed there: the kind is read from it, never asked
const OFFERED = [
  { title: 'Constants', hint: 'name = value, for example rho = 1000 kg/m³' },
  { title: 'Sizes', hint: 'name = value, for example large = unit * 4' },
  { title: 'Colours', hint: 'name = #rrggbb' },
] as const;
const hintOf = (title: string): string =>
  OFFERED.find((one) => one.title === title)?.hint ?? 'name = value or formula, or a test';

// The part of the page in view, from the top of its scrolled content, each section's first row
// there, and the heights of the rows measured, by line
interface Frame {
  top: number;
  bottom: number;
  starts: ReadonlyMap<number, number>;
  heights: ReadonlyMap<number, number>;
}

// A row not yet drawn is guessed this high (a given value's box, its padding and border); the
// rest of a section and the page's head are guessed too, until they are measured
const ROW_GUESS = 43;
const HEAD_GUESS = 100;
const SECTION_GUESS = 90;
// The view is widened by this much on each side, and moved in steps, so that a scroll draws again
// only every STEP pixels and a row is there before it is seen. The first frame of a page draws
// only what is in view, the rows around it come right after it is painted: the page opens sooner.
const STEP = 240;
const OVERSCAN = 480;

const sameMap = (a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): boolean =>
  a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);

// Whether a cell has a place for a unit: a number's, while no formula is typed in it
const takesUnit = (line: Variable, text: string): boolean =>
  line.kind === 'number' && !text.trimStart().startsWith('=');

// A field's own key in the page's drafts
const draftKey = (section: Place): string =>
  typeof section === 'string' ? `offered-${section}` : `section-${String(section)}`;

// The row of the line asked for from another page, taken once
function takeAsked(rows: readonly Row[]): number {
  const asked = askedLine();
  return Math.max(
    0,
    rows.findIndex((row) => row.line.id === asked),
  );
}

const byOrder = <T extends { ord: number; id: number }>(a: T, b: T): number =>
  a.ord - b.ord || a.id - b.id;

const subscribeLines = (listener: () => void): (() => void) => boardVariables.subscribe(listener);
const subscribeSections = (listener: () => void): (() => void) => boardSections.subscribe(listener);

/**
 * VariablesPage
 *
 * Args:    props: VariablesPageProps
 * Returns: the page's sections and lines, and the line selected's inspector
 */
export function VariablesPage({
  page,
  pages,
  actions,
  onUndo,
  onRedo,
  onSelectUses,
  onGoLine,
  hand,
  panel,
  prefabs,
}: VariablesPageProps): ReactElement {
  const lines = useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const allSections = useSyncExternalStore(subscribeSections, () => boardSections.all());
  const sections = useMemo(
    () => allSections.filter((section) => section.page === page.id).sort(byOrder),
    [allSections, page.id],
  );
  const allCases = useSyncExternalStore(boardCases.subscribe, boardCases.get);
  const cases = useMemo(() => allCases.filter((one) => one.page === page.id), [allCases, page.id]);
  const columns = useMemo(() => columnsOf(cases.map(({ id }) => id)), [cases]);
  // Each section's rows, in order, and the page's rows, every section's one after the other
  const bySection = useMemo(() => {
    const own = new Map<number, Variable[]>(sections.map((section) => [section.id, []]));

    for (const line of lines) {
      if (line.section !== undefined) {
        own.get(line.section)?.push(line);
      }
    }

    return new Map(
      sections.map((section): [number, Row[]] => [
        section.id,
        (own.get(section.id) ?? [])
          .filter((line) => section.copyOf === undefined || line.part !== 'step')
          .sort(byOrder)
          .map((line) => ({ line, section })),
      ]),
    );
  }, [lines, sections]);
  const rows = useMemo<Row[]>(
    () => sections.flatMap((section) => bySection.get(section.id) ?? []),
    [bySection, sections],
  );
  // Asked for by what types or points at a formula alone (once.ts): every name a formula may read, and the totals of the arrows where a calculation is written
  const names = useMemo(
    () => once(() => namesOn(page.id, lines, pages, allSections)),
    [allSections, lines, page.id, pages],
  );
  const totals = sections.some(({ calculation }) => calculation);
  const choices = useMemo(
    () =>
      once((): readonly Choice[] => [
        ...choicesOf(names(), page.id, pages),
        ...(totals
          ? [
              { name: 'arriving', note: 'The total of its arrows in' },
              { name: 'leaving', note: 'The total of its arrows out' },
            ]
          : []),
      ]),
    [names, page.id, pages, totals],
  );

  const [cursor, setCursor] = useState<Cursor>(() => ({ row: takeAsked(rows), column: 1 }));
  // The list being edited as a column, by its line (docs/specs/plots-and-algebra.md, item 24)
  const [listEdited, setListEdited] = useState<number | undefined>(undefined);
  const [anchor, setAnchor] = useState<number | undefined>(undefined);
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  // The same at once: Enter keeps a cell, then its field is left as it goes, which keeps nothing again
  const editingNow = useRef(editing);
  useLayoutEffect(() => {
    editingNow.current = editing;
  }, [editing]);
  // The field at the end of a section that Ctrl+Z gave its text back to, by draftKey: it takes the keyboard
  const [taken, setTaken] = useState<string | undefined>(undefined);
  // All but the line being changed: a formula that reads itself never ends
  const editedId = editing?.id;
  const cellChoices = useMemo(
    () =>
      once(() =>
        choices().filter(
          ({ name }) => editedId === undefined || names().get(name)?.id !== editedId,
        ),
      ),
    [choices, editedId, names],
  );
  // Whether a formula is being typed, in place of a value or not: what it gives is shown as it is typed
  const calculates = editing?.text.trimStart().startsWith('=') === true;
  // The formula typed, in a cell or at the end of a section: the lines it reads have its names' colours
  const [addingIt, setAddingIt] = useState<string | undefined>(undefined);
  const read = calculates ? editing.text : addingIt;
  const colours = useMemo(
    () =>
      new Map(
        (read?.includes('=') ? inked(read, names()) : []).flatMap(({ line, rank }) =>
          line === undefined ? [] : [[line.id, nameColour(rank ?? 0)] as const],
        ),
      ),
    [names, read],
  );
  const pointing = usePagePointing(rows, names, editedId);
  const sets = useSets(page.id, lines);
  const [trial, setTrial] = useState<TrialResults>(new Map());
  // What the trial is of, so that a fault is only that of what is typed now; and whether one may be said
  const [trialOf, setTrialOf] = useState<string | undefined>(undefined);
  const [settled, setSettled] = useState(true);
  // What Escape just gave up, for the Ctrl+Z that comes right after
  const dropped = useRef<Editing | { section: Place; text: string } | undefined>(undefined);
  // The case the trial is of, undefined for the one in use
  const [trialIn, setTrialIn] = useState<number | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // The first line typed in a section offered made it: its field takes the keyboard on
  const [followed, setFollowed] = useState<string | undefined>(undefined);
  const [menu, setMenu] = useState<
    { x: number; y: number; label: string; entries: MenuEntry[] } | undefined
  >(undefined);
  // The columns: what they hold, the widths set by hand, and the room there is
  const [byHand, setByHand] = useState<HandWidths>(() => keptWidths(page.id));
  const [room, setRoom] = useState(0);
  const fitted = useMemo(() => fittedWidths(rows.map(({ line }) => line)), [rows]);
  const laid = columnsIn(room, fitted, byHand);
  const [titling, setTitling] = useState<{ id: number; text: string } | undefined>(undefined);
  const [dragged, setDragged] = useState<
    { kind: 'line'; id: number } | { kind: 'section'; id: number } | undefined
  >(undefined);
  // The first of the values to fill just made, until its row is there
  const [toFill, setToFill] = useState<number | undefined>(undefined);
  const [adding, setAdding] = useState<readonly Adding[]>([]);
  // What is typed in the fields at the end of the sections, by draftKey
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => keptDrafts(page.id));
  const [frame, setFrame] = useState<Frame | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  const bodies = useRef(new Map<number, HTMLTableSectionElement>());
  const tried = useRef(0);
  const overscan = useRef(0);
  // The inspector comes with the second frame: what Used by reads goes over every line of the
  // project, and the rows are seen first
  const [inspecting, setInspecting] = useState(false);
  const added = useRef(0);

  const current = rows[Math.min(cursor.row, rows.length - 1)];
  // The line the inspector shows follows the cursor once it rests: an arrow held down a long page
  // does not ask the server for each line it passes (its curve, what uses it)
  const [inspected, setInspected] = useState<number | undefined>(undefined);
  const currentId = current?.line.id;

  useEffect(() => {
    const rest = setTimeout(() => {
      setInspected(currentId);
    }, 150);
    return () => {
      clearTimeout(rest);
    };
  }, [currentId]);

  const shown =
    (inspected === undefined ? undefined : lines.find((line) => line.id === inspected)) ??
    current?.line;
  const selected = useMemo(() => {
    const from = Math.min(anchor ?? cursor.row, cursor.row);
    const to = Math.max(anchor ?? cursor.row, cursor.row);
    return rows.slice(from, to + 1).map((row) => row.line);
  }, [anchor, cursor.row, rows]);
  const selectedIds = useMemo(() => new Set(selected.map((line) => line.id)), [selected]);

  // The part in view, where each section's rows start and the heights of the rows drawn, read
  // from the document: after each drawing, on a scroll and when the page changes size. A new
  // frame is kept only when it differs, so that this settles once every row drawn is measured.
  const measure = (): void => {
    const element = grid.current;

    if (!element) {
      return;
    }

    const padding = getComputedStyle(element);
    setRoom(
      Math.floor(
        element.clientWidth -
          (Number.parseFloat(padding.paddingLeft) || 0) -
          (Number.parseFloat(padding.paddingRight) || 0),
      ) - 2,
    );
    setFrame((before) => {
      let heights = before?.heights ?? new Map<number, number>();

      for (const row of element.querySelectorAll<HTMLElement>('tr[data-id]')) {
        const id = Number(row.dataset['id']);
        const height = row.getBoundingClientRect().height;

        if (Math.abs((heights.get(id) ?? -1) - height) > 0.5) {
          heights = heights === before?.heights ? new Map(heights) : heights;
          (heights as Map<number, number>).set(id, height);
        }
      }

      const origin = element.getBoundingClientRect().top - element.scrollTop;
      const starts = new Map<number, number>();

      for (const [id, body] of bodies.current) {
        starts.set(id, Math.round(body.getBoundingClientRect().top - origin));
      }

      const top = Math.floor(element.scrollTop / STEP) * STEP - overscan.current;
      const bottom =
        Math.ceil((element.scrollTop + element.clientHeight) / STEP) * STEP + overscan.current;

      return before?.top === top &&
        before.bottom === bottom &&
        before.heights === heights &&
        sameMap(before.starts, starts)
        ? before
        : { top, bottom, starts, heights };
    });
  };

  useLayoutEffect(measure);

  useEffect(() => {
    const element = grid.current;

    if (!element) {
      return undefined;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Once the first frame is painted (the task after its animation frame), the rows around the
    // view are drawn too, and the inspector
    let wide: ReturnType<typeof setTimeout> | undefined;
    const frameAsked = requestAnimationFrame(() => {
      wide = setTimeout(() => {
        overscan.current = OVERSCAN;
        measure();
        setInspecting(true);
      });
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameAsked);
      clearTimeout(wide);
    };
  }, []);

  // The cell the keyboard is on, in sight: its row is drawn wherever it is
  useEffect(() => {
    grid.current
      ?.querySelector('[data-cursor="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cursor]);

  // Kept beside the page, for a reload or another page opened meanwhile
  useEffect(() => {
    keepDrafts(page.id, drafts);
  }, [drafts, page.id]);

  // A change sent: what it refused said, the trial's results let go once it is kept
  const save = (change: Parameters<LineActions['save']>[0], what?: string): Promise<boolean> =>
    actions.save(change).then(
      ([first]) => {
        setNotice(undefined);
        setTrial(new Map());

        // The letters of a formula made values to fill: the keyboard goes to the first
        if (first !== undefined) {
          setToFill(first);
        }

        return true;
      },
      (error: unknown) => {
        const reason =
          error instanceof Error ? refusalWords(error.message) : 'The change was not kept.';
        setNotice(what ? `${what}: ${reason}` : reason);
        setTrial(new Map());
        return false;
      },
    );

  const titleAt = (section: Place): string =>
    typeof section === 'string'
      ? section
      : (sections.find(({ id }) => id === section)?.title ?? '');

  // What the field of a section holds. One typed in a section that was only offered goes on in the
  // section's own field, so that typing on is not lost.
  const draftOf = (section: Place): string =>
    drafts.get(draftKey(section)) ?? drafts.get(draftKey(titleAt(section))) ?? '';

  const setDraft = (section: Place, text: string): void => {
    setDrafts((before) => {
      const next = new Map(before).set(draftKey(section), text);

      if (typeof section === 'number') {
        next.delete(draftKey(titleAt(section)));
      }

      return next;
    });
  };

  // A line typed taken at once: shown as being added until the server answers. Sent in turn
  // (board/lines.ts), lines typed fast are kept in the order typed; one refused is said, and put
  // back in its field when the field is empty.
  const addLine = (section: Place, text: string): void => {
    const key = ++added.current;
    setAdding((before) => [...before, { key, section, text }]);

    if (typeof section === 'string') {
      setFollowed(section);
    }

    const place = typeof section === 'string' ? { home: page.id, offered: section } : { section };
    void save({ lines: [{ ...place, text }], fill: true }, `"${text}" was not added`).then(
      (kept) => {
        setAdding((before) => before.filter((line) => line.key !== key));
        // The field typed in stays in sight under the lines it added
        requestAnimationFrame(() => {
          const field = document.activeElement;

          if (field instanceof HTMLElement && field.closest('.vp-add')) {
            field.scrollIntoView({ block: 'nearest' });
          }
        });

        if (!kept) {
          // The field it was typed in, or its section's when the page has it now
          const shown =
            boardSections.all().find((one) => one.page === page.id && one.title === section)?.id ??
            section;
          setDrafts((before) =>
            before.get(draftKey(shown)) ? before : new Map(before).set(draftKey(shown), text),
          );
        }
      },
    );
  };

  // What is typed tried, its results shown before it is kept
  const tryInput = (id: number, input: string, within?: number): void => {
    const asked = ++tried.current;
    const other = cases.find((one) => one.id === within && !one.inUse)?.id;
    actions.trial([{ id, input }], other).then(
      (results) => {
        if (asked === tried.current) {
          setTrialIn(other);
          setTrial(results);
          setTrialOf(input);
        }
      },
      () => undefined,
    );
  };

  const focusGrid = (): void => {
    grid.current?.focus({ preventScroll: true });
  };

  // A line's value in a column: a case's own, else the line's
  const inputIn = (line: Variable, column: Column): string => {
    const id = caseOf(column);
    const of = cases.find((one) => one.id === id);
    return of ? caseInput(line, of) : fieldOf(line);
  };

  const startEdit = (row: number, column: Column, typed?: string): void => {
    const line = rows[row]?.line;

    if (!line) {
      return;
    }

    // A text style is changed in the inspector of the whiteboards, not typed
    if (column !== 'name' && column !== 'note' && line.kind === 'textStyle') {
      return;
    }

    // A list of numbers opens as a column, one value a row; a key typed over it starts a formula
    if (column === 'value' && typed === undefined && literalList(fieldOf(line))) {
      setListEdited(line.id);
      return;
    }

    const text =
      column === 'name'
        ? nameOf(line)
        : column === 'note'
          ? (line.note ?? '')
          : inputIn(line, column);
    const value = column !== 'name' && column !== 'note' && line.kind === 'number';
    const { number, unit } = value ? apart(text) : { number: text, unit: '' };
    setEditing({
      id: line.id,
      column,
      text: typed ?? number,
      unit,
      typedOver: typed !== undefined,
    });

    // Set as on paper at once, not from the first key
    if (value && typed === undefined && text.startsWith('=')) {
      tryInput(line.id, text, caseOf(column));
    }
  };

  useEffect(() => {
    const row = toFill === undefined ? -1 : rows.findIndex(({ line }) => line.id === toFill);

    if (row < 0) {
      return undefined;
    }

    const asked = requestAnimationFrame(() => {
      setToFill(undefined);
      setCursor({ row, column: 1 });
      setAnchor(undefined);
      startEdit(row, columns[1] ?? 'value');
    });
    return () => {
      cancelAnimationFrame(asked);
    };
    // Once its row is there
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, toFill]);

  // The cell being changed kept, the cursor moved after it when asked; left: the keyboard is elsewhere, and
  // stays there
  const commit = (then?: Cursor, left = false): void => {
    const edit = editingNow.current;
    editingNow.current = undefined;
    setEditing(undefined);

    if (then) {
      setCursor(then);
      setAnchor(undefined);
    }

    if (!left) {
      focusGrid();
    }

    if (!edit) {
      return;
    }

    const line = boardVariables.byId(edit.id);
    const text = edit.text.trim();

    if (!line) {
      return;
    }

    // A value given changed in one case: the others keep theirs. A formula is the same in all
    const within = caseOf(edit.column);
    const typed = typedInput(line, text, edit.unit);

    if (
      within !== undefined &&
      text &&
      line.kind === 'number' &&
      line.formula === undefined &&
      !typed.startsWith('=')
    ) {
      if (typed !== inputIn(line, edit.column)) {
        void save(setIn(page.id, cases, line, within, typed));
      } else {
        setTrial(new Map());
      }

      return;
    }

    const change: VariableChange | undefined =
      edit.column === 'name'
        ? text && text !== nameOf(line)
          ? { id: line.id, line: text }
          : undefined
        : edit.column === 'note'
          ? text !== (line.note ?? '')
            ? { id: line.id, note: text || null }
            : undefined
          : text && typed !== fieldOf(line)
            ? { id: line.id, input: typed }
            : undefined;

    if (change) {
      void save({ lines: [change], fill: true });
    } else {
      setTrial(new Map());
    }
  };

  // The page left or gone while a cell is typed in: it is kept
  const leave = useRef(commit);
  useEffect(() => {
    leave.current = commit;
  });
  useEffect(() => {
    const keep = (): void => {
      leave.current(undefined, true);
    };
    window.addEventListener('pagehide', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, []);

  const giveUp = (): void => {
    dropped.current = editingNow.current;
    editingNow.current = undefined;
    setEditing(undefined);
    setTrial(new Map());
    focusGrid();
  };

  const remove = (gone: readonly Variable[]): void => {
    if (gone.length === 0) {
      return;
    }

    void save({ deleted: gone });
    setAnchor(undefined);
    setCursor({ row: Math.max(0, Math.min(cursor.row, rows.length - 1 - gone.length)), column: 1 });
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (editing || event.target !== event.currentTarget) {
      return;
    }

    const command = event.ctrlKey || event.metaKey;
    const given = dropped.current;

    if (!['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) {
      dropped.current = undefined;
    }

    if (command && (event.key === 'z' || event.key === 'Z')) {
      event.preventDefault();

      // What Escape just gave up comes back first
      if (given && !event.shiftKey) {
        if ('id' in given) {
          setEditing({ ...given, typedOver: true });
        } else {
          setDraft(given.section, given.text);
          setTaken(draftKey(given.section));
        }

        return;
      }

      if (event.shiftKey) {
        onRedo();
      } else {
        onUndo();
      }

      return;
    }

    if (command && (event.key === 'y' || event.key === 'Y')) {
      event.preventDefault();
      onRedo();
      return;
    }

    if (rows.length === 0) {
      return;
    }

    const column = columns[cursor.column] ?? 'name';

    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.shiftKey) {
      event.preventDefault();
      setAnchor(anchor ?? cursor.row);
      setCursor(moveCursor(cursor, event.key, false, rows.length, columns) ?? cursor);
      return;
    }

    const moved = moveCursor(cursor, event.key, event.shiftKey, rows.length, columns);

    if (moved) {
      event.preventDefault();
      setCursor(moved);
      setAnchor(undefined);
      return;
    }

    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      startEdit(cursor.row, column);
      return;
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(selected);
      return;
    }

    if (event.key === 'Escape') {
      setAnchor(undefined);
      return;
    }

    // A character typed starts the cell over, as in a spreadsheet
    if (event.key.length === 1 && !command && !event.altKey) {
      event.preventDefault();
      startEdit(cursor.row, column, event.key);
    }
  };

  const onCopy = (event: ClipboardEvent<HTMLDivElement>): void => {
    if (editing || selected.length === 0) {
      return;
    }

    event.preventDefault();
    event.clipboardData.setData(
      'text/plain',
      linesText(
        selected.map((line) => ({
          name: nameOf(line),
          input: inputOf(line),
          // A given value's result is itself: only what is calculated is copied as a result
          result: line.formula === undefined ? '' : (line.result?.text ?? ''),
          note: line.note ?? '',
        })),
      ),
    );
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    if (editing) {
      return;
    }

    // A column of numbers pasted on a list, or on a value given, fills it as a list
    const onLine = rows[cursor.row]?.line;
    const column = pastedColumn(event.clipboardData.getData('text/plain'));

    if (
      column &&
      onLine &&
      columns[cursor.column] === 'value' &&
      onLine.kind === 'number' &&
      (onLine.formula === undefined || literalList(fieldOf(onLine)))
    ) {
      event.preventDefault();
      const unit = literalList(fieldOf(onLine))?.unit ?? onLine.unit ?? '';
      void save({ lines: [{ id: onLine.id, input: listInput({ values: column, unit }) }] });
      return;
    }

    const pasted = readPasted(event.clipboardData.getData('text/plain'));
    const typedIn = Number(
      (event.target as Element).closest<HTMLElement>('[data-adding]')?.dataset['adding'],
    );

    // The end of a line being typed: the field's own
    if (typedIn > 0 && pasted.length === 1 && draftOf(typedIn) !== '') {
      return;
    }

    if (pasted.length === 0) {
      return;
    }

    event.preventDefault();
    // In the section whose last line is typed in, in that of the line selected, else the page's last; never in a copy, whose lines are the
    // calculation's
    const own = sections.filter(({ copyOf }) => copyOf === undefined);
    const section =
      own.find(({ id }) => id === typedIn) ??
      own.find(({ id }) => id === current?.section.id) ??
      own.at(-1);
    const place = section ? { section: section.id } : { home: page.id };
    void save({
      lines: pasted.map((line) =>
        'text' in line
          ? { ...place, text: line.text }
          : {
              ...place,
              line: line.name,
              input: line.input,
              ...(line.note ? { note: line.note } : {}),
            },
      ),
    });
  };

  // A line dropped before another, or at the end of a section: the lines of the section numbered
  // again in their new order, the line moved given its new section
  const dropLine = (id: number, section: VariableSection, before: number | undefined): void => {
    const moving = boardVariables.byId(id);

    if (!moving || moving.id === before) {
      return;
    }

    const order = rows
      .filter((row) => row.section.id === section.id && row.line.id !== id)
      .map((row) => row.line);
    const at = before === undefined ? order.length : order.findIndex((line) => line.id === before);
    order.splice(at < 0 ? order.length : at, 0, moving);
    const changes = order.flatMap((line, ord): VariableChange[] => {
      const moved = line.id === id && line.section !== section.id;
      return line.ord === ord && !moved
        ? []
        : [{ id: line.id, ord, ...(moved ? { section: section.id } : {}) }];
    });

    if (changes.length > 0) {
      void save({ lines: changes });
    }
  };

  const dropSection = (id: number, before: number): void => {
    if (id === before) {
      return;
    }

    const order = sections.filter((section) => section.id !== id);
    const moving = sections.find((section) => section.id === id);
    const at = order.findIndex((section) => section.id === before);

    if (!moving || at < 0) {
      return;
    }

    order.splice(at, 0, moving);
    void save({
      sections: order.flatMap((section, ord) =>
        section.ord === ord ? [] : [{ id: section.id, ord }],
      ),
    });
  };

  // Where a menu opens under the button pressed
  const under = (button: HTMLElement): { x: number; y: number } => {
    const { left, bottom } = button.getBoundingClientRect();
    return { x: left, y: bottom + 4 };
  };

  // The lines that may go to a whiteboard: the numbers and tests, but for those of a calculation, and of a
  // page with cases, which are read here
  const movable = (some: readonly Variable[]): Variable[] =>
    cases.length > 0
      ? []
      : some.filter((line) => {
          const of = sections.find(({ id }) => id === line.section);
          return (
            (line.kind === 'number' || line.kind === 'test') &&
            of?.calculation !== true &&
            of?.copyOf === undefined
          );
        });

  // "Put on the whiteboard", the lines staying here, and "Move to the whiteboard" (docs/specs/
  // formulas-for-people.md, item 51)
  const putEntries = (some: readonly Variable[]): MenuEntry[] => {
    const put = movable(some);
    const entry = (label: string, icon: ReactElement, move: boolean): MenuEntry => ({
      kind: 'item',
      label,
      icon,
      disabled: put.length === 0,
      onPick: () => {
        hand.takeLines(put, move);
      },
    });
    return [
      entry('Put on the whiteboard', <PlaceIcon />, false),
      entry('Move to the whiteboard', <MoveToIcon />, true),
    ];
  };

  const sectionEntries = (section: VariableSection): MenuEntry[] => {
    const isCopy = section.copyOf !== undefined;
    return [
      {
        kind: 'item',
        label: 'Rename',
        icon: <PenIcon />,
        onPick: () => {
          setTitling({ id: section.id, text: section.title });
        },
      },
      ...(isCopy
        ? []
        : [
            ...putEntries((bySection.get(section.id) ?? []).map(({ line }) => line)),
            { kind: 'separator' } as const,
            {
              kind: 'item',
              label: section.calculation ? 'No calculation any more' : 'Make it a calculation',
              icon: <DiamondIcon />,
              onPick: () => {
                void save({ sections: [{ id: section.id, calculation: !section.calculation }] });
              },
            } as const,
            {
              kind: 'item',
              label: section.prefabs ? 'Hide the prefabs' : 'Show the prefabs',
              icon: <PrefabsIcon />,
              onPick: () => {
                void save({ sections: [{ id: section.id, prefabs: !section.prefabs }] });
              },
            } as const,
          ]),
      { kind: 'separator' },
      {
        kind: 'item',
        label: 'Delete the section',
        icon: <BinIcon />,
        danger: true,
        onPick: () => {
          deleteSection(section);
        },
      },
    ];
  };

  const addSection = (): void => {
    const taken = new Set(sections.map((section) => section.title));
    let at = sections.length + 1;

    while (taken.has(`Section ${String(at)}`)) {
      at += 1;
    }

    const title = `Section ${String(at)}`;
    void save({ sections: [{ page: page.id, title }] }).then((kept) => {
      const made = boardSections
        .all()
        .find((section) => section.page === page.id && section.title === title);

      if (kept && made) {
        setTitling({ id: made.id, text: title });
      }
    });
  };

  const renameSection = (): void => {
    const edit = titling;
    setTitling(undefined);
    const section = edit && boardSections.byId(edit.id);

    if (edit && section && edit.text.trim() !== section.title) {
      void save({ sections: [{ id: section.id, title: edit.text.trim() }] });
    }
  };

  const deleteSection = (section: VariableSection): void => {
    void save({
      deleted: lines.filter((line) => line.section === section.id),
      deletedSections: [section],
    });
  };

  const onGo = (id: number): void => {
    const line = boardVariables.byId(id);
    const at = rows.findIndex((row) => row.line.id === id);

    if (at >= 0) {
      setCursor({ row: at, column: 1 });
      setAnchor(undefined);
      focusGrid();
    } else if (line?.home !== undefined) {
      onGoLine(id);
    }
  };

  // One of its lines asked for while it is shown, by the tree's search
  useEffect(() =>
    onLineAsked(() => {
      const id = askedLine((one) => rows.some(({ line }) => line.id === one));

      if (id !== undefined) {
        onGo(id);
      }
    }),
  );

  const onSet = (id: number, input: string, final: boolean): void => {
    if (final) {
      void save({ lines: [{ id, input }] });
    } else {
      tryInput(id, input);
    }
  };

  const allowDrop = (event: DragEvent): void => {
    if (dragged) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  };

  // The rows drawn wherever they are: the cursor's, the one being changed and the one dragged
  const kept = new Set<number>([Math.min(cursor.row, rows.length - 1)]);

  for (const id of [editing?.id, dragged?.kind === 'line' ? dragged.id : undefined]) {
    const at = id === undefined ? -1 : rows.findIndex((row) => row.line.id === id);

    if (at >= 0) {
      kept.add(at);
    }
  }

  // Each section's first row of the page, and where its rows start, measured or guessed
  const view = frame ?? { top: 0, bottom: window.innerHeight };
  const placed = new Map<number, { first: number; spans: ReturnType<typeof rowsInView> }>();
  let counted = 0;
  let guess = HEAD_GUESS;

  for (const section of sections) {
    const own = bySection.get(section.id) ?? [];
    // A plain loop: it runs over every line of the page at each drawing
    const measured = frame?.heights;
    const heights = new Array<number>(own.length);
    let total = 0;

    for (let at = 0; at < own.length; at += 1) {
      const id = own[at]?.line.id ?? 0;
      const height = measured?.get(id) ?? ROW_GUESS;
      heights[at] = height;
      total += height;
    }

    const start = frame?.starts.get(section.id) ?? guess + SECTION_GUESS;
    const keep = new Set(
      [...kept].flatMap((row) =>
        row >= counted && row < counted + own.length ? [row - counted] : [],
      ),
    );
    placed.set(section.id, {
      first: counted,
      spans: rowsInView(heights, view.top - start, view.bottom - start, keep),
    });
    counted += own.length;
    guess = start + total + SECTION_GUESS;
  }

  // The lines being added, in their section, one only offered until then among them
  const addingIn = (section: Place): Adding[] =>
    adding.filter((line) => line.section === section || line.section === titleAt(section));

  return (
    <div className="vp" data-testid="variables-page">
      <div
        ref={grid}
        onPointerDownCapture={pointing.press}
        onPointerMoveCapture={pointing.move}
        onPointerUpCapture={pointing.release}
        onMouseDownCapture={pointing.hold}
        className="vp-page"
        role="grid"
        aria-label={page.title}
        aria-multiselectable="true"
        tabIndex={0}
        data-own-undo=""
        onKeyDown={onGridKey}
        onCopy={onCopy}
        onPaste={onPaste}
        onScroll={measure}
      >
        <header className="vp-head">
          <div>
            <h1>{page.title}</h1>
            <p>What is used everywhere and seldom changes.</p>
          </div>
          {cases.length > 0 && (
            <CasesBar
              page={page.id}
              cases={cases}
              onStep={(step) => {
                void save(step);
              }}
            />
          )}
          {cases.length === 0 && rows.length > 0 && (
            <button
              type="button"
              className="vp-icon"
              aria-label="Page menu"
              aria-haspopup="menu"
              title="More for this page"
              onClick={(event) => {
                setMenu({
                  ...under(event.currentTarget),
                  label: page.title,
                  entries: [
                    ...putEntries(rows.map(({ line }) => line)),
                    {
                      kind: 'item',
                      label: 'Compare cases',
                      icon: <CasesIcon />,
                      onPick: () => {
                        const step = addCase(page.id, cases);

                        if (step) {
                          void save(step);
                        }
                      },
                    },
                  ],
                });
              }}
            >
              <MoreDotsIcon />
            </button>
          )}
        </header>
        {notice && (
          <p className="vp-notice" role="alert">
            {notice}
          </p>
        )}
        {sections.length === 0 &&
          OFFERED.map(({ title }) => (
            <section key={title} className="vp-section" aria-label={title}>
              <div className="vp-section-head">
                <h2>{title}</h2>
              </div>
              <div className="vp-offered">
                {addingIn(title).length > 0 && (
                  <ul className="vp-adding-list">
                    {addingIn(title).map((line) => (
                      <li key={line.key} className="vp-adding" aria-busy="true">
                        <AddingView text={line.text} />
                      </li>
                    ))}
                  </ul>
                )}
                <AddLine
                  trial={actions.trial}
                  page={page.id}
                  key={String(taken === draftKey(title))}
                  choices={choices}
                  names={names}
                  pointing={pointing}
                  row={0}
                  onTyping={setAddingIt}
                  value={draftOf(title)}
                  onChange={(text) => {
                    setDraft(title, text);
                  }}
                  onAdd={(text) => {
                    addLine(title, text);
                  }}
                  label={`Add a line to ${title}`}
                  hint={hintOf(title)}
                  onFocusOut={(text) => {
                    dropped.current = { section: title, text };
                    setTaken(undefined);
                    focusGrid();
                  }}
                  autoFocus={taken === draftKey(title)}
                />
              </div>
            </section>
          ))}
        {sections.map((section) => {
          const own = bySection.get(section.id) ?? [];
          const { first, spans } = placed.get(section.id) ?? { first: 0, spans: [] };
          const original =
            section.copyOf === undefined
              ? undefined
              : allSections.find(({ id }) => id === section.copyOf);
          const isCopy = section.copyOf !== undefined;

          return (
            <section
              key={section.id}
              className="vp-section"
              aria-label={section.title || 'Untitled section'}
              data-dragging={dragged?.kind === 'section' && dragged.id === section.id}
              data-copy={isCopy}
            >
              <div
                className="vp-section-head"
                onDragOver={dragged?.kind === 'section' ? allowDrop : undefined}
                onDrop={(event) => {
                  event.preventDefault();

                  if (dragged?.kind === 'section') {
                    dropSection(dragged.id, section.id);
                  }

                  setDragged(undefined);
                }}
              >
                <span
                  className="vp-grip"
                  draggable
                  aria-hidden="true"
                  title="Drag to move the section"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(section.id));
                    setDragged({ kind: 'section', id: section.id });
                  }}
                  onDragEnd={() => {
                    setDragged(undefined);
                  }}
                >
                  <GripIcon />
                </span>
                {titling?.id === section.id ? (
                  <input
                    className="vp-title-field"
                    aria-label="Section title"
                    value={titling.text}
                    autoFocus
                    onFocus={(event) => {
                      event.currentTarget.select();
                    }}
                    onChange={(event) => {
                      setTitling({ id: section.id, text: event.target.value });
                    }}
                    onKeyDown={(event) => {
                      event.stopPropagation();

                      if (event.key === 'Enter') {
                        renameSection();
                        focusGrid();
                      } else if (event.key === 'Escape') {
                        setTitling(undefined);
                        focusGrid();
                      }
                    }}
                    onBlur={renameSection}
                  />
                ) : (
                  <h2
                    data-title={section.title}
                    onDoubleClick={() => {
                      setTitling({ id: section.id, text: section.title });
                    }}
                  >
                    {(section.calculation || isCopy) && (
                      <span className="copy-diamond" aria-hidden="true">
                        ◆{' '}
                      </span>
                    )}
                    {/* The section of the lines with no group shows no title, offered on hover */}
                    {section.title || <span className="vp-muted vp-untitled">Add a title</span>}
                  </h2>
                )}
                {original && (
                  <button
                    type="button"
                    className="vp-of"
                    title={`Go to ${original.title}: its formulas are changed there`}
                    onClick={() => {
                      const line = lines.find((one) => one.section === original.id);

                      if (line) {
                        onGo(line.id);
                      }
                    }}
                  >
                    a copy of {original.title}
                  </button>
                )}
                {section.calculation && (
                  <button
                    type="button"
                    className="vp-icon"
                    aria-label={`Place ${section.title || 'the calculation'}`}
                    aria-pressed={hand.section?.id === section.id}
                    title={
                      hand.section?.id === section.id
                        ? 'In the hand: open a whiteboard and press where it goes, or place it at the foot of a variables page'
                        : `Place ${section.title || 'it'}: a copy in the hand, for a whiteboard or a variables page`
                    }
                    onClick={() => {
                      hand.take(hand.section?.id === section.id ? undefined : section);
                    }}
                  >
                    <PlaceIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="vp-icon"
                  aria-label={`Menu of ${section.title || 'the section'}`}
                  aria-haspopup="menu"
                  title="More for this section"
                  onClick={(event) => {
                    setMenu({
                      ...under(event.currentTarget),
                      label: section.title || 'Section',
                      entries: sectionEntries(section),
                    });
                  }}
                >
                  <MoreDotsIcon />
                </button>
              </div>
              {section.prefabs && <SectionPrefabs {...prefabs} />}
              <div className="vp-table-box">
                {cases.length === 0 && (
                  <ColumnEdges
                    columns={laid}
                    hand={byHand}
                    onSet={(widths, done) => {
                      setByHand(widths);

                      if (done) {
                        keepWidths(page.id, widths);
                      }
                    }}
                  />
                )}
                <table
                  className="vp-table"

                  data-cases={cases.length > 0 ? cases.length : undefined}
                  data-under={cases.length === 0 && laid.under ? '' : undefined}
                  style={
                    cases.length === 0
                      ? ({
                          '--vp-name': `${String(laid.name)}px`,
                          '--vp-value': laid.under ? '1fr' : `${String(laid.value)}px`,
                        } as CSSProperties)
                      : undefined
                  }
                >
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th
                          key={column}
                          scope="col"
                          className={columnClass(column)}
                          data-in-use={inUse(column, cases)}
                        >
                          {columnWords(column, cases)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody
                    ref={(body) => {
                      if (body) {
                        bodies.current.set(section.id, body);
                      } else {
                        bodies.current.delete(section.id);
                      }
                    }}
                  >
                    {spans.map((span, index) => {
                      if ('gap' in span) {
                        // The rows out of view, standing for their height
                        return (
                          <tr
                            key={`gap-${String(index)}`}
                            className="vp-gap"
                            aria-hidden="true"
                            style={{ height: span.gap }}
                          >
                            <td colSpan={columns.length} />
                          </tr>
                        );
                      }

                      const offset = span.row;
                      const line = own[offset]?.line;

                      if (!line) {
                        return null;
                      }

                      const row = first + offset;
                      const isSelected = selectedIds.has(line.id);

                      return (
                        <tr
                          key={line.id}
                          role="row"
                          onContextMenu={(event) => {
                            if (editing || (event.target as Element).closest('input')) {
                              return;
                            }

                            event.preventDefault();
                            const chosen = isSelected ? selected : [line];

                            if (!isSelected) {
                              setCursor({ row, column: cursor.column });
                              setAnchor(undefined);
                            }

                            setMenu({
                              x: event.clientX,
                              y: event.clientY,
                              label: nameOf(line),
                              entries: [
                                ...putEntries(chosen),
                                { kind: 'separator' },
                                {
                                  kind: 'item',
                                  label: 'Delete',
                                  icon: <BinIcon />,
                                  shortcut: 'Delete',
                                  danger: true,
                                  onPick: () => {
                                    remove(chosen);
                                  },
                                },
                              ],
                            });
                          }}
                          aria-selected={isSelected}
                          aria-rowindex={row + 1}
                          data-id={line.id}
                          data-line={nameOf(line)}
                          data-dragging={dragged?.kind === 'line' && dragged.id === line.id}
                          onDragOver={dragged?.kind === 'line' && !isCopy ? allowDrop : undefined}
                          onDrop={(event) => {
                            event.preventDefault();

                            if (dragged?.kind === 'line' && !isCopy) {
                              dropLine(dragged.id, section, line.id);
                            }

                            setDragged(undefined);
                          }}
                        >
                          {columns.map((column, at) => {
                            const here = cursor.row === row && cursor.column === at;
                            const edit =
                              editing?.id === line.id && editing.column === column
                                ? editing
                                : undefined;
                            const Cell = column === 'name' ? 'th' : 'td';
                            const valued = column !== 'name' && column !== 'note';
                            const readIn = valued && at === 1 ? colours.get(line.id) : undefined;
                            const tryNow = (next: Editing): void => {
                              setEditing(next);

                              if (valued) {
                                tryInput(
                                  line.id,
                                  typedInput(line, next.text, next.unit),
                                  caseOf(column),
                                );
                              }
                            };
                            const onNext = (back: boolean): void => {
                              commit(
                                moveCursor({ row, column: at }, 'Tab', back, rows.length, columns),
                              );
                            };

                            return (
                              <Cell
                                key={column}
                                scope={column === 'name' ? 'row' : undefined}
                                role="gridcell"
                                className={`vp-cell ${columnClass(column)}`}
                                data-cursor={here}
                                data-column={column}
                                data-in-use={inUse(column, cases)}
                                data-read={readIn === undefined ? undefined : ''}
                                style={readIn === undefined ? undefined : { outlineColor: readIn }}
                                onPointerDown={(event) => {
                                  // A right press keeps the lines selected: its menu is for them all
                                  if (!edit && event.button === 0) {
                                    setCursor({ row, column: at });
                                    setAnchor(undefined);
                                  }
                                }}
                                onDoubleClick={() => {
                                  startEdit(row, column);
                                }}
                              >
                                {column === 'name' && !isCopy && (
                                  <span
                                    className="vp-grip"
                                    draggable
                                    aria-hidden="true"
                                    title="Drag to move the line"
                                    onDragStart={(event) => {
                                      event.dataTransfer.effectAllowed = 'move';
                                      event.dataTransfer.setData('text/plain', line.name);
                                      setDragged({ kind: 'line', id: line.id });
                                    }}
                                    onDragEnd={() => {
                                      setDragged(undefined);
                                    }}
                                  >
                                    <GripIcon />
                                  </span>
                                )}
                                {listEdited === line.id && column === 'value' ? (
                                  <ListEditor
                                    column={literalList(fieldOf(line)) ?? { values: [], unit: '' }}
                                    label={`${columnWords(column, cases)} of ${nameOf(line)}`}
                                    onDone={(input) => {
                                      setListEdited(undefined);
                                      focusGrid();

                                      if (
                                        input !== undefined &&
                                        input !==
                                          listInput(
                                            literalList(fieldOf(line)) ?? { values: [], unit: '' },
                                          )
                                      ) {
                                        void save({ lines: [{ id: line.id, input }], fill: true });
                                      }
                                    }}
                                  />
                                ) : edit ? (
                                  <span className="vp-edited">
                                    <FormulaField
                                      value={edit.text}
                                      choices={valued ? cellChoices : undefined}
                                      handleRef={pointing.handleRef}
                                      onPoint={pointing.onPoint(row)}
                                      {...(calculates
                                        ? {
                                            pieces: inked(edit.text, names()).map(
                                              ({ text, rank }) => ({
                                                text,
                                                colour:
                                                  rank === undefined ? undefined : nameColour(rank),
                                              }),
                                            ),
                                          }
                                        : {})}
                                      drawn={calculates ? trial.get(line.id) : undefined}
                                      palette={calculates ? 'below' : undefined}
                                      result={
                                        trialOf === typedInput(line, edit.text, edit.unit)
                                          ? trial.get(line.id)
                                          : undefined
                                      }
                                      selectOnFocus={!edit.typedOver}
                                      onSettled={setSettled}
                                      onLeave={(to) => {
                                        // To the unit beside it: the cell is still being changed
                                        if (!to?.matches('.vp-unit-field')) {
                                          commit(undefined, true);
                                        }
                                      }}
                                      label={`${columnWords(column, cases)} of ${nameOf(line)}`}
                                      autoFocus
                                      onChange={(text) => {
                                        tryNow({ ...edit, text });
                                      }}
                                      onKey={(key, back) => {
                                        if (key === 'Escape') {
                                          giveUp();
                                        } else if (key === 'Enter') {
                                          // The line below, as in a spreadsheet
                                          commit({
                                            row: Math.min(row + 1, rows.length - 1),
                                            column: at,
                                          });
                                        } else if (valued && !back && takesUnit(line, edit.text)) {
                                          grid.current
                                            ?.querySelector<HTMLInputElement>('.vp-unit-field')
                                            ?.focus();
                                        } else {
                                          onNext(back);
                                        }
                                      }}
                                    />
                                    {valued && takesUnit(line, edit.text) && (
                                      <UnitField
                                        value={edit.unit}
                                        onChange={(unit) => {
                                          tryNow({ ...edit, unit });
                                        }}
                                        onTab={(back) => {
                                          if (back) {
                                            grid.current
                                              ?.querySelector<HTMLInputElement>(
                                                '.vp-edited .vp-field input',
                                              )
                                              ?.focus();
                                          } else {
                                            onNext(false);
                                          }
                                        }}
                                        onEnter={() => {
                                          commit({
                                            row: Math.min(row + 1, rows.length - 1),
                                            column: at,
                                          });
                                        }}
                                        onEscape={giveUp}
                                        onLeave={(to) => {
                                          if (!to?.closest('.vp-edited')) {
                                            commit(undefined, true);
                                          }
                                        }}
                                      />
                                    )}
                                    {calculates && (
                                      <ResultView
                                        line={line}
                                        result={resultIn(line, column, cases, trial, trialIn)}
                                        waits={!settled && trial.has(line.id)}
                                        tried={trial.has(line.id)}
                                      />
                                    )}
                                  </span>
                                ) : (
                                  <CellView
                                    column={column}
                                    line={line}
                                    set={sets.get(line.id)}
                                    of={cases.find((one) => one.id === caseOf(column))}
                                    withCases={cases.length > 0}
                                    result={resultIn(line, column, cases, trial, trialIn)}
                                    waits={editing !== undefined && !settled && trial.has(line.id)}
                                    tried={
                                      calculates && editing.id === line.id && trial.has(line.id)
                                    }
                                  />
                                )}
                              </Cell>
                            );
                          })}
                        </tr>
                      );
                    })}
                    {addingIn(section.id).map((line) => (
                      <tr key={`adding-${String(line.key)}`} className="vp-adding" aria-busy="true">
                        <td colSpan={columns.length}>
                          <AddingView text={line.text} />
                        </td>
                      </tr>
                    ))}
                    <tr
                      className="vp-add-row"
                      hidden={isCopy}
                      onDragOver={dragged?.kind === 'line' ? allowDrop : undefined}
                      onDrop={(event) => {
                        event.preventDefault();

                        if (dragged?.kind === 'line') {
                          dropLine(dragged.id, section, undefined);
                        }

                        setDragged(undefined);
                      }}
                    >
                      <td colSpan={columns.length} data-adding={section.id}>
                        <AddLine
                          trial={actions.trial}
                          page={page.id}
                          key={String(taken === draftKey(section.id))}
                          choices={choices}
                          names={names}
                          pointing={pointing}
                          row={first + own.length}
                          onTyping={setAddingIt}
                          value={draftOf(section.id)}
                          onChange={(text) => {
                            setDraft(section.id, text);
                          }}
                          onAdd={(text) => {
                            addLine(section.id, text);
                          }}
                          label={`Add a line to ${section.title || 'the section'}`}
                          hint={hintOf(section.title)}
                          onFocusOut={(text) => {
                            dropped.current = { section: section.id, text };
                            setTaken(undefined);
                            focusGrid();
                          }}
                          autoFocus={
                            (followed !== undefined && followed === section.title) ||
                            taken === draftKey(section.id)
                          }
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
        <div className="vp-foot">
          <button type="button" className="vp-add-section" onClick={addSection}>
            <PlusIcon />
            <span>Add a section</span>
          </button>
          {hand.section && (
            <button
              type="button"
              className="vp-add-section"
              title={`A section here with its inputs and its results, whose formulas are those of ${hand.section.title}`}
              onClick={() => {
                const of = hand.section;

                if (of) {
                  hand.take(undefined);
                  void save({ sections: [{ page: page.id, copyOf: of.id }] });
                }
              }}
            >
              <PlaceIcon />
              <span>Place {hand.section.title || 'the calculation'} here</span>
            </button>
          )}
        </div>
      </div>
      {!panel.shown && current && !editing && !menu && (
        <LineBar
          grid={grid}
          onSettings={panel.onHide}
          items={[
            {
              label: 'Change it (Enter)',
              face: <PenIcon />,
              press: () => {
                startEdit(rows.indexOf(current), columns[1] ?? 'value');
              },
            },
            ...(cases.length === 0
              ? [
                  {
                    label: 'Compare cases',
                    face: <CasesIcon />,
                    press: () => {
                      const step = addCase(page.id, cases);

                      if (step) {
                        void save(step);
                      }
                    },
                  },
                ]
              : []),
            {
              label: 'Put on the whiteboard',
              face: <PlaceIcon />,
              press: () => {
                hand.takeLines(movable(selected), false);
              },
            },
            {
              label: 'Delete (Del)',
              face: <BinIcon />,
              danger: true,
              press: () => {
                remove(selected);
              },
            },
          ]}
        />
      )}
      {panel.shown && (
        <div className="vp-inspector">
          <InspectorButton className="insp-icon-button vp-hide" shown press={panel.onHide} />
          {current ? (
            inspecting && (
              <LineInspector
                line={shown ?? current.line}
                lines={lines}
                sections={allSections}
                pages={pages}
                onGo={onGo}
                onSet={onSet}
                onUnit={(id, unit) => {
                  void save({ lines: [{ id, unit }] });
                }}
                onChange={(change) => {
                  void save({ lines: [change] });
                }}
                onSelectUses={onSelectUses}
                onPut={
                  movable([shown ?? current.line]).length === 0
                    ? undefined
                    : () => {
                        hand.takeLines([shown ?? current.line], false);
                      }
                }
              />
            )
          ) : (
            <p className="vp-muted">Select a line to see what it depends on and what uses it.</p>
          )}
        </div>
      )}
      {menu &&
        createPortal(
          <ListMenu
            {...menu}
            entries={menu.entries.map((entry) =>
              entry.kind === 'item'
                ? {
                    ...entry,
                    onPick: () => {
                      // Closed first, the keyboard back on the page: a title's field then takes it
                      setMenu(undefined);
                      focusGrid();
                      entry.onPick?.();
                    },
                  }
                : entry,
            )}
            onClose={() => {
              setMenu(undefined);
              focusGrid();
            }}
          />,
          document.body,
        )}
    </div>
  );
}

// What is typed in the fields that add a line, kept for this window beside the page: a reload gives it back
const draftsKey = (page: number): string => `applied.lines-typed.${String(page)}`;

function keptDrafts(page: number): ReadonlyMap<string, string> {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(draftsKey(page)) ?? '[]');
    return new Map(
      (Array.isArray(kept) ? kept : []).filter(
        (entry): entry is [string, string] =>
          Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string',
      ),
    );
  } catch {
    return new Map();
  }
}

function keepDrafts(page: number, drafts: ReadonlyMap<string, string>): void {
  const held = [...drafts].filter(([, text]) => text.trim() !== '');

  try {
    if (held.length > 0) {
      sessionStorage.setItem(draftsKey(page), JSON.stringify(held));
    } else {
      sessionStorage.removeItem(draftsKey(page));
    }
  } catch {
    // Full or refused: kept until the page closes
  }
}

const COLUMN_WORDS: Readonly<Record<string, string>> = {
  name: 'Name',
  value: 'Value or formula',
  note: 'Note',
};

// A column's title: its case's name
const columnWords = (column: Column, cases: readonly PageCase[]): string =>
  COLUMN_WORDS[column] ?? cases.find(({ id }) => id === caseOf(column))?.name ?? '';

const columnClass = (column: Column): string =>
  caseOf(column) === undefined ? `vp-col-${column}` : 'vp-col-case';

// Whether a column is the case in use, left out for one that is of no case
const inUse = (column: Column, cases: readonly PageCase[]): boolean | undefined =>
  cases.find(({ id }) => id === caseOf(column))?.inUse;

// A line's result in a column: a trial's of that case, else the one kept
function resultIn(
  line: Variable,
  column: Column,
  cases: readonly PageCase[],
  trial: TrialResults,
  trialIn: number | undefined,
): LineResult | undefined {
  const id = caseOf(column);
  const other = id !== undefined && inUse(column, cases) === false ? id : undefined;

  return (
    (trialIn === other ? trial.get(line.id) : undefined) ??
    (other === undefined ? undefined : line.cases?.[String(other)]?.result) ??
    line.result
  );
}

/**
 * AddLine
 *
 * Args:    trial, page: what it is tried with as it is typed; choices: the names proposed, names: those a formula may read; pointing: the page pointed at from
 *          it, from the row it comes after; onTyping: what it holds while the keyboard is in it; value: what the field holds (kept by the page, so that it
 * *          outlives the field: one offered goes on in the section it makes); onChange: each key;
 *          onAdd: the line typed, taken; label: what a reader names the field; hint: what it says while empty; onFocusOut: Escape
 *          pressed, given what it held; autoFocus: focused when shown, the caret after what it holds
 * Returns: the field at the end of a section: `tau = Rf * C`, `C = 10 nF`, or a test alone; Enter
 *          takes the line at once, empties the field and stays in it
 */
function AddLine({
  trial,
  page,
  choices,
  names,
  pointing,
  row,
  onTyping,
  value,
  onChange,
  onAdd,
  label,
  hint,
  onFocusOut,
  autoFocus,
}: {
  trial: LineActions['trial'];
  page: number;
  choices: () => readonly Choice[];
  names: () => ReadonlyMap<string, Variable>;
  pointing: PagePointing;
  row: number;
  onTyping: (text: string | undefined) => void;
  value: string;
  onChange: (text: string) => void;
  onAdd: (text: string) => void;
  label: string;
  hint: string;
  onFocusOut: (text: string) => void;
  autoFocus?: boolean | undefined;
}): ReactElement {
  const drawn = useDrawn(value, trial, page);

  return (
    <FormulaField
      className="vp-add"
      value={value}
      choices={choices}
      label={label}
      placeholder={hint}
      testId="add-line"
      autoFocus={autoFocus === true}
      selectOnFocus={false}
      handleRef={pointing.handleRef}
      onPoint={pointing.onPoint(row)}
      drawn={drawn}
      palette="below"
      {...(value.includes('=')
        ? {
            pieces: inked(value, names()).map(({ text, rank }) => ({
              text,
              colour: rank === undefined ? undefined : nameColour(rank),
            })),
          }
        : {})}
      onLeave={() => {
        onTyping(undefined);
      }}
      onChange={(text) => {
        onTyping(text);
        onChange(text);
      }}
      onKey={(key) => {
        onTyping(undefined);

        if (key === 'Escape') {
          onChange('');
          onFocusOut(value);
        } else if (key === 'Enter' && value.trim()) {
          onAdd(value.trim());
          onChange('');
        }
      }}
    />
  );
}

// A line sent and not yet answered: what was typed, said to be on its way
function AddingView({ text }: { text: string }): ReactElement {
  return (
    <span className="vp-adding-line">
      <span className="vp-adding-text">{text}</span>
      <span className="vp-muted">Adding…</span>
    </span>
  );
}

/**
 * CellView
 *
 * Args:    column: the cell's; line: its line; set: its formula as on paper, once it is there; of: the case of the column; withCases: whether the page has
 *          some, a formula being then read under its name; result: its result, tried or kept; waits:
 *          whether a formula is being typed, whose faults are not said yet; tried: whether it is this line's
 * Returns: what the cell shows when it is not being changed
 */
function CellView({
  column,
  line,
  set,
  of,
  withCases,
  result,
  waits,
  tried,
}: {
  column: Column;
  line: Variable;
  set: string | undefined;
  of: PageCase | undefined;
  withCases: boolean;
  result: LineResult | undefined;
  waits: boolean;
  tried: boolean;
}): ReactElement | null {
  switch (column) {
    case 'name':
      return (
        <>
          <span className="vp-name-text">
            {nameOf(line)}
            {result?.function && (
              <span className="vp-letters">({result.function.letters.join(', ')})</span>
            )}
          </span>
          {withCases && line.formula !== undefined && (
            <FormulaText formula={formulaOf(line)} set={set} />
          )}
        </>
      );
    case 'note':
      return line.note ? <span className="vp-note">{line.note}</span> : null;
    case 'value':
      return (
        <span className="vp-valued">
          <ValueView line={line} set={set} />
          <ResultView line={line} result={result} waits={waits} tried={tried} />
        </span>
      );
    default:
      // A case: the value it gives, or what the formula gives in it
      return line.formula === undefined ? (
        <ValueView line={line} input={of && caseInput(line, of)} />
      ) : (
        <ResultView line={line} result={result} waits={waits} tried={tried} />
      );
  }
}

// The size of a formula set in a cell, in CSS pixels
const CELL_SET_PX = 16;

// A formula as on paper, its line typed on hover; until it is there, that line with its names in blue
function FormulaText({ formula, set }: { formula: string; set: string | undefined }): ReactElement {
  if (set !== undefined) {
    return (
      <span className="vp-formula vp-set" title={formula}>
        <SetView set={set} typed={formula} size={CELL_SET_PX} />
      </span>
    );
  }

  return (
    <span className="vp-formula">
      {formulaTokens(formula).map((token, at) =>
        token.name ? (
          <span key={at} className="vp-ref">
            {token.text}
          </span>
        ) : (
          token.text
        ),
      )}
    </span>
  );
}

// A line's value or formula; input: its value in a case, as its cell takes it
function ValueView({
  line,
  input,
  set,
}: {
  line: Variable;
  input?: string | undefined;
  set?: string | undefined;
}): ReactElement {
  if (line.empty === true && !input) {
    return (
      <span className="vp-given">
        <span className="vp-box vp-empty">To fill</span>
      </span>
    );
  }

  if (line.kind === 'colour') {
    return (
      <span className="vp-colour">
        <span
          className="vp-swatch"
          style={{ background: hexOf(line.rgba ?? 0xff) }}
          title="Light"
        />
        <span
          className="vp-swatch"
          style={{ background: hexOf(line.dark ?? line.rgba ?? 0xff) }}
          title="Dark"
        />
        <span>{hexOf(line.rgba ?? 0xff)}</span>
        {line.dark !== undefined && <span className="vp-muted">{hexOf(line.dark)}</span>}
      </span>
    );
  }

  if (line.kind === 'textStyle') {
    const style = line.style;
    return (
      <span className="vp-style">
        {style
          ? `Text ${String(style.size)} px, line height ${style.lineHeight === 0 ? 'auto' : `${String(style.lineHeight)} %`}`
          : 'Text'}
      </span>
    );
  }

  const listed = line.formula === undefined ? undefined : literalList(formulaOf(line));

  if (listed) {
    return <ListValue column={listed} />;
  }

  if (line.formula !== undefined) {
    return <FormulaText formula={`= ${formulaOf(line)}`} set={set} />;
  }

  const [number = '0', ...unit] = (input ?? inputOf(line)).split(' ');

  return (
    <span className="vp-given">
      <span className="vp-box">{number}</span>
      {(unit.length > 0 || line.tolerance !== undefined) && (
        <span className="vp-unit">
          {[...unit, ...(line.tolerance === undefined ? [] : [`± ${line.tolerance}`])].join(' ')}
        </span>
      )}
    </span>
  );
}

// A line's result beside its formula
function ResultView(props: Parameters<typeof ResultWords>[0]): ReactElement | null {
  const words = ResultWords(props);
  return (
    words && (
      <span className="vp-gives" data-part="result">
        {words}
      </span>
    )
  );
}

function ResultWords({
  line,
  result,
  waits,
  tried,
}: {
  line: Variable;
  result: LineResult | undefined;
  waits: boolean;
  tried: boolean;
}): ReactElement | null {
  if (!result || result.written || (line.kind !== 'number' && line.kind !== 'test')) {
    return null;
  }

  if (result.error !== undefined) {
    // A value to fill says it in its own box
    if (waits || result.empty) {
      return null;
    }

    return waiting(result) ? (
      <span className="vp-muted">{result.unfinished ? 'To finish' : result.error}</span>
    ) : (
      <span className="vp-error">{result.error}</span>
    );
  }

  if (result.test !== undefined) {
    // The engine's own words, as the inspector says them: "True, 51 of 51", "False from n = 40"
    const failing = result.fails?.length ?? 0;
    const words =
      result.text ??
      (result.test
        ? result.cases
          ? `True, ${String(result.cases)} of ${String(result.cases)}`
          : 'True'
        : result.cases
          ? `False: ${String(failing)} of ${String(result.cases)}`
          : 'False');
    return (
      <span className="vp-test" data-holds={result.test} data-verdict={result.verdict}>
        {words}
      </span>
    );
  }

  // A given value is its own result: nothing more to read, unless a formula is being typed over it; a list
  // given shows itself too
  if ((line.formula === undefined || literalList(formulaOf(line))) && !tried) {
    return null;
  }

  if (result.list) {
    const numbers = result.list.values.filter(
      (value): value is number => typeof value === 'number',
    );
    return (
      <>
        <strong className="vp-result">{result.text}</strong>
        <Spark values={numbers} />
      </>
    );
  }

  const range = rangeWords(result);

  return (
    <>
      <strong className="vp-result">{resultWords(result, line.form)}</strong>
      {range && <small className="vp-range">{range}</small>}
      {result.note !== undefined && <small className="vp-range">{result.note}</small>}
    </>
  );
}

function DiamondIcon(): ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l9 9-9 9-9-9z" />
    </svg>
  );
}

// Four tiles, one a diamond: the prefabs
function PrefabsIcon(): ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 4h6v6H4zM4 14h6v6H4zM14 14h6v6h-6zM17 3l4 4-4 4-4-4z" />
    </svg>
  );
}

function GripIcon(): ReactElement {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      {[3, 6, 9].flatMap((y) =>
        [4, 8].map((x) => <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="1" />),
      )}
    </svg>
  );
}

function PenIcon(): ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />
    </svg>
  );
}

function BinIcon(): ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}

function PlusIcon(): ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
