// A view's read links and sourced columns kept in step with the page (apps/web/src/diagrams/
// database-view-links.ts, docs/specs/database-schemas-views.md, items 9 and 12): a table's type
// changed reaches the view reading it, in the same batch; a block moved places its links again.
import type { BrickFields } from '@applied/contracts/change';
import { describe, expect, it } from 'vitest';
import type { PageArrow } from '../../src/board/arrows.js';
import type { EditChange } from '../../src/board/board-editor.js';
import { blankColumn, writeTable, type TableDef } from '../../src/diagrams/database-model.js';
import type { RelationWorld } from '../../src/diagrams/database-relations.js';
import { ROLE_VIEW, followViews, readLinkArrow } from '../../src/diagrams/database-view-links.js';
import {
  addRead,
  columnsFrom,
  newViewDef,
  readView,
  writeView,
  type ViewDef,
} from '../../src/diagrams/database-views.js';

const invoices: TableDef = {
  name: 'invoices',
  icon: null,
  note: null,
  next: 3,
  columns: [blankColumn(1, 'id', 'uuid'), blankColumn(2, 'total', 'numeric')],
};

// unpaid (#2) reads invoices (#1), its two columns taken from it
function page(): { bricks: Map<string, BrickFields>; arrows: Map<string, PageArrow> } {
  const read = addRead(newViewDef('unpaid'), 'invoices');
  const view = columnsFrom(read.view, read.id, invoices.columns);
  const table = { x: 0, y: 0, width: 280, height: 130, role: 1, text: writeTable(invoices) };
  const shown = { x: 500, y: 0, width: 280, height: 130, role: ROLE_VIEW, text: writeView(view) };
  const arrow = readLinkArrow({ key: '#2', ...shown }, { key: '#1', ...table }, read.id);

  return {
    bricks: new Map([
      ['#1', table as BrickFields],
      ['#2', shown as BrickFields],
    ]),
    arrows: new Map([['a#1', arrow]]),
  };
}

const world = (
  bricks: Map<string, BrickFields>,
  arrows: Map<string, PageArrow>,
): RelationWorld => ({
  fieldsOf: (key) => bricks.get(key),
  keysOf: (key) => [key],
  arrowOf: (key) => arrows.get(key),
  arrowsOf: (key) =>
    [...arrows].flatMap(([own, arrow]) =>
      arrow.start.brick === key || arrow.end.brick === key ? [own] : [],
    ),
  brickKey: (id) => (typeof id === 'number' ? `#${String(id)}` : id),
  arrowKey: (id) => (typeof id === 'number' ? `a#${String(id)}` : id),
});

const size = (): { width: number; height: number } => ({ width: 280, height: 130 });

describe('followViews', () => {
  it("gives a view's sourced column its source's new type", () => {
    const { bricks, arrows } = page();
    const typed: TableDef = {
      ...invoices,
      columns: [invoices.columns[0], { ...blankColumn(2, 'total', 'numeric(12,2)') }].flatMap(
        (column) => (column ? [column] : []),
      ),
    };
    const changes: EditChange[] = [{ op: 'update', id: 1, fields: { text: writeTable(typed) } }];
    const follow = followViews(changes, world(bricks, arrows), size);
    const update = follow.find((change) => !('kind' in change) && change.op === 'update');
    const text =
      update && 'fields' in update ? (update.fields as { text?: string }).text : undefined;
    const view: ViewDef | undefined = text === undefined ? undefined : readView(text);

    expect(view?.columns.map((column) => column.type)).toEqual(['uuid', 'numeric(12,2)']);
  });

  it('finds the view by the live keys its link was made with', () => {
    // The link made in the page names the blocks by their live keys; the batch by saved ids
    const { bricks, arrows } = page();
    const link = arrows.get('a#1');

    if (!link) {
      throw new Error('No link');
    }

    arrows.set('a#1', {
      ...link,
      start: { ...link.start, brick: 'r2' },
      end: { ...link.end, brick: 'r1' },
    });
    const aliases = new Map([
      ['#1', ['#1', 'r1']],
      ['r1', ['r1', '#1']],
      ['#2', ['#2', 'r2']],
      ['r2', ['r2', '#2']],
    ]);
    const base = world(bricks, arrows);
    const live: RelationWorld = {
      ...base,
      // The page holds the bricks by their live keys only
      fieldsOf: (key) => (key.startsWith('r') ? bricks.get(`#${key.slice(1)}`) : undefined),
      keysOf: (key) => aliases.get(key) ?? [key],
    };
    const typed: TableDef = {
      ...invoices,
      columns: invoices.columns.map((column) =>
        column.id === 2 ? { ...column, type: 'bigint' } : column,
      ),
    };
    const follow = followViews(
      [{ op: 'update', id: 1, fields: { text: writeTable(typed) } }],
      live,
      size,
    );
    const update = follow.find((change) => !('kind' in change) && change.op === 'update');
    const text =
      update && 'fields' in update ? (update.fields as { text?: string }).text : undefined;

    expect(text === undefined ? undefined : readView(text)?.columns[1]?.type).toBe('bigint');
  });

  it('places the links of a block moved again, and nothing when nothing changed', () => {
    const { bricks, arrows } = page();

    expect(followViews([], world(bricks, arrows), size)).toEqual([]);
    const moved = followViews(
      [{ op: 'update', id: 1, fields: { y: 300 } }],
      world(bricks, arrows),
      size,
    );
    expect(moved.some((change) => 'kind' in change && change.op === 'update')).toBe(true);
  });
});
