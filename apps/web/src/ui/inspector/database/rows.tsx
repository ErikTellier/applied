// Which rows of a table each role may see (docs/specs/database-behaviour.md, item 6): whether they are filtered
// by role, for the table's owner too, and by which rules. A rule is a sentence, the roles and the actions it is
// for, and the condition of the rows it lets through, kept as it is written.
import { useState, type ReactElement } from 'react';
import {
  EVERYONE,
  POLICY_ACTIONS,
  type PolicyAction,
  type PolicyDef,
  type TableDef,
} from '@applied/contracts/database';
import {
  addPolicy,
  changePolicy,
  deletePolicy,
  policyActions,
  setFilter,
} from '../../../database/behaviour-edits.js';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel } from '../../../database/model.js';
import { sameName } from '../../../database/table-edits.js';
import { IconButton, IconChoices, PlusIcon, Section, Switch } from '../controls.js';
import { ROW_ACTIONS } from './access.js';
import { sameLine, type Line } from './open-line.js';
import { ChooseRow, Glyph, Item, Labelled, Lines, StateRow, StateSign, TextRow } from './parts.js';

const TO = ROW_ACTIONS.flatMap(({ action, label, icon }) => {
  const value = POLICY_ACTIONS.find((one) => one === action);
  return value ? [{ label, value, icon }] : [];
});

/** The section Rows of a table's panel; open, toggle: the line open, among all the panel's. */
export function Rows({
  desk,
  table,
  def,
  model,
  open,
  toggle,
}: {
  desk: DatabaseDesk;
  table: string;
  def: TableDef;
  model: DatabaseModel;
  open: Line | undefined;
  toggle: (line: Line) => void;
}): ReactElement {
  const [adding, setAdding] = useState(false);

  return (
    <Section
      title="Rows"
      actions={
        <IconButton
          label="Add a rule on the rows"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      <Switch
        label="Filtered by role"
        tip="Each role reads only the rows a rule lets it read"
        value={def.filtered}
        set={(filtered) => {
          desk.setTable(table, (now) => setFilter(now, filtered));
        }}
      />
      {def.filtered && (
        <Switch
          label="The owner too"
          tip="The rules hold for the table's owner as well"
          value={def.forced}
          set={(forced) => {
            desk.setTable(table, (now) => setFilter(now, now.filtered, forced));
          }}
        />
      )}
      {def.policies.length > 0 && (
        <Lines
          label="rules"
          of={def.policies}
          isOpen={({ id }) => sameLine(open, { kind: 'policy', id })}
        >
          {(policy) => (
            <Policy
              key={policy.id}
              desk={desk}
              table={table}
              model={model}
              policy={policy}
              opened={sameLine(open, { kind: 'policy', id: policy.id })}
              toggle={() => {
                toggle({ kind: 'policy', id: policy.id });
              }}
            />
          )}
        </Lines>
      )}
      {adding && (
        <TextRow
          label="New rule on the rows"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            let made: number | undefined;
            desk.edit(
              (draft) => {
                const key = desk.keyOf(table);
                const now = draft.table(key);
                const added = now && addPolicy(now, { name });

                if (!added) {
                  return false;
                }

                made = added.id;
                draft.setTable(key, added.table);
                return true;
              },
              () => {
                if (made !== undefined) {
                  toggle({ kind: 'policy', id: made });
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

function Policy({
  desk,
  table,
  model,
  policy,
  opened,
  toggle,
}: {
  desk: DatabaseDesk;
  table: string;
  model: DatabaseModel;
  policy: PolicyDef;
  opened: boolean;
  toggle: () => void;
}): ReactElement {
  const { id, name, purpose, roles, actions, state } = policy;
  const of = `row rule ${name}`;
  const change = (fields: Partial<Omit<PolicyDef, 'id'>>): void => {
    desk.setTable(table, (now) => changePolicy(now, id, fields));
  };
  // The page's, everyone, and those it names that are not on the page, to be taken away
  const known = [...model.page.roles.map((role) => role.name), EVERYONE];
  const all = [...known, ...roles.filter((role) => !known.some((one) => sameName(one, role)))];

  return (
    <Item
      name={of}
      tip={purpose === '' ? name : `${name}\n${purpose}`}
      icon={<Glyph name="shield" size={14} />}
      face={
        <>
          <span className="db-insp-words">{name}</span>
          <StateSign state={state} />
        </>
      }
      said={
        <span className="db-insp-said">{roles.length === 0 ? 'everyone' : roles.join(', ')}</span>
      }
      opened={opened}
      toggle={toggle}
      remove={() => {
        desk.setTable(table, (now) => deletePolicy(now, id));
      }}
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
      <ChooseRow
        label="Roles"
        icon={<Glyph name="role" size={14} />}
        none="Everyone"
        all={all.map((role) => ({ value: role, name: role }))}
        chosen={all.filter((role) => roles.some((one) => sameName(one, role)))}
        set={(next) => {
          change({ roles: next });
        }}
      />
      <Labelled label="To">
        <IconChoices<PolicyAction>
          label="To"
          value={undefined}
          choices={TO}
          pressed={({ value }) =>
            value !== undefined && (actions.length === 0 || actions.includes(value))
          }
          choose={(action) => {
            const next = policyActions(policy, action);

            if (next !== actions) {
              change({ actions: next });
            }
          }}
        />
      </Labelled>
      <TextRow
        label="Only when"
        of={of}
        value={policy.using}
        hint="Always"
        set={(using) => {
          change({ using });
        }}
      />
      <TextRow
        label="Writes only"
        of={of}
        value={policy.check}
        hint="The same rows"
        set={(check) => {
          change({ check });
        }}
      />
      <Switch
        label="Added to the others"
        tip="A row must pass it beside another rule, where one of the others is enough"
        value={policy.restrictive}
        set={(restrictive) => {
          change({ restrictive });
        }}
      />
      <StateRow
        value={state}
        set={(next) => {
          change({ state: next });
        }}
      />
    </Item>
  );
}
