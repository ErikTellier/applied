// Simplified's last line (docs/specs/layers-and-modes.md, item 7): it opens Advanced, and says how
// many settings the selection has that Simplified does not show, so that a shadow or an angle set
// there is never a mystery. A setting added to Advanced alone is added to `advancedInUse` too.
import type { ReactElement } from 'react';
import { SIZING_FIXED } from '@applied/contracts/brick';
import { LAYOUT_NONE, paddingsOf, unpackLayout } from '@applied/contracts/layout';
import { JUSTIFY_START, parseMore } from '@applied/contracts/layout-more';
import { parseStyle } from '@applied/contracts/style-more';
import type { Common, InspectorState, ShownInspector } from '../../board/inspector-state.js';
import { SlidersIcon } from '../icons.js';
import { setMode } from '../shell/mode.js';

// Whether some object of the selection has a value past the one it starts with
const past = (value: Common<number> | undefined, start = 0): boolean =>
  value !== undefined && value !== start;

// What a frame's layout says that Simplified does not show: its paddings by side, its wrap, where
// its children are packed. Frames that differ are not looked into
function layoutInUse(state: InspectorState): number {
  if (state.layout === 'mixed' || state.layoutMore === 'mixed') {
    return 0;
  }

  const layout = unpackLayout(state.layout);

  if (layout.mode === LAYOUT_NONE) {
    return 0;
  }

  const more = parseMore(state.layoutMore);
  const { left, right, top, bottom } = paddingsOf(layout, more);

  return [
    left !== right || left !== top || left !== bottom,
    more.wrap === true,
    past(more.justify, JUSTIFY_START),
  ].filter(Boolean).length;
}

// What a look says past its columns (docs/specs/inspector-looks.md), none of it shown by Simplified:
// each of its settings for one, a list of fills or of effects too; bricks that differ for one
const styleInUse = (state: InspectorState): number =>
  state.styleMore === 'mixed' ? 1 : Object.keys(parseStyle(state.styleMore)).length;

/**
 * advancedInUse
 *
 * Args:    state: what is selected
 * Returns: how many advanced settings it uses: an angle, an opacity, a shadow, a font or a weight, a
 *          line height, a size that fills or hugs, a least or a largest size, a padding by side, a
 *          wrap, a distribution, a clip, an absolute position, a picture as a fill, its pins, each
 *          setting of a look past the columns; 0 for arrows and for the Pencil
 */
export function advancedInUse(state: ShownInspector): number {
  if ('kind' in state) {
    return 0;
  }

  const { sizing, child, shadow } = state;
  const written = !state.images && !state.icons && !state.strokes;

  return (
    [
      past(state.angle),
      // A fill taken away is shown by Simplified too: its + gives it back
      past(state.opacity, 100) && state.opacity !== 0,
      shadow !== undefined && !shadow.none,
      written && (past(state.fontFamily) || past(state.fontWeight)),
      written && past(state.lineHeight),
      sizing !== undefined &&
        (past(sizing.width, SIZING_FIXED) || past(sizing.height, SIZING_FIXED)),
      child !== undefined &&
        [child.minWidth, child.maxWidth, child.minHeight, child.maxHeight].some((side) =>
          past(side),
        ),
      state.clip !== undefined && state.clip !== false,
      state.absolute !== undefined && state.absolute !== false,
      state.picture !== undefined,
      (state.pinAcross ?? 'start') !== 'start' || (state.pinDown ?? 'start') !== 'start',
    ].filter(Boolean).length +
    layoutInUse(state) +
    styleInUse(state)
  );
}

/**
 * AdvancedLine
 *
 * Args:    count: how many advanced settings are in use
 * Returns: the line, a button that opens Advanced
 */
export function AdvancedLine({ count }: { count: number }): ReactElement {
  return (
    <button
      type="button"
      className="insp-advanced"
      title="Show every setting (Ctrl+Shift+A)"
      onClick={() => {
        setMode('advanced');
      }}
    >
      <SlidersIcon />
      <span className="insp-grow">
        {count === 0
          ? 'Advanced settings'
          : `${String(count)} advanced ${count === 1 ? 'setting' : 'settings'} in use`}
      </span>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );
}
