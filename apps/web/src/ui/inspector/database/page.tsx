// What the panel of a database page has of its own when nothing is selected (docs/specs/database-diagram.md,
// items 12, 15, 17 and 18, step DB6): how much of the tables is shown, what is planned alone or what is to
// go, Arrange; then what may be a slip, each line going to its place. What is only not described yet is folded
// under them: a real page may have hundreds. Then what its database has that is no block, its roles, its functions,
// its schemas and its extensions (behaviour.tsx).
import { useState, type ReactElement } from 'react';
import type { PageMark } from '../../../api/database.js';
import type { DatabaseDesk, DeskState } from '../../../database/editing/desk.js';
import type { Shown } from '../../../database/states.js';
import { functionAt } from '@applied/contracts/database';
import { keyOf } from '../../../board/live-layer.js';
import type { IconName } from '../../../database/icons.js';
import type { DatabaseModel } from '../../../database/model.js';
import { sameName } from '../../../database/table-edits.js';
import { IconChoices, Section, type IconChoice } from '../controls.js';
import { BehaviourSections } from './behaviour.js';
import { askLine, type Line as OpenLine } from './open-line.js';
import { Glyph, Labelled, levels } from './parts.js';
import './panel.css';

const LEVELS = levels('Names alone');

type Only = Shown | 'everything';

const ONLY: readonly IconChoice<Only>[] = [
  { label: 'All of them', value: 'everything', icon: <Glyph name="everything" /> },
  { label: 'What is planned', value: 'planned', icon: <Glyph name="planned" /> },
  { label: 'What goes away', value: 'remove', icon: <Glyph name="remove" /> },
];

// What each rule finds, in a word: the whole sentence is in the tooltip
const RULES: Readonly<Record<string, string>> = {
  sameName: 'same name',
  noKey: 'no key',
  noType: 'no type',
  typesDiffer: 'types differ',
  notThere: 'not there',
  filterOff: 'filter off',
  noRule: 'no rule',
  notFiltered: 'rows not filtered',
};

// What is only not described yet, folded
const UNSAID = 'noPurpose';

/**
 * DatabasePageSections
 *
 * Args:    desk; state: the desk's
 * Returns: the sections Tables, To check, only when there is something to, then those of what is no block
 */
export function DatabasePageSections({
  desk,
  state,
}: {
  desk: DatabaseDesk;
  state: DeskState;
}): ReactElement {
  const { model, marks, states, only } = state;
  const [arranging, setArranging] = useState(false);
  const [unsaid, setUnsaid] = useState(false);
  // A table left without the filter is a guess, not underlined on the board, but the slip that costs the most
  const slips = marks.filter(({ rule }) => rule !== UNSAID);
  const others = marks.filter(({ rule }) => rule === UNSAID);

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
      {marks.length > 0 && (
        <Section
          title="To check"
          actions={slips.length > 0 && <span className="insp-muted">{slips.length}</span>}
        >
          <ul className="db-insp-list" aria-label="To check">
            {slips.map((mark) => (
              <Line key={mark.text} desk={desk} model={model} mark={mark} />
            ))}
            {others.length > 0 && (
              <li>
                <button
                  type="button"
                  className="db-insp-line"
                  aria-expanded={unsaid}
                  onClick={() => {
                    setUnsaid(!unsaid);
                  }}
                >
                  <Glyph name="text" size={14} />
                  <span className="db-insp-words">Not described</span>
                  <span className="db-insp-said">{others.length}</span>
                </button>
              </li>
            )}
            {unsaid &&
              others.map((mark) => <Line key={mark.text} desk={desk} model={model} mark={mark} />)}
          </ul>
        </Section>
      )}
      <BehaviourSections key={desk.pageId} desk={desk} model={model} page={desk.pageId} />
    </>
  );
}

// The line of the panels a mark is about, when it has no place of its own on the board: a role or a function of
// the page, a trigger of its table or its view, a rule of its table
function lineOf(mark: PageMark, model: DatabaseModel): OpenLine | undefined {
  const { name = '', brick } = mark;
  const { roles, functions } = model.page;

  if (name === '') {
    return undefined;
  }

  if (brick !== undefined) {
    const table = model.tables.get(keyOf(brick))?.def;
    const def = table ?? model.views.get(keyOf(brick))?.def;
    const trigger = def?.triggers.find((one) => sameName(one.name, name));
    const policy = table?.policies.find((one) => sameName(one.name, name));
    return trigger
      ? { kind: 'trigger', id: trigger.id }
      : policy && { kind: 'policy', id: policy.id };
  }

  const role = roles.find((one) => sameName(one.name, name));
  const called = functions[functionAt(name, functions)];
  return role ? { kind: 'role', id: role.id } : called && { kind: 'function', id: called.id };
}

const SIGNS: Partial<Record<OpenLine['kind'], IconName>> = {
  trigger: 'bolt',
  policy: 'shield',
  role: 'role',
  function: 'function',
};
const ROWS: ReadonlySet<string> = new Set(['filterOff', 'noRule', 'notFiltered']);

// A line: what it is on, what is found of it
function Line({
  desk,
  model,
  mark,
}: {
  desk: DatabaseDesk;
  model: DatabaseModel;
  mark: PageMark;
}): ReactElement {
  const line = lineOf(mark, model);
  const icon = ROWS.has(mark.rule) ? 'shield' : line && SIGNS[line.kind];

  return (
    <li>
      <button
        type="button"
        className={mark.rule === UNSAID ? 'db-insp-line' : 'db-insp-line slip'}
        title={mark.text}
        aria-label={mark.text}
        onClick={() => {
          if (line) {
            askLine(
              line,
              mark.brick === undefined ? { page: desk.pageId } : { block: keyOf(mark.brick) },
            );
          }

          desk.goToMark(mark);
        }}
      >
        <Glyph name={icon ?? (mark.rule === UNSAID ? 'table' : 'slip')} size={14} />
        <span className="db-insp-words">{desk.nameOfMark(mark)}</span>
        {mark.rule !== UNSAID && <span className="db-insp-said">{RULES[mark.rule] ?? ''}</span>}
      </button>
    </li>
  );
}
