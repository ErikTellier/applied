// A table's panel (docs/specs/database-diagram.md, item 8 and step DB6): its columns, a press on one
// selecting it on the board; its description; its schema, how much of it is shown, its state and its
// colour; its indexes with their order, the condition of those that hold not every row and what they are for;
// its rules; the order of its key when several columns are of it; and what docs/specs/database-behaviour.md adds,
// its triggers, who may touch it and which rows each may see. A condition and a rule are kept as they are written:
// nothing reads them.
import { useContext, useState, type ReactElement } from 'react';
import type { IndexDef, TableDef, TypeDef } from '@applied/contracts/database';
import { typeLabel } from '@applied/contracts/database-layout';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import { columnIcon, ownKind } from '../../../database/icons.js';
import type { DatabaseModel, TableBlock } from '../../../database/model.js';
import { keyOf, moveKey, setIndex, setRule } from '../../../database/table-edits.js';
import { IconButton, IconChoices, MinusIcon, PlusIcon, Section, Switch } from '../controls.js';
import { colourOf } from '../shared.js';
import { Swatches } from '../swatches.js';
import { TryColourContext } from '../try-colour.js';
import { AccessSection } from './access.js';
import { Part } from '../settings.js';
import { useOpenLine } from './open-line.js';
import {
  Arrow,
  DescriptionSection,
  Glyph,
  Item,
  Labelled,
  levels,
  None,
  SchemaRow,
  StateRow,
  TextRow,
} from './parts.js';
import { Rows } from './rows.js';
import { Triggers } from './triggers.js';

const LEVELS = levels('Name alone');

/**
 * BlockColour
 *
 * Args:    desk; block: a table or a group
 * Returns: the colour of its icon, or of its ground
 */
export function BlockColour({
  desk,
  block,
}: {
  desk: DatabaseDesk;
  block: { key: string; color: number };
}): ReactElement {
  const tryColour = useContext(TryColourContext);

  return (
    <Swatches
      {...colourOf(block.color, () => undefined)}
      tries="block"
      set={(color) => {
        // The one tried given back first: the page writes what differs from what it has
        tryColour?.('block');
        desk.setColour(block.key, color);
      }}
    />
  );
}

/** The panel of a table selected, none of its columns being; named: the page's enums and named types. */
export function TablePanel({
  desk,
  block,
  model,
  named,
}: {
  desk: DatabaseDesk;
  block: TableBlock;
  model: DatabaseModel;
  named: readonly TypeDef[];
}): ReactElement {
  const { key, def } = block;
  const [open, toggle] = useOpenLine(
    (place) => 'block' in place && desk.keyOf(place.block) === desk.keyOf(key),
  );
  const lines = { desk, table: key, def, model, open, toggle };

  return (
    <>
      <Columns desk={desk} block={block} named={named} />
      <KeyOrder desk={desk} table={key} def={def} />
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      <Section title="Table">
        <SchemaRow
          value={def.schema}
          set={(schema) => {
            desk.setNamed(key, { schema });
          }}
        />
        <Part part="level">
          <Labelled label="Shows">
            <IconChoices
              label="Shows"
              value={def.level ?? model.level}
              choices={LEVELS}
              choose={(level) => {
                desk.setTable(key, (now) => ({ ...now, level }));
              }}
            />
            {def.level !== null && (
              <IconButton
                label="Shown as the page"
                icon={<MinusIcon />}
                press={() => {
                  desk.setTable(key, (now) => ({ ...now, level: null }));
                }}
              />
            )}
          </Labelled>
        </Part>
        <Part part="state">
          <StateRow
            value={def.state}
            set={(state) => {
              desk.setNamed(key, { state });
            }}
          />
        </Part>
        <BlockColour desk={desk} block={block} />
      </Section>
      <Part part="indexes">
        <Indexes desk={desk} table={key} def={def} />
      </Part>
      <Part part="rules">
        <Rules desk={desk} table={key} def={def} />
      </Part>
      <Part part="triggers">
        <Triggers {...lines} />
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
      <Part part="rows">
        <Rows {...lines} />
      </Part>
    </>
  );
}

