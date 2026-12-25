// The panels of an enum and of a named type (docs/specs/database-diagram.md, item 8): an enum's values,
// each with what it means; what a named type is made of and the rule its values keep; and what both have as
// a table does, a description, a schema, a state.
import { useState, type ReactElement } from 'react';
import type { EnumDef, NamedTypeDef, TypeDef } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { TypeBlock } from '../../../database/model.js';
import { changeValue, moveValue } from '../../../database/table-edits.js';
import { IconButton, PlusIcon, Section } from '../controls.js';
import { PathIcon } from '../../shell/dock-icons.js';
import { TypeRow } from './column.js';
import { Part } from '../settings.js';
import {
  Arrow,
  DescriptionSection,
  Item,
  None,
  PartSection,
  SchemaRow,
  StateRow,
  TextRow,
} from './parts.js';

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
      {def.kind === 'enum' ? (
        <Values desk={desk} block={key} def={def} />
      ) : (
        <Made desk={desk} block={key} def={def} named={named.filter((one) => one !== def)} />
      )}
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      <PartSection title={def.kind === 'enum' ? 'Enum' : 'Named type'} parts={['schema', 'state']}>
        <SchemaRow
          value={def.schema}
          set={(schema) => {
            desk.setNamed(key, { schema });
          }}
        />
        <Part part="state">
          <StateRow
            value={def.state}
            set={(state) => {
              desk.setNamed(key, { state });
            }}
          />
        </Part>
      </PartSection>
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
      {def.values.length === 0 && !adding && <None />}
      {def.values.map(({ name, purpose }, at) => (
        <Item
          key={name}
          name={`value ${name}`}
          icon={<PathIcon d="M12 12h.01" size={14} width={5} />}
          face={
            <>
              <span className="db-insp-words">{name}</span>
              {purpose !== '' && <span className="db-insp-said">{purpose}</span>}
            </>
          }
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
            label="Description"
            of={`value ${name}`}
            value={purpose}
            hint="None"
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
      <TypeRow type={def.type} size={def.size} named={named} set={set} />
      <Part part="check">
        <TextRow
          label="Rule"
          value={def.check}
          hint="None"
          set={(check) => {
            set({ check });
          }}
        />
      </Part>
    </Section>
  );
}
