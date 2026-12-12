// The ribbon's pinned slot (docs/specs/selection-tab.md, Key functionality 1): the element at the
// line's right, after the items that wrap, where the selection's Arrange is drawn so it never
// goes behind "…". The ribbon gives it; the inspector draws into it through a portal, and inline
// where there is none (its tests, rendered alone).
import { createContext } from 'react';

/** The pinned slot's element, null until the ribbon has drawn it, or outside a ribbon. */
export const PinnedSlot = createContext<HTMLElement | null>(null);
