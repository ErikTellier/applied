// Align and Distribute, Arrange, and what a locked selection shows (docs/specs/inspector-figma.md).
import { useState, type ReactElement } from 'react';
import type { AlignEdge, DistributeAxis } from '../../board/align.js';
import type { ShownInspector } from '../../board/inspector-state.js';
import type { StackCommand } from '../../board/stacking.js';
import { LockIcon, OrderIcon } from '../action-icons.js';
import { DeleteIcon, MoveToIcon } from '../icons.js';
import {
  AlignBottomsIcon,
  AlignCentresIcon,
  AlignLeftEdgesIcon,
  AlignMiddlesIcon,
  AlignRightEdgesIcon,
  AlignTopsIcon,
  DistributeAcrossIcon,
  DistributeDownIcon,
  LinkIcon,
  TidyIcon,
} from '../shell/selection-icons.js';
import { IconButton, ICONS, Popover, Section } from './controls.js';
import type { InspectorActions } from './shared.js';

// The alignments and spacings, named by their edges so they are not taken for the text's
const ALIGN_BUTTONS: readonly { label: string; edge: AlignEdge; icon: () => ReactElement }[] = [
  { label: 'Align left edges', edge: 'left', icon: AlignLeftEdgesIcon },
  { label: 'Align centres', edge: 'centre', icon: AlignCentresIcon },
  { label: 'Align right edges', edge: 'right', icon: AlignRightEdgesIcon },
  { label: 'Align top edges', edge: 'top', icon: AlignTopsIcon },
  { label: 'Align middles', edge: 'middle', icon: AlignMiddlesIcon },
  { label: 'Align bottom edges', edge: 'bottom', icon: AlignBottomsIcon },
];

const DISTRIBUTE_BUTTONS: readonly {
  label: string;
  axis: DistributeAxis;
  icon: () => ReactElement;
}[] = [
  { label: 'Distribute across', axis: 'across', icon: DistributeAcrossIcon },
  { label: 'Distribute down', axis: 'down', icon: DistributeDownIcon },
];

/**
 * AlignSection
 *
 * Args:    actions: the panel's (onAlign, onDistribute)
 * Returns: Align and Distribute, first for two bricks or more, a section of one row
 */
export function AlignSection({ actions }: { actions: InspectorActions }): ReactElement {
  return (
    <Section label="Align and distribute">
      <div role="group" aria-label="Align" className="insp-row insp-align">
        {ALIGN_BUTTONS.map(({ label, edge, icon: Glyph }) => (
          <IconButton
            key={edge}
            label={label}
            icon={<Glyph />}
            press={() => {
              actions.onAlign?.(edge);
            }}
          />
        ))}
        {DISTRIBUTE_BUTTONS.map(({ label, axis, icon: Glyph }) => (
          <IconButton
            key={axis}
            label={label}
            icon={<Glyph />}
            press={() => {
              actions.onDistribute?.(axis);
            }}
          />
        ))}
        {actions.onTidy && (
          <IconButton label="Tidy up" icon={<TidyIcon />} press={actions.onTidy} />
        )}
      </div>
    </Section>
  );
}

// The Order menu's entries, in the design's order, with their keys
export const ORDER_ENTRIES: { command: StackCommand; label: string; keys: string }[] = [
  { command: 'front', label: 'Bring to front', keys: 'Ctrl+Shift+]' },
  { command: 'forward', label: 'Bring forward', keys: 'Ctrl+]' },
  { command: 'backward', label: 'Send backward', keys: 'Ctrl+[' },
  { command: 'back', label: 'Send to back', keys: 'Ctrl+Shift+[' },
];

/**
 * ArrangeSection
 *
 * Args:    state: what is selected; locked: whether the selection is; actions: the panel's
 * Returns: Group or Ungroup, Order (its menu), Lock, Move to new page, then Delete on the right
 */
export function ArrangeSection({
  state,
  locked,
  actions,
}: {
  state: ShownInspector;
  locked: boolean;
  actions: InspectorActions;
}): ReactElement {
  const grouping = 'grouping' in state ? state.grouping : undefined;
  const summary = 'groupSummary' in state ? state.groupSummary : undefined;
  const [ordering, setOrdering] = useState<Record<StackCommand, boolean> | undefined>(undefined);
  const [orderButton, setOrderButton] = useState<HTMLButtonElement | null>(null);

  return (
    <Section label="Arrange">
      <div role="group" aria-label="Arrange" className="insp-row insp-arrange">
        {grouping && (
          <IconButton
            label={grouping === 'group' ? 'Group' : 'Ungroup'}
            icon={grouping === 'group' ? <ICONS.group /> : <ICONS.ungroup />}
            tip={
              grouping === 'group'
                ? 'Group (Ctrl+G)'
                : `Ungroup (Ctrl+Shift+G)${summary ? `: ${summary}` : ''}`
            }
            press={() => {
              actions.onGroup?.(grouping);
            }}
          />
        )}
        <button
          ref={setOrderButton}
          type="button"
          className="insp-icon-button"
          aria-label="Order"
          title="Order"
          aria-haspopup="menu"
          aria-expanded={ordering !== undefined}
          onClick={() => {
            setOrdering(ordering ? undefined : actions.orderable());
          }}
        >
          <OrderIcon />
        </button>
        <IconButton
          label={locked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
          icon={<LockIcon open={locked} />}
          press={actions.onLock}
        />
        {actions.onCopyLink && !('kind' in state) && state.count === 1 && (
          <IconButton label="Copy the link" icon={<LinkIcon />} press={actions.onCopyLink} />
        )}
        <IconButton
          label="Move to new page (Ctrl+Alt+F)"
          icon={<MoveToIcon />}
          press={actions.onMoveToPage}
        />
        <span className="insp-grow" />
        <IconButton
          label="Delete (Del)"
          icon={<DeleteIcon />}
          press={actions.onDelete}
          danger
          disabled={locked ? 'Locked: unlock it to delete it' : undefined}
        />
        {ordering && (
          <Popover
            anchor={orderButton}
            label="Order"
            role="menu"
            className="insp-menu"
            onClose={() => {
              setOrdering(undefined);
            }}
          >
            {ORDER_ENTRIES.map(({ command, label, keys }) => (
              <button
                key={command}
                type="button"
                role="menuitem"
                className="insp-menu-item"
                aria-disabled={ordering[command] ? undefined : true}
                onClick={() => {
                  if (ordering[command]) {
                    setOrdering(undefined);
                    actions.onOrder(command);
                  }
                }}
              >
                <span>{label}</span>
                <kbd className="insp-menu-note">{keys}</kbd>
              </button>
            ))}
          </Popover>
        )}
      </div>
    </Section>
  );
}

/**
 * LockedSection
 *
 * Args:    onLock: Unlock pressed
 * Returns: a locked selection's settings in place of its own (docs/specs/lock.md)
 */
export function LockedSection({ onLock }: { onLock: (() => void) | undefined }): ReactElement {
  return (
    <Section label="Locked">
      <div className="insp-row insp-locked">
        <LockIcon />
        <span>Locked</span>
        <span className="insp-grow" />
        <button type="button" className="insp-text-button" onClick={onLock}>
          Unlock
        </button>
      </div>
    </Section>
  );
}
