// An index opened in the side panel's Indexes list (docs/specs/database-indexes.md, item 17): its
// name (the automatic one as placeholder), its parts in order (each a column picker or an
// expression, Asc / Desc, ×, dragged by its handle to reorder), "+ Add column" and "+ Add
// expression", Unique, Method, its condition (a partial index), its note, and Delete index. Each
// field saves once, as one edit of the table through DatabaseEditing (one undo step).
import { useState, type ReactElement } from 'react';
import {
  autoIndexName,
  INDEX_METHODS,
  updateIndex,
  type IndexDef,
  type IndexMethod,
  type IndexPart,
} from '../../diagrams/database-indexes.js';
import type { DatabaseEditing, TableDef } from '../../diagrams/database-model.js';
import { reorderIndex, Select, Switch, TextField } from './fields.js';

// The picker's value turning a part into an expression
const EXPRESSION = 'expression';

// The methods' names in the list
const METHOD_NAMES: Readonly<Record<IndexMethod, string>> = {
  btree: 'B-tree',
  hash: 'Hash',
  gin: 'GIN',
  gist: 'GiST',
  brin: 'BRIN',
  spgist: 'SP-GiST',
  fulltext: 'Full text',
  spatial: 'Spatial',
};

/**
 * IndexFields
 *
 * Args:    editing: the engine's; tableKey, table: the index's table; index: the one open;
 *          select: changes to focus and select its name; onFold: Escape, or Enter in the last
 *          field
 * Returns: the index's fields, in the list under its row
 */
export function IndexFields({
  editing,
  tableKey,
  table,
  index,
  select,
  onFold,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
  index: IndexDef;
  select: number | undefined;
  onFold: () => void;
}): ReactElement {
  // The part dragged by its handle, and the part it is over (its lower half: after it)
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const [over, setOver] = useState<{ index: number; after: boolean } | undefined>(undefined);

  const save = (patch: Partial<Omit<IndexDef, 'id'>>): void => {
    editing.setTable(tableKey, updateIndex(table, index.id, patch));
  };
  const saveParts = (parts: IndexPart[]): void => {
    save({ parts });
  };
  const setPart = (place: number, part: IndexPart): void => {
    saveParts(index.parts.map((one, at) => (at === place ? part : one)));
  };
  const drop = (): void => {
    if (dragged !== undefined && over !== undefined) {
      const to = reorderIndex(dragged, over.index, over.after);

      if (to !== dragged) {
        const parts = index.parts.filter((_, at) => at !== dragged);
        const moved = index.parts[dragged];

        if (moved) {
          parts.splice(to, 0, moved);
          saveParts(parts);
        }
      }
    }

    setDragged(undefined);
    setOver(undefined);
  };
  const unused = table.columns.find(
    (column) => !index.parts.some((part) => part.column === column.id),
  );

  return (
    <div className="dbp-column-fields" role="group" aria-label="Index">
      <TextField
        label="Name"
        value={index.name ?? ''}
        placeholder={autoIndexName(table, index)}
        select={select}
        onCommit={(text) => {
          save({ name: text.trim() === '' ? null : text.trim() });
        }}
        onEscape={onFold}
      />
      <div className="dbp-field">
        <span className="dbp-label">Columns</span>
        <ul className="dbp-parts" aria-label="Index columns">
          {index.parts.map((part, place) => {
            const line =
              over?.index === place && dragged !== undefined && dragged !== place
                ? over.after
                  ? ' dbp-drop-after'
                  : ' dbp-drop-before'
                : '';

            return (
              <li
                key={place}
                className={`dbp-part${line}`}
                onDragOver={(event) => {
                  if (dragged === undefined) {
                    return;
                  }

                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  setOver({ index: place, after: event.clientY > box.top + box.height / 2 });
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  drop();
                }}
              >
                <span
                  className="dbp-handle"
                  draggable
                  aria-hidden="true"
                  title="Drag to reorder"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(place));
                    setDragged(place);
                  }}
                  onDragEnd={() => {
                    setDragged(undefined);
                    setOver(undefined);
                  }}
                >
                  ⋮⋮
                </span>
                {part.column === null ? (
                  <TextField
                    key={`expr-${String(place)}`}
                    className="dbp-expression"
                    label={`Expression ${String(place + 1)}`}
                    value={part.expr ?? ''}
                    placeholder="e.g. lower(email)"
                    onCommit={(text) => {
                      setPart(place, { ...part, expr: text.trim() });
                    }}
                    onEscape={onFold}
                  />
                ) : (
                  <Select
                    label={`Column ${String(place + 1)}`}
                    value={String(part.column)}
                    options={[
                      ...table.columns.map((column) => ({
                        value: String(column.id),
                        text: column.name,
                      })),
                      { value: EXPRESSION, text: 'Expression…' },
                    ]}
                    onPick={(value) => {
                      setPart(
                        place,
                        value === EXPRESSION
                          ? { column: null, expr: '', desc: part.desc }
                          : { column: Number(value), expr: null, desc: part.desc },
                      );
                    }}
                  />
                )}
                <div className="dbp-segments" role="group" aria-label="Direction">
                  <Switch
                    label="Asc"
                    title="Ascending"
                    on={!part.desc}
                    onToggle={() => {
                      setPart(place, { ...part, desc: false });
                    }}
                  />
                  <Switch
                    label="Desc"
                    title="Descending"
                    on={part.desc}
                    onToggle={() => {
                      setPart(place, { ...part, desc: true });
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="dbp-remove"
                  aria-label={`Remove part ${String(place + 1)}`}
                  title="Remove"
                  onClick={() => {
                    saveParts(index.parts.filter((_, at) => at !== place));
                  }}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <div className="dbp-row">
          <button
            type="button"
            className="dbp-link"
            disabled={unused === undefined}
            onClick={() => {
              if (unused) {
                saveParts([...index.parts, { column: unused.id, expr: null, desc: false }]);
              }
            }}
          >
            + Add column
          </button>
          <button
            type="button"
            className="dbp-link"
            onClick={() => {
              saveParts([...index.parts, { column: null, expr: '', desc: false }]);
            }}
          >
            + Add expression
          </button>
        </div>
      </div>
      <div className="dbp-row">
        <div className="dbp-switches" role="group" aria-label="Modifiers">
          <Switch
            label="Unique"
            on={index.unique}
            onToggle={() => {
              save({ unique: !index.unique });
            }}
          />
        </div>
        <Select
          label="Method"
          value={index.method ?? ''}
          options={[
            { value: '', text: 'Default' },
            ...INDEX_METHODS.map((method) => ({ value: method, text: METHOD_NAMES[method] })),
          ]}
          onPick={(value) => {
            save({ method: value === '' ? null : (value as IndexMethod) });
          }}
        />
      </div>
      <TextField
        className="dbp-expression"
        label="Condition"
        value={index.where ?? ''}
        placeholder="Partial index: a condition, e.g. deleted_at IS NULL"
        onCommit={(text) => {
          save({ where: text.trim() === '' ? null : text.trim() });
        }}
        onEscape={onFold}
      />
      <TextField
        label="Note"
        value={index.note ?? ''}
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
          editing.selectPart(tableKey, 'index', index.id);
          editing.deleteSelection();
        }}
      >
        Delete index
      </button>
    </div>
  );
}
