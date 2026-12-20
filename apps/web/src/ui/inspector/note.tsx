// A note's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Note"): its Layout, its
// Fill (its colours as dots, then the row), its Stroke and Text, then Arrange. A note keeps its
// shape: no Shape section.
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
 * NotePanel
 *
 * Args:    see PanelProps
 * Returns: a note's sections in the canvas's order
 */
export function NotePanel({ state, edit, actions }: PanelProps): ReactElement {
  return (
    <>
      <LayoutSection state={state} edit={edit} />
      <FillSection state={state} edit={edit} dots />
      <StrokeSection state={state} edit={edit} />
      <EffectsSection state={state} actions={actions} />
      <TextSection state={state} edit={edit} onStyle={actions.onStyle} />
    </>
  );
}
