// The name of what is selected, apart from the inspector: the page needs it before the panel, whose
// code is loaded once the board is open, so importing it must not bring the panel with it.
import type { ShownInspector } from '../../board/inspector-state.js';

/**
 * selectionTab
 *
 * Args:    state: what the selection has, as the inspector shows it
 * Returns: the name of its kind (docs/specs/notebook.md, Key functionality 7): Pen while the
 *          Pencil is held, Arrow or Line, Picture, Icon, Card, Stroke, Frame, Text, Note, Group,
 *          else Shape
 */
export function selectionTab(state: ShownInspector): string {
  if ('kind' in state) {
    return state.kind === 'pencil' ? 'Pen' : state.lines ? 'Line' : 'Arrow';
  }

  if (state.grouping === 'ungroup') {
    return 'Group';
  }

  return state.images
    ? 'Picture'
    : state.icons
      ? 'Icon'
      : state.cards
        ? 'Card'
        : state.strokes
          ? 'Stroke'
          : state.frames
            ? 'Frame'
            : state.texts
              ? 'Text'
              : state.notes
                ? 'Note'
                : 'Shape';
}
