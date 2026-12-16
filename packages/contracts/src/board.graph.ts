// The graph layouts (docs/specs/auto-layout.md): a frame set to Tree, Layers or Radial places its
// children from the arrows between them, and fits itself around them. Placing them is a pure
// function of the frame's box, its layout, the children's boxes (in their reading order) and the
// links between them, written once here and once in Rust (crates/applied-contracts/src/graph.rs),
// so the page that edits a board and the server that seeds the gallery arrange a graph the same
// way. In Layers, a link that skips layers runs through a lane kept for it between the boxes
// (docs/specs/layers-long-edges.md), drawn by the bends the layout gives it. The shared fixtures (fixtures/graph-layouts.json) hold the cases both test suites check.
//
// Every step is written to be followed the same way in both languages: the same orders, the same
// sums in the same order, and every value rounded to 1/32 unit at the end.
import {
  MAX_BENDS,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from './board.arrow.js';
import { MIN_SIDE } from './board.brick.js';
import {
  DIRECTION_RIGHT,
  LAYOUT_LAYERS,
  LAYOUT_RADIAL,
  gapOf,
  paddingsOf,
  type Layout,
  type LayoutBox,
} from './board.layout.js';
import { bounded, type LayoutMore, NO_MORE } from './board.layout-more.js';

/**
 * GraphLink
 *
 * Usage:  an arrow between two children, by their indexes among them: `to` follows `from`.
 */
export interface GraphLink {
  readonly from: number;
  readonly to: number;
}

/**
 * GraphPlaced
 *
 * Usage:  what a graph layout gives: the frame's box, each child's box in the children's order, and
 *         in the links' order each link's start and end sides and its bends (x then y, the arrow's
 *         stored bends): through its lane for a link that skips layers in Layers, none otherwise.
 */
export interface GraphPlaced {
  readonly frame: LayoutBox;
  readonly children: LayoutBox[];
  readonly sides: [number, number][];
  readonly bends: number[][];
}

// A point of a link's way through its lane, before it is moved to the frame
interface Point {
  x: number;
  y: number;
}

// The smallest side a layout gives its frame, in board units: a brick's
const MIN_FRAME_SIDE = MIN_SIDE;

// How far apart a Tree's levels and the Layers' layers are, in gaps
const LEVEL_GAPS = 1.5;

// The crossing reduction's passes over the layers, down then up, in turn
const CROSSING_PASSES = 4;

/**
 * graphRoute
 *
 * Args:    mode: a graph mode
 * Returns: the route its links are drawn with: Straight around a centre, Elbow otherwise
 */
export function graphRoute(mode: number): number {
  return mode === LAYOUT_RADIAL ? ROUTE_STRAIGHT : ROUTE_ELBOW;
}

/**
 * arrangeGraph
 *
 * Args:
 *   - frame:    the frame's box
 *   - layout:   its layout, a graph mode
 *   - children: the children's boxes, in their reading order
 *   - links:    the arrows between them; a link to itself or out of range is ignored
 *   - more:     what its layout says past its number: its gap, its paddings, its bounds
 *
 * Returns: the frame's box, its corner kept and fitted to its children both ways (MIN_SIDE
 *          at least), each child's box, each link's sides and its bends; every value rounded to
 *          1/32 unit
 * Purpose: the one rule of the graph layouts (docs/specs/auto-layout.md, items 2 to 8, and
 *          docs/specs/layers-long-edges.md)
 */
export function arrangeGraph(
  frame: LayoutBox,
  layout: Layout,
  children: readonly LayoutBox[],
  links: readonly GraphLink[],
  more: LayoutMore = NO_MORE,
): GraphPlaced {
  const count = children.length;
  const gap = gapOf(layout, more);
  const pads = paddingsOf(layout, more);
  const valid = links.filter(
    (link) =>
      link.from !== link.to &&
      link.from >= 0 &&
      link.to >= 0 &&
      link.from < count &&
      link.to < count,
  );
  const graph = graphOf(count, valid);
  // The children's centres, before they are moved to the frame
  const centres: { x: number; y: number }[] = children.map(() => ({ x: 0, y: 0 }));
  const placed = new Array<boolean>(count).fill(false);
  // The rank of each child along the direction (its level or layer), for the links' sides
  const rank = new Array<number>(count).fill(0);
  const down = layout.direction !== DIRECTION_RIGHT;
  // Each link's way through its lane, for a link that skips layers in Layers
  let lanes: (Point[] | undefined)[] = [];

  if (layout.mode === LAYOUT_LAYERS) {
    lanes = placeLayers(children, graph, links, gap, down, centres, placed, rank);
  } else if (layout.mode === LAYOUT_RADIAL) {
    placeRadial(children, graph, gap, centres, placed, rank);
  } else {
    placeTree(children, graph, gap, down, centres, placed, rank);
  }

  // The graph's box so far, then every child not placed in a row under it
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < count; i += 1) {
    if (placed[i]) {
      const box = boxAt(children[i], centres[i]);
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
  }

  // The lanes, which may lie past the boxes
  for (const lane of lanes) {
    for (const point of lane ?? []) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }

  const graphed = minX !== Infinity;
  let cursor = graphed ? minX : 0;
  const top = graphed ? maxY + gap : 0;

  for (let i = 0; i < count; i += 1) {
    if (!placed[i]) {
      const child = at(children, i);
      const centre = at(centres, i);
      centre.x = cursor + child.width / 2;
      centre.y = top + child.height / 2;
      cursor += child.width + gap;
      minX = Math.min(minX, cursor - gap - child.width);
      minY = Math.min(minY, top);
      maxX = Math.max(maxX, cursor - gap);
      maxY = Math.max(maxY, top + child.height);
    }
  }

  if (count === 0) {
    return {
      frame: roundBox(frame),
      children: [],
      sides: links.map(() => [SIDE_S, SIDE_N]),
      bends: links.map(() => []),
    };
  }

  // Moved to the frame's inside, its corner kept
  const dx = frame.x + pads.left - minX;
  const dy = frame.y + pads.top - minY;
  const boxes = children.map((child, i) => {
    const box = boxAt(child, at(centres, i));
    return roundBox({ ...box, x: box.x + dx, y: box.y + dy });
  });

  return {
    frame: roundBox({
      x: frame.x,
      y: frame.y,
      width: bounded(
        Math.max(MIN_FRAME_SIDE, maxX - minX + (pads.left + pads.right)),
        more,
        'width',
      ),
      height: bounded(
        Math.max(MIN_FRAME_SIDE, maxY - minY + (pads.top + pads.bottom)),
        more,
        'height',
      ),
    }),
    children: boxes,
    sides: links.map((link) => sidesOf(layout.mode, down, link, centres, rank, children)),
    bends: links.map((_, i) => {
      const lane = lanes[i];
      const bends: number[] = [];

      if (lane && lane.length <= MAX_BENDS) {
        for (const point of lane) {
          bends.push(round32(point.x + dx), round32(point.y + dy));
        }
      }

      return bends;
    }),
  };
}

// The links read for the layouts: each child's successors and predecessors in the links' order
// (by their source, then their target, then as given), whether it has any link, and the roots
interface Graph {
  readonly next: number[][];
  readonly previous: number[][];
  readonly linked: boolean[];
  readonly roots: number[];
}

function graphOf(count: number, links: readonly GraphLink[]): Graph {
  const next: number[][] = Array.from({ length: count }, () => []);
  const previous: number[][] = Array.from({ length: count }, () => []);
  const linked = new Array<boolean>(count).fill(false);
  const sorted = links
    .map((link, i) => ({ link, i }))
    .sort((a, b) => a.link.from - b.link.from || a.link.to - b.link.to || a.i - b.i);

  for (const { link } of sorted) {
    at(next, link.from).push(link.to);
    at(previous, link.to).push(link.from);
    linked[link.from] = true;
    linked[link.to] = true;
  }

  // The children no link points to, in their reading order
  const roots: number[] = [];

  for (let i = 0; i < count; i += 1) {
    if (linked[i] && at(previous, i).length === 0) {
      roots.push(i);
    }
  }

  return { next, previous, linked, roots };
}

// A tree over the linked children: each one's parent is the first that reaches it, breadth first
// from the roots in their order, then from the first child not reached (a loop with no root)
interface Tree {
  readonly kids: number[][];
  readonly depth: number[];
  readonly tops: number[];
}

function treeOf(count: number, graph: Graph): Tree {
  const kids: number[][] = Array.from({ length: count }, () => []);
  const depth = new Array<number>(count).fill(0);
  const seen = new Array<boolean>(count).fill(false);
  const tops: number[] = [];
  const walk = (root: number): void => {
    seen[root] = true;
    tops.push(root);
    const queue = [root];

    for (let head = 0; head < queue.length; head += 1) {
      const node = at(queue, head);

      for (const next of at(graph.next, node)) {
        if (!seen[next]) {
          seen[next] = true;
          depth[next] = at(depth, node) + 1;
          at(kids, node).push(next);
          queue.push(next);
        }
      }
    }
  };

  for (const root of graph.roots) {
    if (!seen[root]) {
      walk(root);
    }
  }

  for (let i = 0; i < count; i += 1) {
    if (graph.linked[i] && !seen[i]) {
      walk(i);
    }
  }

  return { kids, depth, tops };
}

// Tree (item 4): each parent centred over its children, levels a gap and a half apart, each as
// thick as its thickest child; several trees side by side. Along: the direction; across: the
// siblings' axis
function placeTree(
  children: readonly LayoutBox[],
  graph: Graph,
  gap: number,
  down: boolean,
  centres: { x: number; y: number }[],
  placed: boolean[],
  rank: number[],
): void {
  const count = children.length;
  const tree = treeOf(count, graph);
  const along = (i: number): number => (down ? at(children, i).height : at(children, i).width);
  const across = (i: number): number => (down ? at(children, i).width : at(children, i).height);
  const levels = levelStarts(count, tree.depth, graph.linked, along, gap);
  // Each subtree's extent across, leaves first
  const extent = new Array<number>(count).fill(0);
  const measure = (node: number): number => {
    const kids = at(tree.kids, node);
    let sum = 0;

    for (let k = 0; k < kids.length; k += 1) {
      sum += measure(at(kids, k)) + (k > 0 ? gap : 0);
    }

    extent[node] = Math.max(across(node), sum);
    return at(extent, node);
  };
  const place = (node: number, start: number): void => {
    const kids = at(tree.kids, node);
    let middle = start + at(extent, node) / 2;

    if (kids.length > 0) {
      let total = 0;

      for (let k = 0; k < kids.length; k += 1) {
        total += at(extent, at(kids, k)) + (k > 0 ? gap : 0);
      }

      let cursor = start + (at(extent, node) - total) / 2;

      for (const kid of kids) {
        place(kid, cursor);
        cursor += at(extent, kid) + gap;
      }

      const first = acrossOf(at(centres, at(kids, 0)), down);
      const last = acrossOf(at(centres, at(kids, kids.length - 1)), down);
      middle = (first + last) / 2;
    }

    const level = at(tree.depth, node);
    const centreAlong = at(levels.starts, level) + at(levels.sizes, level) / 2;
    setCentre(at(centres, node), down, centreAlong, middle);
    placed[node] = true;
    rank[node] = level;
  };
  let cursor = 0;

  for (const top of tree.tops) {
    measure(top);
    place(top, cursor);
    cursor += at(extent, top) + gap;
  }
}

// Layers (item 5): each child one layer after the furthest child linking to it, the links closing
// a loop reversed for this count; a link that skips layers cut into one-layer steps through a
// virtual node on each layer it skips, which keeps it a lane (docs/specs/layers-long-edges.md);
// each layer ordered by its neighbours' places (barycentres), virtual nodes included, then laid
// along the siblings' axis, centred on the widest layer. Returns each link's way through its lane
function placeLayers(
  children: readonly LayoutBox[],
  graph: Graph,
  links: readonly GraphLink[],
  gap: number,
  down: boolean,
  centres: { x: number; y: number }[],
  placed: boolean[],
  rank: number[],
): (Point[] | undefined)[] {
  const count = children.length;
  const along = (i: number): number => (down ? at(children, i).height : at(children, i).width);
  // A virtual node takes no room across: its line runs a gap from its neighbours
  const across = (i: number): number =>
    i >= count ? 0 : down ? at(children, i).width : at(children, i).height;
  const { next, previous } = acyclic(count, graph);
  // The longest path from a root: Kahn's order, the children in their reading order
  const layer = new Array<number>(count).fill(0);
  const waiting = previous.map((list) => list.length);
  const ready: number[] = [];

  for (let i = 0; i < count; i += 1) {
    if (graph.linked[i] && waiting[i] === 0) {
      ready.push(i);
    }
  }

  for (let head = 0; head < ready.length; head += 1) {
    const node = at(ready, head);

    for (const successor of at(next, node)) {
      layer[successor] = Math.max(at(layer, successor), at(layer, node) + 1);
      waiting[successor] = at(waiting, successor) - 1;

      if (waiting[successor] === 0) {
        ready.push(successor);
      }
    }
  }

  let deepest = -1;

  for (let i = 0; i < count; i += 1) {
    if (graph.linked[i]) {
      deepest = Math.max(deepest, at(layer, i));
    }
  }

  // The links in one-layer steps, from the upper layer to the lower: a link that skips layers
  // through a virtual node on each, numbered after the children in the links' order
  const below: number[][] = Array.from({ length: count }, () => []);
  const above: number[][] = Array.from({ length: count }, () => []);
  const chains: { link: number; nodes: number[] }[] = [];

  links.forEach((link, i) => {
    if (
      link.from === link.to ||
      link.from < 0 ||
      link.to < 0 ||
      link.from >= count ||
      link.to >= count ||
      at(layer, link.from) === at(layer, link.to)
    ) {
      return;
    }

    const upper = at(layer, link.from) < at(layer, link.to) ? link.from : link.to;
    const lower = upper === link.from ? link.to : link.from;
    const nodes: number[] = [];
    let last = upper;

    for (let k = at(layer, upper) + 1; k < at(layer, lower); k += 1) {
      const virtual = layer.length;
      layer.push(k);
      below.push([]);
      above.push([last]);
      at(below, last).push(virtual);
      nodes.push(virtual);
      last = virtual;
    }

    at(below, last).push(lower);
    at(above, lower).push(last);

    if (nodes.length > 0) {
      chains.push({ link: i, nodes });
    }
  });

  const total = layer.length;
  const layers: number[][] = Array.from({ length: deepest + 1 }, () => []);

  for (let i = 0; i < total; i += 1) {
    if (i >= count || graph.linked[i]) {
      at(layers, at(layer, i)).push(i);
    }
  }

  // The crossings reduced: a node's place in its layer, then the barycentre of its neighbours'
  const position = new Array<number>(total).fill(0);
  const number = (): void => {
    for (const row of layers) {
      row.forEach((node, i) => {
        position[node] = i;
      });
    }
  };
  number();

  for (let pass = 0; pass < CROSSING_PASSES; pass += 1) {
    const downward = pass % 2 === 0;
    const order = layers.map((_, i) => (downward ? i : layers.length - 1 - i));

    for (const index of order.slice(1)) {
      const row = at(layers, index);
      const centre = (node: number): number => {
        const neighbours = downward ? at(above, node) : at(below, node);
        let sum = 0;

        for (const neighbour of neighbours) {
          sum += at(position, neighbour);
        }

        return neighbours.length === 0 ? at(position, node) : sum / neighbours.length;
      };
      const keyed = row.map((node) => ({ node, key: centre(node), was: at(position, node) }));
      keyed.sort((a, b) => a.key - b.key || a.was - b.was);
      layers[index] = keyed.map(({ node }) => node);
      number();
    }
  }

  const levels = levelStarts(count, layer, graph.linked, along, gap);
  const lengths = layers.map((row) => {
    let length = 0;

    for (let k = 0; k < row.length; k += 1) {
      length += across(at(row, k)) + (k > 0 ? gap : 0);
    }

    return length;
  });
  const widest = Math.max(0, ...lengths);
  // Each node's centre across
  const middle = new Array<number>(total).fill(0);

  layers.forEach((row, index) => {
    let cursor = (widest - at(lengths, index)) / 2;

    for (const node of row) {
      middle[node] = cursor + across(node) / 2;
      cursor += across(node) + gap;

      if (node < count) {
        const centreAlong = at(levels.starts, index) + at(levels.sizes, index) / 2;
        setCentre(at(centres, node), down, centreAlong, at(middle, node));
        placed[node] = true;
        rank[node] = index;
      }
    }
  });

  // Each long link's way: from its start to the middle of the gap past its layer, across to its
  // lane, along it (across again in a gap where it shifts), across to its end in the gap before
  // the end's layer; points in line merged
  const gapAfter = (k: number): number =>
    at(levels.starts, k) + at(levels.sizes, k) + (gap * LEVEL_GAPS) / 2;
  const lanes: (Point[] | undefined)[] = links.map(() => undefined);

  for (const { link: i, nodes } of chains) {
    const link = at(links, i);
    const forward = at(layer, link.from) < at(layer, link.to);
    const step = forward ? 1 : -1;
    const way = forward ? nodes : [...nodes].reverse();
    const points: Point[] = [];
    const add = (across: number, along: number): void => {
      const point = down ? { x: across, y: along } : { x: along, y: across };
      const last = points[points.length - 1];

      if (last?.x === point.x && last.y === point.y) {
        return;
      }

      const before = points[points.length - 2];

      if (
        last &&
        before &&
        ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))
      ) {
        points[points.length - 1] = point;
        return;
      }

      points.push(point);
    };
    let k = at(layer, link.from);
    let along = gapAfter(Math.min(k, k + step));
    add(at(middle, link.from), along);

    for (const node of way) {
      add(at(middle, node), along);
      k = at(layer, node);
      along = gapAfter(Math.min(k, k + step));
      add(at(middle, node), along);
    }

    add(at(middle, link.to), along);
    lanes[i] = points;
  }

  return lanes;
}

