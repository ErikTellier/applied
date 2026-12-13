// A Database page's selection tabs (docs/specs/database-editor.md, item 19): what the ribbon's
// contextual tab shows for a table, columns, a relation, an enum, a group or several things.
// Every button is an icon, its name and key in its tooltip (memory: the ribbon has no words; a
// cardinality's `1:N` is its symbol). The commands edit through the engine's DatabaseEditing
// (one undo step each), or its DatabaseActions for what spans more than one definition; the
// buttons that write a text (Name, Note, Constraint name, Edit) open the side panel on that field.
// A command the engine does not offer yet shows disabled ("Coming soon"). A view's tab and a
// read's, and the Schema menus, are docs/specs/database-schemas-views.md's item 19.
import { useState, type ReactElement, type ReactNode } from 'react';
import {
  addColumn,
  moveColumns,
  pairsOf,
  updateColumn,
  withPairs,
  type ColumnDef,
  DEFAULT_SCHEMA,
  type DatabaseEditing,
  type Detail,
} from '../diagrams/database-model.js';
import { TABLE_ICONS } from '../diagrams/database.js';
import {
  addCheck,
  addIndex,
  indexesOf,
  INDEX_METHODS,
  updateIndex,
  type IndexMethod,
} from '../diagrams/database-indexes.js';
import {
  addViewColumn,
  inSchema,
  moveViewColumns,
  type ViewDef,
} from '../diagrams/database-views.js';
import {
  addPolicy,
  addTrigger,
  newPartition,
  setPartition,
  setRowSecurity,
  type PartitionMethod,
} from '../diagrams/database-routines.js';
import { freeArgName } from './database-panel/routine-section.js';
import { databaseTabName, type DatabaseActions } from './database-panel/database-actions.js';
import type { ColumnFocus, PanelFocus, PartFocus } from './database-panel/database-panel.js';
import { freeValueName } from './database-panel/enum-section.js';
import { useEditingVersion } from './database-panel/fields.js';
import {
  ACTIONS,
  actionOf,
  CARDINALITIES,
  withPairAdded,
} from './database-panel/relation-section.js';
import { HeadIcon } from './head-picker.js';
import { headOf } from '../diagrams/relation-ends.js';
import { TableIconGlyph, useIconSet } from './database-panel/table-icons.js';
import {
  AddRowIcon,
  ArrangeTablesIcon,
  ChevronIcon,
  ColumnPairIcon,
  ColumnsFromIcon,
  AddRelatedIcon,
  RemoveFromPageIcon,
  DeleteIcon,
  DescendingIcon,
  DetailFullIcon,
  DetailHeaderIcon,
  DetailKeysIcon,
  DuplicateIcon,
  FocusIcon,
  EditColumnIcon,
  GeneratedIcon,
  IndexIcon,
  IndexMethodIcon,
  TableCheckIcon,
  UniqueIndexIcon,
  FunctionIcon,
  PartitionIcon,
  PolicyIcon,
  ProcedureIcon,
  RowSecurityIcon,
  TriggerIcon,
  JoinTableIcon,
  MaterializedIcon,
  KeyIcon,
  MoveDownIcon,
  MoveUpIcon,
  NameIcon,
  NoteTextIcon,
  NullableIcon,
  OnDeleteIcon,
  OnUpdateIcon,
  QueryIcon,
  ReadLinkIcon,
  SchemaIcon,
  SwapIcon,
  TableGroupIcon,
  UngroupTablesIcon,
  UniqueIcon,
} from './icons.js';
import { ButtonGroup, COLORS, Place, type ButtonSpec } from './inspector.js';
import { ListMenu, type MenuEntry } from './list-menu.js';
import { SOON } from './ribbon/commands.js';

// A button that opens a menu under it: its icon, a small chevron, its name in its tooltip
function MenuButton({
  label,
  icon,
  entries,
  disabled = false,
}: {
  label: string;
  icon: ReactNode;
  entries: () => MenuEntry[];
  disabled?: boolean;
}): ReactElement {
  const [at, setAt] = useState<{ x: number; y: number } | undefined>(undefined);

  return (
    <div role="group" aria-label={label} className="inspector-segments">
      <button
        type="button"
        className="inspector-icon-segment db-menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        aria-disabled={disabled ? true : undefined}
        title={disabled ? SOON : label}
        onClick={(event) => {
          if (disabled) {
            return;
          }

          const box = event.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 4 });
        }}
      >
        {icon}
        <ChevronIcon />
      </button>
      {at && (
        <ListMenu
          x={at.x}
          y={at.y}
          label={label}
          entries={entries()}
          onClose={() => {
            setAt(undefined);
          }}
        />
      )}
    </div>
  );
}

