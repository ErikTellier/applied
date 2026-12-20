// A frame's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Frame"): its Auto layout
// (the seven modes as icons; with one, the gap and the padding as fields in units, their sizes
// behind the chevron, then what the mode uses: where a row's children are packed and whether it
// wraps, a grid's columns, a tree's or layers' direction, the children's alignment), its Layout (a
// frame does not turn), Fill, Stroke, its Title's size and colour, then Arrange. A row of settings
// shows only where it does something (docs/specs/layouts-without-limits.md, step 4): the paddings by
// side once asked for or different, the gap between lines once they wrap, the columns' widths behind
// their button. W and H have a menu of how the frame is sized (docs/specs/frame-sizing.md).
import { useCallback, useState, type ReactElement } from 'react';
import { MAX_BRICK_SIDE } from '@applied/contracts/brick';
import {
  columnsOf,
  DIRECTION_DOWN,
  DIRECTION_RIGHT,
  gapOf,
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
  type Layout,
  lineGapOf,
  paddingsOf,
  unpackLayout,
} from '@applied/contracts/layout';
import {
  JUSTIFY_BETWEEN,
  JUSTIFY_END,
  JUSTIFY_MIDDLE,
  JUSTIFY_START,
  type LayoutMore,
  MAX_GRID_COLUMNS,
  MAX_SPACING,
  NO_MORE,
  parseMore,
  TRACK_HUG,
  TRACK_SHARED,
} from '@applied/contracts/layout-more';
import type { Common } from '../../board/inspector-state.js';
import { useSimplified } from '../shell/mode.js';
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
import {
  IconButton,
  IconChoices,
  ICONS,
  NumberField,
  Popover,
  type Preset,
  Row,
  Section,
  Spacer,
} from './controls.js';
import {
  CornerChoices,
  FillSection,
  LayoutSection,
  EffectsSection,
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

// What the paddings' fields are: by side, two a row (docs/specs/layouts-without-limits.md, step 4)
const PAD_ROWS = [
  [
    { label: 'Padding left', side: 'left', property: 'layoutPadLeft', icon: <ICONS.padLeft /> },
    { label: 'Padding right', side: 'right', property: 'layoutPadRight', icon: <ICONS.padRight /> },
  ],
  [
    { label: 'Padding top', side: 'top', property: 'layoutPadTop', icon: <ICONS.padTop /> },
    {
      label: 'Padding bottom',
      side: 'bottom',
      property: 'layoutPadBottom',
      icon: <ICONS.padBottom />,
    },
  ],
] as const;

const JUSTIFIES = [
  { label: 'Pack at the start', value: JUSTIFY_START, icon: <ICONS.packStart /> },
  { label: 'Pack in the middle', value: JUSTIFY_MIDDLE, icon: <ICONS.packMiddle /> },
  { label: 'Pack at the end', value: JUSTIFY_END, icon: <ICONS.packEnd /> },
  { label: 'Space between', value: JUSTIFY_BETWEEN, icon: <ICONS.spaceBetween /> },
];

// The gap's and the line gap's presets, by name
const named = (names: readonly string[], values: readonly number[]): Preset[] =>
  values.map((value, index) => ({ label: names[index] ?? '', value }));

/**
 * AutoLayoutSection
 *
 * Args:    layout: the frames' packed layout, more: what it says past it, or 'mixed'; width: the
 *          frames', for a column's width once it is fixed; edit: the panel's
 * Returns: the modes as icons, and with one its settings: the gap, the padding (by side behind its
 *          button, as from the start when they differ); where a Row's or a Column's children are
 *          packed and whether it wraps, with the gap between its lines; a Grid's columns, their
 *          widths behind a button; a graph's direction; the children's alignment. In Simplified, the
 *          modes, the gap, the padding, a Grid's columns and a graph's direction
 */
export function AutoLayoutSection({
  layout,
  more: moreText,
  width,
  edit,
}: {
  layout: Common<number>;
  more: Common<string>;
  width: Common<number>;
  edit: Edit;
}): ReactElement {
  const simplified = useSimplified();
  const [bySide, setBySide] = useState<boolean | undefined>(undefined);
  const shown = layout === 'mixed' || moreText === 'mixed' ? undefined : unpackLayout(layout);
  const mode = layout === 'mixed' ? 'mixed' : unpackLayout(layout).mode;
  const more = moreText === 'mixed' ? NO_MORE : parseMore(moreText);
  const graph = typeof mode === 'number' && isGraphMode(mode);
  const gaps = graph ? named(GRAPH_GAP_NAMES, GRAPH_GAPS) : named(GAP_NAMES, LAYOUT_GAPS);
  const line = !simplified && (mode === LAYOUT_ROW || mode === LAYOUT_COLUMN);
  const lineGap = shown && (
    <NumberField
      label="Line gap"
      lead={<ICONS.lineGap />}
      value={lineGapOf(shown, more)}
      min={0}
      max={MAX_SPACING}
      presets={gaps}
      set={(gap) => {
        edit('layoutLineGap', gap);
      }}
    />
  );
  const pads = shown && paddingsOf(shown, more);
  const even =
    pads && pads.left === pads.right && pads.left === pads.top && pads.left === pads.bottom;
  const sides = !simplified && (bySide ?? even === false);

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
      {shown && pads && shown.mode !== LAYOUT_NONE && (
        <>
          <Row>
            <NumberField
              label="Gap"
              lead={<ICONS.gap />}
              link="gap"
              value={gapOf(shown, more)}
              min={0}
              max={MAX_SPACING}
              presets={gaps}
              set={(gap) => {
                edit('layoutGap', gap);
              }}
            />
            <NumberField
              label="Padding"
              lead={<ICONS.padding />}
              link="padding"
              value={even ? pads.left : 'mixed'}
              min={0}
              max={MAX_SPACING}
              presets={named(PADDING_NAMES, LAYOUT_PADDINGS)}
              set={(padding) => {
                edit('layoutPadding', padding);
              }}
            />
            {!simplified && (
              <IconButton
                label="Padding by side"
                icon={<ICONS.padSides />}
                pressed={sides}
                press={() => {
                  setBySide(!sides);
                }}
              />
            )}
          </Row>
          {sides &&
            PAD_ROWS.map((row) => (
              <Row key={row[0].side}>
                {row.map(({ label, side, property, icon }) => (
                  <NumberField
                    key={side}
                    label={label}
                    lead={icon}
                    value={pads[side]}
                    min={0}
                    max={MAX_SPACING}
                    set={(padding) => {
                      edit(property, padding);
                    }}
                  />
                ))}
                <Spacer />
              </Row>
            ))}
          {line && (
            <Row>
              <IconChoices
                label="Distribute"
                value={more.justify ?? JUSTIFY_START}
                choices={JUSTIFIES}
                choose={(justify) => {
                  edit('layoutJustify', justify);
                }}
              />
              <IconButton
                label="Wrap"
                icon={<ICONS.wrap />}
                pressed={more.wrap === true}
                press={() => {
                  edit('layoutWrap', more.wrap === true ? 0 : 1);
                }}
              />
            </Row>
          )}
          {line && more.wrap === true && (
            <Row>
              {lineGap}
              <span className="insp-grow" />
              <Spacer />
            </Row>
          )}
          {shown.mode === LAYOUT_GRID && (
            <Row>
              <NumberField
                label="Columns"
                lead={<ICONS.columns />}
                value={columnsOf(shown, more)}
                min={1}
                max={MAX_GRID_COLUMNS}
                set={(columns) => {
                  edit('layoutColumns', columns);
                }}
              />
              {simplified ? <span className="insp-grow" /> : lineGap}
              {!simplified && <ColumnWidths layout={shown} more={more} width={width} edit={edit} />}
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
              {!simplified && <Spacer />}
            </Row>
          )}
          {!graph && !simplified && (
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

// The width a column takes once it is fixed, when the frame's is not known
const SOME_WIDTH = 160;

// A grid's columns one by one, behind a button: each one's width typed, or shared or its contents'
// from its menu
function ColumnWidths({
  layout,
  more,
  width,
  edit,
}: {
  layout: Layout;
  more: LayoutMore;
  width: Common<number>;
  edit: Edit;
}): ReactElement {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const columns = columnsOf(layout, more);
  const pads = paddingsOf(layout, more);
  // An equal part of the frame: a round one to start from
  const part =
    width === 'mixed'
      ? SOME_WIDTH
      : (width - pads.left - pads.right - (columns - 1) * gapOf(layout, more)) / columns;

  return (
    <span ref={setAnchor}>
      <IconButton
        label="Columns, one by one"
        icon={<ICONS.columnList />}
        pressed={open}
        press={() => {
          setOpen(!open);
        }}
      />
      {open && (
        <Popover anchor={anchor} label="Columns, one by one" onClose={close}>
          {Array.from({ length: columns }, (_, column) => {
            const track = more.tracks?.[column] ?? TRACK_SHARED;
            const property = `layoutTrack${String(column)}` as `layoutTrack${number}`;
            const name = `Column ${String(column + 1)} width`;

            return (
              <Row key={column}>
                <span className="insp-track-number">{column + 1}</span>
                <NumberField
                  label={name}
                  lead={<ICONS.largestWidth />}
                  value={track > 0 ? track : Math.max(1, Math.round(part))}
                  min={1}
                  max={MAX_BRICK_SIDE}
                  shown={
                    track === TRACK_SHARED ? 'Shared' : track === TRACK_HUG ? 'Hug' : undefined
                  }
                  tag={track > 0 ? 'Fixed' : undefined}
                  choices={{
                    menu: `${name} menu`,
                    entries: [
                      { label: 'Fixed', value: Math.max(1, Math.round(part)), chosen: track > 0 },
                      { label: 'Shared', value: TRACK_SHARED, chosen: track === TRACK_SHARED },
                      { label: 'Hug contents', value: TRACK_HUG, chosen: track === TRACK_HUG },
                    ].map(({ label, value, chosen }) => ({
                      label,
                      chosen,
                      choose: () => {
                        if (!chosen) {
                          edit(property, value);
                        }
                      },
                    })),
                  }}
                  set={(value) => {
                    edit(property, value);
                  }}
                />
              </Row>
            );
          })}
        </Popover>
      )}
    </span>
  );
}

/**
 * FramePanel
 *
 * Args:    see PanelProps
 * Returns: a frame's sections in the canvas's order; in Simplified, its corners in place of its
 *          Layout
 */
export function FramePanel({ state, edit, actions }: PanelProps): ReactElement {
  const simplified = useSimplified();

  return (
    <>
      <AutoLayoutSection
        layout={state.layout}
        more={state.layoutMore}
        width={state.width}
        edit={edit}
      />
      {simplified && (
        <Section title="Shape">
          <CornerChoices state={state} edit={edit} />
        </Section>
      )}
      <LayoutSection state={state} edit={edit} turns={false} corners />
      <FillSection state={state} edit={edit} />
      <StrokeSection state={state} edit={edit} />
      <EffectsSection state={state} actions={actions} />
      <TextSection state={state} edit={edit} title />
    </>
  );
}
