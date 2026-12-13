// A Database page's side panel (docs/specs/database-editor.md, item 12): docked at the board's
// right, 320 wide, beside the canvas (the canvas narrower, never covered). Its first tab shows
// what is selected (a table and its columns, a relation, an enum, a group, several things, or
// "Select a table, a view, a relation, an enum or a group"), its second the page's Problems. It reads and
// edits through DatabaseEditing alone, and the engine's DatabaseActions for what spans more than
// one definition. Its × (or Ctrl+., the page's key) closes it; the page opens it again on the next
// selection.
import { useState, type ReactElement } from 'react';
import type { PageChecked, PageProblem } from '../../api/notebook.js';
import type { DatabaseEditing, DatabaseSelection } from '../../diagrams/database-model.js';
import { databaseTabName, selectionId, type DatabaseActions } from './database-actions.js';
import { DatabaseProblems } from './database-problems.js';
import { EnumSection } from './enum-section.js';
import { FocusSection } from './focus-section.js';
import { useEditingVersion } from './fields.js';
import { GroupSection, SeveralSection } from './group-section.js';
import { RelationSection } from './relation-section.js';
import { RoutineSection } from './routine-section.js';
import { SequenceSection } from './sequence-section.js';
import type { PageChecks } from '../../diagrams/database-checks.js';
import { TableSection, type TableField } from './table-section.js';
import type { PartOpen } from './table-parts.js';
import { ReadSection, ViewSection, type ViewField } from './view-section.js';

/** The panel's tabs: what is selected, and the page's problems. */
export type DatabasePanelTab = 'selection' | 'problems';

/**
 * PanelFocus
 *
 * Usage:  a field a ribbon button asks the panel to focus, its text selected: the name (a
 * table's, an enum's or a group's), a table's note, a relation's constraint name, or an enum's last
 * value (just added). `n` changes at every ask, so the same field can be asked twice.
 */
export interface PanelFocus {
  field: TableField | ViewField | 'constraint' | 'lastValue' | 'body';
  n: number;
}

/**
 * ColumnFocus
 *
 * Usage:  a column to open with its name selected: a new column (Enter, "+") or Edit. A new object
 * at each ask.
 */
export interface ColumnFocus {
  table: string;
  id: number;
}

/**
 * PartFocus
 *
 * Usage:  an index or a check to open with its first field focused (Enter, I, a new one), from
 * the engine. A new object at each ask.
 */
export interface PartFocus {
  table: string;
  kind: 'index' | 'check';
  id: number;
}

// The index or check a selection names, if any
function partOf(selection: DatabaseSelection): (PartOpen & { table: string }) | undefined {
  return selection.kind === 'index' || selection.kind === 'check'
    ? { table: selection.table, kind: selection.kind, id: selection.id }
    : undefined;
}

/** The text shown when nothing is selected. */
export const NOTHING_SELECTED = 'Select a table, a view, a relation, an enum or a group';

// The selection tab's name, as the design shows it
function tabTitle(selection: DatabaseSelection): string {
  const name = databaseTabName(selection);

  // A column, an index or a check shows its table (a view's column, its view)
  return name === 'Column' || name === 'Index' || name === 'Check'
    ? 'Table'
    : name === 'Read'
      ? 'View'
      : (name ?? 'Selection');
}

/**
 * DatabasePanel
 *
 * Args:    editing: the engine's Database editing (undefined until the engine offers it: the
 *          panel then says what to select); actions: the engine's other commands; checked: the
 *          page's problems, those ignored and the counts; onPickProblem: a problem clicked;
 *          checks, onChecks: the page's design checks and their change
 *          (docs/specs/database-design-checks.md); tab, onTab: the tab shown; onClose: × pressed;
 *          focusColumn: a column to open, its name selected; focus: a field asked by the ribbon;
 *          onFolded: a column folded, the focus to give back to the board
 * Returns: the panel
 */