// A menu's item, ticked when it is the one in use
const item = (label: string, on: boolean, onPick: () => void): MenuEntry => ({
  kind: 'item',
  label,
  icon: on ? '✓' : '',
  onPick,
});

/**
 * DatabaseTabPanel
 *
 * Args:    editing: the engine's Database editing; actions: its other commands; onFocus: a
 *          field of the side panel to open and focus (Name, Note, Constraint name, an enum's new
 *          value); onOpenColumn: a column to open in the side panel, its name selected; onDone:
 *          a command run, the keyboard to give back to the board
 * Returns: the tab's controls for what is selected, in places as the inspector's
 */
export function DatabaseTabPanel({
  editing,
  actions,
  onFocus,
  onOpenColumn,
  onOpenPart,
  onDone,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  onFocus: (field: PanelFocus['field']) => void;
  onOpenColumn: (focus: ColumnFocus) => void;
  onOpenPart?: (focus: PartFocus) => void;
  onDone: () => void;
}): ReactElement | null {
  useEditingVersion(editing);
  const icons = useIconSet();
  const selection = editing.selection();
  const tab = databaseTabName(selection);
  // A command, then the keyboard back to the board
  const done = (command: (() => void) | undefined): (() => void) | undefined =>
    command === undefined
      ? undefined
      : () => {
          command();
          onDone();
        };
  const swatches = (keys: readonly string[]): ReactElement => {
    const colors = new Set(keys.map((key) => editing.colorOf(key)));
    const [shared] = colors.size === 1 ? colors : [undefined];

    return (
      <ButtonGroup
        label="Colour"
        kind="swatches"
        buttons={COLORS.map(({ name, color }, index): ButtonSpec => ({
          label: `Colour: ${name}`,
          color,
          pressed: shared === index,
          press: done(() => {
            for (const key of keys) {
              editing.setColor(key, index);
            }
          }),
        }))}
      />
    );
  };
  // On a view of a model (docs/specs/database-model-pages.md, item 11): Delete removes from the
  // page, Shift+Delete deletes from the model; on a page of a model without views, as before
  const onView = actions.onView === true;
  const removeObjects = (label: string): ReactElement =>
    onView ? (
      <ButtonGroup
        label="Delete"
        kind="segments"
        buttons={[
          {
            label: 'Remove from page (Delete)',
            icon: <RemoveFromPageIcon />,
            press: done(() => {
              editing.deleteSelection();
            }),
          },
          {
            label: 'Delete from model (Shift+Delete)',
            icon: <DeleteIcon />,
            press: done(() => {
              editing.deleteSelection(true);
            }),
          },
        ]}
      />
    ) : (
      remove(label)
    );
  const related = onView ? (actions.relatedCount?.() ?? 0) : 0;
  const remove = (label: string): ReactElement => (
    <ButtonGroup
      label="Delete"
      kind="segments"
      buttons={[
        {
          label,
          icon: <DeleteIcon />,
          press: done(() => {
            editing.deleteSelection();
          }),
        },
      ]}
    />
  );
  // An index or a check made (one step), selected and opened in the side panel
  const addPart = (
    key: string,
    kind: 'index' | 'check',
    made: { table: Parameters<DatabaseEditing['setTable']>[1]; id: number } | undefined,
  ): void => {
    if (made) {
      editing.setTable(key, made.table);
      editing.selectPart(key, kind, made.id);
      onOpenPart?.({ table: key, kind, id: made.id });
    }
  };
  // The Schema menu: the default schema, the page's others, and New schema… (the panel's field)
  const schemaMenu = (
    schema: string | undefined,
    onPick: (schema: string | undefined) => void,
    label = 'Schema',
  ): ReactElement => (
    <MenuButton
      label={label}
      icon={<SchemaIcon />}
      entries={() => [
        item(DEFAULT_SCHEMA, schema === undefined, () => {
          onPick(undefined);
          onDone();
        }),
        ...editing.schemas().map((name) =>
          item(name, schema === name, () => {
            onPick(name);
            onDone();
          }),
        ),
        { kind: 'separator' },
        item('New schema…', false, () => {
          onFocus('schema');
        }),
      ]}
    />
  );
  const duplicate: ButtonSpec = {
    label: 'Duplicate (Ctrl+D)',
    icon: <DuplicateIcon />,
    press: done(actions.duplicate),
  };
  // The detail levels of the tables or enums selected, the one they share pressed, and the focus
  // on them (docs/specs/database-detail-levels.md, items 5 and 10)
  const { setDetail, focus } = actions;
  const details = (keys: readonly string[], enumeration = false): ReactElement => {
    const shared = actions.detailOf?.(keys);
    const level = (detail: Detail, label: string, icon: ReactElement): ButtonSpec => ({
      label,
      icon,
      pressed: shared === detail,
      press: done(
        setDetail &&
          (() => {
            setDetail(keys, detail);
          }),
      ),
    });

    return (
      <ButtonGroup
        label="Detail"
        kind="segments"
        buttons={[
          level('full', 'Full (Alt+1)', <DetailFullIcon />),
          ...(enumeration ? [] : [level('keys', 'Keys and relations (Alt+2)', <DetailKeysIcon />)]),
          level('header', 'Name only (Alt+3)', <DetailHeaderIcon />),
          {
            label:
              keys.length === 2
                ? 'Path between them (F)'
                : 'Focus on neighbours (F, again: one relation further)',
            icon: <FocusIcon />,
            pressed: (focus?.state().kind ?? 'none') !== 'none',
            press: done(
              focus &&
                (() => {
                  focus.press();
                }),
            ),
          },
        ]}
      />
    );
  };

  if (tab === 'Table' && selection.kind === 'tables') {
    const [key = ''] = selection.keys;
    const table = editing.table(key);
    const groups = actions.groups?.() ?? [];
    const group = actions.groupOf?.(key);
    const { joinGroup } = actions;

    return (
      <aside aria-label="Table tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Table"
            kind="segments"
            buttons={[
              {
                label: 'Add column (Enter)',
                icon: <AddRowIcon />,
                press: () => {
                  if (table) {
                    const added = addColumn(table);
                    editing.setTable(key, added.table);
                    editing.selectColumns(key, [added.id]);
                    onOpenColumn({ table: key, id: added.id });
                  }
                },
              },
              {
                label: 'Add index',
                icon: <IndexIcon />,
                press: () => {
                  const column = table?.columns.find((one) => !one.pk) ?? table?.columns[0];
                  addPart(key, 'index', table && addIndex(table, column ? [column.id] : []));
                },
              },
              {
                label: 'Add check',
                icon: <TableCheckIcon />,
                press: () => {
                  addPart(key, 'check', table && addCheck(table));
                },
              },
              {
                label: 'Name (F2)',
                icon: <NameIcon />,
                press: () => {
                  onFocus('name');
                },
              },
              {
                label: 'Note',
                icon: <NoteTextIcon />,
                press: () => {
                  onFocus('note');
                },
              },
            ]}
          />
        </Place>
        <Place place="own">
          {/* A table's parts (docs/specs/database-routines.md, item 19) */}
          <ButtonGroup
            label="Parts"
            kind="segments"
            buttons={[
              {
                label: 'Add trigger',
                icon: <TriggerIcon />,
                press: done(() => {
                  if (table) {
                    const made = addTrigger(table);
                    editing.setTable(key, made.table);
                    editing.openPart?.(key, 'triggers', made.id);
                  }
                }),
              },
              {
                label: 'Add policy',
                icon: <PolicyIcon />,
                press: done(() => {
                  if (table) {
                    const base = table.rls === undefined ? setRowSecurity(table, 'enabled') : table;
                    const made = addPolicy(base);
                    editing.setTable(key, made.table);
                    editing.openPart?.(key, 'security', made.id);
                  }
                }),
              },
            ]}
          />
          <MenuButton
            label="Partition"
            icon={<PartitionIcon />}
            entries={() => [
              ...(['range', 'list', 'hash'] as const).map((method: PartitionMethod) =>
                item(method.toUpperCase(), table?.partition?.method === method, () => {
                  if (table) {
                    editing.setTable(
                      key,
                      setPartition(
                        table,
                        table.partition === undefined
                          ? newPartition(table, method)
                          : { ...table.partition, method, parts: [] },
                      ),
                    );
                    editing.openPart?.(key, 'partition', 0);
                  }

                  onDone();
                }),
              ),
              ...(table?.partition === undefined
                ? []
                : [
                    { kind: 'separator' as const },
                    item('Remove partitioning', false, () => {
                      editing.setTable(key, setPartition(table, null));
                      onDone();
                    }),
                  ]),
            ]}
          />
          <MenuButton
            label="Row security"
            icon={<RowSecurityIcon />}
            entries={() =>
              (['off', 'enabled', 'forced'] as const).map((mode) =>
                item(
                  mode === 'off' ? 'Off' : mode === 'enabled' ? 'Enabled' : 'Forced',
                  (table?.rls ?? 'off') === mode,
                  () => {
                    if (table) {
                      editing.setTable(key, setRowSecurity(table, mode === 'off' ? null : mode));
                      editing.openPart?.(key, 'security', 0);
                    }

                    onDone();
                  },
                ),
              )
            }
          />
        </Place>
        <Place place="look">
          {schemaMenu(table?.schema, (schema) => {
            if (table) {
              editing.setTable(key, inSchema(table, schema));
            }
          })}
          {swatches([key])}
          <MenuButton
            label="Icon"
            icon={
              <TableIconGlyph
                icons={icons}
                icon={table?.icon ?? 'table'}
                name={table?.icon ?? 'Table'}
                size={16}
              />
            }
            entries={() =>
              TABLE_ICONS.map(({ icon, name }) => ({
                kind: 'item',
                label: `Icon: ${name}`,
                icon: <TableIconGlyph icons={icons} icon={icon} name={name} size={16} />,
                onPick: () => {
                  if (table) {
                    editing.setTable(key, { ...table, icon: icon === 'table' ? null : icon });
                  }

                  onDone();
                },
              }))
            }
          />
          <MenuButton
            label="Group"
            icon={<TableGroupIcon />}
            disabled={joinGroup === undefined}
            entries={() => [
              item('No group', group === undefined, () => {
                joinGroup?.(key, null);
                onDone();
              }),
              ...groups.map(({ key: other, name }) =>
                item(name, group === other, () => {
                  joinGroup?.(key, other);
                  onDone();
                }),
              ),
              { kind: 'separator' },
              item('New group…', false, () => {
                joinGroup?.(key, 'new');
              }),
            ]}
          />
        </Place>
        <Place place="extra">
          {details([key])}
          <ButtonGroup
            label="Copy"
            kind="segments"
            buttons={[
              duplicate,
              ...(onView
                ? [
                    {
                      label: `Add related tables (${String(related)})`,
                      icon: <AddRelatedIcon />,
                      // None to add: shown disabled
                      press: related === 0 ? undefined : done(actions.addRelated),
                    },
                  ]
                : []),
            ]}
          />
          {removeObjects('Delete table (Delete)')}
        </Place>
      </aside>
    );
  }

  // A view's columns: no modifiers, their order and Edit (docs/specs/database-schemas-views.md)
  const viewOfColumns = selection.kind === 'columns' ? editing.view(selection.table) : undefined;

  if (tab === 'Column' && selection.kind === 'columns' && viewOfColumns !== undefined) {
    const view = viewOfColumns;
    const [first] = selection.ids;
    const move =
      (delta: -1 | 1): (() => void) =>
      () => {
        editing.setView(selection.table, moveViewColumns(view, selection.ids, delta));
      };

    return (
      <aside aria-label="Column tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Edit"
            kind="segments"
            buttons={[
              {
                label: 'Edit (Enter)',
                icon: <EditColumnIcon />,
                press: () => {
                  if (first !== undefined) {
                    onOpenColumn({ table: selection.table, id: first });
                  }
                },
              },
            ]}
          />
        </Place>
        <Place place="look">
          <ButtonGroup
            label="Order"
            kind="segments"
            buttons={[
              { label: 'Move up (Alt+↑)', icon: <MoveUpIcon />, press: move(-1) },
              { label: 'Move down (Alt+↓)', icon: <MoveDownIcon />, press: move(1) },
            ]}
          />
        </Place>
        <Place place="extra">{remove('Delete column (Delete)')}</Place>
      </aside>
    );
  }

  if (tab === 'View' && selection.kind === 'view') {
    const key = selection.key;
    const view = editing.view(key);
    const save = (next: ViewDef): void => {
      editing.setView(key, next);
    };

    return (
      <aside aria-label="View tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="View"
            kind="segments"
            buttons={[
              {
                label: 'Add column (Enter)',
                icon: <AddRowIcon />,
                press: () => {
                  if (view) {
                    const added = addViewColumn(view);
                    save(added.view);
                    editing.selectColumns(key, [added.id]);
                    onOpenColumn({ table: key, id: added.id });
                  }
                },
              },
              {
                label: 'Name (F2)',
                icon: <NameIcon />,
                press: () => {
                  onFocus('name');
                },
              },
              {
                label: 'Materialized',
                icon: <MaterializedIcon />,
                pressed: view?.materialized === true,
                press: done(() => {
                  if (view) {
                    save({ ...view, materialized: !view.materialized });
                  }
                }),
              },
            ]}
          />
          <ButtonGroup
            label="Query"
            kind="segments"
            buttons={[
              {
                label: 'Query',
                icon: <QueryIcon />,
                press: () => {
                  onFocus('query');
                },
              },
              {
                label: 'Read…',
                icon: <ReadLinkIcon />,
                press: () => {
                  onFocus('read');
                },
              },
              {
                label: 'Add columns from…',
                icon: <ColumnsFromIcon />,
                press: () => {
                  onFocus('from');
                },
              },
            ]}
          />
        </Place>
        <Place place="look">
          {schemaMenu(view?.schema, (schema) => {
            if (view) {
              save(inSchema(view, schema));
            }
          })}
          {swatches([key])}
          <ButtonGroup
            label="Note"
            kind="segments"
            buttons={[
              {
                label: 'Note',
                icon: <NoteTextIcon />,
                press: () => {
                  onFocus('note');
                },
              },
            ]}
          />
        </Place>
        <Place place="extra">
          <ButtonGroup label="Copy" kind="segments" buttons={[duplicate]} />
          {remove('Delete view (Delete)')}
        </Place>
      </aside>
    );
  }

  if (tab === 'Read' && selection.kind === 'read') {
    return (
      <aside aria-label="Read tab" className="inspector">
        <Place place="extra">{remove('Delete read (Delete)')}</Place>
      </aside>
    );
  }

  if (tab === 'Column' && selection.kind === 'columns') {
    const table = editing.table(selection.table);
    const ids = new Set(selection.ids);
    const columns = table?.columns.filter((column) => ids.has(column.id)) ?? [];
    const flag = (name: 'pk' | 'notNull' | 'unique'): boolean =>
      columns.length > 0 && columns.every((column) => column[name]);
    // A modifier set on every column selected, or taken off them all when they all have it
    const toggle =
      (name: 'pk' | 'notNull' | 'unique'): (() => void) =>
      () => {
        if (!table) {
          return;
        }

        const on = !flag(name);
        const patch: Partial<ColumnDef> = { [name]: on };
        editing.setTable(
          selection.table,
          selection.ids.reduce((next, id) => updateColumn(next, id, patch), table),
        );
      };
    const move =
      (delta: -1 | 1): (() => void) =>
      () => {
        if (table) {
          editing.setTable(selection.table, moveColumns(table, selection.ids, delta));
        }
      };
    const [first] = selection.ids;
    const ordered = columns.map((column) => column.id);
    const generated = columns.length > 0 && columns.every((column) => Boolean(column.generated));

    return (
      <aside aria-label="Column tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Modifiers"
            kind="segments"
            buttons={[
              {
                label: 'Primary key (K)',
                icon: <KeyIcon />,
                pressed: flag('pk'),
                press: toggle('pk'),
              },
              {
                label: 'Not null (N)',
                icon: <NullableIcon />,
                pressed: flag('pk') || flag('notNull'),
                press: toggle('notNull'),
              },
              {
                label: 'Unique (U)',
                icon: <UniqueIcon />,
                pressed: flag('unique'),
                press: toggle('unique'),
              },
            ]}
          />
          <ButtonGroup
            label="Indexes"
            kind="segments"
            buttons={[
              {
                label: 'Index (I)',
                icon: <IndexIcon />,
                press: () => {
                  addPart(selection.table, 'index', table && addIndex(table, ordered));
                },
              },
              {
                label: 'Unique index (Shift+I)',
                icon: <UniqueIndexIcon />,
                press: () => {
                  addPart(selection.table, 'index', table && addIndex(table, ordered, true));
                },
              },
              {
                label: 'Generated',
                icon: <GeneratedIcon />,
                pressed: generated,
                press: () => {
                  if (!table) {
                    return;
                  }

                  editing.setTable(
                    selection.table,
                    selection.ids.reduce(
                      (next, id) =>
                        updateColumn(next, id, {
                          generated: generated ? null : { expr: '', stored: true },
                        }),
                      table,
                    ),
                  );

                  if (!generated && first !== undefined) {
                    onOpenColumn({ table: selection.table, id: first });
                  }
                },
              },
            ]}
          />
          <ButtonGroup
            label="Edit"
            kind="segments"
            buttons={[
              {
                label: 'Edit (Enter)',
                icon: <EditColumnIcon />,
                press: () => {
                  if (first !== undefined) {
                    onOpenColumn({ table: selection.table, id: first });
                  }
                },
              },
            ]}
          />
        </Place>
        <Place place="look">
          <ButtonGroup
            label="Order"
            kind="segments"
            buttons={[
              { label: 'Move up (Alt+↑)', icon: <MoveUpIcon />, press: move(-1) },
              { label: 'Move down (Alt+↓)', icon: <MoveDownIcon />, press: move(1) },
            ]}
          />
        </Place>
        <Place place="extra">{remove('Delete column (Delete)')}</Place>
      </aside>
    );
  }

  if (tab === 'Index' && selection.kind === 'index') {
    const key = selection.table;
    const table = editing.table(key);
    const index = table ? indexesOf(table).find((one) => one.id === selection.id) : undefined;
    const save = (patch: Parameters<typeof updateIndex>[2]): void => {
      if (table) {
        editing.setTable(key, updateIndex(table, selection.id, patch));
      }
    };
    const parts = index?.parts ?? [];
    const descending = parts.length > 0 && parts.every((part) => part.desc);
    const mixed = !descending && parts.some((part) => part.desc);

    return (
      <aside aria-label="Index tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Index"
            kind="segments"
            buttons={[
              {
                label: 'Unique',
                icon: <UniqueIndexIcon />,
                pressed: index?.unique === true,
                press: done(() => {
                  save({ unique: index?.unique !== true });
                }),
              },
              {
                label: mixed ? 'Descending (mixed)' : 'Descending',
                icon: <DescendingIcon />,
                pressed: descending,
                press: done(() => {
                  save({ parts: parts.map((part) => ({ ...part, desc: !descending })) });
                }),
              },
              {
                label: 'Edit (Enter)',
                icon: <EditColumnIcon />,
                press: () => {
                  onOpenPart?.({ table: key, kind: 'index', id: selection.id });
                },
              },
            ]}
          />
        </Place>
        <Place place="look">
          <MenuButton
            label="Method"
            icon={<IndexMethodIcon />}
            entries={() => [
              item('Default', (index?.method ?? null) === null, () => {
                save({ method: null });
                onDone();
              }),
              ...INDEX_METHODS.map((method: IndexMethod) =>
                item(method.toUpperCase(), index?.method === method, () => {
                  save({ method });
                  onDone();
                }),
              ),
            ]}
          />
        </Place>
        <Place place="extra">{remove('Delete index (Delete)')}</Place>
      </aside>
    );
  }

  if (tab === 'Check' && selection.kind === 'check') {
    const key = selection.table;

    return (
      <aside aria-label="Check tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Check"
            kind="segments"
            buttons={[
              {
                label: 'Edit (Enter)',
                icon: <EditColumnIcon />,
                press: () => {
                  onOpenPart?.({ table: key, kind: 'check', id: selection.id });
                },
              },
            ]}
          />
        </Place>
        <Place place="extra">{remove('Delete check (Delete)')}</Place>
      </aside>
    );
  }

  if (tab === 'Relation' && selection.kind === 'relation') {
    const key = selection.key;
    const relation = editing.relation(key);
    const ends = editing.relationEnds(key);
    const { swapRelation, makeJoinTable } = actions;
    const [startMany, endMany] = (ends?.cardinality ?? 'N:1')
      .split(':')
      .map((side) => side === 'N');
    const startMin = ends?.startMin ?? 0;
    const endMin = ends?.endMin ?? 0;
    // An end's menu: the two heads its cardinality allows (docs/specs/database-relations-plus.md,
    // item 11)
    const endMenu =
      (many: boolean, min: number, pick: (min: number) => void): (() => MenuEntry[]) =>
      () =>
        [0, 1].map((option) => ({
          kind: 'item',
          label: many ? `${String(option)}..N` : option > 0 ? '1' : '0..1',
          icon: <HeadIcon head={headOf(many, option)} />,
          onPick: () => {
            if (option !== min) {
              pick(option);
            }

            onDone();
          },
        }));
    const name = (many: boolean, min: number): string =>
      many ? (min > 0 ? 'one or many' : 'zero or many') : min > 0 ? 'one' : 'zero or one';
    const actionMenu =
      (which: 'onDelete' | 'onUpdate'): (() => MenuEntry[]) =>
      () =>
        ACTIONS.map(({ value, text }) =>
          item(text, (relation?.[which] ?? '') === value, () => {
            if (relation) {
              editing.setRelation(key, { ...relation, [which]: actionOf(value) });
            }

            onDone();
          }),
        );

    return (
      <aside aria-label="Relation tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Cardinality"
            kind="segments"
            buttons={CARDINALITIES.map((cardinality): ButtonSpec => ({
              label: `Cardinality ${cardinality}`,
              text: cardinality,
              pressed: ends?.cardinality === cardinality,
              press: done(() => {
                if (relation) {
                  editing.setRelation(key, relation, cardinality);
                }
              }),
            }))}
          />
          <MenuButton
            label={`Foreign key's end: ${name(startMany ?? true, startMin)}`}
            icon={<HeadIcon head={headOf(startMany ?? true, startMin)} />}
            disabled={editing.setStartMinimum === undefined}
            entries={endMenu(startMany ?? true, startMin, (min) => {
              editing.setStartMinimum?.(key, min);
            })}
          />
          <MenuButton
            label={`Referenced end: ${name(endMany ?? false, endMin)} (sets Not null)`}
            icon={<HeadIcon head={headOf(endMany ?? false, endMin)} />}
            disabled={editing.setEndMandatory === undefined}
            entries={endMenu(endMany ?? false, endMin, (min) => {
              editing.setEndMandatory?.(key, min > 0);
            })}
          />
          <ButtonGroup
            label="Columns and direction"
            kind="segments"
            buttons={[
              {
                label: 'Add column pair',
                icon: <ColumnPairIcon />,
                press: done(() => {
                  if (relation && ends) {
                    const pairs = withPairAdded(
                      pairsOf(relation),
                      editing.table(ends.from),
                      editing.table(ends.to),
                    );
                    editing.setRelation(key, withPairs(relation, pairs));
                  }
                }),
              },
              {
                label: 'Swap direction',
                icon: <SwapIcon />,
                press: done(
                  swapRelation &&
                    (() => {
                      swapRelation(key);
                    }),
                ),
              },
            ]}
          />
        </Place>
        <Place place="look">
          {swatches([key])}
          <MenuButton label="On delete" icon={<OnDeleteIcon />} entries={actionMenu('onDelete')} />
          <MenuButton label="On update" icon={<OnUpdateIcon />} entries={actionMenu('onUpdate')} />
          <ButtonGroup
            label="Constraint"
            kind="segments"
            buttons={[
              {
                label: 'Constraint name',
                icon: <NameIcon />,
                press: () => {
                  onFocus('constraint');
                },
              },
              ...(ends?.cardinality === 'N:N'
                ? [
                    {
                      label: 'Make a join table',
                      icon: <JoinTableIcon />,
                      press: done(
                        makeJoinTable &&
                          (() => {
                            makeJoinTable(key);
                          }),
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Place>
        <Place place="extra">{remove('Delete relation (Delete)')}</Place>
      </aside>
    );
  }

  // A sequence's and a function's tabs (docs/specs/database-routines.md, item 19)
  if (tab === 'Sequence' && selection.kind === 'sequence') {
    return (
      <aside aria-label="Sequence tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Sequence"
            kind="segments"
            buttons={[
              {
                label: 'Edit (F2)',
                icon: <NameIcon />,
                press: () => {
                  onFocus('name');
                },
              },
            ]}
          />
        </Place>
        <Place place="look">{swatches([selection.key])}</Place>
        <Place place="extra">
          <ButtonGroup label="Copy" kind="segments" buttons={[duplicate]} />
          {remove('Delete sequence (Delete)')}
        </Place>
      </aside>
    );
  }

  if (tab === 'Function' && selection.kind === 'routine') {
    const key = selection.key;
    const routine = editing.routine?.(key);
    const isFunction = routine?.kind !== 'procedure';

    return (
      <aside aria-label="Function tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Kind"
            kind="segments"
            buttons={[
              {
                label: 'Function',
                icon: <FunctionIcon />,
                pressed: isFunction,
                press: done(() => {
                  if (routine) {
                    editing.setRoutine?.(key, {
                      ...routine,
                      kind: 'function',
                      returns: routine.returns ?? 'void',
                    });
                  }
                }),
              },
              {
                label: 'Procedure',
                icon: <ProcedureIcon />,
                pressed: !isFunction,
                press: done(() => {
                  if (routine) {
                    editing.setRoutine?.(key, { ...routine, kind: 'procedure', returns: null });
                  }
                }),
              },
            ]}
          />
          <ButtonGroup
            label="Function"
            kind="segments"
            buttons={[
              {
                label: 'Add argument',
                icon: <AddRowIcon />,
                press: () => {
                  if (routine) {
                    editing.setRoutine?.(key, {
                      ...routine,
                      args: [
                        ...routine.args,
                        { name: freeArgName(routine), type: 'integer', mode: 'in', default: null },
                      ],
                    });
                  }
                },
              },
              {
                label: 'Edit the body',
                icon: <EditColumnIcon />,
                press: () => {
                  onFocus('body');
                },
              },
            ]}
          />
        </Place>
        <Place place="look">{swatches([key])}</Place>
        <Place place="extra">
          <ButtonGroup label="Copy" kind="segments" buttons={[duplicate]} />
          {remove(`Delete ${isFunction ? 'function' : 'procedure'} (Delete)`)}
        </Place>
      </aside>
    );
  }

  if (tab === 'Enum' && selection.kind === 'enum') {
    const key = selection.key;

    return (
      <aside aria-label="Enum tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Enum"
            kind="segments"
            buttons={[
              {
                label: 'Add value',
                icon: <AddRowIcon />,
                press: () => {
                  const enumeration = editing.enumeration(key);

                  if (enumeration) {
                    editing.setEnum(key, {
                      ...enumeration,
                      values: [
                        ...enumeration.values,
                        { name: freeValueName(enumeration), note: null },
                      ],
                    });
                    onFocus('lastValue');
                  }
                },
              },
              {
                label: 'Edit',
                icon: <EditColumnIcon />,
                press: () => {
                  onFocus('name');
                },
              },
            ]}
          />
        </Place>
        <Place place="look">
          {schemaMenu(editing.enumeration(key)?.schema, (schema) => {
            const enumeration = editing.enumeration(key);

            if (enumeration) {
              editing.setEnum(key, inSchema(enumeration, schema));
            }
          })}
          {swatches([key])}
        </Place>
        <Place place="extra">
          {details([key], true)}
          {removeObjects('Delete enum (Delete)')}
        </Place>
      </aside>
    );
  }

  if (tab === 'Group' && selection.kind === 'group') {
    const key = selection.key;
    const { ungroup, arrangeGroup } = actions;

    return (
      <aside aria-label="Group tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Group"
            kind="segments"
            buttons={[
              {
                label: 'Name',
                icon: <NameIcon />,
                press: () => {
                  onFocus('name');
                },
              },
              {
                label: 'Arrange its tables',
                icon: <ArrangeTablesIcon />,
                press: done(
                  arrangeGroup &&
                    (() => {
                      arrangeGroup(key);
                    }),
                ),
              },
              {
                label: 'Ungroup',
                icon: <UngroupTablesIcon />,
                press: done(
                  ungroup &&
                    (() => {
                      ungroup(key);
                    }),
                ),
              },
            ]}
          />
        </Place>
        <Place place="look">
          {schemaMenu(
            undefined,
            (schema) => {
              editing.setSchema(actions.groupTables?.(key) ?? [], schema);
            },
            'Move its tables to a schema',
          )}
          {swatches([key])}
        </Place>
      </aside>
    );
  }

  if (tab === 'Selection') {
    const tables = selection.kind === 'tables' ? selection.keys : undefined;

    return (
      <aside aria-label="Selection tab" className="inspector">
        <Place place="own">
          <ButtonGroup
            label="Selection"
            kind="segments"
            buttons={[
              duplicate,
              ...(tables === undefined
                ? []
                : [{ label: 'Group (G)', icon: <TableGroupIcon />, press: done(actions.group) }]),
            ]}
          />
        </Place>
        {tables !== undefined && <Place place="look">{swatches(tables)}</Place>}
        <Place place="extra">
          {tables !== undefined && details(tables)}
          {removeObjects('Delete (Delete)')}
        </Place>
      </aside>
    );
  }

  return null;
}
