// A list of looks laid one over another (docs/specs/inspector-looks.md, item 3): a box's fills, and as
// well any list read the same way, as its effects. The highest is the first row, as a list of layers;
// each row shows its item, then an eye that hides it and a − that takes it away; a grip on its left
// moves it, by the pointer or by the arrows. It knows nothing of what its items are.
import { useRef, useState, type PointerEvent, type ReactElement, type ReactNode } from 'react';
import { IconButton, MinusIcon } from './controls.js';
import { EyeClosedIcon, EyeIcon, GripIcon } from './look-icons.js';
import './looks.css';

/**
 * LookRow
 *
 * Fields:
 *   - name:   what its controls are named after ("fill 2")
 *   - hidden: whether it is kept and not drawn
 *   - shown:  its controls: a field, the buttons it alone has
 */
export interface LookRow {
  name: string;
  hidden: boolean;
  shown: ReactNode;
}

/**
 * LookList
 *
 * Args:
 *   - label:  the list's name ("Fills")
 *   - rows:   its items, from the lowest to the highest
 *   - onHide: called with an item's index and whether it is hidden from now on
 *   - onRemove: called with an item's index
 *   - onMove: called with an item's index and the one it takes, at the end of a drag or on an arrow
 *
 * Returns: the rows, the highest item first
 */
export function LookList({
  label,
  rows,
  onHide,
  onRemove,
  onMove,
}: {
  label: string;
  rows: readonly LookRow[];
  onHide: (index: number, hidden: boolean) => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
}): ReactElement {
  const list = useRef<HTMLUListElement>(null);
  // The item dragged, and the one whose place it would take
  const [drag, setDrag] = useState<{ from: number; to: number } | undefined>(undefined);
  const last = rows.length - 1;

  // The item whose row is the nearest to the pointer
  const under = (y: number): number => {
    const boxes = [...(list.current?.children ?? [])].map((row) => row.getBoundingClientRect());
    const gaps = boxes.map((box) => Math.abs(y - (box.top + box.bottom) / 2));
    return last - Math.max(0, gaps.indexOf(Math.min(...gaps)));
  };
  const onDown = (event: PointerEvent<HTMLButtonElement>, index: number): void => {
    if (event.button === 0) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ from: index, to: index });
    }
  };
  const onUp = (): void => {
    if (drag?.to !== undefined && drag.to !== drag.from) {
      onMove(drag.from, drag.to);
    }

    setDrag(undefined);
  };

  return (
    <ul ref={list} aria-label={label} className="look-list">
      {rows
        .map((row, index) => {
          const title = `${row.name[0]?.toUpperCase() ?? ''}${row.name.slice(1)}`;
          // Where the item dragged would go: over this row or under it
          const marked =
            drag?.to !== index || drag.to === drag.from
              ? undefined
              : drag.to > drag.from
                ? 'above'
                : 'below';

          return (
            <li
              key={index}
              className="look-row"
              data-dragged={drag?.from === index ? '' : undefined}
              data-drop={marked}
            >
              {rows.length > 1 && (
                <button
                  type="button"
                  className="look-grip"
                  aria-label={`Move ${row.name}`}
                  title={`Move ${row.name} (↑ ↓)`}
                  onPointerDown={(event) => {
                    onDown(event, index);
                  }}
                  onPointerMove={(event) => {
                    if (drag) {
                      setDrag({ from: drag.from, to: under(event.clientY) });
                    }
                  }}
                  onPointerUp={onUp}
                  onPointerCancel={() => {
                    setDrag(undefined);
                  }}
                  onKeyDown={(event) => {
                    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
                    const to = index + by;

                    if (by !== 0) {
                      event.preventDefault();
                      event.stopPropagation();

                      if (to >= 0 && to <= last) {
                        onMove(index, to);
                        // The keyboard follows the item to its new row
                        list.current
                          ?.querySelectorAll<HTMLButtonElement>('.look-grip')
                          [last - to]?.focus();
                      }
                    }
                  }}
                >
                  <GripIcon />
                </button>
              )}
              <div className="look-shown" data-hidden={row.hidden ? '' : undefined}>
                {row.shown}
              </div>
              <IconButton
                label={row.hidden ? `Show ${row.name}` : `Hide ${row.name}`}
                icon={row.hidden ? <EyeClosedIcon /> : <EyeIcon />}
                press={() => {
                  onHide(index, !row.hidden);
                }}
              />
              <IconButton
                label={rows.length === 1 ? `Remove the ${row.name}` : `Remove ${row.name}`}
                tip={`Remove ${title.toLowerCase()}`}
                icon={<MinusIcon />}
                press={() => {
                  onRemove(index);
                }}
              />
            </li>
          );
        })
        .reverse()}
    </ul>
  );
}
