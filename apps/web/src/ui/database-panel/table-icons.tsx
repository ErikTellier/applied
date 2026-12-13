// A table's icon, chosen among the database icons (docs/specs/database-editor.md, items 12 and
// 19): the icon library's glyphs, which load the first time a picker shows (until then a button
// shows its name's first letter), and the grid the side panel shows. The ribbon's Icon menu uses
// the same glyphs.
import { useEffect, useState, type ReactElement } from 'react';
import { loadIcons, type IconSet } from '../../board/icon-set.js';
import { TABLE_ICONS } from '../../diagrams/database.js';
import { IconGlyph } from '../icon-library.js';

/**
 * useIconSet
 *
 * Returns: the icon library once loaded, undefined until then
 */
export function useIconSet(): IconSet | undefined {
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

/**
 * TableIconGlyph
 *
 * Args:    icons: the library, or undefined while it loads; icon: the icon's name; name: its
 *          shown name; size: in pixels
 * Returns: the glyph, or its name's first letter while the library loads
 */
export function TableIconGlyph({
  icons,
  icon,
  name,
  size,
}: {
  icons: IconSet | undefined;
  icon: string;
  name: string;
  size: number;
}): ReactElement {
  const entry = icons?.byName.get(icon);

  return entry ? <IconGlyph icon={entry} size={size} stroke={1.8} /> : <>{name.slice(0, 1)}</>;
}

/**
 * TableIconGrid
 *
 * Args:    value: the table's icon (null: the table icon); onPick: an icon picked (null for the
 *          table icon, the default)
 * Returns: the labelled grid, the icon in use filled in the accent
 */
export function TableIconGrid({
  value,
  onPick,
}: {
  value: string | null;
  onPick: (icon: string | null) => void;
}): ReactElement {
  const icons = useIconSet();
  const current = value ?? 'table';

  return (
    <div className="dbp-field">
      <span className="dbp-label" id="dbp-icon">
        Icon
      </span>
      <div role="group" aria-labelledby="dbp-icon" className="dbp-icons">
        {TABLE_ICONS.map(({ icon, name }) => (
          <button
            key={icon}
            type="button"
            className="dbp-icon"
            aria-label={`Icon: ${name}`}
            aria-pressed={current === icon}
            title={name}
            onClick={() => {
              onPick(icon === 'table' ? null : icon);
            }}
          >
            <TableIconGlyph icons={icons} icon={icon} name={name} size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}
