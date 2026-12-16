// What a section calls to change a look past a brick's columns (docs/specs/inspector-looks.md): given
// by the inspector to every section it holds, so that the panels between them need not pass it on.
import { createContext, useContext } from 'react';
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
