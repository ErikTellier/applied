// A page card's panel (docs/specs/page-cards-tile.md): Open page for a card alone, its Layout, its
// colour as its Fill, then Arrange.
import type { ReactElement } from 'react';
import { ICONS, Section } from './controls.js';
import { FillSection, LayoutSection, EffectsSection, type PanelProps } from './sections.js';

/**
 * CardPanel
 *
 * Args:    see PanelProps
 * Returns: a card's sections: Open page (alone), Layout, Fill
 */
export function CardPanel({ state, edit, actions }: PanelProps): ReactElement {
  return (
    <>
      {state.portal > 0 && (
        <Section label="Page">
          <button
            type="button"
            className="insp-field insp-button-field"
            title="Open the page"
            onClick={() => {
              actions.onPortal?.('open');
            }}
          >
            <span className="insp-lead" aria-hidden="true">
              <ICONS.openPage />
            </span>
            Open page
          </button>
        </Section>
      )}
      <LayoutSection state={state} edit={edit} />
      <FillSection state={state} edit={edit} />
      <EffectsSection state={state} set={actions.onEffects} />
    </>
  );
}
