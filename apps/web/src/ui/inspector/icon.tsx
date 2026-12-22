// An icon's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Icon";
// docs/specs/icon-library.md): its Icon (its tile, its name and Replace, for one alone), its
// Colour, its Layout (the ratio lock pressed: an icon stays square), then Arrange.
import type { ReactElement } from 'react';
import { IconsIcon } from '../action-icons.js';
import { useSimplified } from '../shell/mode.js';
import { ColourRow, IconButton, ICONS, Section } from './controls.js';
import { colourOf, LayoutSection, EffectsSection, type PanelProps } from './sections.js';
import { Swatches } from './swatches.js';

/**
 * IconPanel
 *
 * Args:    see PanelProps
 * Returns: an icon's sections in the canvas's order
 */
export function IconPanel({ state, edit, actions }: PanelProps): ReactElement {
  const simplified = useSimplified();
  const colour = colourOf(state.color, edit);

  return (
    <>
      {state.count === 1 && (
        <Section title="Icon">
          <div className="insp-row insp-icon-row">
            <span className="insp-tile" aria-hidden="true">
              <IconsIcon />
            </span>
            <span className="insp-icon-name">{state.name ?? ''}</span>
            <IconButton
              label="Replace icon…"
              icon={<ICONS.replace />}
              press={actions.onReplaceIcon}
            />
          </div>
        </Section>
      )}
      <Section title="Colour">
        {simplified ? <Swatches {...colour} /> : <ColourRow {...colour} />}
      </Section>
      <LayoutSection state={state} edit={edit} />
      <EffectsSection state={state} actions={actions} />
    </>
  );
}
