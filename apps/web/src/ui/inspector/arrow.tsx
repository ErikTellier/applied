// An arrow's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Arrow";
// docs/specs/arrows.md, arrow-heads-and-curves.md): its Path (the routes as icons, Auto route),
// its Ends (two head pickers and the swap), its Stroke (colour, width, style), its Label's size,
// its Free end (Follows its brick, a switch), then Arrange. The width and the label's size stay
// today's presets: a value typed takes the nearest (free values come with
// docs/specs/arrow-free-values.md).
import type { ReactElement } from 'react';
import {
  ARROW_THICK,
  ARROW_THIN,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import { BORDER_WIDTHS, TEXT_SIZES } from '@applied/contracts/brick';
import type { ArrowInspectorState } from '../../board/inspector-state.js';
import { CurvedIcon, ElbowIcon, HeadPicker, StraightIcon } from '../head-picker.js';
import {
  ColourRow,
  IconButton,
  IconChoices,
  ICONS,
  NumberField,
  Row,
  Section,
  Switch,
} from './controls.js';
import { BODY_SIZES, COLORS, nearestIndex, type Edit } from './sections.js';

/** The routes, by value: their names and icons (docs/specs/arrow-heads-and-curves.md). */
export const ROUTES = [
  { label: 'Elbow', value: ROUTE_ELBOW, icon: <ElbowIcon /> },
  { label: 'Straight', value: ROUTE_STRAIGHT, icon: <StraightIcon /> },
  { label: 'Curved', value: ROUTE_CURVED, icon: <CurvedIcon /> },
];

// The arrows' widths in units, by their index (ARROW_THIN, ARROW_THICK)
const WIDTHS = [
  { label: 'Thin', index: ARROW_THIN },
  { label: 'Thick', index: ARROW_THICK },
].map(({ label, index }) => ({ label, index, value: BORDER_WIDTHS[index] ?? 0 }));
const LABEL_SIZES = BODY_SIZES.map((label, index) => ({ label, value: TEXT_SIZES[index] ?? 0 }));

/**
 * ArrowPanel
 *
 * Args:    state: the arrows'; edit: the panel's
 * Returns: an arrow's sections in the canvas's order
 */
export function ArrowPanel({
  state,
  edit,
}: {
  state: ArrowInspectorState;
  edit: Edit;
}): ReactElement {
  const width =
    state.width === 'mixed'
      ? 'mixed'
      : (WIDTHS.find((entry) => entry.index === state.width)?.value ?? 0);

  return (
    <>
      <Section title="Path">
        <Row>
          <IconChoices
            label="Route"
            value={state.route}
            choices={ROUTES}
            choose={(route) => {
              edit('route', route);
            }}
          />
          <IconButton
            label="Auto route"
            icon={<ICONS.autoRoute />}
            tip="Auto route: give the path back to the router"
            press={() => {
              edit('autoRoute', true);
            }}
            disabled={state.shaped ? undefined : 'The router draws this path already'}
          />
        </Row>
      </Section>
      <Section title="Ends">
        <div className="insp-row insp-ends">
          <HeadPicker
            label="Start"
            value={state.start}
            onChoose={(head) => {
              edit('startHead', head);
            }}
          />
          <IconButton
            label="Swap heads"
            icon={<ICONS.swap />}
            press={() => {
              edit('swapHeads', true);
            }}
          />
          <HeadPicker
            label="End"
            value={state.end}
            onChoose={(head) => {
              edit('endHead', head);
            }}
          />
        </div>
      </Section>
      <Section title="Stroke">
        <ColourRow
          label="Colour"
          field="color"
          value={state.color}
          entries={COLORS}
          palette="Colours"
          prefix="Colour"
          set={(paint) => {
            edit('color', paint);
          }}
        />
        <Row>
          <span className="insp-fixed">
            <NumberField
              label="Stroke width"
              lead={<ICONS.strokeWidth />}
              value={width}
              min={WIDTHS[0]?.value ?? 0}
              max={WIDTHS[WIDTHS.length - 1]?.value ?? 0}
              step={0.5}
              presets={WIDTHS}
              set={(value) => {
                const index =
                  WIDTHS[
                    nearestIndex(
                      WIDTHS.map((entry) => entry.value),
                      value,
                    )
                  ]?.index;

                if (index !== undefined) {
                  edit('arrowWidth', index);
                }
              }}
            />
          </span>
          <IconChoices
            label="Stroke style"
            value={state.dashed}
            choices={[
              { label: 'Solid', value: false, icon: <ICONS.solid /> },
              { label: 'Dashed', value: true, icon: <ICONS.dashed /> },
              { label: 'Dotted', value: undefined, icon: <ICONS.dotted /> },
            ]}
            choose={(dashed) => {
              edit('arrowDashed', dashed);
            }}
          />
        </Row>
      </Section>
      <Section title="Label">
        <Row>
          <span className="insp-fixed">
            <NumberField
              label="Label size"
              lead={<ICONS.textSize />}
              value={state.textSize === 'mixed' ? 'mixed' : (TEXT_SIZES[state.textSize] ?? 0)}
              min={TEXT_SIZES[0]}
              max={TEXT_SIZES[BODY_SIZES.length - 1] ?? 0}
              presets={LABEL_SIZES}
              set={(value) => {
                edit(
                  'arrowTextSize',
                  nearestIndex(
                    LABEL_SIZES.map((entry) => entry.value),
                    value,
                  ),
                );
              }}
            />
          </span>
        </Row>
      </Section>
      {state.follows !== undefined && (
        <Section title="Free end">
          <Switch
            label="Follows its brick"
            value={state.follows}
            tip="The free end moves with the anchored one"
            set={(on) => {
              edit('follows', on);
            }}
          />
        </Section>
      )}
    </>
  );
}
