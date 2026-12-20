// What the inspector's sections share (docs/specs/inspector-figma.md): what their presses call, the
// palettes, the choices they offer and how a colour is edited.
import type { Restyle } from '../../board/style-edits.js';
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  BRICK_COLORS,
  BRICK_TEXT_COLORS,
} from '@applied/contracts/brick';
import type { AlignEdge, DistributeAxis } from '../../board/align.js';
import type { InspectorProperty, PaintedEdit } from '../../board/inspector-edits.js';
import type { Common, InspectorState, PortalAction } from '../../board/inspector-state.js';
import type { StackCommand } from '../../board/stacking.js';
import { type ColourProps, ICONS, type IconChoice, type PaletteEntry } from './controls.js';

/**
 * InspectorActions
 *
 * Usage:  what the inspector's presses call (see Inspector for each).
 */
export interface InspectorActions {
  onEdit: (property: InspectorProperty, value: number | boolean) => void;
  /** A number field's change set on each brick from its own value
   * (docs/specs/variables-and-prefabs.md, item 8). */
  onEditEach?: (property: InspectorProperty, of: (own: number) => number) => void;
  /** The looks past the columns changed (docs/specs/inspector-looks.md). */
  onStyle?: (change: Restyle) => void;
  /** The bricks selected changed in colours that may be new to the board, as their effects are
   * (docs/specs/inspector-looks.md, item 9). */
  onPainted?: (edit: PaintedEdit) => void;
  onMoveToPage: () => void;
  onDelete: () => void;
  onOrder: (command: StackCommand) => void;
  orderable: () => Record<StackCommand, boolean>;
  onGroup?: (action: 'group' | 'ungroup') => void;
  onLock?: () => void;
  onOriginalProportions?: () => void;
  onReplaceIcon?: () => void;
  /** The boxes selected filled with a picture's file (docs/specs/shadow-and-image-fill.md). */
  onPictureFill?: (file: File) => void;
  /** The crop of the picture selected opened on the board (docs/specs/inspector-looks.md). */
  onCrop?: () => void;
  onPortal?: (action: PortalAction) => void;
  onAlign?: (edge: AlignEdge) => void;
  onDistribute?: (axis: DistributeAxis) => void;
  onDone: () => void;
}

/** What sets a property: the panel's onEdit. */
export type Edit = InspectorActions['onEdit'];

/** A panel's props: what the bricks selected have, and what its presses call. */
export interface PanelProps {
  state: InspectorState;
  edit: Edit;
  actions: InspectorActions;
}

/** The fills, in BRICK_FILLS' order: their names, colours and borders (the design's). */
export const FILLS: readonly (PaletteEntry & { name: string })[] = [
  { name: 'white', color: '#FFFFFF', border: '#D5D9DF' },
  { name: 'grey', color: '#ECEEF1', border: '#CDD1D7' },
  { name: 'blue', color: '#DCE8FF', border: '#B6C9EE' },
  { name: 'green', color: '#DDF3E4', border: '#B8DCC4' },
  { name: 'yellow', color: '#FFF1C2', border: '#E8D48F' },
  { name: 'orange', color: '#FFE6D1', border: '#F0C9A4' },
  { name: 'pink', color: '#FDE0E6', border: '#EDBCC7' },
  { name: 'purple', color: '#ECE3FF', border: '#CEBFF0' },
];

/** The colours, in BRICK_COLORS' order: their names and their CSS colours. */
export const COLORS: readonly PaletteEntry[] = [
  'Ink',
  'Grey',
  'Blue',
  'Green',
  'Amber',
  'Orange',
  'Red',
  'Violet',
].map((name, index) => ({
  name,
  color: `#${(BRICK_COLORS[index] ?? 0).toString(16).padStart(6, '0').toUpperCase()}`,
}));

/** The texts' colours, the same names, darker for reading (BRICK_TEXT_COLORS). */
export const TEXT_COLORS: readonly PaletteEntry[] = COLORS.map((entry, index) => ({
  name: entry.name,
  color: `#${(BRICK_TEXT_COLORS[index] ?? 0).toString(16).padStart(6, '0').toUpperCase()}`,
}));

/**
 * colourOf
 *
 * Args:    value: the selection's colour; edit: the panel's
 * Returns: the colour of what has one alone: an icon, an arrow, a pencil's stroke
 */
export const colourOf = (value: Common<number>, edit: Edit): ColourProps => ({
  label: 'Colour',
  field: 'color',
  value,
  entries: COLORS,
  palette: 'Colours',
  prefix: 'Colour',
  set: (paint) => {
    edit('color', paint);
  },
});

/** The body's text sizes, in TEXT_SIZES' order (docs/specs/free-text.md). */
export const BODY_SIZES = ['S', 'M', 'L', 'XL'];

/** The alignments, by value, and their icons. */
export const ALIGNS: readonly IconChoice<number>[] = [
  { label: 'Align left', value: ALIGN_LEFT, icon: <ICONS.alignLeft /> },
  { label: 'Align center', value: ALIGN_CENTER, icon: <ICONS.alignCentre /> },
  { label: 'Align right', value: ALIGN_RIGHT, icon: <ICONS.alignRight /> },
];

// The presets of a field in percents
export const percents = (values: readonly number[]): { label: string; value: number }[] =>
  values.map((value) => ({ label: `${value < 0 ? '−' : ''}${String(Math.abs(value))} %`, value }));

/**
 * nearestIndex
 *
 * Args:    values: a preset's values, by index; value: one typed
 * Returns: the index of the value nearest it: the fields whose values are presets still
 *          (arrows' and strokes' widths) take the one nearest what is typed
 */
export function nearestIndex(values: readonly number[], value: number): number {
  let best = 0;

  values.forEach((preset, index) => {
    if (Math.abs(preset - value) < Math.abs((values[best] ?? 0) - value)) {
      best = index;
    }
  });

  return best;
}
