// A view in the side panel (docs/specs/database-schemas-views.md, item 16): its name, schema,
// Materialized, colour and note; its query, a monospace text kept when left or on Ctrl+Enter; its
// reads (the tables and views it reads, a missing one struck with Point to…, "+ Read…"); its
// columns, each opened in place (name, type, source, note), "Add columns from…" a read; Delete.
// A view's read link selected shows the read and Delete. Every change is one edit of the view
// through DatabaseEditing, its links made, pointed or removed with it.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import {
  addRead,
  addViewColumn,
  columnsFrom,
  fullName,
  inSchema,
  MAX_QUERY_LENGTH,
  moveViewColumnTo,
  moveViewColumns,
  pointRead,
  removeRead,
  removeViewColumns,
  updateViewColumn,
  type ViewColumn,
  type ViewDef,
} from '../../diagrams/database-views.js';
import { reorderIndex, Select, Swatches, Switch, TextField } from './fields.js';
import { nameTakenIn, renamed, SchemaField } from './schema-field.js';
import { TypeCombobox } from './type-combobox.js';

/** Which of a view's fields a ribbon button asks the panel to focus. */
export type ViewField = 'name' | 'note' | 'schema' | 'query' | 'read' | 'from';

// A block's columns, a table's or a view's
function columnsOf(
  editing: DatabaseEditing,
  key: string | undefined,
): readonly { id: number; name: string; type: string }[] {
  if (key === undefined) {
    return [];
  }

  return editing.table(key)?.columns ?? editing.view(key)?.columns ?? [];
}

// An object's full name, by its key
function nameOf(editing: DatabaseEditing, key: string | undefined): string | undefined {
  const named = editing.objects().find((item) => item.key === key);
  return named === undefined ? undefined : fullName(named.schema, named.name);
}

// The query: a monospace text as tall as its lines (12 at most), kept when left or on Ctrl+Enter
function QueryField({
  value,
  onCommit,
  select,
}: {
  value: string;
  onCommit: (query: string) => void;
  select: number | undefined;
}): ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const shown = draft ?? value;

  useEffect(() => {
    if (select !== undefined && select > 0) {
      ref.current?.focus();
    }
  }, [select]);

  const commit = (): void => {
    if (draft !== undefined && draft !== value) {
      onCommit(draft);
    }

    setDraft(undefined);
  };

  return (
    <label className="dbp-field">
      <span className="dbp-label">Query</span>
      <textarea
        ref={ref}
        className="dbp-input dbp-query"
        value={shown}
        rows={Math.min(12, Math.max(3, shown.split('\n').length))}
        maxLength={MAX_QUERY_LENGTH}
        spellCheck={false}
        placeholder="select …"
        style={{ fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', resize: 'none' }}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(undefined);
          }
        }}
      />
    </label>
  );
}

