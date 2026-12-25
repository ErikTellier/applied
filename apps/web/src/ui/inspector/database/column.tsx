// A column's panel (docs/specs/database-diagram.md, item 8 and step DB6), when one is selected in its table:
// its type and its size, whether it is of the key, may be empty, is unique or counts by itself, its default;
// the relation it points by, when it has one; its description; its state and its check; then its place among
// the others and its deletion.
import type { ReactElement } from 'react';
import type { ColumnDef, TypeDef } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import { typesOffered } from '../../../database/editing/types-offered.js';
import { kindIcon, ownKind } from '../../../database/icons.js';
import type { DatabaseModel, Relation, TableBlock } from '../../../database/model.js';
import { changeColumn, moveColumn } from '../../../database/table-edits.js';
import { DeleteIcon } from '../../icons.js';
import {
  IconButton,
  IconChoices,
  MenuField,
  MinusIcon,
  Section,
  type IconChoice,
} from '../controls.js';
import { Part } from '../settings.js';
import {
  Arrow,
  DescriptionSection,
  Glyph,
  Labelled,
  PartSection,
  StateRow,
  TextRow,
} from './parts.js';
import { OnDeleteMenu } from './relation.js';

/**
 * TypeRow
 *
 * Args:    type, size: what it is now; named: the page's enums and named types; set: called with what
 *          changes
 * Returns: the types proposed, the page's own last, and the size beside; any other word is typed in the
 *          row itself
 */
export function TypeRow({
  type,
  size,
  named,
  set,
}: {
  type: string;
  size: string;
  named: readonly TypeDef[];
  set: (fields: { type?: string; size?: string }) => void;
}): ReactElement {
  const { choices } = typesOffered('', named, true);
  const own = ownKind(type, named);

  return (
    <div className="insp-row">
      <MenuField
        label="Type"
        face={
          <>
            <i className={own ? 'db-insp-field-icon own' : 'db-insp-field-icon'}>
              <Glyph name={kindIcon(type, own)} size={14} />
            </i>
            <span>{type === '' ? 'Not said yet' : type}</span>
          </>
        }
        value={type}
        entries={choices.map(({ word, note, from, own: kind }, i) => ({
          label: word,
          name: word,
          note,
          icon: <Glyph name={kindIcon(word, kind)} size={14} />,
          style: from === 'page' ? { color: '#6d4aff' } : undefined,
          chosen: word === type,
          apart: from === 'page' && choices[i - 1]?.from === 'list',
          choose: () => {
            set({ type: word });
          },
        }))}
      />
      <span className="db-insp-size">
        <TextRow
          label="Size"
          bare
          value={size}
          hint="Size"
          set={(said) => {
            set({ size: said });
          }}
        />
      </span>
    </div>
  );
}

type Mark = 'key' | 'empty' | 'unique' | 'increment';

const MARKS: readonly IconChoice<Mark>[] = [
  { label: 'Primary key', value: 'key', keys: 'K', icon: <Glyph name="key" /> },
  { label: 'May be empty', value: 'empty', keys: 'N', icon: <Glyph name="untyped" /> },
  { label: 'Unique', value: 'unique', keys: 'U', icon: <Glyph name="once" /> },
  { label: 'Counts by itself', value: 'increment', icon: <Glyph name="auto" /> },
];

