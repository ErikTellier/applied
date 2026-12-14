// A pencil stroke's panel, and the Pencil's for its next line (docs/specs/inspector-figma.md,
// item 3; the canvas's "Pencil stroke"; docs/specs/pencil.md): its Kind (pen or highlighter, as
// icons), its Stroke (colour and width), then Arrange (none for the Pencil). The width stays
// today's three: a value typed takes the nearest.
import type { ReactElement } from 'react';
import { STROKE_HIGHLIGHTER, STROKE_PEN, STROKE_WIDTHS } from '@applied/contracts/stroke';
import type { Common } from '../../board/inspector-state.js';
import { ColourRow, IconChoices, ICONS, NumberField, Row, Section } from './controls.js';
import { COLORS, nearestIndex, type Edit } from './sections.js';

/** The strokes' widths and kinds, by value (docs/specs/pencil.md). */
export const STROKE_WIDTH_NAMES = ['Thin', 'Medium', 'Thick'];
export const STROKE_KINDS = [
  { label: 'Pen', value: STROKE_PEN, icon: <ICONS.pen /> },
  { label: 'Highlighter', value: STROKE_HIGHLIGHTER, icon: <ICONS.highlighter /> },
];

/**
 * StrokePanel
 *
 * Args:    color, width, kind: the strokes' (or the Pencil's) colour, width's index and kind;
 *          edit: the panel's
 * Returns: a stroke's sections in the canvas's order
 */
export function StrokePanel({
  color,
  width,
  kind,
  edit,
}: {
  color: Common<number>;
  width: Common<number>;
  kind: Common<number>;
  edit: Edit;
}): ReactElement {
  return (
    <>
      <Section title="Kind">
        <IconChoices
          label="Stroke kind"
          value={kind}
          choices={STROKE_KINDS}
          choose={(value) => {
            edit('strokeKind', value);
          }}
        />
      </Section>
      <Section title="Stroke">
        <ColourRow
          label="Colour"
          field="color"
          value={color}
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
              value={width === 'mixed' ? 'mixed' : (STROKE_WIDTHS[width] ?? 0)}
              min={STROKE_WIDTHS[0]}
              max={STROKE_WIDTHS[STROKE_WIDTHS.length - 1] ?? 0}
              presets={STROKE_WIDTH_NAMES.map((label, index) => ({
                label,
                value: STROKE_WIDTHS[index] ?? 0,
              }))}
              set={(value) => {
                edit('strokeWidth', nearestIndex(STROKE_WIDTHS, value));
              }}
            />
          </span>
        </Row>
      </Section>
    </>
  );
}
