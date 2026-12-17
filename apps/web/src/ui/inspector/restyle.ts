// What a section calls to change a look past a brick's columns (docs/specs/inspector-looks.md): given
// by the inspector to every section it holds, so that the panels between them need not pass it on.
import { createContext, useContext } from 'react';
import type { BrickFields } from '@applied/contracts/change';
import type { StyleMore } from '@applied/contracts/style-more';
import type { InspectorProperty } from '../../board/inspector-edits.js';
import type { Restyle } from '../../board/style-edits.js';

/** The change of a look, applied to the bricks selected; nothing where there is no board. */
export const RestyleContext = createContext<(change: Restyle) => void>(() => undefined);

/**
 * useRestyle
 *
 * Returns: what applies the change of a look to the bricks selected, as one step of the history
 */
export const useRestyle = (): ((change: Restyle) => void) => useContext(RestyleContext);

/** What opens the crop of the picture selected, on the board; undefined where there is none. */
export const CropContext = createContext<(() => void) | undefined>(undefined);

/**
 * useCrop
 *
 * Returns: what opens the crop, undefined where there is no board to open it on
 */
export const useCrop = (): (() => void) | undefined => useContext(CropContext);

/** What sets a property on each brick selected from its own value; undefined where there is none. */
export type EditEach = (property: InspectorProperty, of: (own: number) => number) => void;

/** The number fields' change set on each brick from its own (docs/specs/variables-and-prefabs.md,
 * item 8), given by the inspector to every section it holds. */
export const EditEachContext = createContext<EditEach | undefined>(undefined);

/**
 * useEditEach
 *
 * Returns: what sets a property on each brick selected from its own value, undefined where there
 *          is no board
 */
export const useEditEach = (): EditEach | undefined => useContext(EditEachContext);

/**
 * eachOf
 *
 * Args:    editEach: useEditEach's; property: a number field's
 * Returns: the field's `each`, undefined where there is no board
 */
export const eachOf = (
  editEach: EditEach | undefined,
  property: InspectorProperty,
): ((of: (own: number) => number) => void) | undefined =>
  editEach &&
  ((of) => {
    editEach(property, of);
  });

/**
 * useRestyleEach
 *
 * Args:    read: a brick's own value from its look and fields; write: its look with a value
 * Returns: what a field of the looks calls to set each brick from its own value, in one step
 */
export const useRestyleEach = (
  read: (style: StyleMore, fields: BrickFields) => number,
  write: (style: StyleMore, fields: BrickFields, value: number) => ReturnType<Restyle>,
): ((of: (own: number) => number) => void) => {
  const restyle = useRestyle();
  return (of) => {
    restyle((style, fields) => {
      const value = of(read(style, fields));
      return Number.isFinite(value) ? write(style, fields, value) : undefined;
    });
  };
};
