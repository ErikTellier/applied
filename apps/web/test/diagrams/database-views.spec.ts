// A Database page's views and schemas (docs/specs/database-schemas-views.md): the views' and read
// links' definitions and the names (schemas, split, resolved, enum types, a query's words) as the
// shared fixtures say, and the pure edits on a view (columns, reads, sources).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { schemaOf } from '../../src/diagrams/database-model.js';
import { rowsHeight, viewSize } from '../../src/diagrams/database-layout.js';
import {
  addRead,
  addViewColumn,
  columnsFrom,
  followSources,
  fullName,
  inSchema,
  moveViewColumns,
  newViewDef,
  pointRead,
  queryNames,
  queryWords,
  readView,
  readViewLink,
  refreshReadNames,
  removeRead,
  resolveEnum,
  resolveName,
  splitName,
  writeView,
  writeViewLink,
  type NamedObject,
} from '../../src/diagrams/database-views.js';

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`../../../../packages/contracts/fixtures/${name}.json`, import.meta.url),
      'utf8',
    ),
  );
}

const definitions = fixture('database-definitions') as {
  views: { text: string; view: unknown; canonical: string }[];
  notViews: string[];
  viewLinks: { text: string; read: number; canonical: string | null }[];
};

const names = fixture('database-names') as {
  schemas: { value: unknown; schema: string | null }[];
  split: { text: string; schema: string | null; name: string }[];
  objects: (NamedObject & { schema?: string })[];
  resolve: { text: string; found: unknown }[];
  enums: { schema: string | null; type: string; key: string | null }[];
  words: { query: string; words: string[][] }[];
  queries: { query: string; keys: string[] }[];
};

describe('the views', () => {
  it('reads and writes the views as the fixtures say', () => {
    for (const { text, view, canonical } of definitions.views) {
      const read = readView(text);
      expect(read).toEqual(view);

      if (read !== undefined) {
        expect(writeView(read)).toBe(canonical);
        expect(readView(writeView(read))).toEqual(read);
      }
    }
  });

  it('reads no view from a text that is not one', () => {
    for (const text of definitions.notViews) {
      expect(readView(text)).toBeUndefined();
    }
  });

  it('reads and writes the read links', () => {
    for (const { text, read, canonical } of definitions.viewLinks) {
      expect(readViewLink(text)).toBe(read);

      if (canonical !== null) {
        expect(writeViewLink(read)).toBe(canonical);
      }
    }
  });
});

describe('the names', () => {
  it('keeps schemas and splits names as the fixtures say', () => {
    for (const { value, schema } of names.schemas) {
      expect(schemaOf(value) ?? null).toBe(schema);
    }

    for (const { text, schema, name } of names.split) {
      const split = splitName(text);
      expect(split.schema ?? null).toBe(schema);
      expect(split.name).toBe(name);
    }

    expect(fullName('billing', 'invoices')).toBe('billing.invoices');
    expect(fullName(undefined, 'invoices')).toBe('invoices');
  });

  it('resolves names and enum types as the fixtures say', () => {
    for (const { text, found } of names.resolve) {
      expect(resolveName(names.objects, text)).toEqual(found);
    }

    for (const { schema, type, key } of names.enums) {
      expect(resolveEnum(names.objects, schema ?? undefined, type) ?? null).toBe(key);
    }
  });

  it("finds a query's words and the objects they name as the fixtures say", () => {
    for (const { query, words } of names.words) {
      expect(queryWords(query)).toEqual(words);
    }

    for (const { query, keys } of names.queries) {
      expect(queryNames(query, names.objects)).toEqual(keys);
    }
  });
});

describe('the edits on a view', () => {
  const invoices = [
    { id: 1, name: 'id', type: 'uuid' },
    { id: 3, name: 'total', type: 'numeric(10,2)' },
  ];

  it('adds a read and columns from it, sourced and typed', () => {
    const { view, id } = addRead(newViewDef('unpaid'), 'billing.invoices');
    const listed = columnsFrom(view, id, invoices);

    expect(listed.columns).toEqual([
      { id: 2, name: 'id', type: 'uuid', source: { read: 1, column: 1 }, note: null },
      { id: 3, name: 'total', type: 'numeric(10,2)', source: { read: 1, column: 3 }, note: null },
    ]);
    // Taken again, nothing is added twice
    expect(columnsFrom(listed, id, invoices)).toEqual(listed);
  });

  it('follows its sources, clears them with their read, and points a read again', () => {
    const { view, id } = addRead(newViewDef('unpaid'), 'billing.invoices');
    const listed = columnsFrom(view, id, invoices);
    const typed = followSources(listed, (read, column) =>
      read === id && column === 3 ? 'numeric(12,2)' : undefined,
    );

    expect(typed.columns[1]?.type).toBe('numeric(12,2)');
    expect(followSources(typed, () => undefined)).toBe(typed);

    const pointed = pointRead(typed, id, 'archive.invoices', [
      { id: 1, name: 'id' },
      { id: 9, name: 'total' },
    ]);
    expect(pointed.reads).toEqual([{ id, name: 'archive.invoices' }]);
    expect(pointed.columns.map((column) => column.source)).toEqual([
      { read: id, column: 1 },
      { read: id, column: 9 },
    ]);

    const removed = removeRead(pointed, id);
    expect(removed.reads).toEqual([]);
    expect(removed.columns.every((column) => column.source === null)).toBe(true);
    expect(removed.columns[1]?.type).toBe('numeric(12,2)');
  });

  it('writes its reads names again, moves columns and sets a schema', () => {
    const { view } = addRead(newViewDef('v'), 'invoices');
    expect(refreshReadNames(view, () => 'billing.invoices').reads[0]?.name).toBe(
      'billing.invoices',
    );
    expect(refreshReadNames(view, () => undefined)).toBe(view);

    const two = addViewColumn(addViewColumn(view, undefined, 'a').view, undefined, 'b').view;
    expect(moveViewColumns(two, [3], -1).columns.map((column) => column.name)).toEqual(['b', 'a']);

    expect(inSchema(two, 'reports').schema).toBe('reports');
    expect('schema' in inSchema(inSchema(two, 'reports'), 'public')).toBe(false);
  });

  it('is sized as a table with its rows', () => {
    const measure = (text: string): number => text.length * 7;
    const view = addViewColumn(newViewDef('v', 'reports'), undefined, 'a', 'text').view;

    expect(viewSize(view, measure)).toEqual({ width: 280, height: 2 + 44 + rowsHeight(1, 34) });
    expect(viewSize(newViewDef('v'), measure).height).toBe(46);
  });
});
