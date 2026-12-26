// A relation's panel (docs/specs/database-diagram.md, item 8 and step DB6): the columns it joins, one pair or
// more, how many rows stand at each end, the name of its foreign key, what a deletion of the row pointed at does, whether a foreign key
// guarantees it, its state and its description.
import { Fragment, type ReactElement } from 'react';
import type {
  ColumnDef,
  ColumnPair,
  OnDelete,
  RelationDef,
  TableDef,
} from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel, Relation } from '../../../database/model.js';
import { columnIcon } from '../../../database/icons.js';
import { COUNTS } from '../../database/relation-bar.js';
import {
  IconButton,
  IconChoices,
  MenuField,
  MinusIcon,
  PlusIcon,
  Section,
  Switch,
} from '../controls.js';
import { Part } from '../settings.js';
import { DescriptionSection, Glyph, Labelled, StateRow, TextRow } from './parts.js';

// One row to many is never drawn by the hand, which goes from the row that points: only an agent says so
const ONE_TO_MANY = {
  label: 'One to many',
  icon: 'oneToMany',
  ends: { fromEnd: 'one', toEnd: 'many' },
} as const;

const ON_DELETED: readonly { value: OnDelete; label: string }[] = [
  { value: '', label: 'Not said' },
  { value: 'restrict', label: 'Refused' },
  { value: 'cascade', label: 'Deletes these rows too' },
  { value: 'setNull', label: 'Empties the column' },
  { value: 'setDefault', label: 'Gives the default' },
];

/** What a deletion of the row pointed at does; nothing to say when no foreign key guarantees it. */
export function OnDeleteMenu({
  def,
  set,
}: {
  def: RelationDef;
  set: (onDelete: OnDelete) => void;
}): ReactElement {
  const said = ON_DELETED.find(({ value }) => value === def.onDelete)?.label ?? '';

  return (
    <MenuField
      label="On delete"
      face={<span>{said}</span>}
      value={said}
      disabled={def.unenforced ? 'Nothing guarantees this relation' : undefined}
      entries={ON_DELETED.map(({ value, label }) => ({
        label,
        chosen: value === def.onDelete,
        choose: () => {
          set(value);
        },
      }))}
    />
  );
}

/** How many rows stand at each end of a relation. */
export function RowCounts({
  desk,
  relation: { key, def },
}: {
  desk: DatabaseDesk;
  relation: Relation;
}): ReactElement {
  const counts = def.fromEnd === 'one' && def.toEnd === 'many' ? [...COUNTS, ONE_TO_MANY] : COUNTS;

  return (
    <Section title="Rows">
      <IconChoices<string>
        label="Rows"
        value={
          counts.find(({ ends }) => ends.fromEnd === def.fromEnd && ends.toEnd === def.toEnd)?.label
        }
        choices={counts.map(({ label, icon }) => ({
          label,
          value: label,
          icon: <Glyph name={icon} />,
        }))}
        choose={(said) => {
          const ends = counts.find(({ label }) => label === said)?.ends;

          if (ends) {
            desk.setRelation(key, ends);
          }
        }}
      />
    </Section>
  );
}

/** The panel of a relation selected. */
export function RelationPanel({
  desk,
  relation,
  model,
}: {
  desk: DatabaseDesk;
  relation: Relation;
  model: DatabaseModel;
}): ReactElement | null {
  const { key, def } = relation;
  const from = model.tables.get(relation.from)?.def;
  const to = model.tables.get(relation.to)?.def;
  const set = (fields: Partial<Omit<RelationDef, 'kind'>>): void => {
    desk.setRelation(key, fields);
  };

  if (!from || !to) {
    return null;
  }

  return (
    <>
      <Pairs desk={desk} relation={relation} from={from} to={to} set={set} />
      <RowCounts desk={desk} relation={relation} />
      <Section title="Relation">
        <Part part="name">
          <TextRow
            label="Name"
            value={def.name}
            hint="None"
            set={(name) => {
              set({ name });
            }}
          />
        </Part>
        <Labelled label="On delete">
          <OnDeleteMenu
            def={def}
            set={(onDelete) => {
              set({ onDelete });
            }}
          />
        </Labelled>
        <Part part="enforced">
          <Switch
            label="Enforced"
            tip="Whether a foreign key guarantees it in the database"
            value={!def.unenforced}
            set={(enforced) => {
              set({ unenforced: !enforced });
            }}
          />
        </Part>
        <Part part="state">
          <StateRow
            value={def.state}
            set={(state) => {
              set({ state });
            }}
          />
        </Part>
      </Section>
      <DescriptionSection
        value={def.purpose}
        set={(purpose) => {
          set({ purpose });
        }}
      />
    </>
  );
}

// The pairs of columns, a column once on a side
function Pairs({
  desk,
  relation,
  from,
  to,
  set,
}: {
  desk: DatabaseDesk;
  relation: Relation;
  from: TableDef;
  to: TableDef;
  set: (fields: { pairs: ColumnPair[] }) => void;
}): ReactElement {
  const { pairs } = relation.def;
  const free = (table: TableDef, side: 0 | 1): number | undefined =>
    table.columns.find(({ id }) => !pairs.some((pair) => pair[side] === id))?.id;
  const [next, pointed] = [free(from, 0), free(to, 1)];

  return (
    <Section
      title="Joins"
      actions={
        <IconButton
          label="Add a pair of columns"
          icon={<PlusIcon />}
          disabled={
            next === undefined || pointed === undefined ? 'Every column is joined' : undefined
          }
          press={() => {
            if (next !== undefined && pointed !== undefined) {
              set({ pairs: [...pairs, [next, pointed]] });
            }
          }}
        />
      }
    >
      {pairs.map((pair, at) => (
        <Fragment key={pair.join(' ')}>
          {([0, 1] as const).map((side) => {
            const table = side === 0 ? from : to;
            const held = table.columns.find(({ id }) => id === pair[side]);
            const name = held?.name ?? '';
            const linked = desk.linked(side === 0 ? relation.from : relation.to);
            const face = (column: ColumnDef): ReactElement => (
              <Glyph name={columnIcon(column, linked?.has(column.id) === true)} size={14} />
            );

            return (
              <Labelled key={side} label={table.name}>
                <MenuField
                  label={`Column of ${table.name}`}
                  face={
                    <>
                      <i className="db-insp-field-icon">{held && face(held)}</i>
                      <span title={name}>{name}</span>
                    </>
                  }
                  value={name}
                  entries={table.columns
                    .filter(({ id }) => id === pair[side] || !pairs.some((one) => one[side] === id))
                    .map((column) => ({
                      label: column.name,
                      name: column.name,
                      note: column.type,
                      icon: face(column),
                      chosen: column.id === pair[side],
                      choose: () => {
                        set({
                          pairs: pairs.map((one, i) =>
                            i !== at ? one : side === 0 ? [column.id, one[1]] : [one[0], column.id],
                          ),
                        });
                      },
                    }))}
                />
                {side === 1 && pairs.length > 1 && (
                  <IconButton
                    label="Remove the pair"
                    icon={<MinusIcon />}
                    press={() => {
                      set({ pairs: pairs.filter((_, i) => i !== at) });
                    }}
                  />
                )}
              </Labelled>
            );
          })}
        </Fragment>
      ))}
    </Section>
  );
}
