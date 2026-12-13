// An enum in the side panel (docs/specs/database-editor.md, items 12 and 15): its name, colour,
// its values (a field each: Enter adds the next one, Backspace on an empty one removes it, a
// handle drags it to another place, a note each), the columns typed with it, and Delete. Each
// value's field saves once (Enter or blur), as one edit of the enum through DatabaseEditing.
import { ModelSection } from './model-section.js';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { DatabaseEditing, EnumDef, EnumValue } from '../../diagrams/database-model.js';
import { parseType } from './column-type.js';
import type { DatabaseActions } from './database-actions.js';
import { DetailSegments } from './focus-section.js';
import { reorderIndex, Swatches, TextField } from './fields.js';
import { nameTaken } from './table-section.js';
import { renamed, SchemaField } from './schema-field.js';
import { inSchema } from '../../diagrams/database-views.js';

/**
 * freeValueName
 *
 * Args:    enumeration: a definition
 * Returns: `value_<n>`, the first n from 1 its values do not use
 */
export function freeValueName(enumeration: EnumDef): string {
  const taken = new Set(enumeration.values.map((value) => value.name));

  for (let n = 1; ; n += 1) {
    if (!taken.has(`value_${String(n)}`)) {
      return `value_${String(n)}`;
    }
  }
}

/**
 * EnumSection
 *
 * Args:    editing: the engine's; enumKey: the enum shown; focusName: a counter that changes when
 *          the ribbon asks for its name; focusLast: one that changes when the ribbon added a
 *          value, to select the last one's name
 * Returns: the enum's fields
 */
