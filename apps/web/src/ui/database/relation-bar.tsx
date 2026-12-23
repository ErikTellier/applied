// The Relation tool's settings above the dock (docs/specs/database-diagram.md, step DB6), as the other
// tools' (ui/shell/tool-bar.tsx): how many rows stand at each end and whether a foreign key guarantees it.
// What is drawn next takes them. Apart from the other tools' bar: it comes with the database page's code,
// outside the first script.
import type { ReactElement } from 'react';
import type { DatabaseDesk, Relating } from '../../database/editing/desk.js';
import { ICONS, type IconName } from '../../database/icons.js';
import { PathIcon } from '../shell/dock-icons.js';

/** The counts of rows a relation is drawn or shown with, in the order they are proposed. */
export const COUNTS: readonly {
  label: string;
  icon: IconName;
  ends: Pick<Relating, 'fromEnd' | 'toEnd'>;
}[] = [
  { label: 'Many to one', icon: 'manyToOne', ends: { fromEnd: 'many', toEnd: 'one' } },
  { label: 'One to one', icon: 'oneToOne', ends: { fromEnd: 'one', toEnd: 'one' } },
  { label: 'Many to many', icon: 'manyToMany', ends: { fromEnd: 'many', toEnd: 'many' } },
];

const HELD: readonly { label: string; icon: IconName; unenforced: boolean }[] = [
  { label: 'Enforced', icon: 'enforced', unenforced: false },
  { label: 'Not enforced', icon: 'unenforced', unenforced: true },
];

/**
 * RelationBar
 *
 * Args:    desk: the page's; relating: what the tool draws now
 * Returns: the bar: two blocks of icons, each named by its tooltip
 */
export function RelationBar({
  desk,
  relating,
}: {
  desk: DatabaseDesk;
  relating: Relating;
}): ReactElement {
  const button = (
    label: string,
    icon: IconName,
    pressed: boolean,
    fields: Partial<Relating>,
  ): ReactElement => (
    <button
      key={label}
      type="button"
      className="shell-tool-button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={() => {
        desk.setRelating(fields);
      }}
    >
      <PathIcon d={ICONS[icon]} size={16} width={1.7} />
    </button>
  );

  return (
    <div className="shell-tool-bar">
      <div role="toolbar" aria-label="Rows" className="shell-tool-block">
        {COUNTS.map(({ label, icon, ends }) =>
          button(
            label,
            icon,
            ends.fromEnd === relating.fromEnd && ends.toEnd === relating.toEnd,
            ends,
          ),
        )}
      </div>
      <div role="toolbar" aria-label="Foreign key" className="shell-tool-block">
        {HELD.map(({ label, icon, unenforced }) =>
          button(label, icon, unenforced === relating.unenforced, { unenforced }),
        )}
      </div>
    </div>
  );
}