// The table's columns as the board lists them, whatever of it is shown there
function Columns({
  desk,
  block: { key, def },
  named,
}: {
  desk: DatabaseDesk;
  block: TableBlock;
  named: readonly TypeDef[];
}): ReactElement {
  const linked = desk.linked(key);

  return (
    <Section
      title="Columns"
      actions={
        <IconButton
          label="Add a column"
          icon={<PlusIcon />}
          press={() => {
            desk.open({ of: 'column', key, column: null });
          }}
        />
      }
    >
      {def.columns.length === 0 ? (
        <None />
      ) : (
        <ul className="db-insp-list" aria-label="Columns">
          {def.columns.map((column) => {
            const own = ownKind(column.type, named);

            return (
              <li key={column.id}>
                <button
                  type="button"
                  className={`db-insp-line${column.key ? ' key' : own ? ' own' : ''}`}
                  title={column.purpose === '' ? undefined : column.purpose}
                  onClick={() => {
                    desk.selectColumn(column.id);
                  }}
                >
                  <Glyph
                    name={columnIcon(column, linked?.has(column.id) === true, own)}
                    size={14}
                  />
                  <span className="db-insp-words">{column.name}</span>
                  <span className="db-insp-said">
                    {typeLabel(column)}
                    {column.empty ? '?' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

// The order of a primary key of several columns, which is not always theirs in the table
function KeyOrder({
  desk,
  table,
  def,
}: {
  desk: DatabaseDesk;
  table: string;
  def: TableDef;
}): ReactElement | null {
  const order = keyOf(def);
  const move = (column: number, to: number) => () => {
    desk.setTable(table, (now) => moveKey(now, column, to));
  };

  return order.length < 2 ? null : (
    <Section title="Primary key">
      <ol className="db-insp-list" aria-label="Primary key">
        {order.map((id, at) => {
          const name = def.columns.find((column) => column.id === id)?.name ?? '';

          return (
            <li key={id} className="db-insp-key">
              <span className="db-insp-rank">{at + 1}</span>
              <span className="db-insp-words" title={name}>
                {name}
              </span>
              <span className="insp-grow" />
              <IconButton
                label={`Move ${name} up in the key`}
                icon={<Arrow />}
                disabled={at === 0 ? 'It is the first' : undefined}
                press={move(id, at - 1)}
              />
              <IconButton
                label={`Move ${name} down in the key`}
                icon={<Arrow down />}
                disabled={at === order.length - 1 ? 'It is the last' : undefined}
                press={move(id, at + 1)}
              />
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

function Indexes({
  desk,
  table,
  def,
}: {
  desk: DatabaseDesk;
  table: string;
  def: TableDef;
}): ReactElement {
  const [fresh, setFresh] = useState<number | undefined>(undefined);
  const set = (at: number, index: IndexDef | null): void => {
    desk.setTable(table, (now) => setIndex(now, at, index));
  };
  const first = def.columns.find(({ key }) => !key) ?? def.columns[0];
  const nameOf = (column: number): string =>
    def.columns.find((one) => one.id === column)?.name ?? '';

  return (
    <Section
      title="Indexes"
      actions={
        <IconButton
          label="Add an index"
          icon={<PlusIcon />}
          disabled={first ? undefined : 'A table without columns has none'}
          press={() => {
            if (first) {
              setFresh(def.indexes.length);
              set(def.indexes.length, {
                name: '',
                unique: false,
                constraint: false,
                columns: [first.id],
                descending: [],
                condition: '',
                purpose: '',
              });
            }
          }}
        />
      }
    >
      {def.indexes.length === 0 && <None />}
      {def.indexes.map((index, at) => {
        const words = index.columns.map(nameOf).join(', ');
        const change = (fields: Partial<IndexDef>): void => {
          set(at, { ...index, ...fields });
        };

        return (
          <Item
            // Its place is what it is known by: two may say the same
            key={`${String(at)} of ${String(def.indexes.length)}`}
            name={`index on ${words}`}
            open={at === fresh}
            icon={<Glyph name={index.unique ? 'once' : 'enum'} size={14} />}
            face={
              <span className="db-insp-words">
                {index.columns
                  .map((id) => `${nameOf(id)}${index.descending.includes(id) ? ' \u2193' : ''}`)
                  .join(', ')}
              </span>
            }
            said={index.constraint ? <span className="db-insp-said">constraint</span> : undefined}
            remove={() => {
              set(at, null);
            }}
          >
            <IndexColumns
              def={def}
              chosen={index.columns}
              set={(columns) => {
                change({ columns });
              }}
            />
            <Order
              index={index}
              nameOf={nameOf}
              set={(descending) => {
                change({ descending });
              }}
            />
            <TextRow
              label="Name"
              value={index.name}
              hint="None"
              set={(name) => {
                change({ name });
              }}
            />
            <TextRow
              label="Rows"
              value={index.condition}
              hint="All of them"
              set={(condition) => {
                change({ condition });
              }}
            />
            <Switch
              label="Unique"
              value={index.unique}
              set={(unique) => {
                change({ unique });
              }}
            />
            {/* A constraint holds every row, in no order said */}
            {index.unique && index.condition === '' && index.descending.length === 0 && (
              <Switch
                label="Constraint"
                tip="A unique constraint of the table, rather than a unique index alone"
                value={index.constraint}
                set={(constraint) => {
                  change({ constraint });
                }}
              />
            )}
            <TextRow
              label="Description"
              of="the index"
              value={index.purpose}
              hint="None"
              set={(purpose) => {
                change({ purpose });
              }}
            />
          </Item>
        );
      })}
    </Section>
  );
}

// An index's columns: pressed one after the other, in the order the index has them
function IndexColumns({
  def,
  chosen,
  set,
}: {
  def: TableDef;
  chosen: readonly number[];
  set: (columns: number[]) => void;
}): ReactElement {
  return (
    <div role="group" aria-label="Columns" className="db-insp-columns">
      {def.columns.map(({ id, name }) => {
        const at = chosen.indexOf(id);

        return (
          <button
            key={id}
            type="button"
            aria-pressed={at >= 0}
            onClick={() => {
              set(at >= 0 ? chosen.filter((one) => one !== id) : [...chosen, id]);
            }}
          >
            {at >= 0 && chosen.length > 1 ? `${String(at + 1)}. ${name}` : name}
          </button>
        );
      })}
    </div>
  );
}

// The columns of an index it holds from the last to the first: pressed as they are said to be
function Order({
  index,
  nameOf,
  set,
}: {
  index: IndexDef;
  nameOf: (column: number) => string;
  set: (descending: number[]) => void;
}): ReactElement {
  return (
    <Labelled label="Descending">
      <div role="group" aria-label="Descending" className="db-insp-columns">
        {index.columns.map((id) => {
          const down = index.descending.includes(id);

          return (
            <button
              key={id}
              type="button"
              aria-label={`${nameOf(id)} descending`}
              aria-pressed={down}
              onClick={() => {
                set(
                  down ? index.descending.filter((one) => one !== id) : [...index.descending, id],
                );
              }}
            >
              {nameOf(id)}
            </button>
          );
        })}
      </div>
    </Labelled>
  );
}

function Rules({
  desk,
  table,
  def,
}: {
  desk: DatabaseDesk;
  table: string;
  def: TableDef;
}): ReactElement {
  // A rule says something: the new one is here alone until its condition is written
  const [adding, setAdding] = useState(false);

  return (
    <Section
      title="Rules"
      actions={
        <IconButton
          label="Add a rule"
          icon={<PlusIcon />}
          press={() => {
            setAdding(true);
          }}
        />
      }
    >
      {def.rules.length === 0 && !adding && <None />}
      {def.rules.map((rule, at) => {
        const change = (fields: Partial<typeof rule>): void => {
          desk.setTable(table, (now) => setRule(now, at, { ...rule, ...fields }));
        };

        return (
          <Item
            key={`${String(at)} of ${String(def.rules.length)}`}
            name={`rule ${rule.name === '' ? rule.check : rule.name}`}
            icon={<Glyph name="enforced" size={14} />}
            face={
              <span className="db-insp-words">{rule.name === '' ? rule.check : rule.name}</span>
            }
            remove={() => {
              desk.setTable(table, (now) => setRule(now, at, null));
            }}
          >
            <TextRow
              label="Name"
              value={rule.name}
              hint="None"
              set={(name) => {
                change({ name });
              }}
            />
            <TextRow
              label="Rule"
              value={rule.check}
              set={(check) => {
                change({ check });
              }}
            />
            <TextRow
              label="Description"
              of="the rule"
              value={rule.purpose}
              hint="None"
              set={(purpose) => {
                change({ purpose });
              }}
            />
          </Item>
        );
      })}
      {adding && (
        <TextRow
          label="New rule"
          bare
          value=""
          hint="What every row keeps, as you would say it"
          set={(check) => {
            setAdding(false);
            desk.setTable(table, (now) =>
              setRule(now, now.rules.length, { name: '', check, purpose: '' }),
            );
          }}
        />
      )}
    </Section>
  );
}
