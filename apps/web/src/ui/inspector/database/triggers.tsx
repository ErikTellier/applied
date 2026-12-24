// The triggers of a table or a view (docs/specs/database-behaviour.md, item 5): a line each, its name and the changes
// that set it off, by icons; open, what it guarantees, whether it acts before, after or instead, the columns that set it off, its
// condition, its function, which its button goes to. A trigger is above all a sentence about its table: its
// function's code is nowhere.
import { useState, type ReactElement } from 'react';
import {
  fullName,
  functionName,
  type FunctionDef,
  type TriggerDef,
  type TriggerEvent,
} from '@applied/contracts/database';
import { functionOf } from '../../../database/access.js';
import {
  addFunction,
  addTrigger,
  changeTrigger,
  deleteTrigger,
  toggled,
  wordFor,
  type Triggered,
} from '../../../database/behaviour-edits.js';
import type { DatabaseDraft } from '../../../database/draft.js';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel } from '../../../database/model.js';
import {
  IconButton,
  IconChoices,
  MenuField,
  PlusIcon,
  Section,
  Switch,
  type IconChoice,
} from '../controls.js';
import { goToLine } from './access.js';
import { sameLine, type Line } from './open-line.js';
import {
  ChooseRow,
  Glyph,
  Item,
  Labelled,
  Lines,
  Sign,
  StateRow,
  StateSign,
  TextRow,
} from './parts.js';

type Time = 'before' | 'after' | 'instead';

const TIMES: readonly IconChoice<Time>[] = [
  { label: 'Before the change', value: 'before', icon: <Glyph name="before" /> },
  { label: 'After the change', value: 'after', icon: <Glyph name="after" /> },
  { label: 'Instead of the change', value: 'instead', icon: <Glyph name="instead" /> },
];
const timeOf = ({ after, instead }: TriggerDef): Time =>
  instead ? 'instead' : after ? 'after' : 'before';

// The triggers of a table or of a view changed in a draft; whether there was something to change
function changed(
  draft: DatabaseDraft,
  key: string,
  edit: <D extends Triggered>(on: D) => D | undefined,
): boolean {
  const table = draft.table(key);
  const view = draft.viewOf(key);

  if (table) {
    const now = edit(table);

    if (!now || now === table) {
      return false;
    }

    draft.setTable(key, now);
    return true;
  }

  const now = view && edit(view);

  if (!now || now === view) {
    return false;
  }

  draft.setView(key, now);
  return true;
}

const CHANGES: readonly { event: TriggerEvent; label: string; icon: ReactElement }[] = [
  { event: 'insert', label: 'Added', icon: <Glyph name="plus" size={14} /> },
  { event: 'update', label: 'Changed', icon: <Glyph name="pen" size={14} /> },
  { event: 'delete', label: 'Deleted', icon: <Glyph name="trash" size={14} /> },
];
const EVENTS = ['insert', 'update', 'delete', 'truncate'] as const;

/** What sets a trigger off, by icons, the others faint. */
const Events = ({ events }: { events: readonly TriggerEvent[] }): ReactElement => (
  <span className="db-insp-events">
    {/* Before the three, which stay one under the other */}
    {events.includes('truncate') && (
      <span title="Table emptied">
        <Sign name="empty" size={14} />
      </span>
    )}
    {CHANGES.map(({ event, label, icon }) => (
      <span
        key={event}
        className={events.includes(event) ? undefined : 'off'}
        title={events.includes(event) ? `Row ${label.toLowerCase()}` : undefined}
      >
        {icon}
      </span>
    ))}
  </span>
);

/** The section Triggers of the panel of a table or a view; open, toggle: the line open, among all the panel's. */
export function Triggers({
  desk,
  table,
  def,
  model,
  open,
  toggle,
}: {
  desk: DatabaseDesk;
  table: string;
  def: Triggered;
  model: DatabaseModel;
  open: Line | undefined;
  toggle: (line: Line) => void;
}): ReactElement {
  const [adding, setAdding] = useState(false);

  return (
    <Section
      title="Triggers"
      actions={
        <IconButton
          label="Add a trigger"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      {def.triggers.length > 0 && (
        <Lines
          label="triggers"
          of={def.triggers}
          isOpen={({ id }) => sameLine(open, { kind: 'trigger', id })}
        >
          {(trigger) => (
            <Trigger
              key={trigger.id}
              desk={desk}
              table={table}
              def={def}
              model={model}
              trigger={trigger}
              opened={sameLine(open, { kind: 'trigger', id: trigger.id })}
              toggle={() => {
                toggle({ kind: 'trigger', id: trigger.id });
              }}
            />
          )}
        </Lines>
      )}
      {adding && (
        <TextRow
          label="New trigger"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            let made: number | undefined;
            desk.edit(
              (draft) =>
                changed(draft, desk.keyOf(table), (now) => {
                  const added = addTrigger(now, { name });
                  made = added?.id;
                  return added?.table;
                }),
              () => {
                if (made !== undefined) {
                  toggle({ kind: 'trigger', id: made });
                }
              },
            );
          }}
          done={() => {
            setAdding(false);
          }}
        />
      )}
    </Section>
  );
}