export function DatabasePanel({
  editing,
  actions,
  checked,
  onPickProblem,
  checks,
  onChecks,
  tab,
  onTab,
  onClose,
  focusColumn,
  focusPart,
  focus,
  onFolded,
}: {
  editing: DatabaseEditing | undefined;
  actions: DatabaseActions;
  checked: PageChecked;
  onPickProblem: (problem: PageProblem) => void;
  checks: PageChecks;
  onChecks: (checks: PageChecks) => void;
  tab: DatabasePanelTab;
  onTab: (tab: DatabasePanelTab) => void;
  onClose: () => void;
  focusColumn?: ColumnFocus | undefined;
  focusPart?: PartFocus | undefined;
  focus?: PanelFocus | undefined;
  onFolded?: () => void;
}): ReactElement {
  useEditingVersion(editing);
  const selection: DatabaseSelection = editing?.selection() ?? { kind: 'none' };
  const id = selectionId(selection);
  // The column open in the list, and the one whose name to select (its counter)
  const [open, setOpen] = useState<{ table: string; id: number } | undefined>(undefined);
  const [nameAsk, setNameAsk] = useState<{ id: number; n: number } | undefined>(undefined);
  // The selection and the column focus last followed (React's way of following a value)
  const [seen, setSeen] = useState<string | undefined>(undefined);
  const [seenFocus, setSeenFocus] = useState<ColumnFocus | undefined>(undefined);
  // The index or check open in the lists, and the part focus last followed
  const [openPart, setOpenPart] = useState<(PartOpen & { table: string }) | undefined>(undefined);
  const [seenPart, setSeenPart] = useState<PartFocus | undefined>(undefined);

  if (seen !== id) {
    setSeen(id);
    // An index or check selected on the board opens (kept as it is when it is the one open)
    const part = partOf(selection);
    setOpenPart((was) =>
      part && was?.table === part.table && was.kind === part.kind && was.id === part.id
        ? was
        : part,
    );
    // A column selected on the board opens; another selection folds the list
    setOpen(
      selection.kind === 'columns' && selection.ids[0] !== undefined
        ? { table: selection.table, id: selection.ids[0] }
        : undefined,
    );
  }

  if (seenFocus !== focusColumn) {
    setSeenFocus(focusColumn);

    if (focusColumn !== undefined) {
      setOpen({ table: focusColumn.table, id: focusColumn.id });
      setNameAsk({ id: focusColumn.id, n: (nameAsk?.n ?? 0) + 1 });
    }
  }

  if (seenPart !== focusPart) {
    setSeenPart(focusPart);

    if (focusPart !== undefined) {
      setOpen(undefined);
      setOpenPart({ ...focusPart, n: (openPart?.n ?? 0) + 1 });
    }
  }

  const ask = (field: PanelFocus['field']): number | undefined =>
    focus?.field === field ? focus.n : undefined;

  const content = (): ReactElement => {
    if (editing === undefined || selection.kind === 'none') {
      return <p className="dbp-empty">{NOTHING_SELECTED}</p>;
    }

    // A view, or its columns (docs/specs/database-schemas-views.md, item 16)
    const viewKey =
      selection.kind === 'view'
        ? selection.key
        : selection.kind === 'columns' && editing.view(selection.table) !== undefined
          ? selection.table
          : undefined;

    if (viewKey !== undefined) {
      return (
        <ViewSection
          key={viewKey}
          editing={editing}
          viewKey={viewKey}
          open={open?.table === viewKey ? open.id : undefined}
          onOpen={(column, selectName) => {
            setOpen(column === undefined ? undefined : { table: viewKey, id: column });

            if (column === undefined) {
              onFolded?.();
            }

            if (column !== undefined && selectName === true) {
              setNameAsk({ id: column, n: (nameAsk?.n ?? 0) + 1 });
            }
          }}
          focusField={
            focus?.field === 'name' ||
            focus?.field === 'note' ||
            focus?.field === 'query' ||
            focus?.field === 'read' ||
            focus?.field === 'from' ||
            focus?.field === 'schema'
              ? { field: focus.field, n: focus.n }
              : undefined
          }
          focusName={nameAsk}
        />
      );
    }

    switch (selection.kind) {
      case 'view':
        return <p className="dbp-empty">{NOTHING_SELECTED}</p>;
      case 'read':
        return <ReadSection key={selection.key} editing={editing} readKey={selection.key} />;
      case 'tables':
      case 'columns':
      case 'index':
      case 'check': {
        const keys = selection.kind === 'tables' ? selection.keys : [selection.table];
        const [key] = keys;

        if (keys.length > 1 || key === undefined) {
          return (
            <SeveralSection editing={editing} actions={actions} count={keys.length} tables={keys} />
          );
        }

        return (
          <TableSection
            key={key}
            editing={editing}
            actions={actions}
            tableKey={key}
            open={open?.table === key ? open.id : undefined}
            onOpen={(column, selectName) => {
              setOpen(column === undefined ? undefined : { table: key, id: column });

              // A column folded (Escape, Enter in its last field): the keys back to the board
              if (column === undefined) {
                onFolded?.();
              }

              if (column !== undefined && selectName === true) {
                setNameAsk({ id: column, n: (nameAsk?.n ?? 0) + 1 });
              }
            }}
            focusField={
              focus?.field === 'name' || focus?.field === 'note' || focus?.field === 'schema'
                ? { field: focus.field, n: focus.n }
                : undefined
            }
            focusName={nameAsk}
            openPart={openPart?.table === key ? openPart : undefined}
            onOpenPart={(part) => {
              setOpen(undefined);
              setOpenPart(part ? { ...part, table: key } : undefined);
            }}
          />
        );
      }
      case 'relation':
        return (
          <RelationSection
            key={selection.key}
            editing={editing}
            actions={actions}
            relationKey={selection.key}
            focusName={ask('constraint')}
          />
        );
      case 'enum':
        return (
          <EnumSection
            key={selection.key}
            editing={editing}
            actions={actions}
            enumKey={selection.key}
            focusName={ask('name')}
            focusLast={ask('lastValue')}
            focusSchema={ask('schema')}
          />
        );
      case 'group':
        return (
          <GroupSection
            key={selection.key}
            editing={editing}
            actions={actions}
            groupKey={selection.key}
            focusName={ask('name')}
            focusSchema={ask('schema')}
          />
        );
      case 'sequence':
        return (
          <SequenceSection
            key={selection.key}
            editing={editing}
            sequenceKey={selection.key}
            focusName={ask('name')}
          />
        );
      case 'routine':
        return (
          <RoutineSection
            key={selection.key}
            editing={editing}
            routineKey={selection.key}
            focusName={ask('name')}
            focusBody={ask('body')}
          />
        );
      case 'mixed':
        return (
          <SeveralSection
            editing={editing}
            actions={actions}
            count={selection.count}
            tables={undefined}
          />
        );
    }
  };

  return (
    <aside className="dbp" aria-label="Database panel">
      <div className="dbp-tabs" role="tablist" aria-label="Panel">
        <button
          type="button"
          role="tab"
          id="dbp-tab-selection"
          aria-selected={tab === 'selection'}
          aria-controls="dbp-selection"
          className="dbp-tab"
          onClick={() => {
            onTab('selection');
          }}
        >
          {tabTitle(selection)}
        </button>
        <button
          type="button"
          role="tab"
          id="dbp-tab-problems"
          aria-selected={tab === 'problems'}
          aria-controls="problems-panel"
          className="dbp-tab"
          onClick={() => {
            onTab('problems');
          }}
        >
          Problems{' '}
          <span className="dbp-tab-count">{checked.counts.error + checked.counts.warning}</span>
        </button>
        <span className="dbp-spacer" />
        <button
          type="button"
          className="dbp-close"
          aria-label="Close the panel (Ctrl+.)"
          title="Close the panel (Ctrl+.)"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {tab === 'selection' ? (
        <div
          id="dbp-selection"
          role="tabpanel"
          aria-labelledby="dbp-tab-selection"
          className="dbp-body"
        >
          <FocusSection actions={actions} />
          {content()}
        </div>
      ) : (
        <div
          id="problems-panel"
          role="tabpanel"
          aria-labelledby="dbp-tab-problems"
          className="dbp-body dbp-problems"
        >
          <DatabaseProblems
            checked={checked}
            editing={editing}
            onPick={onPickProblem}
            checks={checks}
            onChecks={onChecks}
          />
        </div>
      )}
    </aside>
  );
}
