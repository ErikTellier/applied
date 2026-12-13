// A column opened in the side panel's list (docs/specs/database-editor.md, item 12): its name
// (selected when it opens), its type from the combobox and the type's parameters, Array, Key, Not null and Unique, Auto-increment for integer types, Default,
// Check and Note, and Delete column. Each field saves once, as one edit of the table through
// DatabaseEditing (one undo step); Enter in the last field, or Escape, folds the column, which
// stays selected.
import { useRef, type ReactElement } from 'react';
import {
  updateColumn,
  type ColumnDef,
  type DatabaseEditing,
  type Increment,
  type TableDef,
} from '../../diagrams/database-model.js';
import {
  isIntegerType,
  LENGTH_TYPES,
  parseType,
  PRECISION_TYPES,
  writeType,
  type ColumnType,
} from './column-type.js';
import { Select, Switch, TextField } from './fields.js';
import { indexesOf, indexName } from '../../diagrams/database-indexes.js';
import { TypeCombobox } from './type-combobox.js';

// Auto-increment's choices, as the definition writes them ('' for none)
const INCREMENTS = [
  { value: '', text: 'None' },
  { value: 'identity', text: 'Identity' },
  { value: 'serial', text: 'Serial' },
];

// Digits only, or nothing, for a type's parameters
const PARAMETER = /^\d*$/;
const parameterError = (text: string): string | undefined =>
  PARAMETER.test(text.trim()) ? undefined : 'A whole number';

/**
 * ColumnFields
 *
 * Args:    editing: the engine's; tableKey, table: the column's table; column: the one open;
 *          select: changes to focus and select its name; onFold: Escape, or Enter in the last
 *          field; onOpenIndex: an index it is part of clicked (docs/specs/database-indexes.md)
 * Returns: the column's fields, in the list under its row
 */
