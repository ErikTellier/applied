// A colour shown on the object while the pointer is over it (docs/specs/one-simple-app.md, item 5): what
// the board does is given by a context, so that the swatches of the panel and of the object's bar try a
// colour the same way, and do nothing where there is no board.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { TriedColour } from '../../board/colour-preview.js';

/** What tries a colour property's paint on what is selected, and gives it back without one. */
export type TryColour = (property: TriedColour, paint?: number) => void;

export const TryColourContext = createContext<TryColour | undefined>(undefined);

/**
 * useTryColour
 *
 * Args:    property: the one the colours set, undefined for colours that are not tried
 * Returns: what a colour's button is given: tried as the pointer comes, given back as it leaves; an
 *          unknown paint, one the board has no number for yet, is not tried
 */
export function useTryColour(property: TriedColour | undefined): (paint: number | undefined) => {
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
} {
  const board = useContext(TryColourContext);
  const trying = useRef(false);

  // The colours gone with the pointer on one of them
  useEffect(
    () => () => {
      if (trying.current && property !== undefined) {
        board?.(property);
      }
    },
    [board, property],
  );

  return (paint) =>
    board === undefined || property === undefined || paint === undefined
      ? {}
      : {
          onPointerEnter: () => {
            trying.current = true;
            board(property, paint);
          },
          onPointerLeave: () => {
            trying.current = false;
            board(property);
          },
        };
}
