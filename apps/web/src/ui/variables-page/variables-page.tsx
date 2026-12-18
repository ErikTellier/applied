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
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { hexOf } from '@applied/contracts/brick';
import type { LineResult, VariableSection } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Variable, VariableChange } from '../../api/variables.js';
import { boardSections, inputOf, type LineActions } from '../../board/lines.js';
import { boardVariables } from '../../board/variables.js';
import {
  COLUMNS,
  EDITABLE,
  formulaTokens,
  linesText,
  moveCursor,
  readPasted,
  type Column,
  type Cursor,
} from './cells.js';
import { FormulaField } from './formula-field.js';
import { LineInspector, type LineInspectorProps } from './line-inspector.js';
import { PageCheck } from './page-check.js';
import './variables-page.css';

/**
 * VariablesPageProps
 *
 * Usage:  page: the variables page shown; pages: every page of the project; actions: the lines'
 * changes (engine.lines); onUndo, onRedo: the project's history; onOpenPage: another page opened;
 * onSelectUses: the objects that follow a line opened on their page and selected.
 */
export interface VariablesPageProps {
  page: NotebookPage;
  pages: readonly NotebookPage[];
  actions: LineActions;
  onUndo: () => void;
  onRedo: () => void;
  onOpenPage: (id: number) => void;
  onSelectUses: LineInspectorProps['onSelectUses'];
}

// A row of the page: a line and its section
interface Row {
  line: Variable;
  section: VariableSection;
}

// The cell being changed, and what is typed in it
interface Editing {
  id: number;
  column: Column;
  text: string;
}

// A line asked for on another page, selected once that page is shown
const pending: { line?: number | undefined } = {};

function askLine(id: number): void {
  pending.line = id;
}

