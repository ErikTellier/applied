// The graph layouts (docs/specs/auto-layout.md, items 2 to 8): a tree with each parent over its
// children, several roots side by side, a loop, lone children in a row under the graph, layers
// with a backward link and their crossings reduced, a radial graph on its rings, the frame fitted
// with its corner kept, and the links' sides.
import { SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '../src/board.arrow.js';
import { arrangeGraph, type GraphLink } from '../src/board.graph.js';
import {
  DEFAULT_LAYOUT,
  DIRECTION_RIGHT,
  LAYOUT_LAYERS,
  LAYOUT_RADIAL,
  LAYOUT_TREE,
  type Layout,
  type LayoutBox,
} from '../src/board.layout.js';

const box = (width = 100, height = 40): LayoutBox => ({ x: 0, y: 0, width, height });
const boxes = (count: number): LayoutBox[] => Array.from({ length: count }, () => box());
const link = (from: number, to: number): GraphLink => ({ from, to });
// Gap index 0 (16 units), padding index 0 (none)
const layout = (fields: Partial<Layout>): Layout => ({
  ...DEFAULT_LAYOUT,
  gap: 0,
  padding: 0,
  ...fields,
});
const frame = { x: 1000, y: 2000, width: 50, height: 50 };
const centre = (placed: LayoutBox): { x: number; y: number } => ({
  x: placed.x + placed.width / 2,
  y: placed.y + placed.height / 2,
});

describe('Tree', () => {
  it('puts each parent over its children, levels a gap and a half apart', () => {
    // 0 → 1, 0 → 2, 1 → 3
    const placed = arrangeGraph(frame, layout({ mode: LAYOUT_TREE }), boxes(4), [
      link(0, 1),
      link(0, 2),
      link(1, 3),
    ]);
    const [root, left, right, leaf] = placed.children.map(centre);

    expect(root?.y).toBe(2020);
    expect(left?.y).toBe(2020 + 40 + 24);
    expect(leaf?.y).toBe(2020 + 2 * (40 + 24));
    expect(root?.x).toBe(((left?.x ?? 0) + (right?.x ?? 0)) / 2);
    expect(leaf?.x).toBe(left?.x);
    // Siblings a gap apart, the frame fitted with its corner kept
    expect((right?.x ?? 0) - (left?.x ?? 0)).toBe(116);
    expect(placed.frame).toEqual({ x: 1000, y: 2000, width: 216, height: 40 * 3 + 24 * 2 });
    expect(placed.sides).toEqual([
      [SIDE_S, SIDE_N],
      [SIDE_S, SIDE_N],
      [SIDE_S, SIDE_N],
    ]);
  });

  it('grows right, sets several trees side by side and the lone children in a row under them', () => {
    const placed = arrangeGraph(
      frame,
      layout({ mode: LAYOUT_TREE, direction: DIRECTION_RIGHT }),
      boxes(5),
      [link(0, 1), link(2, 3)],
    );
    const [a, b, c, d, lone] = placed.children.map(centre);

    expect((b?.x ?? 0) - (a?.x ?? 0)).toBe(100 + 24);
    expect(b?.y).toBe(a?.y);
    // The second tree under the first, along the siblings' axis
    expect((c?.y ?? 0) - (a?.y ?? 0)).toBe(40 + 16);
    expect(d?.y).toBe(c?.y);
    // The lone child in the row under the graph
    expect(lone?.y).toBeGreaterThan(d?.y ?? 0);
    expect(placed.sides[0]).toEqual([SIDE_E, SIDE_W]);
  });

  it('roots a loop with no root at its first child', () => {
    const placed = arrangeGraph(frame, layout({ mode: LAYOUT_TREE }), boxes(3), [
      link(0, 1),
      link(1, 2),
      link(2, 0),
    ]);
    const [a, b, c] = placed.children.map(centre);

    expect([a?.y, b?.y, c?.y]).toEqual([2020, 2084, 2148]);
    // The link back up leaves the top of its child for the bottom of the root
    expect(placed.sides[2]).toEqual([SIDE_N, SIDE_S]);
  });
});

describe('Layers', () => {
  it('puts each child a layer after the furthest linking to it, a loop reversed', () => {
    // 0 → 1 → 2, 0 → 2, 2 → 1 closes a loop
    const placed = arrangeGraph(
      frame,
      layout({ mode: LAYOUT_LAYERS, direction: DIRECTION_RIGHT }),
      boxes(3),
      [link(0, 1), link(1, 2), link(0, 2), link(2, 1)],
    );
    const [a, b, c] = placed.children.map(centre);

    expect(a?.x).toBe(1050);
    expect(b?.x).toBe(1050 + 124);
    expect(c?.x).toBe(1050 + 248);
    expect(placed.sides[3]).toEqual([SIDE_W, SIDE_E]);
  });

  it('orders a layer by its neighbours, so the links do not cross', () => {
    // 0 → 3, 1 → 2: read as given, the links would cross
    const placed = arrangeGraph(frame, layout({ mode: LAYOUT_LAYERS }), boxes(4), [
      link(0, 3),
      link(1, 2),
    ]);
    const [a, b, c, d] = placed.children.map(centre);

    expect((a?.x ?? 0) < (b?.x ?? 0)).toBe(true);
    expect((d?.x ?? 0) < (c?.x ?? 0)).toBe(true);
  });
});

describe('Radial', () => {
  it('puts the root in the middle and its children on a ring around it', () => {
    const placed = arrangeGraph(frame, layout({ mode: LAYOUT_RADIAL }), boxes(5), [
      link(0, 1),
      link(0, 2),
      link(0, 3),
      link(0, 4),
    ]);
    const [root, ...ring] = placed.children.map(centre);
    const radii = ring.map((point) =>
      Math.hypot(point.x - (root?.x ?? 0), point.y - (root?.y ?? 0)),
    );

    for (const radius of radii) {
      expect(Math.abs(radius - (radii[0] ?? 0))).toBeLessThan(0.1);
    }

    // Clear of the root: half of its size, a gap, half of a child's
    expect(radii[0]).toBeGreaterThanOrEqual(50 + 16 + 50 - 0.1);
    expect(placed.frame.x).toBe(1000);
    // The first child in the first quarter from the top, clockwise: up and right of the root
    expect(ring[0]?.x ?? 0).toBeGreaterThan(root?.x ?? 0);
    expect(ring[0]?.y ?? 0).toBeLessThan(root?.y ?? 0);
  });

  it('leaves a graph it placed where it is, whatever the order its children are read in', () => {
    const links = [link(0, 1), link(0, 2), link(0, 3), link(0, 4), link(1, 5), link(1, 6)];
    const first = arrangeGraph(frame, layout({ mode: LAYOUT_RADIAL }), boxes(7), links);
    // Read again in another order, as the page reads the placed bricks top to bottom
    const order = [3, 0, 6, 2, 5, 1, 4];
    const where = (i: number): number => order.indexOf(i);
    const again = arrangeGraph(
      first.frame,
      layout({ mode: LAYOUT_RADIAL }),
      order.map((i) => first.children[i] ?? box()),
      links.map(({ from, to }) => link(where(from), where(to))),
    );

    order.forEach((i, k) => {
      expect(again.children[k]).toEqual(first.children[i]);
    });
  });
});

describe('no children', () => {
  it('keeps the frame', () => {
    expect(arrangeGraph(frame, layout({ mode: LAYOUT_TREE }), [], [])).toEqual({
      frame,
      children: [],
      sides: [],
    });
  });
});
