// The palette over a formula's field (docs/specs/plots-and-algebra.md, item 35): the shapes of a formula in tabs, each
// drawn with its boxes. Folded, it is its line of tabs, so that what is around the field can still be pressed; the tab
// left open is remembered. The keyboard stays in the field: a shape is reached from there by its name.
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { TABS, type Shape } from './shapes.js';
import { SignDrawing } from './sign-drawing.js';

const OPEN_KEY = 'applied.formula-palette';
const GAP_PX = 6;
const EDGE_PX = 8;

const keptOpen = (): string => {
  try {
    return localStorage.getItem(OPEN_KEY) ?? '';
  } catch {
    return '';
  }
};

/**
 * Palette
 *
 * Args:    side: where it goes when there is room, over the block or under the cell, whose list then goes under it;
 *          onTake: a shape pressed
 * Returns: the palette, placed from its field at each frame, as the board or the page moves under it
 */
export function Palette({
  side,
  onTake,
}: {
  side: 'above' | 'below';
  onTake: (shape: Shape) => void;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(keptOpen);
  const shapes = TABS.find(({ name }) => name === open)?.shapes;

  useLayoutEffect(() => {
    const element = box.current;

    // Absent from the tests' document
    if (element && 'showPopover' in element) {
      element.showPopover();
    }
  }, []);

  useLayoutEffect(() => {
    let frame = 0;
    const place = (): void => {
      const element = box.current;
      const field = element?.closest('.vp-field');

      if (element && field) {
        const card = (field.closest('[data-list-under]') ?? field).getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = element;
        const above = card.top - GAP_PX - height;
        const below = card.bottom + GAP_PX;
        const under =
          side === 'below' ? below + height <= window.innerHeight - EDGE_PX : above < EDGE_PX;
        const left = Math.max(EDGE_PX, Math.min(card.left, window.innerWidth - width - EDGE_PX));
        element.dataset['side'] = under ? 'below' : 'above';
        element.style.transform = `translate(${String(Math.round(left))}px, ${String(
          Math.round(under ? below : above),
        )}px)`;
      }

      frame = requestAnimationFrame(place);
    };

    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [side]);

  const show = (name: string): void => {
    const next = name === open ? '' : name;
    setOpen(next);

    try {
      localStorage.setItem(OPEN_KEY, next);
    } catch {
      // Full or refused: known until the field closes
    }
  };

  return (
    <div
      ref={box}
      className="vp-palette"
      popover="manual"
      role="toolbar"
      aria-label="Shapes of a formula"
      onPointerDown={(event) => {
        // The keyboard stays in the field
        event.preventDefault();
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
    >
      <div className="vp-palette-tabs">
        {TABS.map(({ name }) => (
          <button
            key={name}
            type="button"
            tabIndex={-1}
            aria-expanded={name === open}
            onClick={() => {
              show(name);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {shapes && (
        <div className="vp-palette-tiles">
          {shapes.map((shape) => (
            <button
              key={shape.put}
              type="button"
              tabIndex={-1}
              title={shape.note}
              aria-label={shape.note}
              data-letter={shape.word?.length === 1 ? '' : undefined}
              onClick={() => {
                onTake(shape);
              }}
            >
              {shape.sample === undefined ? shape.word : <SignDrawing sample={shape.sample} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
