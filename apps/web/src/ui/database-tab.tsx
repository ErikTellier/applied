// A Database page's selection tabs (docs/specs/diagram-pages.md, item 17): what the ribbon's
// contextual tab shows for a table, columns, relations, an enum or a table group. Every button is
// an icon, its name and key in its tooltip (memory: the ribbon has no words). The commands run
// through the engine as one step of the history each; a relation's ends use the arrows' own
// edits, its crow's feet among the heads. A table's icon is chosen among a few of the icon
// library's (docs/specs/database-tables.md, item 2), which loads when the Table tab first shows.
import { useEffect, useState, type ReactElement } from 'react';
import {
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import type { DatabaseCommand } from '../board/board-engine.js';
import type { InspectorProperty } from '../board/inspector-edits.js';
import type { ShownInspector } from '../board/inspector-state.js';
import { loadIcons, type IconSet } from '../board/icon-set.js';
import type { DatabaseTab } from '../diagrams/database-edits.js';
import { TABLE_ICONS } from '../diagrams/database.js';
import { HeadIcon } from './head-picker.js';
import { IconGlyph } from './icon-library.js';
import {
  AddRowIcon,
  FitColumnsIcon,
  KeysFirstIcon,
  DeleteIcon,
  IncrementIcon,
  KeyIcon,
  MoveDownIcon,
  MoveUpIcon,
  NullableIcon,
  UngroupTablesIcon,
  UniqueIcon,
} from './icons.js';
import { ButtonGroup, COLORS, Place, type ButtonSpec } from './inspector.js';

// The colours a table's or an enum's header takes: Blue, Green, Amber, Orange, Violet
const HEADER_COLORS = [2, 3, 4, 5, 7];

// A relation's end, as the DBML tools name them
const ENDS = [
  { head: HEAD_ONE, name: 'One' },
  { head: HEAD_ONE_OR_MANY, name: 'Many' },
  { head: HEAD_ZERO_OR_ONE, name: 'Zero or one' },
  { head: HEAD_ZERO_OR_MANY, name: 'Zero or many' },
];

// The icon library, once loaded; undefined until then (its buttons show their names' first letter)
function useIconSet(): IconSet | undefined {
  const [icons, setIcons] = useState<IconSet | undefined>(undefined);

  useEffect(() => {
    let shown = true;
    void loadIcons().then((set) => {
      if (shown) {
        setIcons(set);
      }
    });

    return () => {
      shown = false;
    };
  }, []);

  return icons;
}

// The Table tab's icons: the table's own pressed, each named in its tooltip
function TableIcons({
  pressed,
  onPick,
}: {
  pressed: string | undefined;
  onPick: (icon: string) => void;
}): ReactElement {
  const icons = useIconSet();

  return (
    <ButtonGroup
      label="Icon"
      kind="segments"
      buttons={TABLE_ICONS.map(({ icon, name }): ButtonSpec => {
        const entry = icons?.byName.get(icon);
        return {
          label: `Icon: ${name}`,
          ...(entry ? { icon: <IconGlyph icon={entry} size={16} /> } : { text: name.slice(0, 1) }),
          pressed: pressed === icon,
          press: () => {
            onPick(icon);
          },
        };
      })}
    />
  );
}

/**
 * DatabaseTabPanel
 *
 * Args:    tab: which of the Database page's tabs; state: the selection's, as the inspector reads
 *          it; onCommand: a Database command run; onEdit: an inspector's edit (a relation's ends,
 *          route and colour); onDelete: the selection deleted
 * Returns: the tab's controls, in places as the inspector's
 */
export function DatabaseTabPanel({
  tab,
  state,
  onCommand,
  onEdit,
  onDelete,
}: {
  tab: DatabaseTab;
  state: ShownInspector;
  onCommand: (command: DatabaseCommand) => void;
  onEdit: (property: InspectorProperty, value: number | boolean) => void;
  onDelete: () => void;
}): ReactElement {
  const run =
    (command: DatabaseCommand): (() => void) =>
    () => {
      onCommand(command);
    };
  const swatches = (label: string): ReactElement => (
    <ButtonGroup
      label={label}
      kind="swatches"
      buttons={HEADER_COLORS.map((index): ButtonSpec => ({
        label: COLORS[index]?.name ?? '',
        color: COLORS[index]?.color ?? '',
        press: run(`color:${String(index)}` as DatabaseCommand),
      }))}
    />
  );
  const remove = (label: string): ReactElement => (
    <ButtonGroup
      label="Delete"
      kind="segments"
      buttons={[{ label, icon: <DeleteIcon />, press: onDelete }]}
    />
  );

  return (
    <aside aria-label={`${tab} tab`} className="inspector">
      {tab === 'Table' && (
        <>
          <Place place="own">
            <ButtonGroup
              label="Columns"
              kind="segments"
              buttons={[
                { label: 'Add column (C)', icon: <AddRowIcon />, press: run('addRow') },
                { label: 'Keys first', icon: <KeysFirstIcon />, press: run('keysFirst') },
                { label: 'Fit to its columns', icon: <FitColumnsIcon />, press: run('fit') },
              ]}
            />
          </Place>
          <Place place="look">
            {swatches('Header colour')}
            <TableIcons
              pressed={
                'tableIcon' in state && typeof state.tableIcon === 'string'
                  ? state.tableIcon
                  : undefined
              }
              onPick={(icon) => {
                onCommand(`icon:${icon}`);
              }}
            />
          </Place>
          <Place place="extra">{remove('Delete table (Delete)')}</Place>
        </>
      )}
      {tab === 'Enum' && (
        <>
          <Place place="own">
            <ButtonGroup
              label="Values"
              kind="segments"
              buttons={[{ label: 'Add value (C)', icon: <AddRowIcon />, press: run('addRow') }]}
            />
          </Place>
          <Place place="look">{swatches('Header colour')}</Place>
          <Place place="extra">{remove('Delete enum (Delete)')}</Place>
        </>
      )}
      {tab === 'Column' && 'columnFlags' in state && state.columnFlags && (
        <>
          <Place place="own">
            <ButtonGroup
              label="Flags"
              kind="segments"
              buttons={[
                {
                  label: 'Primary key (K)',
                  icon: <KeyIcon />,
                  pressed: state.columnFlags.pk === true,
                  press: run('flag:pk'),
                },
                {
                  label: 'Unique (U)',
                  icon: <UniqueIcon />,
                  pressed: state.columnFlags.unique === true,
                  press: run('flag:unique'),
                },
                {
                  // Shown as NN on the row (docs/specs/database-tables.md, item 5)
                  label: 'Not null',
                  icon: <NullableIcon />,
                  pressed: state.columnFlags.notNull === true,
                  press: run('flag:notNull'),
                },
                {
                  label: 'Auto increment',
                  icon: <IncrementIcon />,
                  pressed: state.columnFlags.increment === true,
                  press: run('flag:increment'),
                },
              ]}
            />
          </Place>
          <Place place="look">
            <ButtonGroup
              label="Order"
              kind="segments"
              buttons={[
                { label: 'Move up (Alt+↑)', icon: <MoveUpIcon />, press: run('moveUp') },
                { label: 'Move down (Alt+↓)', icon: <MoveDownIcon />, press: run('moveDown') },
                { label: 'Add column (C)', icon: <AddRowIcon />, press: run('addRow') },
              ]}
            />
          </Place>
          <Place place="extra">{remove('Delete column (Delete)')}</Place>
        </>
      )}
      {tab === 'Relation' && 'kind' in state && state.kind === 'arrows' && (
        <>
          <Place place="own">
            {(['start', 'end'] as const).map((end) => (
              <ButtonGroup
                key={end}
                label={end === 'start' ? 'Start' : 'End'}
                kind="segments"
                buttons={ENDS.map(({ head, name }): ButtonSpec => ({
                  label: `${end === 'start' ? 'Start' : 'End'}: ${name}`,
                  icon: <HeadIcon head={head} />,
                  pressed: state[end] === head,
                  press: () => {
                    onEdit(end === 'start' ? 'startHead' : 'endHead', head);
                  },
                }))}
              />
            ))}
            <ButtonGroup
              label="Swap ends"
              kind="segments"
              buttons={[
                {
                  label: 'Swap ends',
                  text: '⇄',
                  press: () => {
                    onEdit('swapHeads', true);
                  },
                },
              ]}
            />
          </Place>
          <Place place="look">
            <ButtonGroup
              label="Route"
              kind="segments"
              buttons={[
                { value: ROUTE_ELBOW, name: 'Elbow' },
                { value: ROUTE_STRAIGHT, name: 'Straight' },
              ].map(({ value, name }): ButtonSpec => ({
                label: `Route: ${name}`,
                text: name === 'Elbow' ? '⌐' : '—',
                pressed: state.route === value,
                press: () => {
                  onEdit('route', value);
                },
              }))}
            />
          </Place>
          <Place place="extra">{remove('Delete relation (Delete)')}</Place>
        </>
      )}
      {tab === 'Table group' && (
        <>
          <Place place="own">
            <ButtonGroup
              label="Group"
              kind="segments"
              buttons={[
                { label: 'Ungroup the tables', icon: <UngroupTablesIcon />, press: run('ungroup') },
              ]}
            />
          </Place>
          <Place place="extra">{remove('Delete the group and its tables (Delete)')}</Place>
        </>
      )}
    </aside>
  );
}
