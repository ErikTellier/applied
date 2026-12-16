// The inspector's presses on a frame's layout and on a child of one (docs/specs/container-layout.md,
// item 9; docs/specs/layouts-without-limits.md, step 4): one `update` per brick whose settings
// change. A frame's are its mode, gap, paddings (one or by side), lines, columns, wrapping and where
// its children are packed; a child's its own alignment, its least and largest sides and the cells of
// a grid it takes. What goes with a setting is set in the same step: a frame made to wrap keeps its
// length and hugs its lines, a child that fills takes its frame's whole thickness. Pure: the engine
// applies them, and the layouts place the rest.
import {
  MAX_BRICK_SIDE,
  SHAPE_FRAME,
  SHAPE_STROKE,
  SHAPE_TEXT,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  columnsOf,
  DEFAULT_LAYOUT,
  gapOf,
  isGraphMode,
  isLayout,
  LAYOUT_COLUMN,
  LAYOUT_GRID,
  LAYOUT_NONE,
  LAYOUT_ROW,
  type Layout,
  NO_LAYOUT,
  packLayout,
  paddingsOf,
  type Sizes,
  storedSizes,
  unpackLayout,
  withSpacing,
} from '@applied/contracts/layout';
import {
  ALIGN_FILL,
  ALIGN_FRAME,
  formatMore,
  JUSTIFY_BETWEEN,
  JUSTIFY_START,
  type LayoutMore,
  MAX_GRID_COLUMNS,
  MAX_SPACING,
  parseMore,
  TRACK_HUG,
  TRACK_SHARED,
} from '@applied/contracts/layout-more';
import type { BrickEdit } from './board-editor.js';
import type { InspectorProperty, Picked } from './inspector-edits.js';
import { alongOf, inLayout, type LayoutParent, shownSizes } from './layouts.js';
import { target } from './selection.js';

/** The paddings by side. */
export type LayoutSide = 'layoutPadTop' | 'layoutPadRight' | 'layoutPadBottom' | 'layoutPadLeft';

/** A frame's layout settings the inspector sets: the mode, the gap, the padding and each side's in
 * units (0 to 2 000), the gap between lines, the children's alignment, the columns (1 to 100), the
 * direction, whether it wraps (0 or 1), where its children are packed, and a column's width by its
 * index (units, TRACK_SHARED or TRACK_HUG). */
export type LayoutProperty =
  | 'layoutMode'
  | 'layoutGap'
  | 'layoutLineGap'
  | 'layoutPadding'
  | LayoutSide
  | 'layoutColumns'
  | 'layoutChildren'
  | 'layoutDirection'
  | 'layoutWrap'
  | 'layoutJustify'
  | `layoutTrack${number}`;

/** The least and largest sides, a frame's as well as a child's. */
export type SideBound = 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight';

/** What a child asks of its layout: its alignment (ALIGN_FRAME to ALIGN_FILL), its least and largest
 * sides (0 for none, OWN_SIDE for the one it has), and the columns and rows of a grid it takes. */
export type ChildProperty = 'alignSelf' | SideBound | 'spanColumns' | 'spanRows';

/** A bound set to the side the brick has. */
export const OWN_SIDE = -1;

const CHILD_PROPERTIES: ReadonlySet<string> = new Set([
  'alignSelf',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'spanColumns',
  'spanRows',
]);

/**
 * isLayoutProperty, isChildProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is a frame's layout setting; whether it is what a child asks of its layout
 */
export function isLayoutProperty(property: InspectorProperty): property is LayoutProperty {
  return property.startsWith('layout');
}

export function isChildProperty(property: InspectorProperty): property is ChildProperty {
  return CHILD_PROPERTIES.has(property);
}

/**
 * frameMore
 *
 * Args:    more: a frame's settings
 * Returns: those of its own layout, without what it asks of the frame it is in
 */
export function frameMore(more: LayoutMore): LayoutMore {
  const { gap, lineGap, padding, wrap, justify, columns, tracks } = more;
  return { gap, lineGap, padding, wrap, justify, columns, tracks };
}

const SIDES = {
  layoutPadTop: 'top',
  layoutPadRight: 'right',
  layoutPadBottom: 'bottom',
  layoutPadLeft: 'left',
} as const;

const held = (value: number, least: number, most: number): number =>
  Math.min(most, Math.max(least, Math.round(value)));

