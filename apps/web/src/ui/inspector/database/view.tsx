// The panel of a view (docs/specs/database-behaviour.md, item 7): what it is for, what it reads and under which
// condition, its columns when they are not simply those of what it reads, whose rights it reads with, its triggers,
// and who may touch it. What it is made of is nowhere.
import { useState, type ReactElement } from 'react';
import { fullName, namedAt, type TypeDef, type ViewDef } from '@applied/contracts/database';
import { typeLabel } from '@applied/contracts/database-layout';
import { readsOf } from '../../../database/access.js';
import {
  addViewColumn,
  changeViewColumn,
  deleteViewColumn,
  setReads,
} from '../../../database/behaviour-edits.js';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import { kindIcon, ownKind } from '../../../database/icons.js';
import type { DatabaseModel, ViewBlock } from '../../../database/model.js';
import {
  IconButton,
  MenuButton,
  MenuField,
  MinusIcon,
  PlusIcon,
  Section,
  Switch,
} from '../controls.js';
import { AccessSection } from './access.js';
import { TypeRow } from './column.js';
import { sameLine, useOpenLine, type Line } from './open-line.js';
import { Triggers } from './triggers.js';
import { Part } from '../settings.js';
import {
  DescriptionSection,
  Glyph,
  Item,
  Lines,
  PartSection,
  SchemaRow,
  StateRow,
  StateSign,
  TextRow,
} from './parts.js';

/** The panel of a view selected; named: the page's enums and named types. */
export function ViewPanel({
  desk,
  block,
  model,
  named,
}: {
  desk: DatabaseDesk;
  block: ViewBlock;
  model: DatabaseModel;
  named: readonly TypeDef[];
}): ReactElement {
  const { key, def } = block;
  const [open, toggle] = useOpenLine(
    (place) => 'block' in place && desk.keyOf(place.block) === desk.keyOf(key),
  );

  return (
    <>
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      <Reads desk={desk} block={block} model={model} />
      <Columns desk={desk} view={key} def={def} named={named} open={open} toggle={toggle} />
      <PartSection title="View" parts={['schema', 'state', 'caller']}>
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
        <Part part="caller">
          <Switch
            label="Rights of who asks"
            tip="It reads with the rights of who asks, rather than with its owner's"
            value={def.caller}
            set={(caller) => {
              desk.setView(key, (now) => ({ ...now, caller }));
            }}
          />
        </Part>
      </PartSection>
      <Part part="triggers">
        <Triggers desk={desk} table={key} def={def} model={model} open={open} toggle={toggle} />
      </Part>
      <Part part="access">
        <AccessSection
          desk={desk}
          of={{ block: key }}
          rights={def.rights}
          columns={def.columns.map(({ id, name }) => ({ value: id, name }))}
          open={open}
          toggle={toggle}
        />
      </Part>
    </>
  );
}

// The tables and the views it reads, and its condition
function Reads({
  desk,
  block: { key, def },
  model,
}: {
  desk: DatabaseDesk;
  block: ViewBlock;
  model: DatabaseModel;
}): ReactElement {
  const reads = readsOf(model, desk.keyOf(key));
  const blocks = [...model.tables.values(), ...model.views.values()];
  const names = blocks.map((one) => one.def);
  // The shortest word that leads there: its schema only where another table has the name
  const word = (at: number): string => {
    const one = names[at];
    return one === undefined ? '' : namedAt(one.name, names) === at ? one.name : fullName(one);
  };
  const others = blocks.flatMap((one, at) =>
    one.key === desk.keyOf(key) || reads.some((read) => read.block === one)
      ? []
      : [{ one, word: word(at) }],
  );
  const entries = (choose: (word: string) => void): Parameters<typeof MenuButton>[0]['entries'] =>
    others.map(({ one, word: said }) => ({
      label: fullName(one.def),
      icon: <Glyph name={one.def.kind === 'view' ? 'view' : 'table'} size={14} />,
      choose: () => {
        choose(said);
      },
    }));

  return (
    <Section
      title="Reads"
      actions={
        <MenuButton
          label="Add what it reads"
          icon={<PlusIcon />}
          disabled={others.length === 0 ? 'It reads all there is' : undefined}
          entries={entries((said) => {
            desk.setView(key, (now) => setReads(now, [...now.reads, said]));
          })}
        />
      }
    >
      {reads.map(({ word: said, block: read }, at) => (
        <div key={said} className="insp-row">
          <MenuField
            label={`Reads ${String(at + 1)}`}
            face={
              <>
                <i className={read ? 'db-insp-field-icon link' : 'db-insp-field-icon slip'}>
                  <Glyph name={read?.def.kind === 'view' ? 'view' : 'table'} size={14} />
                </i>
                <span title={read ? fullName(read.def) : `${said} is not on the page`}>{said}</span>
              </>
            }
            value={said}
            entries={entries((next) => {
              desk.setView(key, (now) =>
                setReads(
                  now,
                  now.reads.map((one) => (one === said ? next : one)),
                ),
              );
            })}
          />
          <IconButton
            label={`Read ${said} no more`}
            icon={<MinusIcon />}
            press={() => {
              desk.setView(key, (now) =>
                setReads(
                  now,
                  now.reads.filter((one) => one !== said),
                ),
              );
            }}
          />
        </div>
      ))}
      <Part part="condition">
        <TextRow
          label="Only when"
          value={def.condition}
          hint="Always"
          set={(condition) => {
            desk.setView(key, (now) => ({ ...now, condition }));
          }}
        />
      </Part>
    </Section>
  );
}

