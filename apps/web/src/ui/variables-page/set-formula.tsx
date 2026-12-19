// A formula set as on paper in the interface (docs/specs/formulas-for-people.md, items 30 and 32): above the line
// being typed, where a press on a part puts the caret at its place, and in a cell of a variables page. It takes
// less room rather than more than it has, then is scrolled.
import { readSet, SET_LEAST } from '@applied/contracts/set-formula';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import type { Spot } from '../../api/lines.js';
import { loadMathFont } from '../../board/math-font.js';
import { setSvg } from '../../board/set-svg.js';

/**
 * spotAt
 *
 * Args:    spots: the parts of a formula set; x, y: a place in it, for a size of 1, from its left and its first
 *          baseline
 * Returns: where the caret goes for a press there: the near side of the smallest part under it, else of the
 *          nearest one; undefined for a formula without parts
 */
export function spotAt(spots: readonly Spot[], x: number, y: number): number | undefined {
  let best: { far: number; area: number; at: number } | undefined;

  for (const [left, top, width, height, start, end] of spots) {
    const far = Math.hypot(
      Math.max(left - x, 0, x - left - width),
      Math.max(top - y, 0, y - top - height),
    );
    const area = width * height;

    if (!best || far < best.far || (far === best.far && area < best.area)) {
      best = { far, area, at: x > left + width / 2 ? end : start };
    }
  }

  return best?.at;
}

/**
 * SetView
 *
 * Args:    set: the formula, as the server laid it out; typed: as typed, said to a reader; size: its size in CSS
 *          pixels; spots, onPress: its parts, and what a press on one does, given its place in what is typed;
 *          caret: the place kept in sight when the formula is longer than its room
 * Returns: the formula drawn
 */
export function SetView({
  set,
  typed,
  size,
  spots,
  onPress,
  caret,
}: {
  set: string;
  typed: string;
  size: number;
  spots?: readonly Spot[] | undefined;
  onPress?: (at: number) => void;
  caret?: number;
}): ReactElement {
  const box = useRef<HTMLSpanElement>(null);
  const read = useMemo(() => readSet(set), [set]);
  const drawnAt = useRef(size);

  useEffect(() => {
    // Without its font, the formula is still read in the line typed
    loadMathFont().catch(() => undefined);
  }, []);

  useLayoutEffect(() => {
    const element = box.current;

    if (!element) {
      return;
    }

    const { paddingLeft, paddingRight } = getComputedStyle(element);
    const room =
      element.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0);
    const share = room > 0 && read.width > 0 ? room / (read.width * size) : 1;
    drawnAt.current = size * Math.min(Math.max(share, SET_LEAST), 1);
    element.replaceChildren(setSvg(read, drawnAt.current, typed));
  }, [read, size, typed]);

  useLayoutEffect(() => {
    const element = box.current;
    const spot =
      caret === undefined ? undefined : spots?.findLast(([, , , , start]) => start <= caret);

    if (element && spot && element.scrollWidth > element.clientWidth) {
      const middle = (spot[0] + spot[2] / 2) * drawnAt.current;
      element.scrollLeft = middle - element.clientWidth / 2;
    }
  }, [caret, spots]);

  return (
    <span
      ref={box}
      className="set-view"
      data-testid="set-formula"
      data-presses={onPress ? '' : undefined}
      onPointerDown={
        onPress &&
        ((event) => {
          const drawing = box.current?.firstElementChild?.getBoundingClientRect();

          if (drawing && event.button === 0) {
            // The keyboard stays in the field
            event.preventDefault();
            const at = spotAt(
              spots ?? [],
              (event.clientX - drawing.left) / drawnAt.current,
              (event.clientY - drawing.top) / drawnAt.current - read.ascent,
            );

            if (at !== undefined) {
              onPress(at);
            }
          }
        })
      }
      onMouseDown={
        onPress &&
        ((event) => {
          event.preventDefault();
        })
      }
    />
  );
}
