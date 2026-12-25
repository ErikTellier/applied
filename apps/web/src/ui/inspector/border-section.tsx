// The Stroke section (docs/specs/stroke-colour.md): a box's border, its colour, width and dashes.
import type { ReactElement } from 'react';
import {
  BORDER_HALVES,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  MAX_BORDER_HALVES,
} from '@applied/contracts/brick';
import {
  ALL_SIDES,
  SIDE_BOTTOM,
  SIDE_LEFT,
  SIDE_RIGHT,
  SIDE_TOP,
} from '@applied/contracts/style-more';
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
  Spacer,
  type IconChoice,
} from './controls.js';
import { SIDE_ICONS } from './look-icons.js';
import { eachOf, useEditEach, useRestyle } from './restyle.js';
import { useShown } from './settings.js';
import { Swatches } from './swatches.js';
import { type Edit, COLORS } from './shared.js';

/** A box's border widths, presets of its free width (docs/specs/free-values.md). */
const BORDER_WIDTHS = [
  { label: 'None', value: BORDER_NONE },
  { label: 'Thin', value: BORDER_THIN },
  { label: 'Thick', value: BORDER_THICK },
];

// The sides it is drawn on (docs/specs/inspector-looks.md, item 7)
const SIDES: readonly IconChoice<number>[] = [
  { label: 'Top side', value: SIDE_TOP },
  { label: 'Right side', value: SIDE_RIGHT },
  { label: 'Bottom side', value: SIDE_BOTTOM },
  { label: 'Left side', value: SIDE_LEFT },
].map((side, i) => ({ ...side, icon: SIDE_ICONS[i] ?? <></> }));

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
 *          its own (docs/specs/stroke-colour.md). Its colours are swatches until its code is asked for.
 *          Under it, a rectangle's or a frame's sides, pressed when drawn
 */
export function StrokeSection({
  state,
  edit,
  styles = true,
}: {
  state: InspectorState;
  edit: Edit;
  styles?: boolean;
}): ReactElement | null {
  const none = state.borderWidth === 0;
  const shows = useShown();
  const restyle = useRestyle();
  const sides = state.looks?.sides;
  const colour: ColourProps = {
    label: 'Stroke colour',
    field: 'color',
    value: state.strokeColor,
    entries: COLORS,
    palette: 'Colours',
    prefix: 'Colour',
    tries: 'strokeColor',
    set: (paint) => {
      edit('strokeColor', paint);
    },
  };
  const code = shows('strokeCode');
  const width = shows('strokeWidth');
  const remove = {
    label: 'Remove the stroke',
    press: () => {
      edit('borderWidth', 0);
    },
  };

  // One taken away has no section: it is asked for
  if (none && !shows('stroke')) {
    return null;
  }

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
        ) : !code ? (
          <IconButton {...remove} icon={<MinusIcon />} />
        ) : undefined
      }
    >
      {!none && (code ? <ColourRow {...colour} remove={remove} /> : <Swatches {...colour} />)}
      {!none && (styles || width) && (
        <Row>
          {width && <BorderWidth value={state.borderWidth} edit={edit} />}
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
      {!none && shows('strokeSides') && sides !== undefined && (
        <Row>
          <IconChoices
            label="Stroke sides"
            value={sides}
            choices={SIDES}
            pressed={({ value }) => sides !== 'mixed' && (sides & (value ?? 0)) !== 0}
            choose={(side) => {
              if (sides === side) {
                // The last one gone, there is no stroke
                remove.press();
              } else {
                restyle((style) => {
                  const now = style.sides ?? ALL_SIDES;
                  return {
                    style: { ...style, sides: sides === 'mixed' ? now | side : now ^ side },
                  };
                });
              }
            }}
          />
          <Spacer />
        </Row>
      )}
    </Section>
  );
}

// A border's width in units, any half unit up to 12 (docs/specs/free-values.md)
function BorderWidth({ value, edit }: { value: Common<number>; edit: Edit }): ReactElement {
  const editEach = useEditEach();

  return (
    <span className="insp-fixed">
      <NumberField
        label="Stroke width"
        lead={<ICONS.strokeWidth />}
        link="borderWidth"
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
        each={eachOf(editEach, 'borderWidth')}
      />
    </span>
  );
}
