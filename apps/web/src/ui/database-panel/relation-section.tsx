// A relation in the side panel (docs/specs/database-editor.md, item 12): its two ends, each a
// picker of its table's columns (`orders.customer_id` → `customers.id`), its cardinality (1:1,
// 1:N, N:1, N:N), Swap direction, On delete and On update, its constraint's name, Make a join
// table for a many-to-many (item 20), and Delete. Each change is one edit of the relation through
// DatabaseEditing; Swap and the join table are the engine's own commands. A relation's columns are
// pairs, one row each, added, removed, moved up and re-picked; its two ends' minimums, the start's
// set by hand and the end's through its foreign key's Not null; its colour
// (docs/specs/database-relations-plus.md, item 10).
import type { ReactElement } from 'react';
import {
  addColumn,
  pairsOf,
  updateColumn,
  withPairs,
  type DatabaseEditing,
  type RelationAction,
  type RelationDef,
  type TableDef,
} from '../../diagrams/database-model.js';
import { headOf } from '../../diagrams/relation-ends.js';
import { HeadIcon } from '../head-picker.js';
import type { DatabaseActions } from './database-actions.js';
import { Select, Swatches, TextField } from './fields.js';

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

/**
 * withPairAdded
 *
 * Args:    pairs: a relation's pairs; fromTable, toTable: its two tables
 * Returns: the pairs with one more (docs/specs/database-relations-plus.md, item 10): the end
 *          table's next key column not yet used (else its next column), and the start's column of
 *          the same name (none chosen when it has none)
 */
export function withPairAdded(
  pairs: readonly [number, number][],
  fromTable: TableDef | undefined,
  toTable: TableDef | undefined,
): [number, number][] {
  const used = new Set(pairs.map(([, to]) => to));
  const target =
    toTable?.columns.find((column) => column.pk && !used.has(column.id)) ??
    toTable?.columns.find((column) => !used.has(column.id));
  const source = fromTable?.columns.find(
    (column) => column.name === target?.name && !pairs.some(([from]) => from === column.id),
  );
  return [...pairs, [source?.id ?? 0, target?.id ?? 0]];
}

// The value of the start picker's "New column" entry
const NEW_COLUMN = 'new';

// One end of a pair: a picker of its table's columns ("—" while none is chosen), the start's with
// "New column" at the end
function End({
  table,
  label,
  column,
  offerNew = false,
  onPick,
}: {
  table: TableDef | undefined;
  label: string;
  column: number;
  offerNew?: boolean;
  onPick: (value: string) => void;
}): ReactElement {
  const columns = table?.columns ?? [];

  return (
    <Select
      label={label}
      value={String(column)}
      options={[
        ...(columns.some((item) => item.id === column) ? [] : [{ value: '0', text: '—' }]),
        ...columns.map((item) => ({ value: String(item.id), text: item.name })),
        ...(offerNew ? [{ value: NEW_COLUMN, text: 'New column' }] : []),
      ]}
      onPick={onPick}
    />
  );
}

