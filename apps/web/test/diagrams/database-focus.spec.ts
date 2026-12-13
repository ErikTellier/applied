// The schema's graph for the focus and the path (docs/specs/database-detail-levels.md, items 9 to
// 13): the neighbourhood at each depth, the shortest path (stable, either direction, none), and
// what fades.
import { describe, expect, it } from 'vitest';
import {
  fadedBy,
  neighbourhood,
  schemaGraph,
  shortestPath,
  type SchemaEdge,
} from '../../src/diagrams/database-focus.js';

// invoice_lines → products ← stock → warehouses; orders → products; audit_log alone; an enum
// `unit` used by products
const names = ['invoice_lines', 'products', 'stock', 'warehouses', 'orders', 'audit_log', 'unit'];
const edges: SchemaEdge[] = [
  { key: 'a1', a: 'invoice_lines', b: 'products' },
  { key: 'a2', a: 'stock', b: 'products' },
  { key: 'a3', a: 'stock', b: 'warehouses' },
  { key: 'a4', a: 'orders', b: 'products' },
  { key: undefined, a: 'products', b: 'unit' },
];
const graph = schemaGraph(
  names.map((name) => ({ key: name, name })),
  edges,
);

describe('neighbourhood', () => {
  it('reaches one relation away, then two, then every table reachable', () => {
    expect([...neighbourhood(graph, ['invoice_lines'], 1)].sort()).toEqual([
      'invoice_lines',
      'products',
    ]);
    expect([...neighbourhood(graph, ['invoice_lines'], 2)].sort()).toEqual([
      'invoice_lines',
      'orders',
      'products',
      'stock',
      'unit',
    ]);
    expect(neighbourhood(graph, ['invoice_lines'], Infinity).has('warehouses')).toBe(true);
    expect(neighbourhood(graph, ['invoice_lines'], Infinity).has('audit_log')).toBe(false);
  });
});

describe('shortestPath', () => {
  it('finds the shortest chain, whatever the relations go', () => {
    const path = shortestPath(graph, 'invoice_lines', 'warehouses');

    expect(path?.nodes).toEqual(['invoice_lines', 'products', 'stock', 'warehouses']);
    expect(path?.edges.map((edge) => edge.key)).toEqual(['a1', 'a2', 'a3']);
    expect(shortestPath(graph, 'warehouses', 'invoice_lines')?.nodes).toHaveLength(4);
  });

  it('says there is none between tables not joined', () => {
    expect(shortestPath(graph, 'invoice_lines', 'audit_log')).toBeUndefined();
  });

  it('takes the same path each time among paths as short, by name', () => {
    const square = schemaGraph(
      ['a', 'b', 'c', 'd'].map((name) => ({ key: name, name })),
      [
        { key: 'x', a: 'a', b: 'c' },
        { key: 'y', a: 'a', b: 'b' },
        { key: 'z', a: 'b', b: 'd' },
        { key: 'w', a: 'c', b: 'd' },
      ],
    );

    expect(shortestPath(square, 'a', 'd')?.nodes).toEqual(['a', 'b', 'd']);
  });
});

describe('fadedBy', () => {
  it('fades every node and relation the focus does not keep', () => {
    const kept = neighbourhood(graph, ['invoice_lines'], 1);
    const faded = fadedBy(graph, kept);

    expect(faded.nodes.has('invoice_lines')).toBe(false);
    expect(faded.nodes.has('stock')).toBe(true);
    expect([...faded.relations].sort()).toEqual(['a2', 'a3', 'a4']);
  });

  it("keeps a path's relations alone", () => {
    const path = shortestPath(graph, 'invoice_lines', 'stock');
    const faded = fadedBy(graph, new Set(path?.nodes), new Set(path?.edges));

    expect([...faded.relations].sort()).toEqual(['a3', 'a4']);
  });
});
