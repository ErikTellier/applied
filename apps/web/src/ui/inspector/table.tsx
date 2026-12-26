// A small table's panel (docs/specs/one-simple-app.md, item 22): the fill of the cells chosen and the alignment of
// their columns (of all of them when none is chosen), its texts' size and colour, its lines' colour; then its
// Layout. Each section is drawn in the card of its bar's button too (object-bar.tsx).
import type { ReactElement } from 'react';
import { MAX_TEXT_UNITS, MIN_TEXT_PX, TEXT_SIZES } from '@applied/contracts/brick';
import type { InspectorState } from '../../board/inspector-state.js';
import { IconChoices, ICONS, NumberField, Row, Section } from './controls.js';
import { LayoutSection, type PanelProps } from './sections.js';
import { ALIGNS, BODY_SIZES, COLORS, type Edit, FILLS, TEXT_COLORS } from './shared.js';
import { Swatches } from './swatches.js';

const PALETTE = { palette: 'Colours' };

/**
 * TableCells
 *
 * Args:    cells: what the cells chosen have; edit: the panel's
 * Returns: their fill and their columns' alignment
 */
export function TableCells({
  cells,
  edit,
}: {
  cells: NonNullable<InspectorState['cells']>;
  edit: Edit;
}): ReactElement {
  return (
    <Section title="Cells">
      <Swatches
        {...PALETTE}
        label="Cell fill"
        prefix="Cell fill"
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
  );
}

/**
 * TableText
 *
 * Args:    state: the tables chosen; edit: the panel's
 * Returns: the size and the colour of their words
 */
export function TableText({ state, edit }: { state: InspectorState; edit: Edit }): ReactElement {
  return (
    <Section title="Text">
      <Row>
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
      </Row>
      <Swatches
        {...PALETTE}
        label="Text colour"
        prefix="Text"
        field="color"
        kind="text"
        value={state.textColor}
        entries={TEXT_COLORS}
        tries="textColor"
        set={(paint) => {
          edit('textColor', paint);
        }}
      />
    </Section>
  );
}

/**
 * TableLines
 *
 * Args:    state: the tables chosen; edit: the panel's
 * Returns: the colour of their lines and their outline
 */
export function TableLines({ state, edit }: { state: InspectorState; edit: Edit }): ReactElement {
  return (
    <Section title="Lines">
      <Swatches
        {...PALETTE}
        label="Lines colour"
        prefix="Lines"
        field="color"
        value={state.strokeColor}
        entries={COLORS}
        tries="strokeColor"
        set={(paint) => {
          edit('strokeColor', paint);
        }}
      />
    </Section>
  );
}

/**
 * TablePanel
 *
 * Args:    see PanelProps
 * Returns: a small table's sections; its cells' for a table alone
 */
export function TablePanel({ state, edit }: PanelProps): ReactElement {
  return (
    <>
      {state.cells && <TableCells cells={state.cells} edit={edit} />}
      <TableText state={state} edit={edit} />
      <TableLines state={state} edit={edit} />
      <LayoutSection state={state} edit={edit} lock={false} turns={false} />
    </>
  );
}
