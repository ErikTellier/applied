// A frame's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Frame"): its Auto layout
// (the seven modes as icons; with one, the gap and the padding as fields in units, their sizes
// behind the chevron, then what the mode uses: a grid's columns, a tree's or layers' direction,
// the children's alignment), its Layout (a frame does not turn), Fill, Stroke, its Title's size
// and colour, then Arrange. The gap and the padding stay today's sizes: a value typed takes the
// nearest (free values come with docs/specs/frame-sizing.md).
import type { ReactElement } from 'react';
import {
  DIRECTION_DOWN,
  DIRECTION_RIGHT,
  GRAPH_GAPS,
  isGraphMode,
  LAYOUT_COLUMN,
  LAYOUT_GAPS,
  LAYOUT_GRID,
  LAYOUT_LAYERS,
  LAYOUT_NONE,
  LAYOUT_PADDINGS,
  LAYOUT_RADIAL,
  LAYOUT_ROW,
  LAYOUT_TREE,
  MAX_LAYOUT_COLUMNS,
  MIN_LAYOUT_COLUMNS,
  unpackLayout,
} from '@applied/contracts/layout';
import type { Common } from '../../board/inspector-state.js';
import {
  AlignEndIcon,
  AlignMiddleIcon,
  AlignStartIcon,
  AlignStretchIcon,
  LayoutColumnIcon,
  LayoutFreeIcon,
  LayoutGridIcon,
  LayoutLayersIcon,
  LayoutRadialIcon,
  LayoutRowIcon,
  LayoutTreeIcon,
} from '../icons.js';
import { IconChoices, ICONS, NumberField, Row, Section, Spacer } from './controls.js';
import {
  FillSection,
  LayoutSection,
  nearestIndex,
  ShadowSection,
  StrokeSection,
  TextSection,
  type Edit,
  type PanelProps,
} from './sections.js';

/** A layout's modes, by value, drawn as what they do (docs/specs/container-layout.md). */
export const LAYOUT_MODES = [
  { label: 'Free', value: LAYOUT_NONE, icon: <LayoutFreeIcon /> },
  { label: 'Column', value: LAYOUT_COLUMN, icon: <LayoutColumnIcon /> },
  { label: 'Row', value: LAYOUT_ROW, icon: <LayoutRowIcon /> },
  { label: 'Grid', value: LAYOUT_GRID, icon: <LayoutGridIcon /> },
  // The graph modes (docs/specs/auto-layout.md, item 14)
  { label: 'Tree', value: LAYOUT_TREE, icon: <LayoutTreeIcon /> },
  { label: 'Layers', value: LAYOUT_LAYERS, icon: <LayoutLayersIcon /> },
  { label: 'Radial', value: LAYOUT_RADIAL, icon: <LayoutRadialIcon /> },
];
const DIRECTIONS = [
  { label: 'Down', value: DIRECTION_DOWN, icon: <ICONS.down /> },
  { label: 'Right', value: DIRECTION_RIGHT, icon: <ICONS.right /> },
];
const CHILDREN = [
  { label: 'Stretch', value: 0, icon: <AlignStretchIcon /> },
  { label: 'Start', value: 1, icon: <AlignStartIcon /> },
  { label: 'Middle', value: 2, icon: <AlignMiddleIcon /> },
  { label: 'End', value: 3, icon: <AlignEndIcon /> },
];
// The sizes' names, the number beside them in the chevron's menu
const GAP_NAMES = ['0', 'S', 'M', 'L', 'XL'];
const GRAPH_GAP_NAMES = ['XS', 'S', 'M', 'L', 'XL'];
const PADDING_NAMES = ['0', 'S', 'M', 'L'];

/**
 * AutoLayoutSection
 *
 * Args:    layout: the frames' packed layout, or 'mixed'; edit: the panel's
 * Returns: the modes as icons, and with one its settings
 */
export function AutoLayoutSection({
  layout,
  edit,
}: {
  layout: Common<number>;
  edit: Edit;
}): ReactElement {
  const shown = layout === 'mixed' ? undefined : unpackLayout(layout);
  const mode = layout === 'mixed' ? 'mixed' : (shown?.mode ?? LAYOUT_NONE);
  const graph = typeof mode === 'number' && isGraphMode(mode);
  const gaps: readonly number[] = graph ? GRAPH_GAPS : LAYOUT_GAPS;
  const gapNames = graph ? GRAPH_GAP_NAMES : GAP_NAMES;

  return (
    <Section title="Auto layout">
      <IconChoices
        label="Layout mode"
        value={mode}
        choices={LAYOUT_MODES}
        choose={(value) => {
          edit('layoutMode', value);
        }}
      />
      {shown && shown.mode !== LAYOUT_NONE && (
        <>
          <Row>
            <NumberField
              label="Gap"
              lead={<ICONS.gap />}
              value={gaps[shown.gap] ?? 0}
              min={gaps[0] ?? 0}
              max={gaps[gaps.length - 1] ?? 0}
              presets={gaps.map((gap, index) => ({ label: gapNames[index] ?? '', value: gap }))}
              set={(gap) => {
                edit('layoutGap', nearestIndex(gaps, gap));
              }}
            />
            <NumberField
              label="Padding"
              lead={<ICONS.padding />}
              value={LAYOUT_PADDINGS[shown.padding] ?? 0}
              min={0}
              max={LAYOUT_PADDINGS[LAYOUT_PADDINGS.length - 1] ?? 0}
              presets={LAYOUT_PADDINGS.map((padding, index) => ({
                label: PADDING_NAMES[index] ?? '',
                value: padding,
              }))}
              set={(padding) => {
                edit('layoutPadding', nearestIndex(LAYOUT_PADDINGS, padding));
              }}
            />
            <Spacer />
          </Row>
          {shown.mode === LAYOUT_GRID && (
            <Row>
              <NumberField
                label="Columns"
                lead={<ICONS.columns />}
                value={shown.columns}
                min={MIN_LAYOUT_COLUMNS}
                max={MAX_LAYOUT_COLUMNS}
                set={(columns) => {
                  edit('layoutColumns', columns);
                }}
              />
              <Spacer />
            </Row>
          )}
          {(shown.mode === LAYOUT_TREE || shown.mode === LAYOUT_LAYERS) && (
            <Row>
              <IconChoices
                label="Direction"
                value={shown.direction}
                choices={DIRECTIONS}
                choose={(direction) => {
                  edit('layoutDirection', direction);
                }}
              />
              <Spacer />
            </Row>
          )}
          {!graph && (
            <Row>
              <IconChoices
                label="Children"
                value={shown.children}
                choices={CHILDREN}
                choose={(children) => {
                  edit('layoutChildren', children);
                }}
              />
              <Spacer />
            </Row>
          )}
        </>
      )}
    </Section>
  );
}

/**
 * FramePanel
 *
 * Args:    see PanelProps
 * Returns: a frame's sections in the canvas's order
 */
export function FramePanel({ state, edit }: PanelProps): ReactElement {
  return (
    <>
      <AutoLayoutSection layout={state.layout} edit={edit} />
      <LayoutSection state={state} edit={edit} turns={false} />
      <FillSection state={state} edit={edit} />
      <StrokeSection state={state} edit={edit} />
      <ShadowSection state={state} edit={edit} />
      <TextSection state={state} edit={edit} title />
    </>
  );
}