export function EnumSection({
  editing,
  actions,
  enumKey,
  focusName,
  focusLast,
  focusSchema,
}: {
  editing: DatabaseEditing;
  /** The engine's commands beyond editing: the enum's place in its model (database-model-pages.md). */
  actions?: DatabaseActions;
  enumKey: string;
  focusName: number | undefined;
  focusLast: number | undefined;
  /** A counter that changes when the ribbon asks for a new schema. */
  focusSchema?: number | undefined;
}): ReactElement | null {
  const enumeration = editing.enumeration(enumKey);
  const list = useRef<HTMLUListElement>(null);
  // The value whose field to focus once the enum is saved: after Enter, a Backspace, the ribbon
  const [focus, setFocus] = useState<{ index: number; select: boolean } | undefined>(undefined);
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const [over, setOver] = useState<{ index: number; after: boolean } | undefined>(undefined);

  useEffect(() => {
    if (focus === undefined) {
      return;
    }

    const input =
      list.current?.querySelectorAll<HTMLInputElement>('.dbp-value-name input')[focus.index];

    if (input) {
      input.focus();

      if (focus.select) {
        input.select();
      }

      setFocus(undefined);
    }
  }, [focus]);

  const save = (values: EnumValue[]): void => {
    if (enumeration) {
      editing.setEnum(enumKey, { ...enumeration, values });
    }
  };
  const insert = (at: number): void => {
    if (!enumeration) {
      return;
    }

    const values = [...enumeration.values];
    values.splice(at, 0, { name: freeValueName(enumeration), note: null });
    save(values);
    setFocus({ index: at, select: true });
  };

  // The ribbon's Add value, which added one at the end: its name selected
  useEffect(() => {
    if (focusLast === undefined || focusLast === 0) {
      return;
    }

    const inputs = list.current?.querySelectorAll<HTMLInputElement>('.dbp-value-name input');
    const last = inputs?.[inputs.length - 1];
    last?.focus();
    last?.select();
  }, [focusLast]);

  if (enumeration === undefined) {
    return null;
  }

  // The columns typed with it, as `table.column`
  const typed = editing
    .tables()
    .flatMap(({ key, name }) =>
      (editing.table(key)?.columns ?? [])
        .filter((column) => parseType(column.type).base === enumeration.name)
        .map((column) => ({ key, id: column.id, label: `${name}.${column.name}` })),
    );

  const drop = (): void => {
    if (dragged !== undefined && over !== undefined) {
      const index = reorderIndex(dragged, over.index, over.after);

      if (index !== dragged) {
        const values = [...enumeration.values];
        const [moved] = values.splice(dragged, 1);

        if (moved) {
          values.splice(index, 0, moved);
          save(values);
        }
      }
    }

    setDragged(undefined);
    setOver(undefined);
  };

  return (
    <div className="dbp-section">
      <TextField
        key={`name-${enumKey}`}
        label="Name"
        value={enumeration.name}
        select={focusName}
        validate={(text) => nameTaken(editing, text, enumKey)}
        onCommit={(text) => {
          editing.setEnum(enumKey, renamed(enumeration, text));
        }}
      />
      <SchemaField
        editing={editing}
        value={enumeration.schema}
        select={focusSchema}
        onPick={(schema) => {
          editing.setEnum(enumKey, inSchema(enumeration, schema));
        }}
      />
      <Swatches
        value={editing.colorOf(enumKey)}
        onPick={(color) => {
          editing.setColor(enumKey, color);
        }}
      />
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Values · {enumeration.values.length}</h3>
        {actions && (
          <DetailSegments
            actions={actions}
            blockKey={enumKey}
            detail={enumeration.detail ?? 'full'}
            enumeration
          />
        )}
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            insert(enumeration.values.length);
          }}
        >
          + Add value
        </button>
      </div>
      <ul className="dbp-values" aria-label="Values" ref={list}>
        {enumeration.values.map((value, index) => (
          <li
            // A value has no id: its place and name tell it, so a field shows a renamed one anew
            key={`${String(index)}-${value.name}`}
            className={`dbp-value${
              over?.index === index && dragged !== undefined && dragged !== index
                ? over.after
                  ? ' dbp-drop-after'
                  : ' dbp-drop-before'
                : ''
            }`}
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
            <span
              className="dbp-handle"
              draggable
              aria-hidden="true"
              title="Drag to reorder"
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', value.name);
                setDragged(index);
              }}
              onDragEnd={() => {
                setDragged(undefined);
                setOver(undefined);
              }}
            >
              ⋮⋮
            </span>
            <TextField
              className="dbp-value-name"
              label={`Value ${String(index + 1)}`}
              value={value.name}
              validate={(text) =>
                text.trim() !== '' &&
                enumeration.values.some((other, at) => at !== index && other.name === text.trim())
                  ? `${text.trim()} is a value already`
                  : undefined
              }
              onCommit={(text) => {
                const values = [...enumeration.values];
                values[index] = { ...value, name: text.trim() };
                save(values);
              }}
              onEnter={() => {
                insert(index + 1);
              }}
              onKeyDown={(event) => {
                // Backspace in an empty value removes it, the previous one taking the keyboard
                if (event.key === 'Backspace' && event.currentTarget.value === '') {
                  event.preventDefault();
                  save(enumeration.values.filter((_, at) => at !== index));
                  setFocus({ index: Math.max(0, index - 1), select: false });
                }
              }}
            />
            <TextField
              className="dbp-value-note"
              label={`Note of ${value.name}`}
              value={value.note ?? ''}
              placeholder="Note"
              onCommit={(text) => {
                const values = [...enumeration.values];
                values[index] = { ...value, note: text.trim() === '' ? null : text.trim() };
                save(values);
              }}
            />
          </li>
        ))}
      </ul>
      <div className="dbp-field">
        <h3 className="dbp-heading">Columns typed with it</h3>
        {typed.length === 0 ? (
          <p className="dbp-muted">None yet: pick it as a column&apos;s type.</p>
        ) : (
          <ul className="dbp-links">
            {typed.map((column) => (
              <li key={`${column.key}-${String(column.id)}`}>
                <button
                  type="button"
                  className="dbp-link"
                  onClick={() => {
                    editing.selectColumns(column.key, [column.id]);
                  }}
                >
                  {column.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* On a model with views, its section's Remove from page and Delete from model instead */}
      {actions && <ModelSection editing={editing} actions={actions} objectKey={enumKey} />}
      {(actions?.pagesOf?.(enumKey) ?? []).length === 0 && (
        <button
          type="button"
          className="dbp-danger"
          onClick={() => {
            editing.deleteSelection();
          }}
        >
          Delete enum
        </button>
      )}
    </div>
  );
}
