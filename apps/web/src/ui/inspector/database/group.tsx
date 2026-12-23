// A group's panel (docs/specs/database-diagram.md, items 8 and 10): its name, what it is for, its colour, its
// state, and the tables and types it holds, a press on one going to it. In the place of a frame's panel, whose layout,
// clip and corners mean nothing for a set of tables.
import type { ReactElement } from 'react';
import { fullName } from '@applied/contracts/database';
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
  const held = [
    { title: 'Tables', blocks: [...model.tables.values()] },
    { title: 'Types', blocks: [...model.types.values()] },
  ].map(({ title, blocks }) => ({ title, blocks: blocks.filter(({ parent }) => parent === key) }));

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
      {held.map(
        ({ title, blocks }) =>
          blocks.length > 0 && (
            <Section key={title} title={`${title} (${String(blocks.length)})`}>
              <div className="db-insp-columns">
                {blocks.map((block) => (
                  <button
                    key={block.key}
                    type="button"
                    title={block.def.purpose}
                    onClick={() => {
                      desk.goTo(block);
                    }}
                  >
                    {fullName(block.def)}
                  </button>
                ))}
              </div>
            </Section>
          ),
      )}
    </>
  );
}