export function ColumnFields({
  editing,
  tableKey,
  table,
  column,
  select,
  onFold,
  onOpenIndex,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
  column: ColumnDef;
  select: number | undefined;
  onFold: () => void;
  onOpenIndex?: (id: number) => void;
}): ReactElement {
  const generated = column.generated ?? null;
  const inIndexes = indexesOf(table).filter((index) =>
    index.parts.some((part) => part.column === column.id),
  );
  const typeRef = useRef<HTMLDivElement>(null);
  const enums = editing.enums();
  const type = parseType(column.type);
  const lower = type.base.toLowerCase();
  const enumeration = enums.find((item) => item.name === type.base);
  const integer = isIntegerType(column.type);

  const save = (patch: Partial<Omit<ColumnDef, 'id'>>): void => {
    editing.setTable(tableKey, updateColumn(table, column.id, patch));
  };
  const saveType = (patch: Partial<ColumnType>): void => {
    const next = writeType({ ...type, ...patch });
    // An auto-increment no longer allowed by the new type is taken off with it
    save(isIntegerType(next) ? { type: next } : { type: next, increment: null });
  };
  const nullable = (text: string): string | null => (text.trim() === '' ? null : text.trim());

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

          return table.columns.some((other) => other.id !== column.id && other.name === name)
            ? `A column named ${name} exists`
            : undefined;
        }}
        onCommit={(text) => {
          save({ name: text.trim() });
        }}
        onEnter={() => {
          typeRef.current?.querySelector('input')?.focus();
        }}
        onEscape={onFold}
      />
      <div className="dbp-row" ref={typeRef}>
        <TypeCombobox
          value={column.type}
          enums={enums}
          onCommit={(next) => {
            save(isIntegerType(next) ? { type: next } : { type: next, increment: null });
          }}
        />
        {LENGTH_TYPES.has(lower) && (
          <TextField
            className="dbp-narrow"
            label="Length"
            value={type.length}
            validate={parameterError}
            onCommit={(text) => {
              saveType({ length: text.trim() });
            }}
            onEscape={onFold}
          />
        )}
        {PRECISION_TYPES.has(lower) && (
          <>
            <TextField
              className="dbp-narrow"
              label="Precision"
              value={type.precision}
              validate={parameterError}
              onCommit={(text) => {
                saveType({ precision: text.trim() });
              }}
              onEscape={onFold}
            />
            <TextField
              className="dbp-narrow"
              label="Scale"
              value={type.scale}
              validate={parameterError}
              onCommit={(text) => {
                saveType({ scale: text.trim() });
              }}
              onEscape={onFold}
            />
          </>
        )}
      </div>
      {enumeration !== undefined && (
        <p className="dbp-enum-values" aria-label={`Values of ${enumeration.name}`}>
          {enumeration.values.map((value) => (
            <span key={value} className="dbp-chip">
              {value}
            </span>
          ))}
        </p>
      )}
      <div className="dbp-switches" role="group" aria-label="Modifiers">
        <Switch
          label="Key"
          title="Primary key (K)"
          on={column.pk}
          onToggle={() => {
            save({ pk: !column.pk });
          }}
        />
        <Switch
          label="Not null"
          title={column.pk ? 'A key is never null' : 'Not null (N)'}
          on={column.pk || column.notNull}
          disabled={column.pk}
          onToggle={() => {
            save({ notNull: !column.notNull });
          }}
        />
        <Switch
          label="Unique"
          title="Unique (U)"
          on={column.unique}
          onToggle={() => {
            save({ unique: !column.unique });
          }}
        />
        <Switch
          label="Array"
          on={type.array}
          onToggle={() => {
            saveType({ array: !type.array });
          }}
        />
      </div>
      <div className="dbp-row">
        {integer && generated === null ? (
          <Select
            label="Auto-increment"
            value={column.increment ?? ''}
            options={INCREMENTS}
            onPick={(value) => {
              save({ increment: (value === '' ? null : value) as Increment });
            }}
          />
        ) : (
          <Select
            label="Auto-increment"
            value=""
            options={[
              { value: '', text: generated === null ? 'Integer types only' : 'Generated column' },
            ]}
            disabled
            onPick={() => undefined}
          />
        )}
        <TextField
          label="Default"
          value={generated === null ? (column.default ?? '') : ''}
          disabled={column.increment !== null || generated !== null}
          placeholder={
            generated !== null
              ? 'Generated column'
              : column.increment !== null
                ? 'Made by the database'
                : undefined
          }
          onCommit={(text) => {
            save({ default: nullable(text) });
          }}
          onEscape={onFold}
        />
      </div>
      <div className="dbp-row">
        <div className="dbp-switches" role="group" aria-label="Generation">
          <Switch
            label="Generated"
            title="Generated column: computed from an expression"
            on={generated !== null}
            onToggle={() => {
              save({ generated: generated === null ? { expr: '', stored: true } : null });
            }}
          />
        </div>
        {generated !== null && (
          <div className="dbp-segments" role="group" aria-label="Stored or virtual">
            <Switch
              label="Stored"
              on={generated.stored}
              onToggle={() => {
                save({ generated: { ...generated, stored: true } });
              }}
            />
            <Switch
              label="Virtual"
              on={!generated.stored}
              onToggle={() => {
                save({ generated: { ...generated, stored: false } });
              }}
            />
          </div>
        )}
      </div>
      {generated !== null && (
        <TextField
          className="dbp-expression"
          label="Expression"
          value={generated.expr}
          placeholder="e.g. quantity * unit_price"
          onCommit={(text) => {
            save({ generated: { ...generated, expr: text.trim() } });
          }}
          onEscape={onFold}
        />
      )}
      <TextField
        label="Check"
        value={column.check ?? ''}
        onCommit={(text) => {
          save({ check: nullable(text) });
        }}
        onEscape={onFold}
      />
      <TextField
        label="Note"
        value={column.note ?? ''}
        onCommit={(text) => {
          save({ note: nullable(text) });
        }}
        onEnter={onFold}
        onEscape={onFold}
      />
      {inIndexes.length > 0 && (
        <p className="dbp-in-indexes">
          In indexes:{' '}
          {inIndexes.map((index) => (
            <button
              key={index.id}
              type="button"
              className="dbp-link"
              onClick={() => {
                onOpenIndex?.(index.id);
              }}
            >
              {indexName(table, index)}
            </button>
          ))}
        </p>
      )}
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          // As the Delete key does: the column's relations go with it (item 9)
          editing.selectColumns(tableKey, [column.id]);
          editing.deleteSelection();
        }}
      >
        Delete column
      </button>
    </div>
  );
}
