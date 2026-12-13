// A table's Indexes and Checks in the side panel (docs/specs/database-indexes.md, item 17), after
// its Columns: a row each (glyph, name or automatic name in grey, its parts or expression in
// short, UQ), "+ Add index" and "+ Add check". A click on a row selects that index or check on the
// board and opens it in place, its fields under it; every change is one edit of the table.
import type { ReactElement } from 'react';
import {
  addCheck,
  addIndex,
  checkName,
  checksOf,
  indexesOf,
  indexName,
  indexParts,
} from '../../diagrams/database-indexes.js';
import type { DatabaseEditing, TableDef } from '../../diagrams/database-model.js';
import { CheckFields } from './check-fields.js';
import { IndexFields } from './index-fields.js';

/** An index or a check open in the panel, and a counter that changes to focus its first field. */
export interface PartOpen {
  kind: 'index' | 'check';
  id: number;
  n?: number;
}

/**
 * PartGlyph
 *
 * Args:    kind: an index, a unique index or a check
 * Returns: its glyph, as the block's footer draws it
 */
export function PartGlyph({ kind }: { kind: 'index' | 'unique' | 'check' }): ReactElement {
  return (
    <span className="dbp-badge dbp-badge-part" aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
        {kind === 'check' ? (
          <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="3" />
        ) : kind === 'unique' ? (
          <>
            <circle cx="8" cy="15" r="5" stroke="currentColor" strokeWidth="2.5" />
            <path d="M11.5 11.5L20 3M17 6l3 3" stroke="currentColor" strokeWidth="2.5" />
          </>
        ) : (
          <path d="M4 6h16M4 12h11M4 18h6" stroke="currentColor" strokeWidth="3" />
        )}
      </svg>
    </span>
  );
}

/**
 * TableParts
 *
 * Args:    editing: the engine's; tableKey, table: the table shown; open: the index or check open;
 *          onOpen: one to open (undefined: fold)
 * Returns: the Indexes and Checks lists
 */
export function TableParts({
  editing,
  tableKey,
  table,
  open,
  onOpen,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
  open: PartOpen | undefined;
  onOpen: (part: PartOpen | undefined) => void;
}): ReactElement {
  const indexes = indexesOf(table);
  const checks = checksOf(table);
  const pick = (kind: 'index' | 'check', id: number): void => {
    if (open?.kind === kind && open.id === id) {
      editing.selectPart(tableKey);
      onOpen(undefined);
    } else {
      editing.selectPart(tableKey, kind, id);
      onOpen({ kind, id });
    }
  };
  const added = (kind: 'index' | 'check', made: { table: TableDef; id: number }): void => {
    editing.setTable(tableKey, made.table);
    editing.selectPart(tableKey, kind, made.id);
    onOpen({ kind, id: made.id, n: Date.now() });
  };
  const fold = (): void => {
    editing.selectPart(tableKey);
    onOpen(undefined);
  };

  return (
    <>
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Indexes · {indexes.length}</h3>
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            const column = table.columns.find((one) => !one.pk) ?? table.columns[0];
            added('index', addIndex(table, column ? [column.id] : []));
          }}
        >
          + Add index
        </button>
      </div>
      <ul className="dbp-columns" aria-label="Indexes">
        {indexes.map((index) => {
          const isOpen = open?.kind === 'index' && open.id === index.id;

          return (
            <li key={index.id} className={`dbp-column${isOpen ? ' dbp-column-open' : ''}`}>
              <div className="dbp-column-row">
                <button
                  type="button"
                  className="dbp-column-button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    pick('index', index.id);
                  }}
                >
                  <PartGlyph kind={index.unique ? 'unique' : 'index'} />
                  <span className={`dbp-column-name${index.name === null ? ' dbp-auto' : ''}`}>
                    {indexName(table, index)}
                  </span>
                  {index.unique && (
                    <span className="dbp-flags">
                      <span className="dbp-flag">UQ</span>
                    </span>
                  )}
                  <span className="dbp-column-type dbp-part-text">{indexParts(table, index)}</span>
                  <span className="dbp-chevron" aria-hidden="true">
                    {isOpen ? '▾' : '›'}
                  </span>
                </button>
              </div>
              {isOpen && (
                <IndexFields
                  key={index.id}
                  editing={editing}
                  tableKey={tableKey}
                  table={table}
                  index={index}
                  select={open.n}
                  onFold={fold}
                />
              )}
            </li>
          );
        })}
      </ul>
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Checks · {checks.length}</h3>
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            added('check', addCheck(table));
          }}
        >
          + Add check
        </button>
      </div>
      <ul className="dbp-columns" aria-label="Checks">
        {checks.map((check) => {
          const isOpen = open?.kind === 'check' && open.id === check.id;

          return (
            <li key={check.id} className={`dbp-column${isOpen ? ' dbp-column-open' : ''}`}>
              <div className="dbp-column-row">
                <button
                  type="button"
                  className="dbp-column-button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    pick('check', check.id);
                  }}
                >
                  <PartGlyph kind="check" />
                  <span className={`dbp-column-name${check.name === null ? ' dbp-auto' : ''}`}>
                    {checkName(table, check)}
                  </span>
                  <span className="dbp-column-type dbp-part-text">{check.expr}</span>
                  <span className="dbp-chevron" aria-hidden="true">
                    {isOpen ? '▾' : '›'}
                  </span>
                </button>
              </div>
              {isOpen && (
                <CheckFields
                  key={check.id}
                  editing={editing}
                  tableKey={tableKey}
                  table={table}
                  check={check}
                  select={open.n}
                  onFold={fold}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
