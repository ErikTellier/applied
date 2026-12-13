// A table check opened in the side panel's Checks list (docs/specs/database-indexes.md, item 17):
// its name (the automatic one as placeholder), its expression (focused when it is new), its note,
// and Delete check. Each field saves once, as one edit of the table through DatabaseEditing (one
// undo step); Enter in the last field, or Escape, folds it.
import type { ReactElement } from 'react';
import { autoCheckName, updateCheck, type CheckDef } from '../../diagrams/database-indexes.js';
import type { DatabaseEditing, TableDef } from '../../diagrams/database-model.js';
import { TextField } from './fields.js';

/**
 * CheckFields
 *
 * Args:    editing: the engine's; tableKey, table: the check's table; check: the one open;
 *          select: changes to focus and select its expression; onFold: Escape, or Enter in the
 *          last field
 * Returns: the check's fields, in the list under its row
 */
export function CheckFields({
  editing,
  tableKey,
  table,
  check,
  select,
  onFold,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
  check: CheckDef;
  select: number | undefined;
  onFold: () => void;
}): ReactElement {
  const save = (patch: Partial<Omit<CheckDef, 'id'>>): void => {
    editing.setTable(tableKey, updateCheck(table, check.id, patch));
  };

  return (
    <div className="dbp-column-fields" role="group" aria-label="Check">
      <TextField
        label="Name"
        value={check.name ?? ''}
        placeholder={autoCheckName(table, check)}
        onCommit={(text) => {
          save({ name: text.trim() === '' ? null : text.trim() });
        }}
        onEscape={onFold}
      />
      <TextField
        className="dbp-expression"
        label="Expression"
        value={check.expr}
        placeholder="e.g. ends_at > starts_at"
        select={select}
        onCommit={(text) => {
          save({ expr: text.trim() });
        }}
        onEscape={onFold}
      />
      <TextField
        label="Note"
        value={check.note ?? ''}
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
          editing.selectPart(tableKey, 'check', check.id);
          editing.deleteSelection();
        }}
      >
        Delete check
      </button>
    </div>
  );
}
