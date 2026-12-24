// A group's panel (docs/specs/database-diagram.md, items 8 and 10): its name, its state, its
// colour, its description, and the tables and types it holds, a press on one going to it. In the place of a frame's panel, whose layout,
// clip and corners mean nothing for a set of tables.
import type { ReactElement } from 'react';
import { fullName } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel, GroupBlock } from '../../../database/model.js';
import { Section } from '../controls.js';
import { DescriptionSection, Glyph, StateRow, TextRow } from './parts.js';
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
    { title: 'Views', blocks: [...model.views.values()] },
    { title: 'Types', blocks: [...model.types.values()] },
  ].map(({ title, blocks }) => ({ title, blocks: blocks.filter(({ parent }) => parent === key) }));

  return (
    <>
      <Section title="Group">
        <TextRow
          label="Name"
          value={name}
          set={(said) => {
            desk.setGroup(key, { name: said });
          }}
        />
        <StateRow
          value={def.state}
          set={(state) => {
            desk.setGroup(key, { state });
          }}
        />
        <BlockColour desk={desk} block={group} />
      </Section>
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          desk.setGroup(key, { purpose });
        }}
      />
      {held.map(
        ({ title, blocks }) =>
          blocks.length > 0 && (
            <Section
              key={title}
              title={title}
              actions={<span className="insp-muted">{blocks.length}</span>}
            >
              <ul className="db-insp-list">
                {blocks.map((block) => (
                  <li key={block.key}>
                    <button
                      type="button"
                      className={`db-insp-line${block.def.kind === 'table' || block.def.kind === 'view' ? '' : ' own'}`}
                      title={block.def.purpose === '' ? undefined : block.def.purpose}
                      onClick={() => {
                        desk.goTo(block);
                      }}
                    >
                      <Glyph
                        name={block.def.kind === 'view' ? 'table' : block.def.kind}
                        size={14}
                      />
                      <span className="db-insp-words">{fullName(block.def)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          ),
      )}
    </>
  );
}
