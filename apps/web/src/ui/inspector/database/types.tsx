// The panels of an enum and of a named type (docs/specs/database-diagram.md, item 8): an enum's values,
// each with what it means; what a named type is made of and the rule its values keep; and what both have as
// a table does, a schema, a colour, what it is for, a state.
import { useState, type ReactElement } from 'react';
import type { EnumDef, NamedTypeDef, TypeDef } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { TypeBlock } from '../../../database/model.js';
import { changeValue, moveValue } from '../../../database/table-edits.js';
import { IconButton, PlusIcon, Section } from '../controls.js';
import { TypeMenu } from './column.js';
import { Arrow, Item, PurposeSection, StateSection, TextRow } from './parts.js';
import { BlockColour } from './table.js';

/** The panel of an enum or a named type selected; named: the page's, that one may be made of. */
export function TypePanel({
  desk,
  block,
  named,
}: {
  desk: DatabaseDesk;
  block: TypeBlock;
  named: readonly TypeDef[];
}): ReactElement {
  const { key, def } = block;

  return (
    <>
      <PurposeSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      {def.kind === 'enum' ? (
        <Values desk={desk} block={key} def={def} />
      ) : (
        <Made desk={desk} block={key} def={def} named={named.filter((one) => one !== def)} />
      )}
      <Section title={def.kind === 'enum' ? 'Enum' : 'Named type'}>
        <TextRow
          label="Schema"
          value={def.schema}
          hint="None"
          set={(schema) => {
            desk.setNamed(key, { schema });
          }}
        />
        <BlockColour desk={desk} block={block} />
      </Section>
      <StateSection
        value={def.state}
        set={(state) => {
          desk.setNamed(key, { state });
        }}
      />
    </>
  );
}

function Values({
  desk,
  block,
  def,
}: {
  desk: DatabaseDesk;
  block: string;
  def: EnumDef;
}): ReactElement {
  const [adding, setAdding] = useState(false);
  const set = (change: (now: EnumDef) => EnumDef): void => {
    desk.setType(block, (now) => (now.kind === 'enum' ? change(now) : now));
  };

  return (
    <Section
      title="Values"
      actions={
        <IconButton
          label="Add a value"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      {def.values.map(({ name, purpose }, at) => (
        <Item
          key={name}
          name={`value ${name}`}
          face={<span className="db-insp-words">{name}</span>}
          remove={() => {
            set((now) => changeValue(now, at, null));
          }}
          actions={
            <>
              <IconButton
                label={`Move ${name} up`}
                icon={<Arrow />}
                disabled={at === 0 ? 'It is the first' : undefined}
                press={() => {
                  set((now) => moveValue(now, at, at - 1));
                }}
              />
              <IconButton
                label={`Move ${name} down`}
                icon={<Arrow down />}
                disabled={at === def.values.length - 1 ? 'It is the last' : undefined}
                press={() => {
                  set((now) => moveValue(now, at, at + 1));
                }}
              />
            </>
          }
        >
          <TextRow
            label="Name"
            value={name}
            set={(said) => {
              set((now) => changeValue(now, at, { name: said }));
            }}
          />
          <TextRow
            label="Means"
            value={purpose}
            hint="Not said yet"
            set={(said) => {
              set((now) => changeValue(now, at, { purpose: said }));
            }}
          />
        </Item>
      ))}
      {adding && (
        <TextRow
          label="New value"
          bare
          value=""
          hint="A value"
          set={(name) => {
            setAdding(false);
            set((now) => changeValue(now, now.values.length, { name }));
          }}
        />
      )}
    </Section>
  );
}

function Made({
  desk,
  block,
  def,
  named,
}: {
  desk: DatabaseDesk;
  block: string;
  def: NamedTypeDef;
  named: readonly TypeDef[];
}): ReactElement {
  const set = (fields: Partial<Pick<NamedTypeDef, 'type' | 'size' | 'check'>>): void => {
    desk.setType(block, (now) => (now.kind === 'type' ? { ...now, ...fields } : now));
  };

  return (
    <Section title="Made of">
      <TypeMenu
        label="Type"
        value={def.type}
        named={named}
        set={(type) => {
          set({ type });
        }}
      />
      <TextRow
        label="Length"
        value={def.size}
        hint="None"
        set={(size) => {
          set({ size });
        }}
      />
      <TextRow
        label="Rule"
        value={def.check}
        hint="None"
        set={(check) => {
          set({ check });
        }}
      />
    </Section>
  );
}
