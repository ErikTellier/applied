// A table in the side panel (docs/specs/database-editor.md, item 12): its name, colour, icon,
// group and note, then its Columns, a row each (badge, name, type, flags), dragged by its handle
// to reorder (or Alt+↑ ↓ on the handle), "+ Add column" at the end. A click on a row opens the
// column in place, its fields under it, the others folded; a column selected on the board opens
// the same way. Every change is one edit of the table through DatabaseEditing.
import { useState, type ReactElement } from 'react';
import {
  addColumn,
  moveColumns,
  moveColumnTo,
  type ColumnDef,
  type DatabaseEditing,
  type TableDef,
} from '../../diagrams/database-model.js';
import { parseType } from './column-type.js';
import { ColumnFields } from './column-fields.js';
import { shownColumns } from '../../diagrams/database-layout.js';
import type { DatabaseActions } from './database-actions.js';
import { TableRoutineParts } from './table-routine-parts.js';
import { DetailSegments } from './focus-section.js';
import { ModelSection } from './model-section.js';
import { reorderIndex, Select, Swatches, TextField } from './fields.js';
import { TableIconGrid } from './table-icons.js';
import { TableParts, type PartOpen } from './table-parts.js';
import { isIndexed } from '../../diagrams/database-indexes.js';
import { nameTakenIn, renamed, SchemaField } from './schema-field.js';
import { inSchema } from '../../diagrams/database-views.js';
import { COLORS } from '../inspector.js';
import { EyeOffIcon } from '../icons.js';

/** Which of a table's fields a ribbon button asks the panel to focus. */
export type TableField = 'name' | 'note' | 'schema';

/**
 * nameTaken
 *
 * Args:    editing: the engine's; name: a table's or an enum's new name; self: its own key
 * Returns: the error shown when another table or enum of the page has it, else undefined
 */
export function nameTaken(
  editing: DatabaseEditing,
  name: string,
  self: string,
): string | undefined {
  // Unique within its schema (docs/specs/database-schemas-views.md, item 2)
  const schema = editing.objects().find((item) => item.key === self)?.schema;
  const trimmed = name.trim();

  // A sequence shares the default schema's tables' names (docs/specs/database-routines.md)
  if (
    schema === undefined &&
    editing.sequences?.().some((item) => item.key !== self && item.name === trimmed) === true
  ) {
    return `A sequence named ${trimmed} exists`;
  }

  return nameTakenIn(editing, name, self, schema);
}

// A column's badge, the block's: a key, or U for unique
function Badge({ column }: { column: ColumnDef }): ReactElement {
  if (column.pk) {
    return (
      <span className="dbp-badge dbp-badge-key" title="Primary key" aria-label="Primary key">
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none">
          <circle cx="8" cy="15" r="5" stroke="currentColor" strokeWidth="2.5" />
          <path d="M11.5 11.5L20 3M17 6l3 3" stroke="currentColor" strokeWidth="2.5" />
        </svg>
      </span>
    );
  }

  return column.unique ? (
    <span className="dbp-badge" title="Unique" aria-label="Unique">
      U
    </span>
  ) : (
    <span className="dbp-badge-none" />
  );
}

// A column's flags after its name: AI GEN NN CK IX, the block's order
function Flags({ column, indexed }: { column: ColumnDef; indexed: boolean }): ReactElement {
  const flags = [
    ...(column.increment !== null ? [['AI', `Auto-increment: ${column.increment}`]] : []),
    ...(column.generated ? [['GEN', `Generated: ${column.generated.expr}`]] : []),
    ...(column.notNull && !column.pk ? [['NN', 'Not null']] : []),
    ...(column.check !== null ? [['CK', `Check: ${column.check}`]] : []),
    ...(indexed ? [['IX', 'In an index']] : []),
  ];

  return (
    <span className="dbp-flags">
      {flags.map(([flag, title]) => (
        <span key={flag} className="dbp-flag" title={title}>
          {flag}
        </span>
      ))}
    </span>
  );
}

/**
 * TableSection
 *
 * Args:    editing, actions: the engine's; tableKey: the table shown; open: the column open (from
 *          the board's column selection), or undefined; onOpen: a row clicked (a column id to
 *          open, undefined to fold; selectName: its name selected); focus: a field a ribbon button asked for, and a column whose
 *          name to select, each with a counter that changes at every ask
 * Returns: the table's fields and its columns' list
 */
