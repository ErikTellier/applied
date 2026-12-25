// The inspector of what is selected on a database page (docs/specs/database-diagram.md, item 8): a table,
// one of its columns, an enum, a named type, a relation or a group, each with its own sections in the place of the
// whiteboard's, whose fill, text and effects mean nothing here. Several objects have what they share:
// their alignment and their order.
import type { ReactElement } from 'react';
import type { ShownInspector } from '../../../board/inspector-state.js';
import type { DatabaseDesk, DeskState } from '../../../database/editing/desk.js';
import { columnIcon, ownKind, type IconName } from '../../../database/icons.js';
import { SelectionIcon } from '../../shell/panel-icons.js';
import { AlignSection, ArrangeSection, LockedSection } from '../arrange-section.js';
import { keepKeyboard } from '../controls.js';
import { PanelHead } from '../head.js';
import type { InspectorActions } from '../shared.js';
import { ColumnPanel } from './column.js';
import { GroupPanel } from './group.js';
import { Glyph } from './parts.js';
import { RelationPanel } from './relation.js';
import { TablePanel } from './table.js';
import { TypePanel } from './types.js';
import { ViewPanel } from './view.js';
import { WithSettings } from '../settings.js';
import { DATABASE_SETTINGS, type DatabaseAbout } from './settings.js';
import { SlipLines } from './slip-lines.js';
import './panel.css';

// What the table of settings is about when it has none to offer
const NOTHING: DatabaseAbout = { kind: 'group', purpose: '', state: 'inPlace' };

/**
 * DatabasePanel
 *
 * Args:    desk; state: the desk's; selection: what the board's inspector knows of the selection;
 *          actions: the inspector's; onHide: hides the panel
 * Returns: the head and the sections of what is selected
 */
export function DatabasePanel({
  desk,
  state,
  selection,
  actions,
  onHide,
}: {
  desk: DatabaseDesk;
  state: DeskState;
  selection: ShownInspector;
  actions: InspectorActions;
  onHide: (() => void) | undefined;
}): ReactElement {
  const { model, target } = state;
  const locked = 'locked' in selection && selection.locked === true;
  const block = target && target.kind !== 'relation' ? desk.block(target.key) : undefined;
  const relation = target?.kind === 'relation' ? model.relations.get(target.key) : undefined;
  const group = target?.kind === 'group' ? model.groups.get(desk.keyOf(target.key)) : undefined;
  const named = [...model.types.values()].map(({ def }) => def);
  const table = block?.def.kind === 'table' ? { ...block, def: block.def } : undefined;
  const type =
    block?.def.kind === 'enum' || block?.def.kind === 'type'
      ? { ...block, def: block.def }
      : undefined;
  const view = block?.def.kind === 'view' ? { ...block, def: block.def } : undefined;
  const column = table?.def.columns.find(({ id }) => id === state.column);
  // The key it was selected by: saved, a block has another, and what is being written stays there
  const at = target?.key;

  const about: DatabaseAbout | undefined = column
    ? { ...column, kind: 'column' }
    : (block?.def ?? relation?.def ?? group?.def);

  const head: { name: string; kind: string; icon?: IconName } = column
    ? {
        name: column.name,
        kind: `Column of ${table?.def.name ?? ''}`,
        icon: columnIcon(
          column,
          desk.linked(table?.key ?? '')?.has(column.id) === true,
          ownKind(column.type, named),
        ),
      }
    : table
      ? { name: table.def.name, kind: 'Table', icon: 'table' }
      : type
        ? {
            name: type.def.name,
            kind: type.def.kind === 'enum' ? 'Enum' : 'Named type',
            icon: type.def.kind,
          }
        : view
          ? { name: view.def.name, kind: 'View', icon: 'view' }
          : relation
            ? {
                name: `${model.tables.get(relation.from)?.def.name ?? ''} to ${model.tables.get(relation.to)?.def.name ?? ''}`,
                kind: 'Relation',
                icon: 'relation',
              }
            : group
              ? { name: group.name, kind: 'Group', icon: 'group' }
              : { name: `${String(state.several)} objects`, kind: 'Selection' };

  return (
    <div
      className="shell-insp-body"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          actions.onDone();
        }
      }}
      onMouseDown={keepKeyboard}
    >
      <PanelHead
        icon={head.icon ? <Glyph name={head.icon} size={12} /> : <SelectionIcon />}
        name={head.name}
        kind={head.kind}
        onHide={onHide}
      />
      <SlipLines desk={desk} state={state} />
      <WithSettings
        about={`${at ?? ''} ${String(column?.id)}`}
        settings={about && !locked ? DATABASE_SETTINGS : []}
        of={about ?? NOTHING}
      >
        {locked ? (
          <LockedSection onLock={actions.onLock} />
        ) : column && table ? (
          <ColumnPanel
            key={`${String(at)} ${String(column.id)}`}
            desk={desk}
            block={table}
            column={column}
            named={named}
            model={model}
          />
        ) : table ? (
          <TablePanel key={at} desk={desk} block={table} model={model} named={named} />
        ) : type ? (
          <TypePanel key={at} desk={desk} block={type} named={named} />
        ) : view ? (
          <ViewPanel key={at} desk={desk} block={view} model={model} named={named} />
        ) : relation ? (
          <RelationPanel desk={desk} relation={relation} model={model} />
        ) : group ? (
          <GroupPanel key={at} desk={desk} group={group} model={model} />
        ) : (
          <AlignSection actions={actions} />
        )}
        {/* A column is not on the board by itself: it has its own place, in its table */}
        {!column && <ArrangeSection state={selection} locked={locked} actions={actions} />}
      </WithSettings>
    </div>
  );
}
