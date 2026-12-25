// The name of the kind of what is selected, which the page asks of the first script. Apart from
// index.tsx, so the page does not hold the whole inspector with it: that one loads with its panel
// (docs/specs/inspector-looks.md, Technical requirements).
import type { ShownInspector } from '../../board/inspector-state.js';

/**
 * selectionTab
 *
 * Args:    state: what the selection has, as the inspector shows it
 * Returns: the name of its kind (docs/specs/notebook.md, Key functionality 7): Pen while the
 *          Pencil is held, Arrow or Line, Picture, Icon, Card, Table, Stroke, Frame, Text, Note, Group,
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
      : state.tables
        ? 'Table'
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
