// The Stroke section (docs/specs/stroke-colour.md): a box's border, its colour, width and dashes.
import type { ReactElement } from 'react';
import {
  BORDER_HALVES,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  MAX_BORDER_HALVES,
} from '@applied/contracts/brick';
import type { Common, InspectorState } from '../../board/inspector-state.js';
import {
  ColourRow,
  type ColourProps,
  IconButton,
  IconChoices,
  ICONS,
  MinusIcon,
  NumberField,
  PlusIcon,
  Row,
  Section,
} from './controls.js';
import { useSimplified } from '../shell/mode.js';
import { Swatches } from './swatches.js';
import { type Edit, COLORS } from './shared.js';

/** A box's border widths, presets of its free width (docs/specs/free-values.md). */
export const BORDER_WIDTHS = [
  { label: 'None', value: BORDER_NONE },
  { label: 'Thin', value: BORDER_THIN },
  { label: 'Thick', value: BORDER_THICK },
];

/** The lines' styles the Text section toggles (docs/specs/rich-text.md, item 5); a title line is
 * Ctrl+Alt+1, the menu's headings sizing the whole text. */

/**
 * StrokeSection
 *
 * Args:
 *   - state, edit: the panel's
 *   - styles:  whether its style is offered (solid, dashed; dotted to come)
 *
 * Returns: the border's colour, − beside it taking the border away, its width (any half unit, its
 *          presets behind the chevron) and its style; with none, + alone in its title. Its colour is
 *          its own (docs/specs/stroke-colour.md). In Simplified, its colours as swatches and its style
 */
export function StrokeSection({
  state,
  edit,
  styles = true,
}: {
  state: InspectorState;
  edit: Edit;
  styles?: boolean;
}): ReactElement {
  const none = state.borderWidth === 0;
  const simplified = useSimplified();
  const colour: ColourProps = {
    label: 'Stroke colour',
    field: 'color',
    value: state.strokeColor,
    entries: COLORS,
    palette: 'Colours',
    prefix: 'Colour',
    set: (paint) => {
      edit('strokeColor', paint);
    },
  };
  const remove = {
    label: 'Remove the stroke',
    press: () => {
      edit('borderWidth', 0);
    },
  };

  return (
    <Section
      title="Stroke"
      actions={
        none ? (
          <IconButton
            label="Add a stroke"
            icon={<PlusIcon />}
            press={() => {
              edit('borderWidth', BORDER_HALVES[BORDER_THIN] / 2);
            }}
          />
        ) : simplified ? (
          <IconButton {...remove} icon={<MinusIcon />} />
        ) : undefined
      }
    >
      {!none && (simplified ? <Swatches {...colour} /> : <ColourRow {...colour} remove={remove} />)}
      {!none && (styles || !simplified) && (
        <Row>
          {!simplified && <BorderWidth value={state.borderWidth} edit={edit} />}
          {styles ? (
            <IconChoices
              label="Stroke style"
              value={state.dashed}
              choices={[
                { label: 'Solid', value: false, icon: <ICONS.solid /> },
                { label: 'Dashed', value: true, icon: <ICONS.dashed /> },
                { label: 'Dotted', value: undefined, icon: <ICONS.dotted /> },
              ]}
              choose={(dashed) => {
                edit('dashed', dashed);
              }}
            />
          ) : (
            <span className="insp-grow" />
          )}
        </Row>
      )}
    </Section>
  );
}

// A border's width in units, any half unit up to 12 (docs/specs/free-values.md)
function BorderWidth({ value, edit }: { value: Common<number>; edit: Edit }): ReactElement {
  return (
    <span className="insp-fixed">
      <NumberField
        label="Stroke width"
        lead={<ICONS.strokeWidth />}
        value={value}
        min={0}
        max={MAX_BORDER_HALVES / 2}
        step={0.5}
        presets={BORDER_WIDTHS.map(({ label, value: preset }) => ({
          label,
          value: (BORDER_HALVES[preset] ?? 0) / 2,
        }))}
        set={(width) => {
          edit('borderWidth', width);
        }}
      />
    </span>
  );
}