function Trigger({
  desk,
  table,
  def,
  model,
  trigger,
  opened,
  toggle,
}: {
  desk: DatabaseDesk;
  table: string;
  def: Triggered;
  model: DatabaseModel;
  trigger: TriggerDef;
  opened: boolean;
  toggle: () => void;
}): ReactElement {
  const { id, name, purpose, events, state } = trigger;
  const change = (fields: Partial<Omit<TriggerDef, 'id'>>): void => {
    desk.edit((draft) =>
      changed(draft, desk.keyOf(table), (now) => changeTrigger(now, id, fields)),
    );
  };
  const of = `trigger ${name}`;
  const isView = def.kind === 'view';
  const called = functionOf(model, trigger);

  return (
    <Item
      name={of}
      tip={purpose === '' ? name : `${name}\n${purpose}`}
      icon={<Glyph name="bolt" size={14} />}
      face={
        <>
          <span className="db-insp-words">{name}</span>
          <StateSign state={state} />
        </>
      }
      said={<Events events={events} />}
      opened={opened}
      toggle={toggle}
      remove={() => {
        desk.edit((draft) => changed(draft, desk.keyOf(table), (now) => deleteTrigger(now, id)));
      }}
      actions={
        <IconButton
          label={called ? `Go to the function ${called.name}` : 'Go to its function'}
          icon={<Sign name="go" />}
          disabled={
            called
              ? undefined
              : trigger.function === ''
                ? 'Its function is not said yet'
                : 'It is not among the functions of the page'
          }
          press={() => {
            if (called) {
              goToLine(desk, { kind: 'function', id: called.id });
            }
          }}
        />
      }
    >
      <TextRow
        label="Description"
        of={of}
        bare
        lines
        tall={purpose !== ''}
        value={purpose}
        hint="What it guarantees"
        set={(said) => {
          change({ purpose: said });
        }}
      />
      <TextRow
        label="Name"
        of={of}
        value={name}
        set={(said) => {
          change({ name: said });
        }}
      />
      <Labelled label="Acts">
        <IconChoices<Time>
          label="Acts"
          value={timeOf(trigger)}
          // Most databases let a trigger act instead of the change on a view alone
          choices={TIMES.filter(({ value }) => value !== 'instead' || isView || trigger.instead)}
          choose={(time) => {
            change({ after: time === 'after', instead: time === 'instead' });
          }}
        />
      </Labelled>
      <Labelled label="On a row">
        <IconChoices<TriggerEvent>
          label="On a row"
          value={undefined}
          choices={CHANGES.map(({ event, label, icon }) => ({ label, value: event, icon }))}
          pressed={({ value }) => value !== undefined && events.includes(value)}
          choose={(event) => {
            change({ events: toggled(EVENTS, events, event) });
          }}
        />
      </Labelled>
      {events.includes('update') && def.columns.length > 0 && (
        <ChooseRow
          label="Columns"
          none="Any"
          all={def.columns.map((column) => ({ value: column.id, name: column.name }))}
          chosen={trigger.columns}
          set={(columns) => {
            change({ columns });
          }}
        />
      )}
      <TextRow
        label="Only when"
        of={of}
        value={trigger.condition}
        hint="Always"
        set={(condition) => {
          change({ condition });
        }}
      />
      <Called desk={desk} table={table} trigger={trigger} called={called} model={model} />
      <Switch
        label="Once for the whole change"
        tip="It acts once, however many rows are changed together"
        value={trigger.statement}
        set={(statement) => {
          change({ statement });
        }}
      />
      {(!isView || events.includes('truncate')) && (
        <Switch
          label="When the table is emptied"
          value={events.includes('truncate')}
          set={() => {
            change({ events: toggled(EVENTS, events, 'truncate') });
          }}
        />
      )}
      <StateRow
        value={state}
        set={(next) => {
          change({ state: next });
        }}
      />
    </Item>
  );
}

// The function it calls, among the page's, those that take nothing first since they alone serve triggers; or
// a new one, made in the same step
function Called({
  desk,
  table,
  trigger,
  called,
  model,
}: {
  desk: DatabaseDesk;
  table: string;
  trigger: TriggerDef;
  called: FunctionDef | undefined;
  model: DatabaseModel;
}): ReactElement {
  const [writing, setWriting] = useState(false);
  const { functions } = model.page;
  const serving = functions.filter(({ takes }) => takes === '');
  const face = called?.name ?? (trigger.function === '' ? 'None yet' : trigger.function);
  const call = (word: string): void => {
    desk.edit((draft) =>
      changed(draft, desk.keyOf(table), (now) =>
        changeTrigger(now, trigger.id, { function: word }),
      ),
    );
  };

  return (
    <Labelled label="Function">
      {writing ? (
        <TextRow
          label="New function"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.edit((draft) => {
              const made = addFunction(draft.page, { name });
              const one = made?.page.functions.find(({ id }) => id === made.id);

              if (!made || !one) {
                return false;
              }

              const word = wordFor(made.page.functions, one);
              draft.setPage(made.page);
              return changed(draft, desk.keyOf(table), (now) =>
                changeTrigger(now, trigger.id, { function: word }),
              );
            });
          }}
          done={() => {
            setWriting(false);
          }}
        />
      ) : (
        <MenuField
          label="Function"
          face={
            <>
              <i className={called ? 'db-insp-field-icon' : 'db-insp-field-icon slip'}>
                <Glyph name="function" size={14} />
              </i>
              <span title={called ? functionName(called) : trigger.function}>{face}</span>
            </>
          }
          value={face}
          entries={[
            ...serving.map((one) => ({
              label: fullName(one),
              icon: <Glyph name="function" size={14} />,
              chosen: one === called,
              choose: () => {
                call(wordFor(functions, one));
              },
            })),
            {
              label: 'New function',
              icon: <PlusIcon />,
              apart: serving.length > 0,
              choose: () => {
                setWriting(true);
              },
            },
          ]}
        />
      )}
    </Labelled>
  );
}