// A layout with one setting changed; undefined for a value out of its range
function changed(
  layout: Layout,
  more: LayoutMore,
  property: LayoutProperty,
  value: number,
): { layout: Layout; more: LayoutMore } | undefined {
  switch (property) {
    case 'layoutMode':
      // With no layout, its settings go; what the frame asks of its own frame stays
      return {
        layout: { ...layout, mode: value },
        more: value === LAYOUT_NONE ? { ...more, ...frameMore({}) } : more,
      };
    case 'layoutGap':
      return withSpacing(layout, more, { gap: value });
    case 'layoutPadding':
      return withSpacing(layout, more, { padding: value });
    case 'layoutPadTop':
    case 'layoutPadRight':
    case 'layoutPadBottom':
    case 'layoutPadLeft':
      return withSpacing(layout, more, {
        padding: { ...paddingsOf(layout, more), [SIDES[property]]: value },
      });
    case 'layoutColumns':
      return withSpacing(layout, more, { columns: value });
    case 'layoutChildren':
      return { layout: { ...layout, children: value }, more };
    case 'layoutDirection':
      return { layout: { ...layout, direction: value }, more };
    case 'layoutLineGap': {
      const lineGap = held(value, 0, MAX_SPACING);
      // The gap's own value: it follows the gap again
      return {
        layout,
        more: { ...more, lineGap: lineGap === gapOf(layout, more) ? undefined : lineGap },
      };
    }
    case 'layoutWrap':
      return { layout, more: { ...more, wrap: value === 1 ? true : undefined } };
    case 'layoutJustify':
      return value >= JUSTIFY_START && value <= JUSTIFY_BETWEEN
        ? { layout, more: { ...more, justify: value === JUSTIFY_START ? undefined : value } }
        : undefined;
    default: {
      const column = Number(property.slice('layoutTrack'.length));
      const columns = columnsOf(layout, more);

      if (!(column >= 0 && column < columns)) {
        return undefined;
      }

      const tracks = Array.from({ length: columns }, (_, i) => more.tracks?.[i] ?? TRACK_SHARED);
      tracks[column] =
        value === TRACK_HUG || value === TRACK_SHARED ? value : held(value, 1, MAX_BRICK_SIDE);
      return { layout, more: { ...more, tracks } };
    }
  }
}

// How a frame made to wrap, or to pack its children elsewhere than at the start, is sized: a length
// of its own to do it in (its frame's, when that stretches it), since one that hugs has no room left;
// one that wraps hugs its lines. Nothing for any other
function suited(fields: BrickFields, parent: LayoutParent | undefined): Partial<BrickFields> {
  const { mode } = unpackLayout(fields.layout ?? 0);
  const more = parseMore(fields.layoutMore);
  const wraps = more.wrap === true;

  if ((mode !== LAYOUT_COLUMN && mode !== LAYOUT_ROW) || !(wraps || more.justify !== undefined)) {
    return {};
  }

  const now = shownSizes(fields, parent);
  const along = alongOf(mode);
  const across = along === 'width' ? 'height' : 'width';
  const largest = along === 'width' ? more.maxWidth : more.maxHeight;
  const stretched =
    parent?.fill === true && !isGraphMode(parent.mode) && alongOf(parent.mode) !== along;

  return storedSizes({
    ...now,
    ...(now[along] === SIZING_HUG && !(wraps && largest !== undefined)
      ? { [along]: stretched ? SIZING_FILL : SIZING_FIXED }
      : {}),
    ...(wraps ? { [across]: SIZING_HUG } : {}),
  });
}

/**
 * layoutEdits
 *
 * Args:    bricks: the bricks selected; property: a layout setting; value: to what; parentOf: the
 *          layout frame a brick is a child of
 * Returns: one `update` per frame (not a portal) whose layout changes: a frame with none given the
 *          default layout with that setting, so choosing Column alone makes a usable table; [] for
 *          a value out of its range
 */
