// A Database object's schema in the side panel (docs/specs/database-schemas-views.md, items 1 to
// 3 and 18): a field listing the schemas the page's objects use, where a new one is typed (no
// "New schema…" dialog: typing a name not listed makes it). Empty, or `public`, is the default
// schema. Also the names' checks shared by the sections: a name is unique within its schema, and a
// dotted name typed in a Name field sets the schema too.
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { DEFAULT_SCHEMA, type DatabaseEditing } from '../../diagrams/database-model.js';
import { fullName, inSchema, splitName } from '../../diagrams/database-views.js';

/**
 * nameTakenIn
 *
 * Args:    editing: the engine's; text: a name typed (maybe `schema.name`); self: the object's
 *          key; schema: its schema now, kept when the text names none
 * Returns: the error shown when the name is refused: empty, dotted, or another table, enum or
 *          view of the same schema has it; else undefined
 */
export function nameTakenIn(
  editing: DatabaseEditing,
  text: string,
  self: string,
  schema: string | undefined,
): string | undefined {
  const split = splitName(text);
  const name = split.name;
  const within = text.includes('.') ? split.schema : schema;

  if (name === '') {
    return 'A name is needed';
  }

  if (name.includes('.')) {
    return 'A name holds no dot';
  }

  const whole = fullName(within, name);
  const other = editing
    .objects()
    .find((item) => item.key !== self && fullName(item.schema, item.name) === whole);

  if (other === undefined) {
    return undefined;
  }

  const kind = other.kind === 'enum' ? 'An enum' : other.kind === 'view' ? 'A view' : 'A table';
  return `${kind} named ${whole} exists`;
}

/**
 * renamed
 *
 * Args:    def: a table's, an enum's or a view's definition; text: the name typed
 * Returns: the definition with that name, and with the schema it names when it is dotted
 */
export function renamed<T extends { name: string; schema?: string }>(def: T, text: string): T {
  const split = splitName(text);
  const next = { ...def, name: split.name };
  return text.includes('.') ? inSchema(next, split.schema) : next;
}

/**
 * SchemaField
 *
 * Args:    editing: the engine's (its schemas listed); value: the object's schema (undefined:
 *          the default); onPick: the schema kept (undefined: the default)
 * Returns: the labelled field, saved on Enter or when left
 */
export function SchemaField({
  editing,
  value,
  onPick,
  label = 'Schema',
  select,
}: {
  editing: DatabaseEditing;
  value: string | undefined;
  onPick: (schema: string | undefined) => void;
  label?: string;
  /** A number that, when it changes, focuses the field (the ribbon's New schema…). */
  select?: number | undefined;
}): ReactElement {
  const list = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (select !== undefined && select > 0) {
      input.current?.focus();
      input.current?.select();
    }
  }, [select]);
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const shown = draft ?? value ?? '';
  const error = draft?.includes('.') === true ? 'A schema holds no dot' : undefined;

  const commit = (): void => {
    if (draft === undefined || error !== undefined) {
      setDraft(undefined);
      return;
    }

    const trimmed = draft.trim();
    const next = trimmed === '' || trimmed.toLowerCase() === DEFAULT_SCHEMA ? undefined : trimmed;
    setDraft(undefined);

    if (next !== value) {
      onPick(next);
    }
  };

  return (
    <label className="dbp-field">
      <span className="dbp-label">{label}</span>
      <input
        ref={input}
        className="dbp-input"
        list={list}
        value={shown}
        placeholder={DEFAULT_SCHEMA}
        spellCheck={false}
        aria-invalid={error === undefined ? undefined : true}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(undefined);
          }
        }}
      />
      <datalist id={list}>
        <option value={DEFAULT_SCHEMA} />
        {editing.schemas().map((schema) => (
          <option key={schema} value={schema} />
        ))}
      </datalist>
      {error !== undefined && (
        <span className="dbp-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

/**
 * GroupSchemas
 *
 * Args:    editing: the engine's; tables: a group's tables, enums and views; select: a number
 *          that, when it changes, focuses the schema typed (the ribbon's New schema…)
 * Returns: the schemas they are in, and "Move its tables to a schema": a schema typed or picked,
 *          then Move, one step for them all (docs/specs/database-schemas-views.md, item 3)
 */
export function GroupSchemas({
  editing,
  tables,
  select,
}: {
  editing: DatabaseEditing;
  tables: readonly string[];
  select?: number | undefined;
}): ReactElement {
  const list = useId();
  const [target, setTarget] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (select !== undefined && select > 0) {
      input.current?.focus();
    }
  }, [select]);
  const inside = new Set(tables);
  const schemas = [
    ...new Set(
      editing
        .objects()
        .filter((item) => inside.has(item.key))
        .map((item) => item.schema ?? DEFAULT_SCHEMA),
    ),
  ].sort();
  const refused = target.includes('.');

  return (
    <div className="dbp-field">
      <span className="dbp-label">
        Schemas · {schemas.length === 0 ? 'none' : schemas.join(', ')}
      </span>
      <div className="dbp-row">
        <label className="dbp-field">
          <span className="dbp-label">Move its tables to a schema</span>
          <input
            ref={input}
            className="dbp-input"
            list={list}
            value={target}
            placeholder={DEFAULT_SCHEMA}
            spellCheck={false}
            aria-invalid={refused ? true : undefined}
            onChange={(event) => {
              setTarget(event.target.value);
            }}
          />
          <datalist id={list}>
            <option value={DEFAULT_SCHEMA} />
            {editing.schemas().map((schema) => (
              <option key={schema} value={schema} />
            ))}
          </datalist>
        </label>
        <button
          type="button"
          className="dbp-button"
          disabled={refused || tables.length === 0}
          onClick={() => {
            const trimmed = target.trim();
            editing.setSchema(
              tables,
              trimmed === '' || trimmed.toLowerCase() === DEFAULT_SCHEMA ? undefined : trimmed,
            );
            setTarget('');
          }}
        >
          Move
        </button>
      </div>
    </div>
  );
}
