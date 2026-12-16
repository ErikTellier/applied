// Several elements of different kinds (docs/specs/inspector-figma.md, item 3; the canvas's
// "Several elements"): Align and Distribute first (index.tsx draws it for any selection of two or
// more), then the sections they share: Layout, Fill and Stroke but for free texts alone, Text,
// then Arrange. A setting a brick does not take leaves it as it is (inspector-edits.ts).
import type { ReactElement } from 'react';
import {
  FillSection,
  LayoutSection,
  EffectsSection,
  StrokeSection,
  TextSection,
  type PanelProps,
} from './sections.js';

/**
 * MixedPanel
 *
 * Args:    see PanelProps
 * Returns: the sections the kinds selected share, in the canvas's order
 */
export function MixedPanel({ state, edit, actions }: PanelProps): ReactElement {
  const boxed = !state.texts;

  return (
    <>
      <LayoutSection state={state} edit={edit} />
      {boxed && <FillSection state={state} edit={edit} />}
      {boxed && <StrokeSection state={state} edit={edit} />}
      <EffectsSection state={state} actions={actions} />
      <TextSection state={state} edit={edit} onStyle={actions.onStyle} />
    </>
  );
}
