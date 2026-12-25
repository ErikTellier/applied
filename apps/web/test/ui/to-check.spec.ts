// "To check" in the search (docs/specs/one-simple-app.md, item 8): the slips of every database page and the lines
// and tests that fail, the page shown first, each going to its place; what is only not described apart; a
// page that does not answer left out.
import { newTable } from '../../src/database/table-edits.js';
import { writeDefinition } from '@applied/contracts/database';
import type { PageDatabase } from '../../src/api/database.js';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import type { Variable } from '../../src/api/variables.js';
import { toCheck } from '../../src/ui/shell/to-check.js';

const page = (
  id: number,
  title: string,
  kind: NotebookPage['kind'] = 'database',
): NotebookPage => ({
  id,
  title,
  kind,
  section: 1,
  parent: 0,
  ord: id,
  created: '2026-12-24T10:00:00.000Z',
  region: id,
  view: null,
});
const NOTEBOOK: Notebook = {
  sections: [],
  pages: [page(1, 'Shop'), page(2, 'Stock'), page(3, 'Sums', 'variables'), page(4, 'Gone')],
};
const BOX = { x: 10, y: 20, width: 100, height: 50 };
const database = (name: string): PageDatabase => ({
  seq: 1,
  level: 'all',
  tables: [
    {
      id: 7,
      ...BOX,
      color: 0,
      parent: null,
      locked: false,
      definition: writeDefinition(newTable(name)),
    },
  ],
  types: [],
  views: [],
  groups: [],
  relations: [],
  marks: [
    { rule: 'noPurpose', text: `${name} is not described`, underlined: false, brick: 7 },
    { rule: 'noType', text: `${name}.id has no type`, underlined: true, brick: 7, column: 1 },
    { rule: 'noKey', text: 'gone', underlined: true, brick: 99 },
  ],
  page: '',
  pageRev: 0,
});
const read = (id: number): Promise<PageDatabase> =>
  id === 4
    ? Promise.reject(new Error('gone'))
    : Promise.resolve(database(id === 1 ? 'orders' : 'parts'));
const line = (id: number, fields: Partial<Variable>): Variable => ({
  id,
  name: `line ${String(id)}`,
  line: `line ${String(id)}`,
  kind: 'number',
  ord: id,
  home: 3,
  ...fields,
});

describe('toCheck', () => {
  it('lists what is wrong everywhere, the page shown first, and where each is', async () => {
    const lines = [
      line(1, { formula: 'a', result: { error: 'a is not known' } }),
      line(2, { formula: 'b', result: { text: '3' } }),
      line(3, { kind: 'test', result: { text: 'False', test: false } }),
      line(4, { kind: 'test', result: { text: 'True', test: true } }),
    ];
    const { wrong, unsaid } = await toCheck(NOTEBOOK, lines, 2, undefined, read);

    expect(wrong.map(({ label, under }) => [label, under])).toEqual([
      ['parts.id', 'no type · Stock'],
      ['orders.id', 'no type · Shop'],
      ['line 3', 'False · Sums'],
      ['line 1', 'a is not known · Sums'],
    ]);
    expect(wrong[0]?.pick).toEqual({ page: 2, object: '#7', box: BOX, column: 1 });
    expect(wrong[2]?.pick).toEqual({ page: 3, variable: 3 });
    expect(unsaid.map(({ label }) => label)).toEqual(['parts', 'orders']);
  });
});
