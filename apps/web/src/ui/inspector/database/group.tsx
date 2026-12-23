// A group's panel (docs/specs/database-diagram.md, items 8 and 10): its name, what it is for, its colour, its
// state, and the tables it holds, a press on one going to it. In the place of a frame's panel, whose layout,
// clip and corners mean nothing for a set of tables.
import type { ReactElement } from 'react';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel, GroupBlock } from '../../../database/model.js';
import { Section } from '../controls.js';
import { PurposeSection, StateSection, TextRow } from './parts.js';
import { BlockColour } from './table.js';

/** The panel of a group selected. */
export function GroupPanel({
  desk,
  group,
  model,
}: {
  desk: DatabaseDesk;
  group: GroupBlock;
  model: DatabaseModel;
}): ReactElement {
  const { key, def, name } = group;
  const tables = [...model.tables.values()].filter(({ parent }) => parent === key);

  return (
    <>
      <PurposeSection
        value={def.purpose}
        set={(purpose) => {
          desk.setGroup(key, { purpose });
        }}
      />
      <Section title="Group">
        <TextRow
          label="Name"
          value={name}
          set={(said) => {
            desk.setGroup(key, { name: said });
          }}
        />
        <BlockColour desk={desk} block={group} />
      </Section>
      <StateSection
        value={def.state}
        set={(state) => {
          desk.setGroup(key, { state });
        }}
      />
      {tables.length > 0 && (
        <Section title={`Tables (${String(tables.length)})`}>
          <div className="db-insp-columns">
            {tables.map((table) => (
              <button
                key={table.key}
                type="button"
                title={table.def.purpose}
                onClick={() => {
                  desk.goTo(table);
                }}
              >
                {table.def.schema === '' ? table.def.name : `${table.def.schema}.${table.def.name}`}
              </button>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
