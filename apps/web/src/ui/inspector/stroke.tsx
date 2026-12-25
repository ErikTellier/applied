// A pencil stroke's panel, and the Pencil's for its next line (docs/specs/inspector-figma.md,
// item 3; the canvas's "Pencil stroke"; docs/specs/pencil.md): its Kind (pen or highlighter, as
// icons), its Stroke (colour and width), then Arrange (none for the Pencil). The width is
// one of three.
import type { ReactElement } from 'react';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import type { Common } from '../../board/inspector-state.js';
import { ColourRow, IconChoices, ICONS, LineWeight, Section } from './controls.js';
import { colourOf, type Edit } from './sections.js';
import { useShown } from './settings.js';
import { Swatches } from './swatches.js';

/** The strokes' widths and kinds, by value (docs/specs/pencil.md). */
const STROKE_WIDTH_NAMES = ['Thin', 'Medium', 'Thick'];
const STROKE_KINDS = [
  { label: 'Pen', value: STROKE_PEN, icon: <ICONS.pen /> },
  { label: 'Highlighter', value: STROKE_HIGHLIGHTER, icon: <ICONS.highlighter /> },
];

// The widths, by eye
const THICKNESSES = [1.2, 2.4, 4].map((drawn, value) => ({
  label: STROKE_WIDTH_NAMES[value] ?? '',
  value,
  icon: <LineWeight width={drawn} />,
}));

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
  const shows = useShown();
  const paint = colourOf(color, edit);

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
        {shows('colourCode') ? <ColourRow {...paint} /> : <Swatches {...paint} />}
        <IconChoices
          label="Stroke width"
          value={width}
          choices={THICKNESSES}
          choose={(value) => {
            edit('strokeWidth', value);
          }}
        />
      </Section>
    </>
  );
}