export function TableSection({
  editing,
  actions,
  tableKey,
  open,
  onOpen,
  focusField,
  focusName,
  openPart,
  onOpenPart,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  tableKey: string;
  open: number | undefined;
  onOpen: (column: number | undefined, selectName?: boolean) => void;
  focusField: { field: TableField; n: number } | undefined;
  focusName: { id: number; n: number } | undefined;
  openPart?: PartOpen | undefined;
  onOpenPart?: (part: PartOpen | undefined) => void;
}): ReactElement | null {
  const table = editing.table(tableKey);
  // The column dragged by its handle, and the row it is over (its lower half: after it)
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const [over, setOver] = useState<{ index: number; after: boolean } | undefined>(undefined);

  if (table === undefined) {
    return null;
  }

  const save = (next: TableDef): void => {
    editing.setTable(tableKey, next);
  };
  const enumColors = new Map(
    editing.enums().map((item) => [item.name, editing.colorOf(item.key)] as const),
  );
  const shown = new Set(shownColumns(table));
  const groups = actions.groups?.() ?? [];
  const group = actions.groupOf?.(tableKey);
  const joinGroup = actions.joinGroup;

  const drop = (): void => {
    const from = table.columns.findIndex((column) => column.id === dragged);

    if (dragged !== undefined && over !== undefined && from >= 0) {
      const index = reorderIndex(from, over.index, over.after);

      if (index !== from) {
        save(moveColumnTo(table, dragged, index));
      }
    }

    setDragged(undefined);
    setOver(undefined);
  };

  return (
    <div className="dbp-section">
      <TextField
        key={`name-${tableKey}`}
        label="Name"
        value={table.name}
        select={focusField?.field === 'name' ? focusField.n : undefined}
        validate={(text) => nameTaken(editing, text, tableKey)}
        onCommit={(text) => {
          save(renamed(table, text));
        }}
      />
      <SchemaField
        editing={editing}
        value={table.schema}
        select={focusField?.field === 'schema' ? focusField.n : undefined}
        onPick={(schema) => {
          save(inSchema(table, schema));
        }}
      />
      <Swatches
        value={editing.colorOf(tableKey)}
        onPick={(color) => {
          editing.setColor(tableKey, color);
        }}
      />
      <TableIconGrid
        value={table.icon}
        onPick={(icon) => {
          save({ ...table, icon });
        }}
      />
      <div className="dbp-row">
        <Select
          label="Group"
          value={group ?? ''}
          disabled={joinGroup === undefined}
          options={[
            { value: '', text: 'None' },
            ...groups.map((item) => ({ value: item.key, text: item.name })),
            { value: 'new', text: 'New group…' },
          ]}
          onPick={(value) => {
            joinGroup?.(tableKey, value === '' ? null : value);
          }}
        />
        <TextField
          key={`note-${tableKey}`}
          label="Note"
          value={table.note ?? ''}
          select={focusField?.field === 'note' ? focusField.n : undefined}
          onCommit={(text) => {
            save({ ...table, note: text.trim() === '' ? null : text.trim() });
          }}
        />
      </div>
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Columns · {table.columns.length}</h3>
        <DetailSegments actions={actions} blockKey={tableKey} detail={table.detail ?? 'full'} />
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            const added = addColumn(table, undefined);
            save(added.table);
            editing.selectColumns(tableKey, [added.id]);
            onOpen(added.id, true);
          }}
        >
          + Add column
        </button>
      </div>
      <ul className="dbp-columns" aria-label="Columns">
        {table.columns.map((column, index) => {
          const isOpen = open === column.id;
          // A column the table's level hides on the board: greyed here, still edited here
          const hidden = !shown.has(column);
          const type = parseType(column.type);
          const color = enumColors.get(type.base);
          const line =
            over?.index === index && dragged !== undefined && dragged !== column.id
              ? over.after
                ? ' dbp-drop-after'
                : ' dbp-drop-before'
              : '';

          return (
            <li
              key={column.id}
              className={`dbp-column${isOpen ? ' dbp-column-open' : ''}${hidden ? ' dbp-column-hidden' : ''}${line}`}
              onDragOver={(event) => {
                if (dragged === undefined) {
                  return;
                }

                event.preventDefault();
                const box = event.currentTarget.getBoundingClientRect();
                setOver({ index, after: event.clientY > box.top + box.height / 2 });
              }}
              onDrop={(event) => {
                event.preventDefault();
                drop();
              }}
            >
              <div className="dbp-column-row">
                <span
                  className="dbp-handle"
                  role="button"
                  tabIndex={0}
                  draggable
                  aria-label={`Move ${column.name} (drag, or Alt+↑ ↓)`}
                  title="Drag to reorder"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', column.name);
                    setDragged(column.id);
                  }}
                  onDragEnd={() => {
                    setDragged(undefined);
                    setOver(undefined);
                  }}
                  onKeyDown={(event) => {
                    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                      event.preventDefault();
                      save(moveColumns(table, [column.id], event.key === 'ArrowUp' ? -1 : 1));
                    }
                  }}
                >
                  ⋮⋮
                </span>
                <button
                  type="button"
                  className="dbp-column-button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (isOpen) {
                      onOpen(undefined);
                    } else {
                      editing.selectColumns(tableKey, [column.id]);
                      onOpen(column.id);
                    }
                  }}
                >
                  <Badge column={column} />
                  <span className="dbp-column-name">{column.name}</span>
                  {hidden && (
                    <span className="dbp-hidden-mark" title="Hidden on the board at this level">
                      <EyeOffIcon />
                    </span>
                  )}
                  <Flags column={column} indexed={isIndexed(table, column.id)} />
                  <span
                    className="dbp-column-type"
                    style={
                      color === undefined ? undefined : { color: COLORS[color]?.color ?? undefined }
                    }
                  >
                    {column.type}
                  </span>
                  <span className="dbp-chevron" aria-hidden="true">
                    {isOpen ? '▾' : '›'}
                  </span>
                </button>
              </div>
              {isOpen && (
                <ColumnFields
                  key={column.id}
                  editing={editing}
                  tableKey={tableKey}
                  table={table}
                  column={column}
                  select={focusName?.id === column.id ? focusName.n : undefined}
                  onFold={() => {
                    onOpen(undefined);
                  }}
                  onOpenIndex={(id) => {
                    editing.selectPart(tableKey, 'index', id);
                    onOpenPart?.({ kind: 'index', id });
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      <TableParts
        editing={editing}
        tableKey={tableKey}
        table={table}
        open={openPart}
        onOpen={(part) => {
          onOpenPart?.(part);
        }}
      />
      <TableRoutineParts editing={editing} tableKey={tableKey} table={table} />
      <ModelSection editing={editing} actions={actions} objectKey={tableKey} />
    </div>
  );
}
