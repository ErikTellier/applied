// The page's own colours and text styles (docs/specs/page-settings.md, items 4 and 5), given to the
// pickers and to the Text section wherever they are drawn, without each panel passing them on.
// Without a provider (a panel drawn alone in a test) a page has none, as before pages had settings.
import { createContext, useContext } from 'react';
import type { PageColour, PageTextStyle } from '../api/notebook.js';

/**
 * PageDesign
 *
 * Usage:  the page shown: its title, its colours and text styles in their order, and what applies a
 *         text style to the selection.
 */
export interface PageDesign {
  title: string;
  colours: readonly PageColour[];
  textStyles: readonly PageTextStyle[];
  applyTextStyle: (style: PageTextStyle) => void;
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
