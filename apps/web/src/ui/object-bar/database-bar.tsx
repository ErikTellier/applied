// The bar of what is chosen on a database page (docs/specs/one-simple-app.md, item 5): a table takes a column, a
// relation, a colour, a state; a column is made a key, or one that may be empty, or goes; a relation says how many
// rows are at its ends. The rest is in the panel. Drawn by the panels' own pieces (inspector/database/).
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { ColumnDef, State } from '@applied/contracts/database';
import type { ShownInspector } from '../../board/inspector-state.js';
import { COLOR_ROW } from '../../board/palette-glsl.js';
import type { DatabaseDesk } from '../../database/editing/desk.js';
import { changeColumn } from '../../database/table-edits.js';
import { LockIcon } from '../action-icons.js';
import { DeleteIcon } from '../icons.js';
import { Section } from '../inspector/controls.js';
import { Glyph, StateRow } from '../inspector/database/parts.js';
import { RowCounts } from '../inspector/database/relation.js';
import { BlockColour } from '../inspector/database/table.js';
import { AlignSection } from '../inspector/arrange-section.js';
import type { InspectorActions } from '../inspector/shared.js';
import { PATHS, PathIcon } from '../shell/dock-icons.js';
import { Bar, Dot, type BarItem } from './bar.js';

const Path = ({ d }: { d: string }): ReactElement => <PathIcon d={d} size={18} />;
const card = (title: string, children: ReactNode): ReactElement => (
  <Section label={title}>{children}</Section>
);

/**
 * DatabaseBar
 *
 * Args:    desk; place: puts the bar over what is chosen; selection: what the board's inspector knows of it;
 *          actions: the panel's; onSettings: opens the panel
 * Returns: the bar, nothing while something is written in place or dragged
 */
export function DatabaseBar({
  desk,
  place,
  selection,
  actions,
  onSettings,
}: {
  desk: DatabaseDesk;
  place: (bar: HTMLElement) => void;
  selection: ShownInspector;
  actions: InspectorActions;
  onSettings: () => void;
}): ReactElement | null {
  const state = useSyncExternalStore(desk.subscribe, desk.get);

  if (state.field || state.drag) {
    return null;
  }

  return (
    <Bar
      key={`${state.target?.key ?? ''} ${String(state.column)}`}
      items={
        'locked' in selection && selection.locked === true
          ? [{ label: 'Unlock (Ctrl+Shift+L)', face: <LockIcon />, press: actions.onLock }]
          : itemsOf(desk, actions)
      }
      place={place}
      onSettings={onSettings}
    />
  );
}

function itemsOf(desk: DatabaseDesk, actions: InspectorActions): BarItem[] {
  const { target, column: chosen, model } = desk.get();

  if (!target) {
    return [
      {
        label: 'Align',
        face: <Path d={PATHS.alignCentre} />,
        card: <AlignSection actions={actions} />,
      },
    ];
  }

  const { key } = target;
  const stateOf = (value: State, set: (state: State) => void): BarItem => ({
    label: 'State',
    face: <Glyph name={value} size={18} />,
    card: card('State', <StateRow value={value} set={set} />),
  });

  if (target.kind === 'relation') {
    const relation = model.relations.get(key);

    return relation
      ? [
          {
            label: 'Rows at each end',
            face: <Glyph name="manyToOne" size={18} />,
            card: <RowCounts desk={desk} relation={relation} />,
          },
          stateOf(relation.def.state, (state) => {
            desk.setRelation(key, { state });
          }),
        ]
      : [];
  }

  if (target.kind === 'group') {
    const group = model.groups.get(desk.keyOf(key));

    return group
      ? [
          {
            label: 'Colour',
            face: <Dot row={COLOR_ROW} paint={group.color} />,
            card: card('Colour', <BlockColour desk={desk} block={group} />),
          },
          stateOf(group.def.state, (state) => {
            desk.setGroup(group.key, { state });
          }),
        ]
      : [];
  }

  const block = desk.block(key);

  if (!block) {
    return [];
  }

  const named = stateOf(block.def.state, (state) => {
    desk.setNamed(key, { state });
  });

  if (block.def.kind !== 'table') {
    return [named];
  }

  const column = block.def.columns.find(({ id }) => id === chosen);

  if (column) {
    const change = (fields: Partial<Omit<ColumnDef, 'id'>>): void => {
      desk.setTable(key, (now) => changeColumn(now, column.id, fields));
    };

    return [
      {
        label: 'Primary key (K)',
        face: <Glyph name="key" size={18} />,
        on: column.key,
        press: () => {
          change({ key: !column.key });
        },
      },
      {
        label: 'May be empty (N)',
        face: <Glyph name="untyped" size={18} />,
        on: column.empty,
        press: () => {
          change({ empty: !column.empty });
        },
      },
      {
        label: 'Unique (U)',
        face: <Glyph name="once" size={18} />,
        on: column.unique,
        press: () => {
          change({ unique: !column.unique });
        },
      },
      {
        label: 'Delete the column (Del)',
        face: <DeleteIcon />,
        danger: true,
        press: () => {
          desk.deleteColumn(key, column.id);
        },
      },
    ];
  }

  return [
    {
      label: 'Add a column',
      face: <Path d={PATHS.plus} />,
      press: () => {
        desk.open({ of: 'column', key, column: null });
      },
    },
    {
      label: 'Colour',
      face: <Dot row={COLOR_ROW} paint={block.color} />,
      card: card('Colour', <BlockColour desk={desk} block={block} />),
    },
    named,
  ];
}