// A view's column open: its name, type (from its source while it has one), source and note
function ViewColumnFields({
  editing,
  viewKey,
  view,
  column,
  select,
  onFold,
}: {
  editing: DatabaseEditing;
  viewKey: string;
  view: ViewDef;
  column: ViewColumn;
  select: number | undefined;
  onFold: () => void;
}): ReactElement {
  const save = (patch: Partial<Omit<ViewColumn, 'id'>>): void => {
    editing.setView(viewKey, updateViewColumn(view, column.id, patch));
  };
  const sources = view.reads.flatMap((read) => {
    const object = editing.readObject(viewKey, read.id);
    return columnsOf(editing, object).map((source) => ({
      value: `${String(read.id)}:${String(source.id)}`,
      text: `${nameOf(editing, object) ?? read.name}.${source.name}`,
      type: source.type,
    }));
  });
  const current =
    column.source === null ? '' : `${String(column.source.read)}:${String(column.source.column)}`;

  return (
    <div className="dbp-column-fields" role="group" aria-label={`Column ${column.name}`}>
      <TextField
        label="Name"
        value={column.name}
        select={select}
        validate={(text) => {
          const name = text.trim();

          if (name === '') {
            return 'A column needs a name';
          }

          return view.columns.some((other) => other.id !== column.id && other.name === name)
            ? `A column named ${name} exists`
            : undefined;
        }}
        onCommit={(text) => {
          save({ name: text.trim() });
        }}
        onEscape={onFold}
      />
      {column.source === null ? (
        <TypeCombobox
          value={column.type}
          enums={editing.enums()}
          onCommit={(next) => {
            save({ type: next });
          }}
        />
      ) : (
        <TextField
          label="Type"
          value={column.type}
          disabled
          placeholder="From its source"
          onCommit={() => undefined}
        />
      )}
      <Select
        label="Source"
        value={sources.some((source) => source.value === current) ? current : ''}
        options={[{ value: '', text: 'None (typed by hand)' }, ...sources]}
        onPick={(value) => {
          const source = sources.find((item) => item.value === value);
          const [read, id] = value.split(':').map(Number);

          save(
            source === undefined || read === undefined || id === undefined
              ? { source: null }
              : { source: { read, column: id }, type: source.type },
          );
        }}
      />
      <TextField
        label="Note"
        value={column.note ?? ''}
        onCommit={(text) => {
          save({ note: text.trim() === '' ? null : text.trim() });
        }}
        onEnter={onFold}
        onEscape={onFold}
      />
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.setView(viewKey, removeViewColumns(view, [column.id]));
          onFold();
        }}
      >
        Delete column
      </button>
    </div>
  );
}

