// A relation in the side panel (docs/specs/database-editor.md, item 12): its two ends, each a
// picker of its table's columns (`orders.customer_id` → `customers.id`), its cardinality (1:1,
// 1:N, N:1, N:N), Swap direction, On delete and On update, its constraint's name, Make a join
// table for a many-to-many (item 20), and Delete. Each change is one edit of the relation through
// DatabaseEditing; Swap and the join table are the engine's own commands.
import type { ReactElement } from 'react';
import type {
  DatabaseEditing,
  RelationAction,
  RelationDef,
} from '../../diagrams/database-model.js';
import type { DatabaseActions } from './database-actions.js';
import { Select, TextField } from './fields.js';

/** The cardinalities, as workbench names them. */
export const CARDINALITIES = ['1:1', '1:N', 'N:1', 'N:N'] as const;

/** The referential actions, as the definition writes them ('' for the default, no action). */
export const ACTIONS: readonly { value: string; text: string }[] = [
  { value: '', text: 'No action' },
  { value: 'cascade', text: 'Cascade' },
  { value: 'restrict', text: 'Restrict' },
  { value: 'set null', text: 'Set null' },
  { value: 'set default', text: 'Set default' },
];

/**
 * actionOf
 *
 * Args:    value: a picker's value
 * Returns: the definition's action: null for the default
 */
export function actionOf(value: string): RelationAction {
  return value === '' || value === 'no action' ? null : (value as RelationAction);
}

// One end: its table's name and a picker of its columns ("—" while none is chosen)
function End({
  editing,
  label,
  tableKey,
  column,
  onPick,
}: {
  editing: DatabaseEditing;
  label: string;
  tableKey: string;
  column: number;
  onPick: (id: number) => void;
}): ReactElement {
  const table = editing.table(tableKey);
  const columns = table?.columns ?? [];

  return (
    <Select
      label={`${label}: ${table?.name ?? '?'}`}
      value={String(column)}
      options={[
        ...(columns.some((item) => item.id === column) ? [] : [{ value: '0', text: '—' }]),
        ...columns.map((item) => ({ value: String(item.id), text: item.name })),
      ]}
      onPick={(value) => {
        onPick(Number(value));
      }}
    />
  );
}

/**
 * RelationSection
 *
 * Args:    editing, actions: the engine's; relationKey: the relation shown; focusName: a counter
 *          that changes when the ribbon asks for the constraint's name
 * Returns: the relation's fields
 */
export function RelationSection({
  editing,
  actions,
  relationKey,
  focusName,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  relationKey: string;
  focusName: number | undefined;
}): ReactElement | null {
  const relation = editing.relation(relationKey);
  const ends = editing.relationEnds(relationKey);

  if (relation === undefined || ends === undefined) {
    return null;
  }

  const save = (patch: Partial<RelationDef>, cardinality?: string): void => {
    editing.setRelation(relationKey, { ...relation, ...patch }, cardinality);
  };
  const fromTable = editing.table(ends.from);
  const toTable = editing.table(ends.to);
  const name = (table: typeof fromTable, id: number): string =>
    table?.columns.find((column) => column.id === id)?.name ?? '—';
  const { swapRelation, makeJoinTable } = actions;

  return (
    <div className="dbp-section">
      <p className="dbp-relation-title">
        {fromTable?.name ?? '?'}.{name(fromTable, relation.from)} → {toTable?.name ?? '?'}.
        {name(toTable, relation.to)}
      </p>
      <div className="dbp-row">
        <End
          editing={editing}
          label="From"
          tableKey={ends.from}
          column={relation.from}
          onPick={(id) => {
            save({ from: id });
          }}
        />
        <End
          editing={editing}
          label="To"
          tableKey={ends.to}
          column={relation.to}
          onPick={(id) => {
            save({ to: id });
          }}
        />
      </div>
      <div className="dbp-field">
        <span className="dbp-label" id="dbp-cardinality">
          Cardinality
        </span>
        <div role="group" aria-labelledby="dbp-cardinality" className="dbp-switches">
          {CARDINALITIES.map((cardinality) => (
            <button
              key={cardinality}
              type="button"
              className="dbp-switch"
              aria-pressed={ends.cardinality === cardinality}
              onClick={() => {
                save({}, cardinality);
              }}
            >
              {cardinality}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="dbp-button"
        disabled={swapRelation === undefined}
        onClick={() => {
          swapRelation?.(relationKey);
        }}
      >
        ⇄ Swap direction
      </button>
      <div className="dbp-row">
        <Select
          label="On delete"
          value={relation.onDelete ?? ''}
          options={ACTIONS}
          onPick={(value) => {
            save({ onDelete: actionOf(value) });
          }}
        />
        <Select
          label="On update"
          value={relation.onUpdate ?? ''}
          options={ACTIONS}
          onPick={(value) => {
            save({ onUpdate: actionOf(value) });
          }}
        />
      </div>
      <TextField
        key={`constraint-${relationKey}`}
        label="Constraint name"
        value={relation.name ?? ''}
        placeholder="Automatic"
        select={focusName}
        onCommit={(text) => {
          save({ name: text.trim() === '' ? null : text.trim() });
        }}
      />
      {ends.cardinality === 'N:N' && (
        <div className="dbp-hint">
          <p>
            {fromTable?.name ?? '?'} and {toTable?.name ?? '?'} are many to many: a join table is
            usual.
          </p>
          <button
            type="button"
            className="dbp-button"
            disabled={makeJoinTable === undefined}
            onClick={() => {
              makeJoinTable?.(relationKey);
            }}
          >
            Make a join table
          </button>
        </div>
      )}
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.deleteSelection();
        }}
      >
        Delete relation
      </button>
    </div>
  );
}
