// A free text's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Free text"): its
// Layout (W set by hand or Auto, following its text; H always its lines'), its Text with its
// colour, then Arrange. A free text has no fill, border nor shape (docs/specs/free-text.md).
import type { ReactElement } from 'react';
import { LayoutSection, TextSection, type PanelProps } from './sections.js';

/**
 * TextPanel
 *
 * Args:    see PanelProps
 * Returns: a free text's sections in the canvas's order
 */
export function TextPanel({ state, edit, actions }: PanelProps): ReactElement {
  return (
    <>
      <LayoutSection state={state} edit={edit} lock={false} />
      <TextSection state={state} edit={edit} onStyle={actions.onStyle} />
    </>
  );
}