// Its columns: those of what it reads, or its own, each with its type and what it is
function Columns({
  desk,
  view,
  def,
  named,
  open,
  toggle,
}: {
  desk: DatabaseDesk;
  view: string;
  def: ViewDef;
  named: readonly TypeDef[];
  open: Line | undefined;
  toggle: (line: Line) => void;
}): ReactElement {
  const [adding, setAdding] = useState(false);
  const own = def.columns.length > 0;
  const plain =
    def.reads.length === 0 ? 'Those of what it reads' : `All those of ${def.reads.join(', ')}`;
  const face = own ? 'Its own' : plain;

  return (
    <Section
      title="Columns"
      actions={
        own && (
          <IconButton
            label="Add a column"
            icon={<PlusIcon />}
            press={() => {
              setAdding(true);
            }}
          />
        )
      }
    >
      <div className="insp-row">
        <MenuField
          label="Columns"
          face={
            <>
              <i className="db-insp-field-icon">
                <Glyph name="all" size={14} />
              </i>
              <span title={face}>{face}</span>
            </>
          }
          value={face}
          entries={[
            {
              label: plain,
              chosen: !own,
              choose: () => {
                desk.setView(view, (now) =>
                  now.columns.reduce((left, { id }) => deleteViewColumn(left, id), now),
                );
              },
            },
            {
              label: 'Its own',
              chosen: own,
              choose: () => {
                setAdding(!own);
              },
            },
          ]}
        />
      </div>
      {own && (
        <Lines
          label="columns"
          of={def.columns}
          isOpen={({ id }) => sameLine(open, { kind: 'column', id })}
        >
          {(column) => {
            const { id, name, purpose, type, size, empty, state } = column;
            const line: Line = { kind: 'column', id };
            const kind = ownKind(type, named);
            const change = (fields: Parameters<typeof changeViewColumn>[2]): void => {
              desk.setView(view, (now) => changeViewColumn(now, id, fields));
            };

            return (
              <Item
                key={id}
                name={`column ${name}`}
                tip={purpose === '' ? name : `${name}\n${purpose}`}
                icon={<Glyph name={kindIcon(type, kind)} size={14} />}
                face={
                  <>
                    <span className="db-insp-words">{name}</span>
                    <StateSign state={state} />
                  </>
                }
                said={
                  <span className="db-insp-said" title={empty ? 'May be empty' : undefined}>
                    {typeLabel(column) + (empty ? '?' : '')}
                  </span>
                }
                opened={sameLine(open, line)}
                toggle={() => {
                  toggle(line);
                }}
                remove={() => {
                  desk.setView(view, (now) => deleteViewColumn(now, id));
                }}
              >
                <TextRow
                  label="Description"
                  of={`column ${name}`}
                  bare
                  lines
                  tall={purpose !== ''}
                  value={purpose}
                  hint="What it says"
                  set={(said) => {
                    change({ purpose: said });
                  }}
                />
                <TextRow
                  label="Name"
                  of={`column ${name}`}
                  value={name}
                  set={(said) => {
                    change({ name: said });
                  }}
                />
                <TypeRow type={type} size={size} named={named} set={change} />
                <Switch
                  label="May be empty"
                  value={empty}
                  set={(may) => {
                    change({ empty: may });
                  }}
                />
                <Part part="state">
                  <StateRow
                    value={state}
                    set={(next) => {
                      change({ state: next });
                    }}
                  />
                </Part>
              </Item>
            );
          }}
        </Lines>
      )}
      {adding && (
        <TextRow
          label="New column"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.setView(view, (now) => addViewColumn(now, { name }));
          }}
          done={() => {
            setAdding(false);
          }}
        />
      )}
    </Section>
  );
}
