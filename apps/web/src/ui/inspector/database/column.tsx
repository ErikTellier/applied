// A column's panel (docs/specs/database-diagram.md, item 8), when one is selected in its table: what it is
// for, its type and its length, its default, whether it is of the key, may be empty, is unique or counts by
// itself, its state and its check; then its place among the others and its deletion.
import type { ReactElement } from 'react';
import type { ColumnDef, TypeDef } from '@applied/contracts/database';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import { typesOffered } from '../../../database/editing/types-offered.js';
import type { TableBlock } from '../../../database/model.js';
import { changeColumn, moveColumn } from '../../../database/table-edits.js';
import { DeleteIcon } from '../../icons.js';
import { IconButton, MenuField, Section, Switch } from '../controls.js';
import { Arrow, PurposeSection, StateSection, TextRow } from './parts.js';

/**
 * TypeMenu
 *
 * Args:    label: its name; value: the type now; named: the page's enums and named types; set: called
 *          with the one chosen
 * Returns: the types proposed, the page's first; any other word is typed in the row itself
 */
export function TypeMenu({
  label,
  value,
  named,
  set,
}: {
  label: string;
  value: string;
  named: readonly TypeDef[];
  set: (type: string) => void;
}): ReactElement {
  const { choices } = typesOffered('', named);

  return (
    <div className="insp-row">
      <span className="db-insp-label">{label}</span>
      <MenuField
        label={label}
        face={<span>{value === '' ? 'Not said yet' : value}</span>}
        value={value}
        entries={choices.map(({ word, note, from }, i) => ({
          label: word,
          name: word,
          note,
          chosen: word === value,
          apart: from === 'list' && choices[i - 1]?.from === 'page',
          choose: () => {
            set(word);
          },
        }))}
      />
    </div>
  );
}

/** The panel of a column selected. */
export function ColumnPanel({
  desk,
  block,
  column,
  named,
}: {
  desk: DatabaseDesk;
  block: TableBlock;
  column: ColumnDef;
  named: readonly TypeDef[];
}): ReactElement {
  const { key, def } = block;
  const change = (fields: Partial<Omit<ColumnDef, 'id'>>): void => {
    desk.setTable(key, (now) => changeColumn(now, column.id, fields));
  };
  const at = def.columns.indexOf(column);
  const move = (to: number) => () => {
    desk.setTable(key, (now) => moveColumn(now, column.id, to));
  };

  return (
    <>
      <PurposeSection
        value={column.purpose}
        set={(purpose) => {
          change({ purpose });
        }}
      />
      <Section title="Column">
        <TypeMenu
          label="Type"
          value={column.type}
          named={named}
          set={(type) => {
            change({ type });
          }}
        />
        <TextRow
          label="Length"
          value={column.size}
          hint="None"
          set={(size) => {
            change({ size });
          }}
        />
        <TextRow
          label="Default"
          value={column.default}
          hint="None"
          set={(value) => {
            change({ default: value });
          }}
        />
        <Switch
          label="Primary key"
          tip="Primary key (K)"
          value={column.key}
          set={(on) => {
            change({ key: on });
          }}
        />
        <Switch
          label="May be empty"
          tip="May be empty (N)"
          value={column.empty}
          set={(empty) => {
            change({ empty });
          }}
        />
        <Switch
          label="Unique"
          tip="Unique (U)"
          value={column.unique}
          set={(unique) => {
            change({ unique });
          }}
        />
        <Switch
          label="Counts by itself"
          value={column.increment}
          set={(increment) => {
            change({ increment });
          }}
        />
      </Section>
      <StateSection
        value={column.state}
        set={(state) => {
          change({ state });
        }}
      />
      <Section title="Check">
        <TextRow
          label="Check"
          bare
          value={column.check}
          hint="What its values keep, as you would say it"
          set={(check) => {
            change({ check });
          }}
        />
      </Section>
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
