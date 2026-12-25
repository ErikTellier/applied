// A small table's panel (docs/specs/one-simple-app.md, item 22): the fill of the cells chosen and the alignment of
// their columns (of all of them when none is chosen), its texts' size and colour, its lines' colour; then its
// Layout.
import type { ReactElement } from 'react';
import { MAX_TEXT_UNITS, MIN_TEXT_PX, TEXT_SIZES } from '@applied/contracts/brick';
import { ColourRow, IconChoices, ICONS, NumberField, Section } from './controls.js';
import { LayoutSection, type PanelProps } from './sections.js';
import { ALIGNS, BODY_SIZES, COLORS, FILLS, TEXT_COLORS } from './shared.js';

const COLOURS = { palette: 'Colours', prefix: 'Colour' };

/**
 * TablePanel
 *
 * Args:    see PanelProps
 * Returns: a small table's sections; its cells' for a table alone
 */
export function TablePanel({ state, edit }: PanelProps): ReactElement {
  const { cells } = state;

  return (
    <>
      {cells && (
        <Section title="Cells">
          <ColourRow
            {...COLOURS}
            label="Cell fill"
            field="fill"
            value={cells.fill}
            entries={FILLS}
            set={(paint) => {
              edit('cellFill', paint);
            }}
          />
          <IconChoices
            label="Column alignment"
            value={cells.align}
            choices={ALIGNS}
            choose={(align) => {
              edit('cellAlign', align);
            }}
          />
        </Section>
      )}
      <Section title="Text">
        <div className="insp-row insp-row-colour">
          <span className="insp-fixed insp-fixed-small">
            <NumberField
              label="Text size"
              lead={<ICONS.textSize />}
              value={state.textPx}
              min={MIN_TEXT_PX}
              max={MAX_TEXT_UNITS}
              presets={BODY_SIZES.map((label, index) => ({ label, value: TEXT_SIZES[index] ?? 0 }))}
              set={(px) => {
                edit('textPx', px);
              }}
            />
          </span>
          <ColourRow
            {...COLOURS}
            label="Text colour"
            field="color"
            kind="text"
            value={state.textColor}
            entries={TEXT_COLORS}
            set={(paint) => {
              edit('textColor', paint);
            }}
          />
        </div>
      </Section>
      <Section title="Lines">
        <ColourRow
          {...COLOURS}
          label="Lines colour"
          field="color"
          value={state.strokeColor}
          entries={COLORS}
          set={(paint) => {
            edit('strokeColor', paint);
          }}
        />
      </Section>
      <LayoutSection state={state} edit={edit} lock={false} turns={false} />
    </>
  );
}
