// What the Table tool makes, above the dock (docs/specs/database-behaviour.md, item 2), as the Relation tool's
// settings are: a table, or a view, which is a table seen through a condition. It comes with the database page's
// code, outside the first script.
import type { ReactElement } from 'react';
import type { DatabaseDesk, Making } from '../../database/editing/desk.js';
import { ICONS } from '../../database/icons.js';
import { PathIcon } from '../shell/dock-icons.js';

const MADE: readonly { label: string; making: Making }[] = [
  { label: 'Table', making: 'table' },
  { label: 'View', making: 'view' },
];

/**
 * TableBar
 *
 * Args:    desk: the page's; making: what the tool makes now
 * Returns: the bar: two icons, each named by its tooltip
 */
export function TableBar({ desk, making }: { desk: DatabaseDesk; making: Making }): ReactElement {
  return (
    <div className="shell-tool-bar">
      <div role="toolbar" aria-label="Makes" className="shell-tool-block">
        {MADE.map((one) => (
          <button
            key={one.making}
            type="button"
            className="shell-tool-button"
            aria-label={one.label}
            title={one.label}
            aria-pressed={one.making === making}
            onClick={() => {
              desk.setMaking(one.making);
            }}
          >
            <PathIcon d={ICONS[one.making]} size={16} width={1.7} />
          </button>
        ))}
      </div>
    </div>
  );
}
