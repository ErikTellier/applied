// The side panel's focus and path (docs/specs/database-detail-levels.md, items 9 to 12): above
// what is selected while a focus or a path is shown. A focus shows its depth (1, 2, 3 relations
// or all), to change it; a path its length and its chain, each table a link that selects it and
// flies to it (the path stays). Both end with their ×, as Escape on the board.
import { useEffect, useState, type ReactElement } from 'react';
import { FOCUS_DEPTHS } from '../../board/database-focus-view.js';
import type { Detail } from '../../diagrams/database-model.js';
import { DetailFullIcon, DetailHeaderIcon, DetailKeysIcon } from '../icons.js';
import type { DatabaseActions } from './database-actions.js';

const LEVELS: readonly { detail: Detail; name: string; icon: () => ReactElement }[] = [
  { detail: 'full', name: 'Full (Alt+1)', icon: DetailFullIcon },
  { detail: 'keys', name: 'Keys (Alt+2)', icon: DetailKeysIcon },
  { detail: 'header', name: 'Name only (Alt+3)', icon: DetailHeaderIcon },
];

/**
 * DetailSegments
 *
 * Args:    actions: the engine's commands; blockKey: a table's or an enum's key;
 *          detail: its level; enumeration: true for an enum, which has no Keys level
 * Returns: the three level icons (Full, Keys, Name only), the block's pressed: one undo each
 * Purpose: the panel's own way to the level items 1 to 3 of the spec give the ribbon and keys
 */
export function DetailSegments({
  actions,
  blockKey,
  detail,
  enumeration = false,
}: {
  actions: DatabaseActions;
  blockKey: string;
  detail: Detail;
  enumeration?: boolean;
}): ReactElement | null {
  const { setDetail } = actions;

  if (!setDetail) {
    return null;
  }

  return (
    <div className="dbp-segments dbp-levels" role="group" aria-label="Detail">
      {LEVELS.filter((level) => !enumeration || level.detail !== 'keys').map((level) => {
        const Icon = level.icon;

        return (
          <button
            key={level.detail}
            type="button"
            className="dbp-segment"
            aria-label={level.name}
            title={level.name}
            aria-pressed={detail === level.detail}
            onClick={() => {
              setDetail([blockKey], level.detail);
            }}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}

/**
 * FocusSection
 *
 * Args:    actions: the engine's commands, its focus and `show` among them
 * Returns: the focus's or the path's section, or nothing while neither is shown
 */
export function FocusSection({ actions }: { actions: DatabaseActions }): ReactElement | null {
  const { focus, show } = actions;
  const [, setVersion] = useState(0);

  useEffect(
    () =>
      focus?.watch(() => {
        setVersion((version) => version + 1);
      }),
    [focus],
  );

  const state = focus?.state();

  if (!focus || !state || state.kind === 'none') {
    return null;
  }

  const close = (
    <button
      type="button"
      className="dbp-remove"
      aria-label="End the focus (Escape)"
      title="End the focus (Escape)"
      onClick={() => {
        focus.end();
      }}
    >
      ×
    </button>
  );

  if (state.kind === 'focus') {
    return (
      <div className="dbp-section dbp-focus" aria-label="Focus">
        <div className="dbp-focus-head">
          <h3 className="dbp-heading">Focus</h3>
          <span className="dbp-spacer" />
          {close}
        </div>
        <div className="dbp-segments" role="group" aria-label="Relations away">
          {FOCUS_DEPTHS.map((depth) => (
            <button
              key={depth}
              type="button"
              className="dbp-segment"
              aria-pressed={state.depth === depth}
              title={
                depth === Infinity
                  ? 'Every table reachable'
                  : `Tables within ${String(depth)} relation${depth === 1 ? '' : 's'}`
              }
              onClick={() => {
                focus.setDepth(depth);
              }}
            >
              {depth === Infinity ? 'All' : String(depth)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const steps = focus.pathSteps();
  const link = (end: { table: string; key: string; column: string }): ReactElement => (
    <button
      type="button"
      className="dbp-link"
      onClick={() => {
        show?.(end.key);
      }}
    >
      {end.column === '' ? end.table : `${end.table}.${end.column}`}
    </button>
  );

  return (
    <div className="dbp-section dbp-focus" aria-label="Path">
      <div className="dbp-focus-head">
        <h3 className="dbp-heading">
          {state.path
            ? `Path: ${String(steps.length)} relation${steps.length === 1 ? '' : 's'}`
            : 'No path'}
        </h3>
        <span className="dbp-spacer" />
        {close}
      </div>
      <ol className="dbp-links dbp-path" aria-label="Path">
        {steps.map((step, index) => (
          <li key={index}>
            {link(step.from)} → {link(step.to)}
          </li>
        ))}
      </ol>
    </div>
  );
}