// The row of the line asked for, taken once
function takeAsked(rows: readonly Row[]): number {
  const at = rows.findIndex((row) => row.line.id === pending.line);
  pending.line = undefined;
  return Math.max(0, at);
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
  onOpenPage,
  onSelectUses,
}: VariablesPageProps): ReactElement {
  const lines = useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const allSections = useSyncExternalStore(subscribeSections, () => boardSections.all());
  const sections = useMemo(
    () => allSections.filter((section) => section.page === page.id).sort(byOrder),
    [allSections, page.id],
  );
  const rows = useMemo<Row[]>(
    () =>
      sections.flatMap((section) =>
        lines
          .filter((line) => line.section === section.id)
          .slice()
          .sort(byOrder)
          .map((line) => ({ line, section })),
      ),
    [lines, sections],
  );
  // Every name a formula may read: the lines' own names, and dotted ones of other sections
  const names = useMemo(
    () => [
      ...new Set(
        lines.flatMap((line) =>
          line.kind === 'number' || line.kind === 'test' ? [line.line ?? line.name] : [],
        ),
      ),
    ],
    [lines],
  );

  const [cursor, setCursor] = useState<Cursor>(() => ({ row: takeAsked(rows), column: 1 }));
  const [anchor, setAnchor] = useState<number | undefined>(undefined);
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [trial, setTrial] = useState<Map<number, LineResult>>(new Map());
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // The first line typed on an empty page made its first section: its field takes the keyboard on
  const [followed, setFollowed] = useState(false);
  const [titling, setTitling] = useState<{ id: number; text: string } | undefined>(undefined);
  const [dragged, setDragged] = useState<
    { kind: 'line'; id: number } | { kind: 'section'; id: number } | undefined
  >(undefined);
  const grid = useRef<HTMLDivElement>(null);
  const tried = useRef(0);

  const current = rows[Math.min(cursor.row, rows.length - 1)];
  const selected = useMemo(() => {
    const from = Math.min(anchor ?? cursor.row, cursor.row);
    const to = Math.max(anchor ?? cursor.row, cursor.row);
    return rows.slice(from, to + 1).map((row) => row.line);
  }, [anchor, cursor.row, rows]);

  // The cell the keyboard is on, in sight
  useEffect(() => {
    grid.current
      ?.querySelector('[data-cursor="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cursor]);

  // A change sent: what it refused said, the trial's results let go once it is kept
  const save = (change: Parameters<LineActions['save']>[0]): Promise<boolean> =>
    actions.save(change).then(
      () => {
        setNotice(undefined);
        setTrial(new Map());
        return true;
      },
      (error: unknown) => {
        setNotice(error instanceof Error ? error.message : 'The change was not kept.');
        setTrial(new Map());
        return false;
      },
    );

  // What is typed tried, its results shown before it is kept
  const tryInput = (id: number, input: string): void => {
    const asked = ++tried.current;
    actions.trial([{ id, input }]).then(
      (results) => {
        if (asked === tried.current) {
          setTrial(results);
        }
      },
      () => undefined,
    );
  };

  const focusGrid = (): void => {
    grid.current?.focus({ preventScroll: true });
  };

  const startEdit = (row: number, column: Column, typed?: string): void => {
    const line = rows[row]?.line;

    if (!line || !EDITABLE.has(column)) {
      return;
    }

    // A text style is changed in the inspector of the whiteboards, not typed
    if (column === 'value' && line.kind === 'textStyle') {
      return;
    }

    const text =
      column === 'name'
        ? (line.line ?? line.name)
        : column === 'value'
          ? inputOf(line)
          : (line.note ?? '');
    setEditing({ id: line.id, column, text: typed ?? text });
  };

  // The cell being changed kept, the cursor moved after it when asked
  const commit = (then?: Cursor): void => {
    const edit = editing;
    setEditing(undefined);

    if (then) {
      setCursor(then);
      setAnchor(undefined);
    }

    focusGrid();

    if (!edit) {
      return;
    }

    const line = boardVariables.byId(edit.id);
    const text = edit.text.trim();

    if (!line) {
      return;
    }

    const change: VariableChange | undefined =
      edit.column === 'name'
        ? text && text !== (line.line ?? line.name)
          ? { id: line.id, line: text }
          : undefined
        : edit.column === 'value'
          ? text && text !== inputOf(line)
            ? { id: line.id, input: text }
            : undefined
          : text !== (line.note ?? '')
            ? { id: line.id, note: text || null }
            : undefined;

    if (change) {
      void save({ lines: [change] });
    } else {
      setTrial(new Map());
    }
  };

  const giveUp = (): void => {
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

    if (command && (event.key === 'z' || event.key === 'Z')) {
      event.preventDefault();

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

    const column = COLUMNS[cursor.column] ?? 'value';

    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.shiftKey) {
      event.preventDefault();
      setAnchor(anchor ?? cursor.row);
      setCursor(moveCursor(cursor, event.key, false, rows.length) ?? cursor);
      return;
    }

    const moved = moveCursor(cursor, event.key, event.shiftKey, rows.length);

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
          name: line.line ?? line.name,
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

    const pasted = readPasted(event.clipboardData.getData('text/plain'));

    if (pasted.length === 0) {
      return;
    }

    event.preventDefault();
    // In the section of the line selected, else the page's last
    const section = current?.section ?? sections.at(-1);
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
      deleted: rows.filter((row) => row.section.id === section.id).map((row) => row.line),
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
      askLine(id);
      onOpenPage(line.home);
    }
  };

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

  // Each section's first row of the page
  const firstRows = new Map<number, number>();
  let counted = 0;

  for (const section of sections) {
    firstRows.set(section.id, counted);
    counted += rows.filter((row) => row.section.id === section.id).length;
  }

  return (
    <div className="vp" data-testid="variables-page">
      <div
        ref={grid}
        className="vp-page"
        role="grid"
        aria-label={page.title}
        aria-multiselectable="true"
        tabIndex={0}
        onKeyDown={onGridKey}
        onCopy={onCopy}
        onPaste={onPaste}
      >
        <header className="vp-head">
          <h1>{page.title}</h1>
          <p>Change a value in a box: what depends on it follows.</p>
        </header>
        {notice && (
          <p className="vp-notice" role="alert">
            {notice}
          </p>
        )}
        {sections.length === 0 && (
          <section className="vp-section" aria-label="New lines">
            <AddLine
              names={names}
              place={{ home: page.id }}
              save={(change) =>
                save(change).then((kept) => {
                  setFollowed(kept);
                  return kept;
                })
              }
              label="Add a line"
              onFocusOut={focusGrid}
            />
          </section>
        )}
        {sections.map((section) => {
          const own = rows.filter((row) => row.section.id === section.id);
          const first = firstRows.get(section.id) ?? 0;

          return (
            <section
              key={section.id}
              className="vp-section"
              aria-label={section.title || 'Untitled section'}
              data-dragging={dragged?.kind === 'section' && dragged.id === section.id}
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
                    onDoubleClick={() => {
                      setTitling({ id: section.id, text: section.title });
                    }}
                  >
                    {section.title || <span className="vp-muted">Untitled section</span>}
                  </h2>
                )}
                <button
                  type="button"
                  className="vp-icon"
                  aria-label="Rename the section"
                  title="Rename the section"
                  onClick={() => {
                    setTitling({ id: section.id, text: section.title });
                  }}
                >
                  <PenIcon />
                </button>
                <button
                  type="button"
                  className="vp-icon"
                  aria-label="Delete the section"
                  title="Delete the section and its lines"
                  onClick={() => {
                    deleteSection(section);
                  }}
                >
                  <BinIcon />
                </button>
              </div>
              <table className="vp-table">
                <thead>
                  <tr>
                    <th scope="col" className="vp-col-name">
                      Name
                    </th>
                    <th scope="col" className="vp-col-value">
                      Value or formula
                    </th>
                    <th scope="col" className="vp-col-result">
                      Result
                    </th>
                    <th scope="col" className="vp-col-note">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {own.map(({ line }, offset) => {
                    const row = first + offset;
                    const isSelected = selected.some((chosen) => chosen.id === line.id);

                    return (
                      <tr
                        key={line.id}
                        aria-selected={isSelected}
                        data-line={line.line ?? line.name}
                        data-dragging={dragged?.kind === 'line' && dragged.id === line.id}
                        onDragOver={dragged?.kind === 'line' ? allowDrop : undefined}
                        onDrop={(event) => {
                          event.preventDefault();

                          if (dragged?.kind === 'line') {
                            dropLine(dragged.id, section, line.id);
                          }

                          setDragged(undefined);
                        }}
                      >
                        {COLUMNS.map((column, at) => {
                          const here = cursor.row === row && cursor.column === at;
                          const edit =
                            editing?.id === line.id && editing.column === column
                              ? editing
                              : undefined;
                          const Cell = column === 'name' ? 'th' : 'td';

                          return (
                            <Cell
                              key={column}
                              scope={column === 'name' ? 'row' : undefined}
                              role="gridcell"
                              className={`vp-cell vp-col-${column}`}
                              data-cursor={here}
                              data-column={column}
                              onPointerDown={() => {
                                if (!edit) {
                                  setCursor({ row, column: at });
                                  setAnchor(undefined);
                                }
                              }}
                              onDoubleClick={() => {
                                startEdit(row, column);
                              }}
                            >
                              {column === 'name' && (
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
                              {edit ? (
                                <FormulaField
                                  value={edit.text}
                                  names={column === 'value' ? names : []}
                                  label={`${COLUMN_WORDS[column]} of ${line.line ?? line.name}`}
                                  autoFocus
                                  onChange={(text) => {
                                    setEditing({ ...edit, text });

                                    if (column === 'value') {
                                      tryInput(line.id, text);
                                    }
                                  }}
                                  onKey={(key, back) => {
                                    if (key === 'Escape') {
                                      giveUp();
                                    } else if (key === 'Enter') {
                                      commit();
                                    } else {
                                      commit(
                                        moveCursor({ row, column: at }, 'Tab', back, rows.length),
                                      );
                                    }
                                  }}
                                />
                              ) : (
                                <CellView
                                  column={column}
                                  line={line}
                                  result={trial.get(line.id) ?? line.result}
                                />
                              )}
                            </Cell>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr
                    className="vp-add-row"
                    onDragOver={dragged?.kind === 'line' ? allowDrop : undefined}
                    onDrop={(event) => {
                      event.preventDefault();

                      if (dragged?.kind === 'line') {
                        dropLine(dragged.id, section, undefined);
                      }

                      setDragged(undefined);
                    }}
                  >
                    <td colSpan={4}>
                      <AddLine
                        names={names}
                        place={{ section: section.id }}
                        save={save}
                        label={`Add a line to ${section.title || 'the section'}`}
                        onFocusOut={focusGrid}
                        autoFocus={followed && section.id === sections[0]?.id}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          );
        })}
        <button type="button" className="vp-add-section" onClick={addSection}>
          <PlusIcon />
          <span>Add a section</span>
        </button>
      </div>
      <div className="vp-inspector">
        <PageCheck lines={rows.map((row) => row.line)} onGo={onGo} />
        {current ? (
          <LineInspector
            line={current.line}
            lines={lines}
            sections={allSections}
            pages={pages}
            onGo={onGo}
            onSet={onSet}
            onSelectUses={onSelectUses}
          />
        ) : (
          <p className="vp-muted">Select a line to see what it depends on and what uses it.</p>
        )}
      </div>
    </div>
  );
}

const COLUMN_WORDS: Readonly<Record<Column, string>> = {
  name: 'Name',
  value: 'Value or formula',
  result: 'Result',
  note: 'Note',
};

/**
 * AddLine
 *
 * Args:    names: those proposed; place: the section the line goes in, or the page (its first
 *          section made); save: the change sent; label: what a reader names the field; onFocusOut:
 *          Escape pressed
 * Returns: the field at the end of a section: `tau = Rf * C`, `C = 10 nF`, or a test alone; Enter
 *          adds the line and stays in the field
 */
function AddLine({
  names,
  place,
  save,
  label,
  onFocusOut,
  autoFocus,
}: {
  names: readonly string[];
  place: { section: number } | { home: number };
  save: (change: { lines: VariableChange[] }) => Promise<boolean>;
  label: string;
  onFocusOut: () => void;
  autoFocus?: boolean | undefined;
}): ReactElement {
  const [text, setText] = useState('');

  return (
    <FormulaField
      className="vp-add"
      value={text}
      names={names}
      label={label}
      placeholder="Add a line: name = value or formula, or a test"
      testId="add-line"
      autoFocus={autoFocus === true}
      onChange={setText}
      onKey={(key) => {
        if (key === 'Escape') {
          setText('');
          onFocusOut();
        } else if (key === 'Enter' && text.trim()) {
          void save({ lines: [{ ...place, text: text.trim() }] }).then((kept) => {
            if (kept) {
              setText('');
            }
          });
        }
      }}
    />
  );
}

/**
 * CellView
 *
 * Args:    column: the cell's; line: its line; result: its result, tried or kept
 * Returns: what the cell shows when it is not being changed
 */
function CellView({
  column,
  line,
  result,
}: {
  column: Column;
  line: Variable;
  result: LineResult | undefined;
}): ReactElement | null {
  switch (column) {
    case 'name':
      return <span className="vp-name-text">{line.line ?? line.name}</span>;
    case 'note':
      return line.note ? <span className="vp-note">{line.note}</span> : null;
    case 'result':
      return <ResultView line={line} result={result} />;
    case 'value':
      return <ValueView line={line} />;
  }
}

function ValueView({ line }: { line: Variable }): ReactElement {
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

  if (line.formula !== undefined) {
    return (
      <span className="vp-formula">
        {formulaTokens(line.formula).map((token, at) =>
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

  return (
    <span className="vp-given">
      <span className="vp-box">{String(line.number ?? 0)}</span>
      {line.unit && <span className="vp-unit">{line.unit}</span>}
    </span>
  );
}

function ResultView({
  line,
  result,
}: {
  line: Variable;
  result: LineResult | undefined;
}): ReactElement | null {
  if (!result || (line.kind !== 'number' && line.kind !== 'test')) {
    return null;
  }

  if (result.error !== undefined) {
    return <span className="vp-error">{result.error}</span>;
  }

  if (result.test !== undefined) {
    const failing = result.fails?.length ?? 0;
    return (
      <span className="vp-test" data-holds={result.test}>
        {result.test
          ? result.cases
            ? `True, ${String(result.cases)} cases`
            : 'True'
          : result.cases
            ? `False: ${String(failing)} of ${String(result.cases)}`
            : 'False'}
      </span>
    );
  }

  // A given value is its own result: nothing more to read
  if (line.formula === undefined) {
    return null;
  }

  return <strong className="vp-result">{result.text}</strong>;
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