// An end's minimum: two buttons, each the head it gives, its notation under it
function EndMinimum({
  label,
  many,
  min,
  disabled,
  hint,
  onPick,
}: {
  label: string;
  many: boolean;
  min: number;
  disabled?: string | undefined;
  hint?: string | undefined;
  onPick: (min: number) => void;
}): ReactElement {
  const id = `dbp-end-${label.replace(/\W+/g, '-')}`;

  return (
    <div className="dbp-field">
      <span className="dbp-label" id={id}>
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="dbp-switches">
        {[0, 1].map((option) => {
          const notation = many ? `${String(option)}..N` : option > 0 ? '1' : '0..1';
          return (
            <button
              key={option}
              type="button"
              className="dbp-switch dbp-end"
              aria-label={notation}
              aria-pressed={min === option}
              disabled={disabled !== undefined}
              title={disabled ?? notation}
              onClick={() => {
                onPick(option);
              }}
            >
              <HeadIcon head={headOf(many, option)} />
              <span>{notation}</span>
            </button>
          );
        })}
      </div>
      {hint !== undefined && <p className="dbp-hint-line">{hint}</p>}
    </div>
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
  const pairs = pairsOf(relation);
  const setPairs = (next: [number, number][]): void => {
    editing.setRelation(relationKey, withPairs(relation, next));
  };
  // A pair's start picked: a column, or a new one named and typed after its end's column
  const pickFrom = (index: number, value: string): void => {
    if (value !== NEW_COLUMN) {
      setPairs(
        pairs.map((pair, i): [number, number] => (i === index ? [Number(value), pair[1]] : pair)),
      );
      return;
    }

    const target = toTable?.columns.find((column) => column.id === pairs[index]?.[1]);

    if (!fromTable) {
      return;
    }

    const added = addColumn(fromTable);
    const named = updateColumn(added.table, added.id, {
      name: `${toTable?.name ?? 'ref'}_${target?.name ?? 'id'}`,
      type: target?.type ?? '',
    });
    editing.setTable(ends.from, named);
    setPairs(pairs.map((pair, i): [number, number] => (i === index ? [added.id, pair[1]] : pair)));
  };
  const addPair = (): void => {
    setPairs(withPairAdded(pairs, fromTable, toTable));
  };
  const keyColumn = pairs
    .map(([from]) => fromTable?.columns.find((column) => column.id === from))
    .find((column) => column?.pk === true);
  const foreignNames = pairs.map(([from]) => name(fromTable, from)).join(', ');
  const many = ends.cardinality.split(':');

  return (
    <div className="dbp-section">
      <p className="dbp-relation-title">
        {fromTable?.name ?? '?'}.{pairs.map(([from]) => name(fromTable, from)).join(', ')} →{' '}
        {toTable?.name ?? '?'}.{pairs.map(([, to]) => name(toTable, to)).join(', ')}
      </p>
      <div className="dbp-field">
        <span className="dbp-label">Columns</span>
        {pairs.map(([from, to], index) => (
          <div className="dbp-row dbp-pair" key={index}>
            <End
              table={fromTable}
              label={`From: ${fromTable?.name ?? '?'}`}
              column={from}
              offerNew
              onPick={(value) => {
                pickFrom(index, value);
              }}
            />
            <End
              table={toTable}
              label={`To: ${toTable?.name ?? '?'}`}
              column={to}
              onPick={(value) => {
                setPairs(
                  pairs.map((pair, i): [number, number] =>
                    i === index ? [pair[0], Number(value)] : pair,
                  ),
                );
              }}
            />
            {index > 0 && (
              <button
                type="button"
                className="dbp-icon-button"
                aria-label="Move the pair up"
                title="Move the pair up"
                onClick={() => {
                  const next = [...pairs];
                  [next[index - 1], next[index]] = [
                    next[index] ?? [0, 0],
                    next[index - 1] ?? [0, 0],
                  ];
                  setPairs(next);
                }}
              >
                ↑
              </button>
            )}
            {pairs.length > 1 && (
              <button
                type="button"
                className="dbp-icon-button"
                aria-label="Remove the pair"
                title="Remove the pair"
                onClick={() => {
                  setPairs(pairs.filter((_, i) => i !== index));
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
        <button type="button" className="dbp-link dbp-add-pair" onClick={addPair}>
          + Add column pair
        </button>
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
      <EndMinimum
        label={`End at ${fromTable?.name ?? '?'}`}
        many={many[0] === 'N'}
        min={ends.startMin ?? 0}
        disabled={editing.setStartMinimum ? undefined : 'Coming soon'}
        onPick={(min) => {
          editing.setStartMinimum?.(relationKey, min);
        }}
      />
      <EndMinimum
        label={`End at ${toTable?.name ?? '?'}`}
        many={many[1] === 'N'}
        min={ends.endMin ?? 0}
        disabled={
          keyColumn
            ? `${keyColumn.name} is a primary key`
            : editing.setEndMandatory
              ? undefined
              : 'Coming soon'
        }
        hint={`Not null on ${foreignNames}`}
        onPick={(min) => {
          editing.setEndMandatory?.(relationKey, min > 0);
        }}
      />
      <Swatches
        value={editing.colorOf(relationKey)}
        onPick={(color) => {
          editing.setColor(relationKey, color);
        }}
      />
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