// "Add columns from…": a read picked, then its object's columns ticked
function ColumnsFrom({
  editing,
  viewKey,
  view,
  select,
}: {
  editing: DatabaseEditing;
  viewKey: string;
  view: ViewDef;
  select: number | undefined;
}): ReactElement | null {
  const [read, setRead] = useState<number | undefined>(undefined);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (select !== undefined && select > 0) {
      ref.current?.querySelector('select')?.focus();
    }
  }, [select]);

  const linked = view.reads.filter((item) => editing.readObject(viewKey, item.id) !== undefined);

  if (linked.length === 0) {
    return null;
  }

  const object = read === undefined ? undefined : editing.readObject(viewKey, read);
  const columns = columnsOf(editing, object);
  const sourced = new Set(
    view.columns.flatMap((column) =>
      column.source !== null && column.source.read === read ? [column.source.column] : [],
    ),
  );

  return (
    <div className="dbp-field" ref={ref}>
      <Select
        label="Add columns from…"
        value={read === undefined ? '' : String(read)}
        options={[
          { value: '', text: 'Pick a read' },
          ...linked.map((item) => ({
            value: String(item.id),
            text: nameOf(editing, editing.readObject(viewKey, item.id)) ?? item.name,
          })),
        ]}
        onPick={(value) => {
          const id = value === '' ? undefined : Number(value);
          setRead(id);
          // The columns not in the view yet, ticked
          const fresh = columnsOf(
            editing,
            id === undefined ? undefined : editing.readObject(viewKey, id),
          );
          setTicked(new Set(fresh.filter((column) => !sourced.has(column.id)).map((c) => c.id)));
        }}
      />
      {read !== undefined && (
        <>
          <ul className="dbp-links" aria-label="Columns to add">
            {columns.map((column) => (
              <li key={column.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={ticked.has(column.id)}
                    disabled={sourced.has(column.id)}
                    onChange={() => {
                      const next = new Set(ticked);

                      if (next.has(column.id)) {
                        next.delete(column.id);
                      } else {
                        next.add(column.id);
                      }

                      setTicked(next);
                    }}
                  />{' '}
                  {column.name} <span className="dbp-column-type">{column.type}</span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="dbp-button"
            disabled={ticked.size === 0}
            onClick={() => {
              editing.setView(
                viewKey,
                columnsFrom(
                  view,
                  read,
                  columns.filter((column) => ticked.has(column.id)),
                ),
              );
              setRead(undefined);
              setTicked(new Set());
            }}
          >
            Add {ticked.size} column{ticked.size === 1 ? '' : 's'}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * ViewSection
 *
 * Args:    editing: the engine's; viewKey: the view shown; open: the column open, or undefined;
 *          onOpen: a column opened (undefined to fold; selectName: its name selected); focus: a
 *          field a ribbon button asked for, and a column whose name to select, with counters
 * Returns: the view's fields, its reads and its columns
 */
export function ViewSection({
  editing,
  viewKey,
  open,
  onOpen,
  focusField,
  focusName,
}: {
  editing: DatabaseEditing;
  viewKey: string;
  open: number | undefined;
  onOpen: (column: number | undefined, selectName?: boolean) => void;
  focusField: { field: ViewField; n: number } | undefined;
  focusName: { id: number; n: number } | undefined;
}): ReactElement | null {
  const view = editing.view(viewKey);
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const [over, setOver] = useState<{ index: number; after: boolean } | undefined>(undefined);
  const readRef = useRef<HTMLDivElement>(null);
  const ask = (field: ViewField): number | undefined =>
    focusField?.field === field ? focusField.n : undefined;
  const readAsk = ask('read');

  useEffect(() => {
    if (readAsk !== undefined && readAsk > 0) {
      readRef.current?.querySelector('select')?.focus();
    }
  }, [readAsk]);

  if (view === undefined) {
    return null;
  }

  const save = (next: ViewDef, links?: ReadonlyMap<number, string>): void => {
    editing.setView(viewKey, next, links);
  };
  const readable = editing
    .objects()
    .filter((item) => item.key !== viewKey && item.kind !== 'enum')
    .map((item) => ({ value: item.key, text: fullName(item.schema, item.name) }))
    .sort((a, b) => a.text.localeCompare(b.text));

  const drop = (): void => {
    const from = view.columns.findIndex((column) => column.id === dragged);

    if (dragged !== undefined && over !== undefined && from >= 0) {
      const index = reorderIndex(from, over.index, over.after);

      if (index !== from) {
        save(moveViewColumnTo(view, dragged, index));
      }
    }

    setDragged(undefined);
    setOver(undefined);
  };

  return (
    <div className="dbp-section">
      <TextField
        key={`name-${viewKey}`}
        label="Name"
        value={view.name}
        select={ask('name')}
        validate={(text) => nameTakenIn(editing, text, viewKey, view.schema)}
        onCommit={(text) => {
          save(renamed(view, text));
        }}
      />
      <SchemaField
        editing={editing}
        value={view.schema}
        select={ask('schema')}
        onPick={(schema) => {
          save(inSchema(view, schema));
        }}
      />
      <div className="dbp-row">
        <Switch
          label="Materialized"
          on={view.materialized}
          title="Materialized: kept as data"
          onToggle={() => {
            save({ ...view, materialized: !view.materialized });
          }}
        />
      </div>
      <Swatches
        value={editing.colorOf(viewKey)}
        onPick={(color) => {
          editing.setColor(viewKey, color);
        }}
      />
      <TextField
        key={`note-${viewKey}`}
        label="Note"
        value={view.note ?? ''}
        select={ask('note')}
        onCommit={(text) => {
          save({ ...view, note: text.trim() === '' ? null : text.trim() });
        }}
      />
      <QueryField
        value={view.query}
        select={ask('query')}
        onCommit={(query) => {
          save({ ...view, query });
        }}
      />
      <div className="dbp-field" ref={readRef}>
        <h3 className="dbp-heading">Reads · {view.reads.length}</h3>
        <ul className="dbp-links" aria-label="Reads">
          {view.reads.map((read) => {
            const object = editing.readObject(viewKey, read.id);
            const name = nameOf(editing, object);

            return (
              <li key={read.id} className="dbp-group-table">
                {name !== undefined ? (
                  <button
                    type="button"
                    className="dbp-link"
                    onClick={() => {
                      if (object !== undefined) {
                        editing.selectColumns(object, []);
                      }
                    }}
                  >
                    {name}
                  </button>
                ) : (
                  <>
                    <span
                      className="dbp-error"
                      style={{ textDecoration: 'line-through' }}
                      title={`${read.name} does not exist`}
                    >
                      {read.name}
                    </span>
                    <Select
                      label="Point to…"
                      value=""
                      options={[{ value: '', text: 'Pick a table or view' }, ...readable]}
                      onPick={(key) => {
                        const target = readable.find((item) => item.value === key);

                        if (target !== undefined) {
                          save(
                            pointRead(view, read.id, target.text, columnsOf(editing, key)),
                            new Map([[read.id, key]]),
                          );
                        }
                      }}
                    />
                  </>
                )}
                <button
                  type="button"
                  className="dbp-remove"
                  aria-label={`Stop reading ${name ?? read.name}`}
                  onClick={() => {
                    save(removeRead(view, read.id));
                  }}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <Select
          label="+ Read…"
          value=""
          options={[{ value: '', text: 'Pick a table or view' }, ...readable]}
          onPick={(key) => {
            const target = readable.find((item) => item.value === key);

            if (target !== undefined) {
              const made = addRead(view, target.text);
              save(made.view, new Map([[made.id, key]]));
            }
          }}
        />
      </div>
      <ColumnsFrom editing={editing} viewKey={viewKey} view={view} select={ask('from')} />
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Columns · {view.columns.length}</h3>
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            const added = addViewColumn(view, undefined);
            save(added.view);
            editing.selectColumns(viewKey, [added.id]);
            onOpen(added.id, true);
          }}
        >
          + Add column
        </button>
      </div>
      <ul className="dbp-columns" aria-label="Columns">
        {view.columns.map((column, index) => {
          const isOpen = open === column.id;
          const line =
            over?.index === index && dragged !== undefined && dragged !== column.id
              ? over.after
                ? ' dbp-drop-after'
                : ' dbp-drop-before'
              : '';

          return (
            <li
              key={column.id}
              className={`dbp-column${isOpen ? ' dbp-column-open' : ''}${line}`}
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
                      save(moveViewColumns(view, [column.id], event.key === 'ArrowUp' ? -1 : 1));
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
                      editing.selectColumns(viewKey, [column.id]);
                      onOpen(column.id);
                    }
                  }}
                >
                  <span
                    className="dbp-badge-none"
                    title={column.source === null ? undefined : 'From a read'}
                  >
                    {column.source === null ? '' : '↗'}
                  </span>
                  <span className="dbp-column-name">{column.name}</span>
                  <span className="dbp-column-type">{column.type}</span>
                  <span className="dbp-chevron" aria-hidden="true">
                    {isOpen ? '▾' : '›'}
                  </span>
                </button>
              </div>
              {isOpen && (
                <ViewColumnFields
                  key={column.id}
                  editing={editing}
                  viewKey={viewKey}
                  view={view}
                  column={column}
                  select={focusName?.id === column.id ? focusName.n : undefined}
                  onFold={() => {
                    onOpen(undefined);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.selectColumns(viewKey, []);
          editing.deleteSelection();
        }}
      >
        Delete {view.materialized ? 'materialized view' : 'view'}
      </button>
    </div>
  );
}

/**
 * ReadSection
 *
 * Args:    editing: the engine's; readKey: a read link's arrow
 * Returns: what it says (`unpaid reads billing.invoices`) and Delete, which removes the read from
 *          its view (its sourced columns keep their name and type)
 */
export function ReadSection({
  editing,
  readKey,
}: {
  editing: DatabaseEditing;
  readKey: string;
}): ReactElement | null {
  const link = editing.readLink(readKey);
  const view = link === undefined ? undefined : editing.view(link.view);

  if (link === undefined || view === undefined) {
    return null;
  }

  const read = view.reads.find((item) => item.id === link.read);

  return (
    <div className="dbp-section">
      <p className="dbp-empty">
        {nameOf(editing, link.view) ?? view.name} reads{' '}
        {nameOf(editing, link.object) ?? read?.name ?? '?'}
      </p>
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.setView(link.view, removeRead(view, link.read));
        }}
      >
        Delete
      </button>
    </div>
  );
}