// The links with the ones closing a loop reversed: depth first from the roots in their order, then
// from each child not reached; a link to a child on the current path is turned around
function acyclic(count: number, graph: Graph): { next: number[][]; previous: number[][] } {
  const next: number[][] = Array.from({ length: count }, () => []);
  const previous: number[][] = Array.from({ length: count }, () => []);
  // 0 not reached, 1 on the path, 2 done
  const state = new Array<number>(count).fill(0);
  const visit = (root: number): void => {
    const stack: { node: number; edge: number }[] = [{ node: root, edge: 0 }];
    state[root] = 1;

    while (stack.length > 0) {
      const top = at(stack, stack.length - 1);
      const successors = at(graph.next, top.node);

      if (top.edge >= successors.length) {
        state[top.node] = 2;
        stack.pop();
        continue;
      }

      const successor = at(successors, top.edge);
      top.edge += 1;

      if (state[successor] === 1) {
        at(next, successor).push(top.node);
        at(previous, top.node).push(successor);
      } else {
        at(next, top.node).push(successor);
        at(previous, successor).push(top.node);

        if (state[successor] === 0) {
          state[successor] = 1;
          stack.push({ node: successor, edge: 0 });
        }
      }
    }
  };

  for (const root of graph.roots) {
    if (state[root] === 0) {
      visit(root);
    }
  }

  for (let i = 0; i < count; i += 1) {
    if (graph.linked[i] && state[i] === 0) {
      visit(i);
    }
  }

  return { next, previous };
}