export function layoutEdits(
  bricks: readonly Picked[],
  property: LayoutProperty,
  value: number,
  parentOf: (key: string) => LayoutParent | undefined = () => undefined,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    if (fields.shape !== SHAPE_FRAME || (fields.inside ?? 0) > 0) {
      continue;
    }

    const now = fields.layout ?? NO_LAYOUT;
    const moreNow = fields.layoutMore ?? '';
    const from = now === NO_LAYOUT ? DEFAULT_LAYOUT : unpackLayout(now);
    const next = changed(from, parseMore(moreNow), property, value);

    if (!next) {
      continue;
    }

    const layout = packLayout(next.layout);
    const layoutMore = formatMore(next.more);

    if (
      (next.layout.mode !== LAYOUT_NONE && !isLayout(layout)) ||
      (layout === now && layoutMore === moreNow)
    ) {
      continue;
    }

    const suits =
      property === 'layoutMode' || property === 'layoutWrap' || property === 'layoutJustify';
    changes.push({
      op: 'update',
      id: target(key),
      fields: {
        ...(layout === now ? {} : { layout }),
        ...(layoutMore === moreNow ? {} : { layoutMore }),
        ...(suits ? suited({ ...fields, layout, layoutMore }, parentOf(key)) : {}),
      },
    });
  }

  return changes;
}

// The sizes of a child given an alignment: its frame's thickness for Fill, and for "as the frame
// says" in one that stretches its children; no more than its own otherwise, if it was filled
function alignedSizes(fields: BrickFields, parent: LayoutParent, align: number): Sizes {
  const across = parent.mode === LAYOUT_ROW ? 'height' : 'width';
  const now = shownSizes(fields, parent);

  if (align === ALIGN_FILL || (align === ALIGN_FRAME && parent.fill)) {
    return { ...now, [across]: SIZING_FILL };
  }

  return now[across] === SIZING_FILL
    ? { ...now, [across]: fields.shape === SHAPE_TEXT ? SIZING_HUG : SIZING_FIXED }
    : now;
}

/**
 * childEdits
 *
 * Args:    bricks: the bricks selected; property: what a child asks of its layout; value: to what
 *          (0 for no bound, OWN_SIDE for the side it has); parentOf: the layout frame a brick is a
 *          child of
 * Returns: one `update` per brick it changes: an alignment for a child of a Column, a Row or a Grid,
 *          with how it is then sized across; the cells taken for a Grid's; a bound for any of them
 *          and for a frame with a layout. None for a stroke nor a locked brick
 */
export function childEdits(
  bricks: readonly Picked[],
  property: ChildProperty,
  value: number,
  parentOf: (key: string) => LayoutParent | undefined,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    const parent = parentOf(key);

    if (fields.shape === SHAPE_STROKE || fields.locked || !inLayout(fields, parent)) {
      continue;
    }

    const more = parseMore(fields.layoutMore);
    let next: LayoutMore;
    let sizes: Partial<BrickFields> | undefined;

    if (property === 'alignSelf') {
      if (!parent || isGraphMode(parent.mode)) {
        continue;
      }

      next = { ...more, align: value === ALIGN_FRAME ? undefined : value };
      const now = shownSizes(fields, parent);
      const wanted = alignedSizes(fields, parent, value);
      sizes =
        wanted.width === now.width && wanted.height === now.height
          ? undefined
          : storedSizes(wanted);
    } else if (property === 'spanColumns' || property === 'spanRows') {
      if (parent?.mode !== LAYOUT_GRID) {
        continue;
      }

      const cells = held(value, 1, MAX_GRID_COLUMNS);
      next = { ...more, [property]: cells === 1 ? undefined : cells };
    } else {
      const own = property.endsWith('Width') ? fields.width : fields.height;
      const side = held(value === OWN_SIDE ? own : value, 0, MAX_BRICK_SIDE);
      next = { ...more, [property]: side === 0 ? undefined : side };
    }

    const layoutMore = formatMore(next);

    if (sizes || layoutMore !== (fields.layoutMore ?? '')) {
      changes.push({ op: 'update', id: target(key), fields: { layoutMore, ...sizes } });
    }
  }

  return changes;
}

/**
 * shownAlign
 *
 * Args:    fields: a child's; parent: its layout frame
 * Returns: its own alignment as it is drawn: Fill only while it takes its frame's thickness, however
 *          that was set (by its alignment or in W's menu), ALIGN_FRAME when it does as the others
 */
export function shownAlign(fields: BrickFields, parent: LayoutParent): number {
  const align = parseMore(fields.layoutMore).align ?? ALIGN_FRAME;
  const across = shownSizes(fields, parent)[parent.mode === LAYOUT_ROW ? 'height' : 'width'];

  if (across === SIZING_FILL) {
    return align === ALIGN_FILL || !parent.fill ? ALIGN_FILL : ALIGN_FRAME;
  }

  return align === ALIGN_FILL ? ALIGN_FRAME : align;
}
