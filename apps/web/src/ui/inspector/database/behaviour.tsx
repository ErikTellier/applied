// What a page's database has that is no block (docs/specs/database-behaviour.md, item 8), in the page's panel:
// its roles, its functions, the rights on its schemas and its extensions. A role or a function open lights its tables on
// the board: what the role may touch, what the triggers that call the function are on. One line is open at
// a time, so that the board says one thing.
import { useEffect, useState, type ReactElement } from 'react';
import {
  fullName,
  functionName,
  type FunctionDef,
  type RoleDef,
} from '@applied/contracts/database';
import { touchedBy, triggersUsing, type TriggerOf } from '../../../database/access.js';
import {
  addFunction,
  addRole,
  changeFunction,
  changeRole,
  deleteFunction,
  deleteRole,
  setExtensions,
} from '../../../database/behaviour-edits.js';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel } from '../../../database/model.js';
import { sameName } from '../../../database/table-edits.js';
import { IconButton, PlusIcon, Section, Switch } from '../controls.js';
import { Part } from '../settings.js';
import { AccessSection } from './access.js';
import { askLine, EXTENSIONS, sameLine, useOpenLine, type Line } from './open-line.js';
import { Glyph, Item, Labelled, Lines, StateRow, StateSign, TextRow } from './parts.js';

