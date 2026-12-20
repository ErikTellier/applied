// A section of a variables page that shows the project's prefabs (docs/specs/variables-pages.md, item 14):
// their pictures, by group. A press goes to the original, on its whiteboard; "Place" puts a copy in the hand,
// for the next whiteboard opened.
import type { ReactElement } from 'react';
import { pictureUrl, type Prefab, type PrefabList } from '../../api/prefabs.js';

/**
 * SectionPrefabs
 *
 * Args:    list: the project's prefabs, undefined while they load; placing: the one in the hand; onGo: an
 *          original shown; onPlace: a prefab taken in the hand, or put down
 * Returns: the pictures
 */
export function SectionPrefabs({
  list,
  placing,
  onGo,
  onPlace,
}: {
  list: PrefabList | undefined;
  placing: number | undefined;
  onGo: (prefab: Prefab) => void;
  onPlace: (prefab: number | undefined) => void;
}): ReactElement {
  if (!list || list.prefabs.length === 0) {
    return (
      <p className="vp-muted">
        {list
          ? 'No prefab yet. On a whiteboard, select what you drew, then Make a prefab (Ctrl+Alt+K).'
          : 'Loading…'}
      </p>
    );
  }

  const groups = new Map<string, Prefab[]>();

  for (const prefab of list.prefabs) {
    groups.set(prefab.group, [...(groups.get(prefab.group) ?? []), prefab]);
  }

  return (
    <div className="vp-prefabs">
      {[...groups].map(([group, prefabs]) => (
        <div key={group} role="group" aria-label={group || 'Prefabs'}>
          {group && <h3>{group}</h3>}
          <ul>
            {prefabs.map((prefab) => (
              <li key={prefab.id}>
                <button
                  type="button"
                  title={`Go to ${prefab.name}, on its whiteboard`}
                  onClick={() => {
                    onGo(prefab);
                  }}
                >
                  <img alt="" src={pictureUrl(prefab.id, list.rev)} loading="lazy" />
                  <span>{prefab.name}</span>
                </button>
                <button
                  type="button"
                  className="vp-icon"
                  aria-pressed={placing === prefab.id}
                  aria-label={`Place ${prefab.name}`}
                  title={
                    placing === prefab.id
                      ? 'In the hand: open a whiteboard, and press where it goes'
                      : `Place ${prefab.name}: a copy in the hand for the next whiteboard`
                  }
                  onClick={() => {
                    onPlace(placing === prefab.id ? undefined : prefab.id);
                  }}
                >
                  <PlaceIcon />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** A thing that goes elsewhere: an arrow out of a frame. */
export function MoveToIcon(): ReactElement {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M13 4H5v16h14v-8M11 13l9-9M15 4h5v5" />
    </svg>
  );
}

/** A thing put down: an arrow into a tray. */
export function PlaceIcon(): ReactElement {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v11M8 10l4 4 4-4M4 15v5h16v-5" />
    </svg>
  );
}
