// A sequence in the side panel (docs/specs/database-routines.md, item 17): its name and colour,
// its numbers (integers only, a field left empty meaning the default), Cycle, its owner (a
// table's column, picked), the default a column writes to call it, its note, the columns whose
// default calls it (each selecting its column), and Delete. Each field saves once, as one edit of
// the sequence through DatabaseEditing; a rename is followed by the defaults calling it.
import type { ReactElement } from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import { nextvalCall, nextvalOf, type SequenceDef } from '../../diagrams/database-routines.js';
import { Select, Swatches, Switch, TextField } from './fields.js';
import { nameTaken } from './table-section.js';

// A whole number, a sign allowed
const INTEGER = /^[+-]?\d+$/;

/** The integer types a sequence can be. */
const SEQUENCE_TYPES = ['', 'smallint', 'integer', 'bigint'] as const;

/**
 * SequenceSection
 *
 * Args:    editing: the engine's; sequenceKey: the sequence shown; focusName: a counter that
 *          changes when the ribbon asks for its name
 * Returns: the sequence's fields, or nothing while it is not one
 */
export function SequenceSection({
  editing,
  sequenceKey,
  focusName,
}: {
  editing: DatabaseEditing;
  sequenceKey: string;
  focusName: number | undefined;
}): ReactElement | null {
  const sequence = editing.sequence?.(sequenceKey);

  if (sequence === undefined) {
    return null;
  }

  const save = (patch: Partial<SequenceDef>): void => {
    editing.setSequence?.(sequenceKey, { ...sequence, ...patch });
  };
  const number = (label: string, field: 'start' | 'increment' | 'min' | 'max' | 'cache') => (
    <TextField
      key={`${field}-${sequenceKey}`}
      className="dbp-narrow"
      label={label}
      value={sequence[field] ?? ''}
      placeholder="Default"
      validate={(text) =>
        text.trim() === '' || INTEGER.test(text.trim()) ? undefined : 'A whole number'
      }
      onCommit={(text) => {
        save({ [field]: text.trim() === '' ? null : text.trim() });
      }}
    />
  );
  // The page's columns, as `table.column`, for its owner
  const owners = editing.tables().flatMap(({ key, name }) =>
    (editing.table(key)?.columns ?? []).map((column) => ({
      value: `${name}.${column.name}`,
      text: `${name}.${column.name}`,
    })),
  );
  const owner = sequence.owner === null ? '' : `${sequence.owner.table}.${sequence.owner.column}`;
  // The columns whose default calls it
  const usedBy = editing
    .tables()
    .flatMap(({ key, name }) =>
      (editing.table(key)?.columns ?? [])
        .filter((column) => nextvalOf(column.default) === sequence.name)
        .map((column) => ({ key, id: column.id, label: `${name}.${column.name}` })),
    );

  return (
    <div className="dbp-section">
      <TextField
        key={`name-${sequenceKey}`}
        label="Name"
        value={sequence.name}
        select={focusName}
        validate={(text) => nameTaken(editing, text, sequenceKey)}
        onCommit={(text) => {
          save({ name: text.trim() });
        }}
      />
      <Swatches
        value={editing.colorOf(sequenceKey)}
        onPick={(color) => {
          editing.setColor(sequenceKey, color);
        }}
      />
      <Select
        label="Type"
        value={sequence.type ?? ''}
        options={SEQUENCE_TYPES.map((type) => ({
          value: type,
          text: type === '' ? 'Default (bigint)' : type,
        }))}
        onPick={(type) => {
          save({ type: type === '' ? null : type });
        }}
      />
      <div className="dbp-row">
        {number('Start', 'start')}
        {number('Increment', 'increment')}
      </div>
      <div className="dbp-row">
        {number('Minimum', 'min')}
        {number('Maximum', 'max')}
        {number('Cache', 'cache')}
      </div>
      <div className="dbp-switches">
        <Switch
          label="Cycle"
          on={sequence.cycle}
          onToggle={() => {
            save({ cycle: !sequence.cycle });
          }}
        />
      </div>
      <Select
        label="Owned by"
        value={owner}
        options={[
          { value: '', text: 'None' },
          ...(owner !== '' && !owners.some((item) => item.value === owner)
            ? [{ value: owner, text: `${owner} (missing)` }]
            : []),
          ...owners,
        ]}
        onPick={(picked) => {
          const dot = picked.indexOf('.');
          save({
            owner: dot < 0 ? null : { table: picked.slice(0, dot), column: picked.slice(dot + 1) },
          });
        }}
      />
      <div className="dbp-field">
        <span className="dbp-label">A column&apos;s default</span>
        <code className="dbp-hint-code">{nextvalCall(sequence.name)}</code>
      </div>
      <TextField
        key={`note-${sequenceKey}`}
        label="Note"
        value={sequence.note ?? ''}
        onCommit={(text) => {
          save({ note: text.trim() === '' ? null : text.trim() });
        }}
      />
      <div className="dbp-field">
        <h3 className="dbp-heading">Used by</h3>
        {usedBy.length === 0 ? (
          <p className="dbp-muted">No column&apos;s default calls it yet.</p>
        ) : (
          <ul className="dbp-links">
            {usedBy.map((column) => (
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
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.deleteSelection();
        }}
      >
        Delete sequence
      </button>
    </div>
  );
}
