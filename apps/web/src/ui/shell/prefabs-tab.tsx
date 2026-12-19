// Insert's "Prefabs" tab (docs/specs/variables-and-prefabs.md, item 23): the project's prefabs as
// cards, a picture and a name, under their group's title, filtered by Insert's search. A click picks
// one to place by clicks on the board (pressed again, or Escape, to stop); a drag drops a copy where
// it is released, as an icon is dragged (the drag's data `prefab:<id>`). The project's calculations
// (docs/specs/formulas.md, item 28) come first, each a name after the prefabs' diamond, placed by a click
// the same way.
import type { ReactElement } from 'react';
import type { VariableSection } from '../../api/lines.js';
import { ICON_DRAG_TYPE } from '../../board/icon-set.js';
import { pictureUrl, type Prefab, type PrefabList } from '../../api/prefabs.js';

/**
 * PrefabsTabProps
 *
 * Usage:  the tab's props:
 *   - list:    the project's prefabs, undefined while they load
 *   - query:   Insert's search
 *   - placing: the prefab being placed by clicks, if any
 *   - onPick:  a card pressed: that prefab to place, or none to stop
 *   - calculations: the project's, the one in hand, and how one is taken
 */
export interface PrefabsTabProps {
  list: PrefabList | undefined;
  query: string;
  placing: number | undefined;
  onPick: (prefab: number | undefined) => void;
  calculations?: {
    list: readonly VariableSection[];
    placing: number | undefined;
    onPick: (calculation: VariableSection | undefined) => void;
  };
}

// The prefabs a search finds, by their name or group, any case
function found(prefabs: readonly Prefab[], query: string): Prefab[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return prefabs.filter((prefab) =>
    words.every((word) => `${prefab.name} ${prefab.group}`.toLowerCase().includes(word)),
  );
}

/**
 * PrefabsTab
 *
 * Args:    see PrefabsTabProps
 * Returns: the cards by group, or what to do when there is none
 */
export function PrefabsTab({
  list,
  query,
  placing,
  onPick,
  calculations,
}: PrefabsTabProps): ReactElement {
  const words = query.trim().toLowerCase();
  const sums = (calculations?.list ?? []).filter(({ title }) =>
    title.toLowerCase().includes(words),
  );

  if (!list) {
    return <p className="icon-empty">Loading…</p>;
  }

  if (list.prefabs.length === 0 && (calculations?.list ?? []).length === 0) {
    return (
      <p className="icon-empty">
        No prefab yet. Select what you drew, then Make a prefab (Ctrl+Alt+K).
      </p>
    );
  }

  const shown = found(list.prefabs, query);

  if (shown.length === 0 && sums.length === 0) {
    return <p className="icon-empty">No prefab found.</p>;
  }

  const groups = new Map<string, Prefab[]>();

  for (const prefab of shown) {
    const group = groups.get(prefab.group);

    if (group) {
      group.push(prefab);
    } else {
      groups.set(prefab.group, [prefab]);
    }
  }

  return (
    <div className="prefab-grid" role="list" aria-label="Prefabs">
      {sums.length > 0 && (
        <section className="prefab-group">
          <h3 className="icon-section-title">Calculations</h3>
          <div className="prefab-cards">
            {sums.map((one) => (
              <button
                key={one.id}
                type="button"
                role="listitem"
                className="prefab-card"
                aria-pressed={calculations?.placing === one.id}
                title={`${one.title}: click, then click on the board: a block with its own inputs`}
                onClick={() => {
                  calculations?.onPick(calculations.placing === one.id ? undefined : one);
                }}
              >
                <span className="prefab-name">
                  <span className="prefab-diamond" aria-hidden="true">
                    ◆
                  </span>{' '}
                  {one.title}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {[...groups].map(([group, prefabs]) => (
        <section key={group} className="prefab-group">
          <h3 className="icon-section-title">{group === '' ? 'Prefabs' : group}</h3>
          <div className="prefab-cards">
            {prefabs.map((prefab) => (
              <button
                key={prefab.id}
                type="button"
                role="listitem"
                className="prefab-card"
                aria-pressed={placing === prefab.id}
                title={`${prefab.name}: click, then click on the board; or drag it there`}
                draggable
                onClick={() => {
                  onPick(placing === prefab.id ? undefined : prefab.id);
                }}
                onDragStart={(event) => {
                  event.dataTransfer.setData(ICON_DRAG_TYPE, `prefab:${String(prefab.id)}`);
                  event.dataTransfer.effectAllowed = 'copy';
                }}
              >
                <img
                  className="prefab-picture"
                  alt=""
                  src={pictureUrl(prefab.id, list.rev)}
                  draggable={false}
                />
                <span className="prefab-name">{prefab.name}</span>
                {prefab.variants.length > 1 && (
                  <span className="prefab-variants">{prefab.variants.length} variants</span>
                )}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