/** "4 tables", "1 view", nothing for none. */
const counted = (count: number, one: string): string =>
  count === 0 ? '' : `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/**
 * roleSays
 *
 * Args:    model: a page's; role: a role's name
 * Returns: how much it may touch, as its line says it: the tables and the views it may do something on, else the
 *          functions, '' for nothing
 */
export function roleSays(model: DatabaseModel, role: string): string {
  const { blocks, functions } = touchedBy(model, role);
  const may = [...blocks.values()].filter((one) => one.may).map(({ key }) => model.views.has(key));
  const views = may.filter(Boolean).length;
  const said = [counted(may.length - views, 'table'), counted(views, 'view')];
  return said.filter((one) => one !== '').join(', ') || counted(functions.length, 'function');
}

/**
 * listedFunctions
 *
 * Args:    model: a page's
 * Returns: its functions with the triggers that use each, those the application calls first: few, and the ones
 *          nothing else on the page says
 */
export function listedFunctions(
  model: DatabaseModel,
): { one: FunctionDef; triggers: TriggerOf[] }[] {
  const all = model.page.functions.map((one) => ({ one, triggers: triggersUsing(model, one.id) }));
  return [
    ...all.filter(({ triggers }) => triggers.length === 0),
    ...all.filter(({ triggers }) => triggers.length > 0),
  ];
}

/**
 * calledAs
 *
 * Args:    functions: a page's; one: one of them
 * Returns: what a list calls it by: its name alone, short in a narrow panel, with what tells it from another of
 *          the name, its schema or what it takes
 */
export function calledAs(functions: readonly FunctionDef[], one: FunctionDef): string {
  const others = functions.filter((other) => other !== one && sameName(other.name, one.name));

  return others.length === 0
    ? one.name
    : others.some(({ schema }) => sameName(schema, one.schema))
      ? `${one.name}(${one.takes})`
      : fullName(one);
}

/** The sections of the page's panel: Roles, Functions, Schemas and Extensions; page: its id. */
export function BehaviourSections({
  desk,
  model,
  page,
}: {
  desk: DatabaseDesk;
  model: DatabaseModel;
  page: number;
}): ReactElement {
  const [open, toggle] = useOpenLine((place) => 'page' in place && place.page === page);
  const role =
    open?.kind === 'role' ? model.page.roles.find(({ id }) => id === open.id) : undefined;
  const used =
    open?.kind === 'function'
      ? model.page.functions.find(({ id }) => id === open.id)?.id
      : undefined;
  const name = role?.name;

  // Lit as long as the line is open; the board says itself what a change of the page changes of it
  useEffect(() => {
    if (name !== undefined) {
      desk.light({ kind: 'role', role: name });
    } else if (used !== undefined) {
      desk.light({ kind: 'function', id: used });
    } else {
      return undefined;
    }

    return () => {
      desk.light(undefined);
    };
  }, [desk, name, used]);

  const lines = { desk, model, open, toggle };

  return (
    <>
      <Part part="roles">
        <Roles {...lines} />
      </Part>
      <Part part="functions">
        <Functions {...lines} />
      </Part>
      <Part part="schemas">
        <Schemas {...lines} />
      </Part>
      <Part part="extensions">
        <Extensions {...lines} />
      </Part>
    </>
  );
}

interface ListProps {
  desk: DatabaseDesk;
  model: DatabaseModel;
  open: Line | undefined;
  toggle: (line: Line) => void;
}

function Roles({ desk, model, open, toggle }: ListProps): ReactElement {
  const [adding, setAdding] = useState(false);
  const { roles } = model.page;

  return (
    <Section
      title="Roles"
      actions={
        <IconButton
          label="Add a role"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      {roles.length > 0 && (
        <Lines label="roles" of={roles} isOpen={({ id }) => sameLine(open, { kind: 'role', id })}>
          {(role) => (
            <Role
              key={role.id}
              desk={desk}
              model={model}
              role={role}
              opened={sameLine(open, { kind: 'role', id: role.id })}
              toggle={toggle}
            />
          )}
        </Lines>
      )}
      {adding && (
        <TextRow
          label="New role"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.setPage((page) => addRole(page, { name })?.page ?? page);
          }}
          done={() => {
            setAdding(false);
          }}
        />
      )}
    </Section>
  );
}

function Role({
  desk,
  model,
  role: { id, name, purpose, state },
  opened,
  toggle,
}: {
  desk: DatabaseDesk;
  model: DatabaseModel;
  role: RoleDef;
  opened: boolean;
  toggle: (line: Line) => void;
}): ReactElement {
  const of = `role ${name}`;
  const change = (fields: Partial<Omit<RoleDef, 'id'>>): void => {
    desk.setPage((page) => changeRole(page, id, fields));
  };
  // What the board cannot light
  const { functions, schemas } = opened ? touchedBy(model, name) : { functions: [], schemas: [] };

  return (
    <Item
      name={of}
      tip={purpose === '' ? name : `${name}\n${purpose}`}
      icon={<Glyph name="role" size={14} />}
      face={
        <>
          <span className="db-insp-words">{name}</span>
          <StateSign state={state} />
        </>
      }
      said={<span className="db-insp-said whole">{roleSays(model, name)}</span>}
      opened={opened}
      lit={opened}
      toggle={() => {
        toggle({ kind: 'role', id });
      }}
      remove={() => {
        desk.setPage((page) => deleteRole(page, id));
      }}
    >
      <TextRow
        label="Description"
        of={of}
        bare
        lines
        tall={purpose !== ''}
        value={purpose}
        hint="Who it is"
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
      <StateRow
        value={state}
        set={(next) => {
          change({ state: next });
        }}
      />
      {schemas.length > 0 && (
        <Labelled label="Schemas">
          <span className="db-insp-list-of">{schemas.map((one) => one.name).join(', ')}</span>
        </Labelled>
      )}
      {functions.length > 0 && (
        <Within title="Functions">
          {functions.map((one) => (
            <Goes
              key={one.id}
              icon="function"
              name={calledAs(model.page.functions, one)}
              tip={functionName(one)}
              press={() => {
                toggle({ kind: 'function', id: one.id });
              }}
            />
          ))}
        </Within>
      )}
    </Item>
  );
}

// A list within a line, its title small
const Within = ({ title, children }: { title: string; children: ReactElement[] }): ReactElement => (
  <div role="group" aria-label={title} className="db-insp-within">
    <div className="db-insp-within-title">
      <span>{title}</span>
    </div>
    <div className="db-insp-items">{children}</div>
  </div>
);

// A line that goes elsewhere: to a trigger on its table, to a function
const Goes = ({
  icon,
  name,
  said,
  tip,
  press,
}: {
  icon: 'bolt' | 'function';
  name: string;
  said?: string;
  tip: string;
  press: () => void;
}): ReactElement => (
  <button
    type="button"
    className="db-insp-line"
    aria-label={`Go to ${said === undefined ? name : `${name} of ${said}`}`}
    title={tip}
    onClick={press}
  >
    <Glyph name={icon} size={13} />
    <span className="db-insp-words">{name}</span>
    {said !== undefined && <span className="db-insp-said">{said}</span>}
  </button>
);

function Functions({ desk, model, open, toggle }: ListProps): ReactElement {
  const [adding, setAdding] = useState(false);
  const listed = listedFunctions(model);

  return (
    <Section
      title="Functions"
      actions={
        <IconButton
          label="Add a function"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      {listed.length > 0 && (
        <Lines
          label="functions"
          of={listed}
          isOpen={({ one }) => sameLine(open, { kind: 'function', id: one.id })}
        >
          {({ one, triggers }) => (
            <Function
              key={one.id}
              desk={desk}
              one={one}
              word={calledAs(model.page.functions, one)}
              triggers={triggers}
              opened={sameLine(open, { kind: 'function', id: one.id })}
              toggle={toggle}
            />
          )}
        </Lines>
      )}
      {adding && (
        <TextRow
          label="New function"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.setPage((page) => addFunction(page, { name })?.page ?? page);
          }}
          done={() => {
            setAdding(false);
          }}
        />
      )}
    </Section>
  );
}

function Function({
  desk,
  one,
  word,
  triggers,
  opened,
  toggle,
}: {
  desk: DatabaseDesk;
  one: FunctionDef;
  word: string;
  triggers: readonly TriggerOf[];
  opened: boolean;
  toggle: (line: Line) => void;
}): ReactElement {
  const { id, name, purpose, state } = one;
  const of = `function ${name}`;
  const change = (fields: Partial<Omit<FunctionDef, 'id'>>): void => {
    desk.setPage((page) => changeFunction(page, id, fields));
  };

  return (
    <Item
      name={`function ${functionName(one)}`}
      tip={purpose === '' ? functionName(one) : `${functionName(one)}\n${purpose}`}
      icon={<Glyph name="function" size={14} />}
      face={
        <>
          <span className="db-insp-words">{word}</span>
          <StateSign state={state} />
        </>
      }
      said={
        <span className="db-insp-said whole">
          {triggers.length === 0 ? 'called' : counted(triggers.length, 'trigger')}
        </span>
      }
      opened={opened}
      toggle={() => {
        toggle({ kind: 'function', id });
      }}
      remove={() => {
        desk.setPage((page) => deleteFunction(page, id));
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
      <TextRow
        label="Schema"
        of={of}
        value={one.schema}
        hint="None"
        set={(schema) => {
          change({ schema });
        }}
      />
      <TextRow
        label="Takes"
        value={one.takes}
        hint="Nothing"
        set={(takes) => {
          change({ takes });
        }}
      />
      <TextRow
        label="Gives"
        value={one.gives}
        hint={triggers.length > 0 ? 'Nothing, serves triggers' : 'Nothing'}
        set={(gives) => {
          change({ gives });
        }}
      />
      <Switch
        label="Its owner's rights"
        tip="It runs with the rights of its owner, rather than with those of who calls it"
        value={one.definer}
        set={(definer) => {
          change({ definer });
        }}
      />
      <StateRow
        value={state}
        set={(next) => {
          change({ state: next });
        }}
      />
      {triggers.length > 0 && (
        <Within title="Used by">
          {triggers.map(({ key, table, trigger }) => (
            <Goes
              key={`${key} ${String(trigger.id)}`}
              icon="bolt"
              name={trigger.name}
              said={table.name}
              tip={
                trigger.purpose === ''
                  ? `${trigger.name}, on ${fullName(table)}`
                  : `${trigger.name}, on ${fullName(table)}\n${trigger.purpose}`
              }
              press={() => {
                goToTrigger(desk, key, trigger.id);
              }}
            />
          ))}
        </Within>
      )}
      <AccessSection
        within
        title="Called by"
        desk={desk}
        of={{ function: id }}
        rights={one.rights}
      />
    </Item>
  );
}

/** A trigger's table shown and selected, its line open in the panel. */
function goToTrigger(desk: DatabaseDesk, table: string, id: number): void {
  const block = desk.block(table);

  if (block) {
    askLine({ kind: 'trigger', id }, { block: table });
    desk.goTo(block);
  }
}

// The schemas of the page's blocks and functions, and those said for their rights alone
function Schemas({ desk, model, open, toggle }: ListProps): ReactElement | null {
  const { schemas, functions } = model.page;
  const names: string[] = [];

  for (const { name } of [
    ...schemas,
    ...[...model.tables.values(), ...model.types.values(), ...model.views.values()].map(
      ({ def }) => ({ name: def.schema }),
    ),
    ...functions.map((one) => ({ name: one.schema })),
  ]) {
    if (name !== '' && !names.some((one) => sameName(one, name))) {
      names.push(name);
    }
  }

  names.sort((a, b) => a.localeCompare(b));

  return names.length === 0 ? null : (
    <Section title="Schemas">
      <Lines
        label="schemas"
        of={names}
        isOpen={(name) => sameLine(open, { kind: 'schema', id: name.toLowerCase() })}
      >
        {(name) => {
          const rights = schemas.find((one) => sameName(one.name, name))?.rights ?? [];
          const line: Line = { kind: 'schema', id: name.toLowerCase() };

          return (
            <Item
              key={name}
              name={`schema ${name}`}
              tip={name}
              icon={<Glyph name="group" size={14} />}
              face={<span className="db-insp-words">{name}</span>}
              said={<span className="db-insp-said whole">{counted(rights.length, 'role')}</span>}
              opened={sameLine(open, line)}
              toggle={() => {
                toggle(line);
              }}
            >
              <AccessSection within desk={desk} of={{ schema: name }} rights={rights} />
            </Item>
          );
        }}
      </Lines>
    </Section>
  );
}

function Extensions({ desk, model, open, toggle }: ListProps): ReactElement {
  const [writing, setWriting] = useState(false);
  const { extensions } = model.page;
  const words = extensions.join(', ');

  return (
    <Section
      title="Extensions"
      actions={
        <IconButton
          label="Add an extension"
          icon={<PlusIcon />}
          press={() => {
            setWriting(true);
          }}
        />
      }
    >
      {extensions.length > 0 && (
        <Item
          name="extensions"
          tip={words}
          icon={<Glyph name="extension" size={14} />}
          face={<span className="db-insp-words">{words}</span>}
          said=""
          opened={sameLine(open, EXTENSIONS)}
          toggle={() => {
            toggle(EXTENSIONS);
          }}
        >
          <div className="db-insp-items">
            {extensions.map((name) => (
              <div key={name} className="insp-row">
                <span className="db-insp-words" title={name}>
                  {name}
                </span>
                <span className="insp-grow" />
                <IconButton
                  label={`Remove ${name}`}
                  icon={<Glyph name="trash" size={15} />}
                  danger
                  press={() => {
                    desk.setPage((page) =>
                      setExtensions(
                        page,
                        page.extensions.filter((one) => one !== name),
                      ),
                    );
                  }}
                />
              </div>
            ))}
          </div>
        </Item>
      )}
      {writing && (
        <TextRow
          label="New extension"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.setPage((page) => setExtensions(page, [...page.extensions, name]));
          }}
          done={() => {
            setWriting(false);
          }}
        />
      )}
    </Section>
  );
}
