// The Shadow section (docs/specs/shadow-and-image-fill.md), Advanced's alone; the effects of
// docs/specs/inspector-looks.md go here.
import type { ReactElement } from 'react';
import { MAX_SHADOW_BLUR, MAX_SHADOW_OFFSET, MIN_SHADOW_OFFSET } from '@applied/contracts/brick';
import type { InspectorState } from '../../board/inspector-state.js';
import { boardPaints, COLOR_ROW } from '../../board/palette-glsl.js';
import { FIRST_PRESET, SHADOW_PRESETS } from '../../board/shadow-edits.js';
import {
  ColourRow,
  IconButton,
  ICONS,
  MenuField,
  NumberField,
  PlusIcon,
  Row,
  Section,
  Spacer,
} from './controls.js';
import { useSimplified } from '../shell/mode.js';
import { type Edit, COLORS } from './shared.js';

/**
 * ShadowSection
 *
 * Args:    state, edit: the panel's
 * Returns: the shadow (docs/specs/shadow-and-image-fill.md, item 1): + alone in its title with
 *          none, which gives the Medium one; else its presets, its colour and opacity with − to
 *          take it away, then its offsets and its blur. Nothing for bricks that take none, nor in
 *          Simplified
 */
export function ShadowSection({
  state,
  edit,
}: {
  state: InspectorState;
  edit: Edit;
}): ReactElement | null {
  const shadow = state.shadow;
  const simplified = useSimplified();

  if (!shadow || simplified) {
    return null;
  }

  const rgba = shadow.color === 'mixed' ? undefined : boardPaints.rgba(COLOR_ROW, shadow.color);
  const preset = SHADOW_PRESETS.findIndex(
    ({ x, y, blur, rgba: colour }) =>
      shadow.x === x && shadow.y === y && shadow.blur === blur && rgba === colour,
  );
  const several = [shadow.x, shadow.y, shadow.blur, shadow.color].includes('mixed');
  const name = several ? 'Mixed' : (SHADOW_PRESETS[preset]?.label ?? 'Custom');

  return (
    <Section
      title="Shadow"
      actions={
        shadow.none ? (
          <IconButton
            label="Add a shadow"
            icon={<PlusIcon />}
            press={() => {
              edit('shadowPreset', FIRST_PRESET);
            }}
          />
        ) : undefined
      }
    >
      {!shadow.none && (
        <>
          <Row>
            <MenuField
              label="Shadow preset"
              value={name}
              face={<span>{name}</span>}
              entries={SHADOW_PRESETS.map(({ label }, index) => ({
                label,
                chosen: preset === index,
                choose: () => {
                  edit('shadowPreset', index);
                },
              }))}
            />
            <Spacer />
          </Row>
          <ColourRow
            label="Shadow colour"
            field="color"
            value={shadow.color}
            hex={
              rgba === undefined
                ? undefined
                : (rgba >>> 8).toString(16).padStart(6, '0').toUpperCase()
            }
            entries={COLORS}
            palette="Colours"
            prefix="Colour"
            set={(paint) => {
              edit('shadowColor', paint);
            }}
            opacity={{
              value: rgba === undefined ? 'mixed' : Math.round(((rgba & 0xff) / 255) * 100),
              set: (percent) => {
                edit('shadowOpacity', percent);
              },
            }}
            remove={{
              label: 'Remove the shadow',
              press: () => {
                edit('shadowNone', true);
              },
            }}
          />
          <Row>
            <NumberField
              label="Shadow X"
              lead="X"
              value={shadow.x}
              min={MIN_SHADOW_OFFSET}
              max={MAX_SHADOW_OFFSET}
              set={(value) => {
                edit('shadowX', value);
              }}
            />
            <NumberField
              label="Shadow Y"
              lead="Y"
              value={shadow.y}
              min={MIN_SHADOW_OFFSET}
              max={MAX_SHADOW_OFFSET}
              set={(value) => {
                edit('shadowY', value);
              }}
            />
            <NumberField
              label="Shadow blur"
              lead={<ICONS.blur />}
              value={shadow.blur}
              min={0}
              max={MAX_SHADOW_BLUR}
              set={(value) => {
                edit('shadowBlur', value);
              }}
            />
          </Row>
        </>
      )}
    </Section>
  );
}
