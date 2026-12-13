// A group, and several things, in the side panel (docs/specs/database-editor.md, items 12 and
// 16). A group: its name, colour, its tables (each taken out by its ×), Arrange its tables and
// Ungroup. Several: their count, the colour they share (tables, enums and groups), Duplicate,
// Group (tables alone) and Delete. A group's name and tables are the engine's (DatabaseActions);
// a control whose command is not there yet is disabled.
import type { ReactElement } from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import type { DatabaseActions } from './database-actions.js';
import { Swatches, TextField } from './fields.js';
import { GroupSchemas } from './schema-field.js';

/**
 * GroupSection
 *
 * Args:    editing, actions: the engine's; groupKey: the group shown; focusName: a counter that
 *          changes when the ribbon asks for its name
 * Returns: the group's fields
 */
export function GroupSection({
  editing,
  actions,
  groupKey,
  focusName,
  focusSchema,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  groupKey: string;
  focusName: number | undefined;
  focusSchema?: number | undefined;
}): ReactElement {
  const { renameGroup, joinGroup, ungroup, arrangeGroup } = actions;
  const tables = (actions.groupTables?.(groupKey) ?? []).map((key) => ({
    key,
    name: editing.table(key)?.name ?? key,
  }));

  return (
    <div className="dbp-section">
      <TextField
        key={`name-${groupKey}`}
        label="Name"
        value={actions.groupName?.(groupKey) ?? ''}
        disabled={renameGroup === undefined}
        select={focusName}
        validate={(text) => (text.trim() === '' ? 'A name is needed' : undefined)}
        onCommit={(text) => {
          renameGroup?.(groupKey, text.trim());
        }}
      />
      <Swatches
        value={editing.colorOf(groupKey)}
        onPick={(color) => {
          editing.setColor(groupKey, color);
        }}
      />
      <div className="dbp-field">
        <h3 className="dbp-heading">Tables · {tables.length}</h3>
        <ul className="dbp-links" aria-label="Tables">
          {tables.map((table) => (
            <li key={table.key} className="dbp-group-table">
              <button
                type="button"
                className="dbp-link"
                onClick={() => {
                  editing.selectColumns(table.key, []);
                }}
              >
                {table.name}
              </button>
              <button
                type="button"
                className="dbp-remove"
                aria-label={`Take ${table.name} out of the group`}
                disabled={joinGroup === undefined}
                onClick={() => {
                  joinGroup?.(table.key, null);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
      <GroupSchemas
        editing={editing}
        tables={tables.map((table) => table.key)}
        select={focusSchema}
      />
      <div className="dbp-row">
        <button
          type="button"
          className="dbp-button"
          disabled={arrangeGroup === undefined}
          onClick={() => {
            arrangeGroup?.(groupKey);
          }}
        >
          Arrange its tables
        </button>
        <button
          type="button"
          className="dbp-button"
          disabled={ungroup === undefined}
          onClick={() => {
            ungroup?.(groupKey);
          }}
        >
          Ungroup
        </button>
      </div>
    </div>
  );
}

/**
 * SeveralSection
 *
 * Args:    editing, actions: the engine's; count: how many things are selected; tables: their
 *          keys when they are all tables (their colour is set together), else undefined
 * Returns: the count and what they share
 */
export function SeveralSection({
  editing,
  actions,
  count,
  tables,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  count: number;
  tables: readonly string[] | undefined;
}): ReactElement {
  const colors = new Set(tables?.map((key) => editing.colorOf(key)));
  const [shared] = colors.size === 1 ? colors : [undefined];
  const { duplicate, group } = actions;

  return (
    <div className="dbp-section">
      <p className="dbp-count">{count} selected</p>
      {tables !== undefined && (
        <Swatches
          value={shared}
          onPick={(color) => {
            for (const key of tables) {
              editing.setColor(key, color);
            }
          }}
        />
      )}
      <div className="dbp-row">
        <button
          type="button"
          className="dbp-button"
          disabled={duplicate === undefined}
          onClick={duplicate}
        >
          Duplicate
        </button>
        {tables !== undefined && (
          <button
            type="button"
            className="dbp-button"
            disabled={group === undefined}
            onClick={group}
          >
            Group
          </button>
        )}
      </div>
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.deleteSelection();
        }}
      >
        Delete
      </button>
    </div>
  );
}
