// A Database page's schema as a graph, for the focus on a table's neighbours and the path between
// two tables (docs/specs/database-detail-levels.md, items 9 to 13): its tables and enums are the
// nodes, its relations the edges (whatever their direction), and an enum is joined to the tables
// with a column of its type. Pure, apart from the engine and PixiJS, so it is unit tested alone:
// the engine builds the graph once a focus asks it (never per frame), then reads what stays lit
// and what fades. Nothing here is saved: a focus is a view.

/** A node: a table's or an enum's key, and its name (the order its neighbours are visited in). */
export interface SchemaNode {
  key: string;
  name: string;
}

/** An edge: a relation's key and its two nodes' keys; an enum's link has no key of its own. */
export interface SchemaEdge {
  key: string | undefined;
  a: string;
  b: string;
}

/**
 * SchemaGraph
 *
 * Usage:  the schema as the focus walks it: each node's edges, by its key, in its neighbours'
 * name order (so a walk and a path are the same each time).
 */
export interface SchemaGraph {
  nodes: Map<string, SchemaNode>;
  edges: Map<string, SchemaEdge[]>;
}

/**
 * schemaGraph
 *
 * Args:    nodes: the page's tables and enums; edges: its relations and enum links, between
 *          nodes (an edge with an end that is no node is left out)
 * Returns: the graph, each node's edges sorted by the name of the node across them
 */
export function schemaGraph(
  nodes: readonly SchemaNode[],
  edges: readonly SchemaEdge[],
): SchemaGraph {
  const graph: SchemaGraph = { nodes: new Map(), edges: new Map() };

  for (const node of nodes) {
    graph.nodes.set(node.key, node);
    graph.edges.set(node.key, []);
  }

  for (const edge of edges) {
    const a = graph.edges.get(edge.a);
    const b = graph.edges.get(edge.b);

    if (!a || !b) {
      continue;
    }

    a.push(edge);

    if (edge.a !== edge.b) {
      b.push(edge);
    }
  }

  const nameOf = (key: string): string => graph.nodes.get(key)?.name ?? '';

  for (const [key, list] of graph.edges) {
    list.sort((one, two) => {
      const first = nameOf(one.a === key ? one.b : one.a);
      const second = nameOf(two.a === key ? two.b : two.a);
      return first < second ? -1 : first > second ? 1 : 0;
    });
  }

  return graph;
}

/**
 * neighbourhood
 *
 * Args:    graph: the schema; centres: the nodes the focus is on; depth: how many edges away a
 *          node may be (Infinity: every node reachable)
 * Returns: the nodes within that many edges of a centre, the centres included
 */
export function neighbourhood(
  graph: SchemaGraph,
  centres: readonly string[],
  depth: number,
): Set<string> {
  const reached = new Set<string>();
  let frontier: string[] = [];

  for (const centre of centres) {
    if (graph.nodes.has(centre) && !reached.has(centre)) {
      reached.add(centre);
      frontier.push(centre);
    }
  }

  for (let step = 0; step < depth && frontier.length > 0; step += 1) {
    const next: string[] = [];

    for (const node of frontier) {
      for (const edge of graph.edges.get(node) ?? []) {
        const other = edge.a === node ? edge.b : edge.a;

        if (!reached.has(other)) {
          reached.add(other);
          next.push(other);
        }
      }
    }

    frontier = next;
  }

  return reached;
}

/** A path between two nodes: its nodes in order, and the edges between them. */
export interface SchemaPath {
  nodes: string[];
  edges: SchemaEdge[];
}

/**
 * shortestPath
 *
 * Args:    graph: the schema; from, to: two nodes' keys
 * Returns: the shortest chain of edges joining them, whatever the relations' directions; of
 *          several as short, the one met first visiting neighbours in name order; undefined when
 *          none joins them (or a node is not in the graph)
 */
export function shortestPath(graph: SchemaGraph, from: string, to: string): SchemaPath | undefined {
  if (!graph.nodes.has(from) || !graph.nodes.has(to)) {
    return undefined;
  }

  const came = new Map<string, { node: string; edge: SchemaEdge } | null>([[from, null]]);
  let frontier = [from];

  while (frontier.length > 0 && !came.has(to)) {
    const next: string[] = [];

    for (const node of frontier) {
      for (const edge of graph.edges.get(node) ?? []) {
        const other = edge.a === node ? edge.b : edge.a;

        if (!came.has(other)) {
          came.set(other, { node, edge });
          next.push(other);
        }
      }
    }

    frontier = next;
  }

  if (!came.has(to)) {
    return undefined;
  }

  const nodes = [to];
  const edges: SchemaEdge[] = [];

  for (let step = came.get(to); step; step = came.get(step.node)) {
    nodes.unshift(step.node);
    edges.unshift(step.edge);
  }

  return { nodes, edges };
}

/**
 * fadedBy
 *
 * Args:    graph: the schema; kept: the nodes that stay as they are; keptEdges: the edges that
 *          stay (undefined: every edge between two kept nodes)
 * Returns: the nodes and the relations (edges with a key) drawn faded: every other one
 */
export function fadedBy(
  graph: SchemaGraph,
  kept: ReadonlySet<string>,
  keptEdges?: ReadonlySet<SchemaEdge>,
): { nodes: Set<string>; relations: Set<string> } {
  const nodes = new Set<string>();
  const relations = new Set<string>();

  for (const key of graph.nodes.keys()) {
    if (!kept.has(key)) {
      nodes.add(key);
    }
  }

  for (const list of graph.edges.values()) {
    for (const edge of list) {
      const stays = keptEdges ? keptEdges.has(edge) : kept.has(edge.a) && kept.has(edge.b);

      if (edge.key !== undefined && !stays) {
        relations.add(edge.key);
      }
    }
  }

  return { nodes, relations };
}
