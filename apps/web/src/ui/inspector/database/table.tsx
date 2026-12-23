// A table's panel (docs/specs/database-diagram.md, item 8): its schema and its colour, what it is for, how
// much of it is shown, its state, its indexes with the condition of those that hold not every row, and
// its rules. A condition and a rule are kept as they are written: nothing reads them.
import { useState, type ReactElement } from 'react';
import type { IndexDef, Level, TableDef } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { TableBlock } from '../../../database/model.js';
import { setIndex, setRule } from '../../../database/table-edits.js';
import { IconButton, MenuField, PlusIcon, Section, Switch } from '../controls.js';
import { colourOf } from '../shared.js';
import { Swatches } from '../swatches.js';
import { Item, PurposeSection, StateSection, TextRow } from './parts.js';

const LEVELS: readonly { value: Level | null; label: string }[] = [
  { value: null, label: 'As the page' },
  { value: 'all', label: 'Every column' },
  { value: 'keys', label: 'Keys and links' },
  { value: 'names', label: 'Name alone' },
];

/**
 * ColourRow
 *
 * Args:    desk; block: a table, an enum or a named type
 * Returns: the colour of its header
 */
export function BlockColour({
  desk,
  block,
}: {
  desk: DatabaseDesk;
  block: { key: string; color: number };
}): ReactElement {
  return (
    <Swatches
      {...colourOf(block.color, () => undefined)}
      set={(color) => {
        desk.setColour(block.key, color);
      }}
    />
  );
}

/** The panel of a table selected, none of its columns being. */
export function TablePanel({
  desk,
  block,
}: {
  desk: DatabaseDesk;
  block: TableBlock;
}): ReactElement {
  const { key, def } = block;
  const level = LEVELS.find(({ value }) => value === def.level) ?? LEVELS[0];

  return (
    <>
      <PurposeSection
        value={def.purpose}
        set={(purpose) => {
          desk.setNamed(key, { purpose });
        }}
      />
      <Section title="Table">
        <TextRow
          label="Schema"
          value={def.schema}
          hint="None"
          set={(schema) => {
            desk.setNamed(key, { schema });
          }}
        />
        <div className="insp-row">
          <span className="db-insp-label">Shows</span>
          <MenuField
            label="Shows"
            face={<span>{level?.label}</span>}
            value={level?.label ?? ''}
            entries={LEVELS.map((one) => ({
              label: one.label,
              chosen: one.value === def.level,
              choose: () => {
                desk.setTable(key, (now) => ({ ...now, level: one.value }));
              },
            }))}
          />
        </div>
        <BlockColour desk={desk} block={block} />
      </Section>
      <StateSection
        value={def.state}
        set={(state) => {
          desk.setNamed(key, { state });
        }}
      />
      <Indexes desk={desk} table={key} def={def} />
      <Rules desk={desk} table={key} def={def} />
    </>
  );
}

const namesOf = (def: TableDef, columns: readonly number[]): string =>
  columns.map((id) => def.columns.find((one) => one.id === id)?.name ?? '').join(', ');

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
                columns: [first.id],
                condition: '',
              });
            }
          }}
        />
      }
    >
      {def.indexes.map((index, at) => {
        const words = namesOf(def, index.columns);
        const change = (fields: Partial<IndexDef>): void => {
          set(at, { ...index, ...fields });
        };

        return (
          <Item
            // Its place is what it is known by: two may say the same
            key={`${String(at)} of ${String(def.indexes.length)}`}
            name={`index on ${words}`}
            open={at === fresh}
            face={
              <>
                <span className="db-insp-words">{words}</span>
                {index.unique && <span className="insp-muted">unique</span>}
              </>
            }
            remove={() => {
              set(at, null);
            }}
          >
            <Columns
              def={def}
              chosen={index.columns}
              set={(columns) => {
                change({ columns });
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
          </Item>
        );
      })}
    </Section>
  );
}

// An index's columns: pressed one after the other, in the order the index has them
function Columns({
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
      {def.rules.map((rule, at) => {
        const change = (fields: Partial<typeof rule>): void => {
          desk.setTable(table, (now) => setRule(now, at, { ...rule, ...fields }));
        };

        return (
          <Item
            key={`${String(at)} of ${String(def.rules.length)}`}
            name={`rule ${rule.name === '' ? rule.check : rule.name}`}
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
              label="For"
              value={rule.purpose}
              hint="Not said yet"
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