// Where Radial's first child starts: the top, the board's y pointing down, going clockwise
const RADIAL_START = -Math.PI / 2;

// Radial (item 6): the first tree's root in the centre, each level on a ring around it, each child
// within its parent's angle, the angle shared by the leaves under each child; the other trees are
// left to the row under the graph
function placeRadial(
  children: readonly LayoutBox[],
  graph: Graph,
  gap: number,
  centres: { x: number; y: number }[],
  placed: boolean[],
  rank: number[],
): void {
  const count = children.length;
  const tree = treeOf(count, graph);
  const root = tree.tops[0];

  if (root === undefined) {
    return;
  }

  const size = (i: number): number => Math.max(at(children, i).width, at(children, i).height);
  // Each node's children taken in the order of their angles around the root, clockwise from the
  // top: once placed they keep that order, so arranging the graph again leaves it as it is, where
  // the reading order would turn it at each change
  const middle = (i: number): { x: number; y: number } => ({
    x: at(children, i).x + at(children, i).width / 2,
    y: at(children, i).y + at(children, i).height / 2,
  });
  const centre = middle(root);
  const turn = (i: number): number => {
    const point = middle(i);
    const angle = Math.atan2(point.y - centre.y, point.x - centre.x) - RADIAL_START;
    return ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  };

  for (const kids of tree.kids) {
    const turns = new Map(kids.map((kid) => [kid, turn(kid)]));
    kids.sort((a, b) => (turns.get(a) ?? 0) - (turns.get(b) ?? 0) || a - b);
  }

  // The tree's nodes by level, breadth first
  const levels: number[][] = [[root]];

  for (let level = 0; level < levels.length; level += 1) {
    const row: number[] = [];

    for (const node of at(levels, level)) {
      row.push(...at(tree.kids, node));
    }

    if (row.length > 0) {
      levels.push(row);
    }
  }

  const leaves = new Array<number>(count).fill(1);

  for (let level = levels.length - 1; level >= 0; level -= 1) {
    for (const node of at(levels, level)) {
      const kids = at(tree.kids, node);

      if (kids.length > 0) {
        let sum = 0;

        for (const kid of kids) {
          sum += at(leaves, kid);
        }

        leaves[node] = sum;
      }
    }
  }

  // Each ring far enough out to clear the one inside it, and long enough for its children
  const radii = [0];

  for (let level = 1; level < levels.length; level += 1) {
    const inner = Math.max(...at(levels, level - 1).map(size));
    const outer = Math.max(...at(levels, level).map(size));
    const clear = at(radii, level - 1) + inner / 2 + gap + outer / 2;
    const room = (at(levels, level).length * (outer + gap)) / (2 * Math.PI);
    radii.push(Math.max(clear, room));
  }

  const spread = (node: number, from: number, span: number): void => {
    const level = at(tree.depth, node);
    const angle = from + span / 2;
    const radius = at(radii, level);
    const centre = at(centres, node);
    centre.x = level === 0 ? 0 : Math.cos(angle) * radius;
    centre.y = level === 0 ? 0 : Math.sin(angle) * radius;
    placed[node] = true;
    rank[node] = level;
    let cursor = from;

    for (const kid of at(tree.kids, node)) {
      const share = (span * at(leaves, kid)) / at(leaves, node);
      spread(kid, cursor, share);
      cursor += share;
    }
  };

  spread(root, RADIAL_START, 2 * Math.PI);
}

