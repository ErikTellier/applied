// What the panel of a database page has of its own when nothing is selected (docs/specs/database-diagram.md,
// items 12, 15 and 17, step DB6): how much of the tables is shown, what is planned alone or what is to go,
// Arrange; then what its database has that is no block, its roles, its functions, its schemas and its
// extensions (behaviour.tsx). What may be a slip is said on its object, and listed by the search, "to check"
// (docs/specs/one-simple-app.md, item 8).
import { useState, type ReactElement } from 'react';
import type { DatabaseDesk, DeskState } from '../../../database/editing/desk.js';
import type { Shown } from '../../../database/states.js';
import { IconChoices, Section, type IconChoice } from '../controls.js';
import { BehaviourSections } from './behaviour.js';
import { Glyph, Labelled, levels } from './parts.js';
import './panel.css';

const LEVELS = levels('Names alone');

type Only = Shown | 'everything';

const ONLY: readonly IconChoice<Only>[] = [
  { label: 'All of them', value: 'everything', icon: <Glyph name="everything" /> },
  { label: 'What is planned', value: 'planned', icon: <Glyph name="planned" /> },
  { label: 'What goes away', value: 'remove', icon: <Glyph name="remove" /> },
];

/**
 * DatabasePageSections
 *
 * Args:    desk; state: the desk's
 * Returns: the section Tables, then those of what is no block
 */
export function DatabasePageSections({
  desk,
  state,
}: {
  desk: DatabaseDesk;
  state: DeskState;
}): ReactElement {
  const { model, states, only } = state;
  const [arranging, setArranging] = useState(false);

  return (
    <>
      <Section title="Tables">
        <Labelled label="Shows">
          <IconChoices
            label="Shows"
            value={model.level}
            choices={LEVELS}
            choose={(level) => {
              desk.setLevel(level);
            }}
          />
        </Labelled>
        {/* A page where nothing is to come nor to go has nothing to choose */}
        {(states.planned + states.remove > 0 || only !== undefined) && (
          <Labelled label="Only">
            <IconChoices<Only>
              label="Only"
              value={only ?? 'everything'}
              choices={ONLY}
              choose={(shown) => {
                desk.showOnly(shown === 'everything' ? undefined : shown);
              }}
            />
          </Labelled>
        )}
        <button
          type="button"
          className="insp-text-button db-insp-wide"
          title="Arrange the tables by their relations"
          disabled={arranging}
          onClick={() => {
            setArranging(true);
            void desk.arrange().finally(() => {
              setArranging(false);
            });
          }}
        >
          <Glyph name="arrange" size={15} />
          Arrange
        </button>
      </Section>
      <BehaviourSections key={desk.pageId} desk={desk} model={model} page={desk.pageId} />
    </>
  );
}
