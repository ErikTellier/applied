// The page's own colours and text styles (docs/specs/page-settings.md, items 4 and 5), given to the
// pickers and to the Text section wherever they are drawn, without each panel passing them on.
// Without a provider (a panel drawn alone in a test) a page has none, as before pages had settings.
import { createContext, useContext } from 'react';
import type { PageColour, PageTextStyle } from '../api/notebook.js';
import type { VariableActions } from '../board/variables.js';

/**
 * PageDesign
 *
 * Usage:  the page shown: its title, its colours and text styles in their order, what applies a
 *         text style to the selection, and the variables' actions.
 */
export interface PageDesign {
  title: string;
  colours: readonly PageColour[];
  textStyles: readonly PageTextStyle[];
  applyTextStyle: (style: PageTextStyle) => void;
  /** The page shown's id, undefined in a panel drawn alone. */
  page?: number | undefined;
  /** What is done with the project's variables (docs/specs/variables-and-prefabs.md, step 2). */
  variables?: VariableActions | undefined;
  /** Told of each change of the board's objects, to read the colours used again. */
  watch?: ((listener: () => void) => () => void) | undefined;
  /** The Variables panel opened. */
  openVariables?: (() => void) | undefined;
}

export const PageDesignContext = createContext<PageDesign>({
  title: '',
  colours: [],
  textStyles: [],
  applyTextStyle: () => undefined,
});

/**
 * usePageDesign
 *
 * Returns: the design of the page shown
 */
export const usePageDesign = (): PageDesign => useContext(PageDesignContext);