// Where each level (or layer) starts along the direction and how thick it is: its thickest child,
// the levels LEVEL_GAPS gaps apart
function levelStarts(
  count: number,
  level: readonly number[],
  linked: readonly boolean[],
  along: (i: number) => number,
  gap: number,
): { starts: number[]; sizes: number[] } {
  const sizes: number[] = [];

  for (let i = 0; i < count; i += 1) {
    if (linked[i]) {
      const index = at(level, i);

      while (sizes.length <= index) {
        sizes.push(0);
      }

      sizes[index] = Math.max(at(sizes, index), along(i));
    }
  }

  const starts: number[] = [];
  let cursor = 0;

  for (const thickness of sizes) {
    starts.push(cursor);
    cursor += thickness + gap * LEVEL_GAPS;
  }

  return { starts, sizes };
}

// A link's sides (item 8): across the levels, the side facing the other end along the direction;
// within a level, the sides facing across; around a centre, the nearest sides
function sidesOf(
  mode: number,
  down: boolean,
  link: GraphLink,
  centres: readonly { x: number; y: number }[],
  rank: readonly number[],
  children: readonly LayoutBox[],
): [number, number] {
  const count = children.length;

  if (link.from === link.to || link.from >= count || link.to >= count) {
    return down ? [SIDE_S, SIDE_N] : [SIDE_E, SIDE_W];
  }

  const from = at(centres, link.from);
  const to = at(centres, link.to);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  // Around a centre, each axis weighed by the room the two boxes take on it: wide boxes stacked
  // with some offset face each other top to bottom, as a person would link them
  const vertical =
    mode === LAYOUT_RADIAL
      ? Math.abs(dy) * (at(children, link.from).width + at(children, link.to).width) >
        Math.abs(dx) * (at(children, link.from).height + at(children, link.to).height)
      : at(rank, link.from) === at(rank, link.to)
        ? !down
        : down;

  if (vertical) {
    return dy >= 0 ? [SIDE_S, SIDE_N] : [SIDE_N, SIDE_S];
  }

  return dx >= 0 ? [SIDE_E, SIDE_W] : [SIDE_W, SIDE_E];
}

function setCentre(
  centre: { x: number; y: number },
  down: boolean,
  along: number,
  across: number,
): void {
  centre.x = down ? across : along;
  centre.y = down ? along : across;
}

function acrossOf(centre: { x: number; y: number }, down: boolean): number {
  return down ? centre.x : centre.y;
}

function boxAt(
  child: LayoutBox | undefined,
  centre: { x: number; y: number } | undefined,
): LayoutBox {
  const width = child?.width ?? 0;
  const height = child?.height ?? 0;
  return {
    x: (centre?.x ?? 0) - width / 2,
    y: (centre?.y ?? 0) - height / 2,
    width,
    height,
  };
}

// An item of an array known to hold it
function at<T>(items: readonly T[], i: number): T {
  return items[i] as T;
}

// A value rounded to 1/32 unit, half away from zero (Rust's f64::round)
function round32(value: number): number {
  const scaled = value * 32;
  return (Math.sign(scaled) * Math.round(Math.abs(scaled))) / 32;
}

function roundBox(box: LayoutBox): LayoutBox {
  return {
    x: round32(box.x),
    y: round32(box.y),
    width: round32(box.width),
    height: round32(box.height),
  };
}