/** The panel of a column selected. */
export function ColumnPanel({
  desk,
  block,
  column,
  named,
  model,
}: {
  desk: DatabaseDesk;
  block: TableBlock;
  column: ColumnDef;
  named: readonly TypeDef[];
  model: DatabaseModel;
}): ReactElement {
  const { key, def } = block;
  const change = (fields: Partial<Omit<ColumnDef, 'id'>>): void => {
    desk.setTable(key, (now) => changeColumn(now, column.id, fields));
  };
  const at = def.columns.indexOf(column);
  const move = (to: number) => () => {
    desk.setTable(key, (now) => moveColumn(now, column.id, to));
  };
  const links = [...model.relations.values()].filter(
    (link) => link.from === key && link.def.pairs.some(([pointing]) => pointing === column.id),
  );

  return (
    <>
      <Section title="Type">
        <TypeRow type={column.type} size={column.size} named={named} set={change} />
        <IconChoices<Mark>
          label="What it holds"
          value={undefined}
          choices={MARKS}
          pressed={({ value }) => value !== undefined && column[value]}
          choose={(mark) => {
            change({ [mark]: !column[mark] });
          }}
        />
        <Part part="default">
          <TextRow
            label="Default"
            value={column.default}
            hint="None"
            set={(value) => {
              change({ default: value });
            }}
          />
        </Part>
      </Section>
      {links.map((link) => (
        <Link key={link.key} desk={desk} link={link} column={column.id} model={model} />
      ))}
      <DescriptionSection
        value={column.purpose}
        set={(purpose) => {
          change({ purpose });
        }}
      />
      <PartSection title="Column" parts={['state', 'check']}>
        <Part part="state">
          <StateRow
            value={column.state}
            set={(state) => {
              change({ state });
            }}
          />
        </Part>
        <Part part="check">
          <TextRow
            label="Check"
            value={column.check}
            hint="None"
            set={(check) => {
              change({ check });
            }}
          />
        </Part>
      </PartSection>
      <Section label="Arrange">
        <div role="group" aria-label="Arrange" className="insp-row insp-arrange">
          <IconButton
            label="Move up (Alt+Up)"
            icon={<Arrow />}
            press={move(at - 1)}
            disabled={at === 0 ? 'It is the first' : undefined}
          />
          <IconButton
            label="Move down (Alt+Down)"
            icon={<Arrow down />}
            press={move(at + 1)}
            disabled={at === def.columns.length - 1 ? 'It is the last' : undefined}
          />
          <span className="insp-grow" />
          <IconButton
            label="Delete the column (Del)"
            icon={<DeleteIcon />}
            danger
            press={() => {
              desk.deleteColumn(key, column.id);
            }}
          />
        </div>
      </Section>
    </>
  );
}

// The relation the column points by: where it goes, among the tables with a key of one column, and what a
// deletion there does. One of several columns is changed from its own panel, which holds them all
function Link({
  desk,
  link,
  column,
  model,
}: {
  desk: DatabaseDesk;
  link: Relation;
  column: number;
  model: DatabaseModel;
}): ReactElement {
  const { pairs } = link.def;
  const to = model.tables.get(link.to)?.def;
  const pointed = pairs.find(([pointing]) => pointing === column)?.[1];
  const face = `${to?.name ?? ''}.${to?.columns.find(({ id }) => id === pointed)?.name ?? ''}`;

  return (
    <Section
      title="Relation"
      actions={
        <IconButton
          label="Remove the relation"
          icon={<MinusIcon />}
          press={() => {
            desk.deleteRelation(link.key);
          }}
        />
      }
    >
      <div className="insp-row">
        <MenuField
          label="Goes to"
          face={
            <>
              <i className="db-insp-field-icon link">
                <Glyph name="link" size={14} />
              </i>
              <span>{face}</span>
            </>
          }
          value={face}
          disabled={pairs.length > 1 ? 'It joins several columns: select its line' : undefined}
          entries={[...model.tables.values()].flatMap(({ key, def }) => {
            const [one, ...more] = def.columns.filter((held) => held.key);
            const label = `${def.name}.${one?.name ?? ''}`;

            return one && more.length === 0
              ? [
                  {
                    label,
                    name: label,
                    note: one.type,
                    chosen: key === link.to,
                    choose: () => {
                      desk.setTarget(link.key, key);
                    },
                  },
                ]
              : [];
          })}
        />
      </div>
      <Labelled label="On delete">
        <OnDeleteMenu
          def={link.def}
          set={(onDelete) => {
            desk.setRelation(link.key, { onDelete });
          }}
        />
      </Labelled>
    </Section>
  );
}
