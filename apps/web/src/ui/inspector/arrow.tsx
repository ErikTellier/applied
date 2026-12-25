// An arrow's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Arrow";
// docs/specs/arrows.md, arrow-heads-and-curves.md): its Path (the routes as icons, Auto route),
// its Ends (two head pickers and the swap), its Stroke (colour, width, style), its Label's size,
// its Free end (Follows its brick, a switch), then Arrange. The width and the label's size take any
// value (docs/specs/arrow-free-values.md), their presets behind the chevron; the line's colour,
// with its opacity, is its heads' and its label's too.
import type { ReactElement } from 'react';
import {
  ARROW_THICK,
  ARROW_THIN,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import {
  BORDER_WIDTHS,
  MAX_BORDER_HALVES,
  MAX_TEXT_UNITS,
  MIN_TEXT_PX,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import { LINE_DASHED, LINE_DOTTED, LINE_SOLID } from '../../board/arrows.js';
import type { ArrowInspectorState } from '../../board/inspector-state.js';
import { CurvedIcon, ElbowIcon, HeadPicker, StraightIcon } from '../head-picker.js';
import {
  ColourRow,
  IconButton,
  IconChoices,
  ICONS,
  LineWeight,
  NumberField,
  Row,
  Section,
  Switch,
} from './controls.js';
import { BODY_SIZES, colourOf, type Edit } from './sections.js';
import { useShown } from './settings.js';
import { Swatches } from './swatches.js';

/** The routes, by value: their names and icons (docs/specs/arrow-heads-and-curves.md). */
const ROUTES = [
  { label: 'Elbow', value: ROUTE_ELBOW, icon: <ElbowIcon /> },
  { label: 'Straight', value: ROUTE_STRAIGHT, icon: <StraightIcon /> },
  { label: 'Curved', value: ROUTE_CURVED, icon: <CurvedIcon /> },
];

// The width's presets, in units, and its smallest value
const WIDTHS = [
  { label: 'Thin', value: BORDER_WIDTHS[ARROW_THIN] },
  { label: 'Thick', value: BORDER_WIDTHS[ARROW_THICK] },
];
const MIN_WIDTH = 0.5;
// The same two, by eye
const THICKNESSES = [
  { label: 'Thin', value: BORDER_WIDTHS[ARROW_THIN], icon: <LineWeight width={1.4} /> },
  { label: 'Thick', value: BORDER_WIDTHS[ARROW_THICK], icon: <LineWeight width={3} /> },
];
const LABEL_SIZES = BODY_SIZES.map((label, index) => ({ label, value: TEXT_SIZES[index] ?? 0 }));

interface ArrowProps {
  state: ArrowInspectorState;
  edit: Edit;
}

/** An arrow's path and its two ends. */
export function ArrowPath({ state, edit }: ArrowProps): ReactElement {
  const shows = useShown();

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
          {shows('autoRoute') && (
            <IconButton
              label="Auto route"
              icon={<ICONS.autoRoute />}
              tip="Auto route: give the path back to the router"
              press={() => {
                edit('autoRoute', true);
              }}
              disabled={state.shaped ? undefined : 'The router draws this path already'}
            />
          )}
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
    </>
  );
}

/** An arrow's colour, its width and its dashes. */
export function ArrowStroke({ state, edit }: ArrowProps): ReactElement {
  const shows = useShown();
  const colour = colourOf(state.color, edit);

  return (
    <Section title="Stroke">
      {shows('colourCode') ? <ColourRow {...colour} /> : <Swatches {...colour} />}
      <Row>
        {!shows('arrowWidth') ? (
          <span className="insp-fixed">
            <IconChoices
              label="Stroke width"
              value={state.width}
              choices={THICKNESSES}
              choose={(value) => {
                edit('arrowWidth', value);
              }}
            />
          </span>
        ) : (
          <span className="insp-fixed">
            <NumberField
              label="Stroke width"
              lead={<ICONS.strokeWidth />}
              value={state.width}
              min={MIN_WIDTH}
              max={MAX_BORDER_HALVES / 2}
              step={0.5}
              presets={WIDTHS}
              set={(value) => {
                edit('arrowWidth', value);
              }}
            />
          </span>
        )}
        <IconChoices
          label="Stroke style"
          value={state.dashed}
          choices={[
            { label: 'Solid', value: LINE_SOLID, icon: <ICONS.solid /> },
            { label: 'Dashed', value: LINE_DASHED, icon: <ICONS.dashed /> },
            { label: 'Dotted', value: LINE_DOTTED, icon: <ICONS.dotted /> },
          ]}
          choose={(dashed) => {
            edit('arrowDashed', dashed);
          }}
        />
      </Row>
    </Section>
  );
}

/**
 * ArrowPanel
 *
 * Args:    state: the arrows'; edit: the panel's
 * Returns: an arrow's sections in the canvas's order: its path, its ends and its stroke, thin or thick,
 *          then what is used or asked for
 */
export function ArrowPanel({ state, edit }: ArrowProps): ReactElement {
  const shows = useShown();

  return (
    <>
      <ArrowPath state={state} edit={edit} />
      <ArrowStroke state={state} edit={edit} />
      {shows('label') && (
        <Section title="Label">
          <Row>
            <span className="insp-fixed">
              <NumberField
                label="Label size"
                lead={<ICONS.textSize />}
                value={state.textPx}
                min={MIN_TEXT_PX}
                max={MAX_TEXT_UNITS}
                presets={LABEL_SIZES}
                set={(value) => {
                  edit('arrowTextPx', value);
                }}
              />
            </span>
          </Row>
        </Section>
      )}
      {shows('follows') && state.follows !== undefined && (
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
