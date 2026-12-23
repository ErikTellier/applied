// A relation's panel (docs/specs/database-diagram.md, item 8): the columns it joins, one pair or more, how
// many rows stand at each end, what a deletion of the row pointed at does, whether a foreign key
// guarantees it, what it is for and its state.
import type { ReactElement } from 'react';
import type {
  ColumnPair,
  EndCount,
  OnDelete,
  RelationDef,
  TableDef,
} from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import type { DatabaseModel, Relation } from '../../../database/model.js';
import { DeleteIcon } from '../../icons.js';
import { IconButton, IconChoices, MenuField, PlusIcon, Section, Switch } from '../controls.js';
import { PurposeSection, StateSection } from './parts.js';

const ENDS = [
  { label: 'One', value: 'one' },
  { label: 'Many', value: 'many' },
] as const;

const ON_DELETED: readonly { value: OnDelete; label: string }[] = [
  { value: '', label: 'Not said' },
  { value: 'restrict', label: 'Refused' },
  { value: 'cascade', label: 'Deletes these rows too' },
  { value: 'setNull', label: 'Empties the column' },
  { value: 'setDefault', label: 'Gives the default' },
];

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

  const onDelete = ON_DELETED.find(({ value }) => value === def.onDelete)?.label ?? '';

  return (
    <>
      <PurposeSection
        value={def.purpose}
        set={(purpose) => {
          set({ purpose });
        }}
      />
      <Pairs from={from} to={to} def={def} set={set} />
      <Section title="Rows">
        {(
          [
            ['fromEnd', from.name],
            ['toEnd', to.name],
          ] as const
        ).map(([end, name]) => (
          <div key={end} className="insp-row">
            <span className="db-insp-label" title={name}>
              {name}
            </span>
            <IconChoices<EndCount>
              label={end === 'fromEnd' ? `Rows of ${name}` : `Rows of ${name} pointed at`}
              value={def[end]}
              choices={ENDS.map((one) => ({ ...one, icon: <span>{one.label}</span> }))}
              choose={(count) => {
                set({ [end]: count });
              }}
            />
          </div>
        ))}
        <div className="insp-row">
          <span className="db-insp-label">On delete</span>
          <MenuField
            label="On delete"
            face={<span>{onDelete}</span>}
            value={onDelete}
            disabled={def.unenforced ? 'Nothing guarantees this relation' : undefined}
            entries={ON_DELETED.map(({ value, label }) => ({
              label,
              chosen: value === def.onDelete,
              choose: () => {
                set({ onDelete: value });
              },
            }))}
          />
        </div>
        <Switch
          label="Not enforced"
          tip="Its foreign key was left out of the database on purpose"
          value={def.unenforced}
          set={(unenforced) => {
            set({ unenforced });
          }}
        />
      </Section>
      <StateSection
        value={def.state}
        set={(state) => {
          set({ state });
        }}
      />
    </>
  );
}

// The pairs of columns, a column once on a side
function Pairs({
  from,
  to,
  def,
  set,
}: {
  from: TableDef;
  to: TableDef;
  def: RelationDef;
  set: (fields: { pairs: ColumnPair[] }) => void;
}): ReactElement {
  const { pairs } = def;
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
        <div key={pair.join(' ')} className="insp-row">
          {([0, 1] as const).map((side) => {
            const table = side === 0 ? from : to;
            const name = table.columns.find(({ id }) => id === pair[side])?.name ?? '';

            return (
              <MenuField
                key={side}
                label={`Column of ${table.name}`}
                face={<span title={name}>{name}</span>}
                value={name}
                entries={table.columns
                  .filter(({ id }) => id === pair[side] || !pairs.some((one) => one[side] === id))
                  .map((column) => ({
                    label: column.name,
                    name: column.name,
                    note: column.type,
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
            );
          })}
          {pairs.length > 1 && (
            <IconButton
              label="Remove the pair"
              icon={<DeleteIcon />}
              danger
              press={() => {
                set({ pairs: pairs.filter((_, i) => i !== at) });
              }}
            />
          )}
        </div>
      ))}
    </Section>
  );
}
