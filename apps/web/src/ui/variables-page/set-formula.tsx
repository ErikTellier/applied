// A formula set as on paper in the interface (docs/specs/formulas-for-people.md, items 30 and 32): above the line
// being typed, where a press on a part puts the caret at its place, and in a cell of a variables page. It takes
// less room rather than more than it has, then is scrolled.
import { readSet, SET_LEAST } from '@applied/contracts/set-formula';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import type { Spot } from '../../api/lines.js';
import { loadMathFont } from '../../board/math-font.js';
import { setSvg } from '../../board/set-svg.js';
import type { CaretPlace } from './drawn-caret.js';

/**
 * TypedIn
 *
 * Usage:  what a formula typed inside its drawing shows of the typing (docs/specs/plots-and-algebra.md, item 34):
 *         where its caret stands, what is selected and what cannot be read, as places in what is typed, and the
 *         colour of the names, by where they start and end.
 */
export interface TypedIn {
  place: CaretPlace | undefined;
  selected: readonly [number, number];
  fault: readonly [number, number] | undefined;
  colours: readonly { start: number; end: number; colour: string }[];
}

const SVG = 'http://www.w3.org/2000/svg';
// How far the caret goes past what it is beside, and how thick a fault's line is, in CSS pixels
const PAST_PX = 2;
const FAULT_PX = 1.5;

// Draws the typing in the formula: the selection and the box being filled under its letters, the caret over them
function showTyping(
  svg: SVGSVGElement,
  { place, selected: [from, to], fault, colours }: TypedIn,
  spots: readonly Spot[],
  ascent: number,
  size: number,
): void {
  const box = (kind: string, x: number, y: number, width: number, height: number): SVGElement => {
    const rect = document.createElementNS(SVG, 'rect');
    rect.setAttribute('class', kind);
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    return rect;
  };
  const over = (kind: string, [x, y, width, height]: Spot): SVGElement =>
    box(kind, x * size, (ascent + y) * size, width * size, height * size);

  for (const text of colours.length === 0 ? [] : svg.querySelectorAll('text')) {
    const x = Number(text.getAttribute('x')) / size + 0.01;
    const y = Number(text.getAttribute('y')) / size - ascent;
    const spot = spots.find(
      ([left, top, width, height, start, end]) =>
        end > start && x >= left && x < left + width && y >= top && y <= top + height,
    );
    const name = spot && colours.find(({ start, end }) => spot[4] >= start && spot[5] <= end);

    if (name) {
      text.setAttribute('fill', name.colour);
    }
  }

  svg.prepend(
    ...spots
      .filter(([, , , , start, end]) => from < to && start >= from && end <= to)
      .map((spot) => over('set-selected', spot)),
    ...(place?.hole ? [over('set-hole', place.hole)] : []),
  );

  for (const [x, y, width, height, start, end] of fault ? spots : []) {
    if (fault && start < fault[1] && end > fault[0]) {
      const under = (ascent + y + height) * size;
      svg.append(box('set-fault', x * size, under, width * size, FAULT_PX));
    }
  }

  if (place && from === to) {
    const { x, top, height } = place;
    svg.append(
      box(
        'set-caret',
        x * size,
        (ascent + top) * size - PAST_PX,
        FAULT_PX,
        height * size + 2 * PAST_PX,
      ),
    );
  }
}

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
 *          pixels; spots, onPress: its parts, and what a press on one does, given its place in what is typed and
 *          whether the selection goes on to there (a drag, Shift); caret: the place kept in sight when the formula
 *          is longer than its room; typing: what is typed in it, when the drawing is itself the field
 * Returns: the formula drawn
 */
export function SetView({
  set,
  typed,
  size,
  spots,
  onPress,
  caret,
  typing,
}: {
  set: string;
  typed: string;
  size: number;
  spots?: readonly Spot[] | undefined;
  onPress?: (at: number, on: boolean) => void;
  caret?: number;
  typing?: TypedIn | undefined;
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
    const drawing = setSvg(read, drawnAt.current, typed);

    if (typing) {
      showTyping(drawing, typing, spots ?? [], read.ascent, drawnAt.current);
    }

    element.replaceChildren(drawing);
  }, [read, size, spots, typed, typing]);

  // Where a press is in what is typed
  const placeOf = (event: { clientX: number; clientY: number }): number | undefined => {
    const drawing = box.current?.firstElementChild?.getBoundingClientRect();
    return (
      drawing &&
      spotAt(
        spots ?? [],
        (event.clientX - drawing.left) / drawnAt.current,
        (event.clientY - drawing.top) / drawnAt.current - read.ascent,
      )
    );
  };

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
          if (event.button === 0) {
            // The keyboard stays in the field
            event.preventDefault();
            const at = placeOf(event);

            if (at !== undefined) {
              onPress(at, event.shiftKey);
            }

            // A drag selects, wherever it goes; absent from the tests' document
            if (typing && 'setPointerCapture' in event.currentTarget) {
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }
        })
      }
      onPointerMove={
        onPress &&
        typing &&
        ((event) => {
          const at = event.buttons === 1 ? placeOf(event) : undefined;

          if (at !== undefined) {
            onPress(at, true);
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
