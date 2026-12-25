// Whether what is selected has corners to round: asked by the Layout section and by the settings' table,
// which must not load the section with it.
import { FIGURE_NONE, figureRounds } from '@applied/contracts/look';
import { DOT_FORM, SHAPE_FORMS } from '../../board/inspector-edits.js';
import type { InspectorState } from '../../board/inspector-state.js';

/**
 * rounds
 *
 * Args:    state: what is selected
 * Returns: whether it has corners: a rectangle's outline that has some, or a frame
 */
export function rounds(state: InspectorState): boolean {
  const form = typeof state.form === 'number' ? SHAPE_FORMS[state.form] : undefined;

  return state.rectangles
    ? state.form !== DOT_FORM && figureRounds(form?.figure ?? FIGURE_NONE)
    : state.rounded;
}
