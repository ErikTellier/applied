// The panel of a view (docs/specs/database-behaviour.md, item 7), plainly for now: what it is for, its schema and
// its state, as every block has them. What it reads, its condition, its columns and its rights are step BE3's.
import type { ReactElement } from 'react';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { ViewBlock } from '../../../database/model.js';
import { Section } from '../controls.js';
import { DescriptionSection, StateRow, TextRow } from './parts.js';

/** The panel of a view selected. */
export function ViewPanel({
  desk,
  block: { key, def },
}: {
  desk: DatabaseDesk;
  block: ViewBlock;
}): ReactElement {
  return (
    <>
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      <Section title="View">
        <TextRow
          label="Schema"
          value={def.schema}
          hint="None"
          set={(schema) => {
            desk.setNamed(key, { schema });
          }}
        />
        <StateRow
          value={def.state}
          set={(state) => {
            desk.setNamed(key, { state });
          }}
        />
      </Section>
    </>
  );
}
