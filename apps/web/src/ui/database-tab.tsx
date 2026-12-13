// A Database page's selection tabs (docs/specs/database-editor.md, item 19): what the ribbon's
// contextual tab shows for a table, columns, a relation, an enum, a group or several things.
// Every button is an icon, its name and key in its tooltip (memory: the ribbon has no words; a
// cardinality's `1:N` is its symbol). The commands edit through the engine's DatabaseEditing
// (one undo step each), or its DatabaseActions for what spans more than one definition; the
// buttons that write a text (Name, Note, Constraint name, Edit) open the side panel on that field.
// A command the engine does not offer yet shows disabled ("Coming soon").
import { useState, type ReactElement, type ReactNode } from 'react';
import {
  addColumn,
  moveColumns,
  updateColumn,
  type ColumnDef,
  type DatabaseEditing,
} from '../diagrams/database-model.js';
import { TABLE_ICONS } from '../diagrams/database.js';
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
import type { ColumnFocus, PanelFocus } from './database-panel/database-panel.js';
import { freeValueName } from './database-panel/enum-section.js';
import { useEditingVersion } from './database-panel/fields.js';
import { ACTIONS, actionOf, CARDINALITIES } from './database-panel/relation-section.js';
import { TableIconGlyph, useIconSet } from './database-panel/table-icons.js';
import {
  AddRowIcon,
  ArrangeTablesIcon,
  ChevronIcon,
  DeleteIcon,
  DuplicateIcon,
  EditColumnIcon,
  FunctionIcon,
  PartitionIcon,
  PolicyIcon,
  ProcedureIcon,
  RowSecurityIcon,
  TriggerIcon,
  JoinTableIcon,
  KeyIcon,
  MoveDownIcon,
  MoveUpIcon,
  NameIcon,
  NoteTextIcon,
  NullableIcon,
  OnDeleteIcon,
  OnUpdateIcon,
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
  onDone,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  onFocus: (field: PanelFocus['field']) => void;
  onOpenColumn: (focus: ColumnFocus) => void;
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
  const duplicate: ButtonSpec = {
    label: 'Duplicate (Ctrl+D)',
    icon: <DuplicateIcon />,
    press: done(actions.duplicate),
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
          <ButtonGroup label="Copy" kind="segments" buttons={[duplicate]} />
          {remove('Delete table (Delete)')}
        </Place>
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

  if (tab === 'Relation' && selection.kind === 'relation') {
    const key = selection.key;
    const relation = editing.relation(key);
    const ends = editing.relationEnds(key);
    const { swapRelation, makeJoinTable } = actions;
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
          <ButtonGroup
            label="Direction"
            kind="segments"
            buttons={[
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
        <Place place="look">{swatches([key])}</Place>
        <Place place="extra">{remove('Delete enum (Delete)')}</Place>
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
        <Place place="look">{swatches([key])}</Place>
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
        <Place place="extra">{remove('Delete (Delete)')}</Place>
      </aside>
    );
  }

  return null;
}
