// The graph layouts (docs/specs/auto-layout.md), as packages/contracts/src/board.graph.ts defines
// them: a frame set to Tree, Layers or Radial places its children from the arrows between them, and
// fits itself around them. Placing them is a pure function of the frame's box, its layout, the
// children's boxes (in their reading order) and the links between them, written once in each
// language so the page that edits a board and the server that seeds the gallery arrange a graph the
// same way. In Layers, a link that skips layers runs through a lane kept for it between the boxes
// (docs/specs/layers-long-edges.md), drawn by the bends the layout gives it. The shared fixtures
// (packages/contracts/fixtures/graph-layouts.json) hold both sides to the same boxes and bends.
//
// Every step follows the TypeScript's: the same orders, the same sums in the same order, and every
// value rounded to 1/32 unit at the end, so that the two give the same numbers to the bit.

use std::f64::consts::PI;

use crate::arrow::{MAX_BENDS, ROUTE_ELBOW, ROUTE_STRAIGHT, SIDE_E, SIDE_N, SIDE_S, SIDE_W};
use crate::brick::MIN_SIDE;
use crate::layout::{
    DIRECTION_RIGHT, LAYOUT_LAYERS, LAYOUT_RADIAL, Layout, LayoutBox, gap_of, paddings_of,
};
use crate::layout_more::LayoutMore;

/// GraphLink
///
/// Usage:  an arrow between two children, by their indexes among them: `to` follows `from`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GraphLink {
    pub from: usize,
    pub to: usize,
}

/// GraphPlaced
///
/// Usage:  what a graph layout gives: the frame's box, each child's box in the children's order, and
/// in the links' order each link's start and end sides and its bends (x then y, the arrow's stored
/// bends): through its lane for a link that skips layers in Layers, none otherwise.
#[derive(Clone, Debug, PartialEq)]
pub struct GraphPlaced {
    pub frame: LayoutBox,
    pub children: Vec<LayoutBox>,
    pub sides: Vec<(u8, u8)>,
    pub bends: Vec<Vec<f64>>,
}

// The smallest side a layout gives its frame, in board units: a brick's
const MIN_FRAME_SIDE: f64 = MIN_SIDE;

// How far apart a Tree's levels and the Layers' layers are, in gaps
const LEVEL_GAPS: f64 = 1.5;

// The crossing reduction's passes over the layers, down then up, in turn
const CROSSING_PASSES: usize = 4;

/// graph_route
///
/// Args:    mode: a graph mode
/// Returns: the route its links are drawn with: Straight around a centre, Elbow otherwise
/// Purpose: the links' routes of docs/specs/auto-layout.md, item 8
pub fn graph_route(mode: u32) -> u8 {
    if mode == LAYOUT_RADIAL {
        ROUTE_STRAIGHT
    } else {
        ROUTE_ELBOW
    }
}

// A child's centre while the graph is placed, before it is moved to the frame, or a point of a
// link's way through its lane
#[derive(Clone, Copy, Default, PartialEq)]
struct Point {
    x: f64,
    y: f64,
}

/// arrange_graph
///
/// Args:    frame: the frame's box; layout: its layout, a graph mode; children: the children's
///          boxes, in their reading order; links: the arrows between them, a link to itself or out
///          of range ignored; more: what its layout says past its number: its gap, its paddings,
///          its bounds
/// Returns: the frame's box, its corner kept and fitted to its children both ways (MIN_SIDE
/// at least), each child's box, each link's sides and its bends; every value rounded to 1/32 unit
/// Purpose: the one rule of the graph layouts (docs/specs/auto-layout.md, items 2 to 8, and
/// docs/specs/layers-long-edges.md)
pub fn arrange_graph(
    frame: LayoutBox,
    layout: Layout,
    children: &[LayoutBox],
    links: &[GraphLink],
    more: &LayoutMore,
) -> GraphPlaced {
    let count = children.len();
    let gap = gap_of(layout, more);
    let pads = paddings_of(layout, more);
    let valid: Vec<GraphLink> = links
        .iter()
        .copied()
        .filter(|link| link.from != link.to && link.from < count && link.to < count)
        .collect();
    let graph = graph_of(count, &valid);
    let mut centres = vec![Point::default(); count];
    let mut placed = vec![false; count];
    // The rank of each child along the direction (its level or layer), for the links' sides
    let mut rank = vec![0usize; count];
    let down = layout.direction != DIRECTION_RIGHT;
    let mut out = Out {
        centres: &mut centres,
        placed: &mut placed,
        rank: &mut rank,
    };

    // Each link's way through its lane, for a link that skips layers in Layers
    let mut lanes: Vec<Option<Vec<Point>>> = Vec::new();

    if layout.mode == LAYOUT_LAYERS {
        lanes = place_layers(children, &graph, links, gap, down, &mut out);
    } else if layout.mode == LAYOUT_RADIAL {
        place_radial(children, &graph, gap, &mut out);
    } else {
        place_tree(children, &graph, gap, down, &mut out);
    }

    // The graph's box so far, then every child not placed in a row under it
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for i in 0..count {
        if placed[i] {
            let b = box_at(children[i], centres[i]);
            min_x = min_x.min(b.x);
            min_y = min_y.min(b.y);
            max_x = max_x.max(b.x + b.width);
            max_y = max_y.max(b.y + b.height);
        }
    }

    // The lanes, which may lie past the boxes
    for point in lanes.iter().flatten().flatten() {
        min_x = min_x.min(point.x);
        min_y = min_y.min(point.y);
        max_x = max_x.max(point.x);
        max_y = max_y.max(point.y);
    }

    let graphed = min_x != f64::INFINITY;
    let mut cursor = if graphed { min_x } else { 0.0 };
    let top = if graphed { max_y + gap } else { 0.0 };

    for i in 0..count {
        if !placed[i] {
            let child = children[i];
            centres[i].x = cursor + child.width / 2.0;
            centres[i].y = top + child.height / 2.0;
            cursor += child.width + gap;
            min_x = min_x.min(cursor - gap - child.width);
            min_y = min_y.min(top);
            max_x = max_x.max(cursor - gap);
            max_y = max_y.max(top + child.height);
        }
    }

    if count == 0 {
        return GraphPlaced {
            frame: round_box(frame),
            children: Vec::new(),
            sides: links.iter().map(|_| (SIDE_S, SIDE_N)).collect(),
            bends: links.iter().map(|_| Vec::new()).collect(),
        };
    }

    // Moved to the frame's inside, its corner kept
    let dx = frame.x + pads.left - min_x;
    let dy = frame.y + pads.top - min_y;
    let boxes = children
        .iter()
        .zip(&centres)
        .map(|(&child, &centre)| {
            let b = box_at(child, centre);
            round_box(LayoutBox {
                x: b.x + dx,
                y: b.y + dy,
                ..b
            })
        })
        .collect();

    GraphPlaced {
        frame: round_box(LayoutBox {
            x: frame.x,
            y: frame.y,
            width: more.bound_width(MIN_FRAME_SIDE.max(max_x - min_x + (pads.left + pads.right))),
            height: more.bound_height(MIN_FRAME_SIDE.max(max_y - min_y + (pads.top + pads.bottom))),
        }),
        children: boxes,
        sides: links
            .iter()
            .map(|&link| sides_of(layout.mode, down, link, &centres, &rank, children))
            .collect(),
        bends: (0..links.len())
            .map(|i| match lanes.get(i) {
                Some(Some(lane)) if lane.len() <= MAX_BENDS => lane
                    .iter()
                    .flat_map(|point| [round32(point.x + dx), round32(point.y + dy)])
                    .collect(),
                _ => Vec::new(),
            })
            .collect(),
    }
}

// What the placing steps write: each child's centre, whether it was placed, and its rank
struct Out<'a> {
    centres: &'a mut [Point],
    placed: &'a mut [bool],
    rank: &'a mut [usize],
}

// The links read for the layouts: each child's successors in the links' order (by their source,
// then their target, then as given), whether it has any link, and the roots (the predecessors the
// TypeScript keeps are only read here, to find them)
struct Graph {
    next: Vec<Vec<usize>>,
    linked: Vec<bool>,
    roots: Vec<usize>,
}

fn graph_of(count: usize, links: &[GraphLink]) -> Graph {
    let mut next = vec![Vec::new(); count];
    let mut previous = vec![Vec::new(); count];
    let mut linked = vec![false; count];
    let mut sorted: Vec<(GraphLink, usize)> = links.iter().copied().zip(0..).collect();
    sorted.sort_by(|(a, i), (b, j)| a.from.cmp(&b.from).then(a.to.cmp(&b.to)).then(i.cmp(j)));

    for (link, _) in sorted {
        next[link.from].push(link.to);
        previous[link.to].push(link.from);
        linked[link.from] = true;
        linked[link.to] = true;
    }

    // The children no link points to, in their reading order
    let roots = (0..count)
        .filter(|&i| linked[i] && previous[i].is_empty())
        .collect();

    Graph {
        next,
        linked,
        roots,
    }
}

// A tree over the linked children: each one's parent is the first that reaches it, breadth first
// from the roots in their order, then from the first child not reached (a loop with no root)
struct Tree {
    kids: Vec<Vec<usize>>,
    depth: Vec<usize>,
    tops: Vec<usize>,
}

fn tree_of(count: usize, graph: &Graph) -> Tree {
    let mut kids = vec![Vec::new(); count];
    let mut depth = vec![0usize; count];
    let mut seen = vec![false; count];
    let mut tops = Vec::new();
    let mut walk = |root: usize, seen: &mut Vec<bool>| {
        seen[root] = true;
        tops.push(root);
        let mut queue = vec![root];
        let mut head = 0;

        while head < queue.len() {
            let node = queue[head];
            head += 1;

            for &next in &graph.next[node] {
                if !seen[next] {
                    seen[next] = true;
                    depth[next] = depth[node] + 1;
                    kids[node].push(next);
                    queue.push(next);
                }
            }
        }
    };

    for &root in &graph.roots {
        if !seen[root] {
            walk(root, &mut seen);
        }
    }

    for i in 0..count {
        if graph.linked[i] && !seen[i] {
            walk(i, &mut seen);
        }
    }

    Tree { kids, depth, tops }
}

// The sizes of a child along the direction and across it
fn along_of(child: LayoutBox, down: bool) -> f64 {
    if down { child.height } else { child.width }
}

fn across_of(child: LayoutBox, down: bool) -> f64 {
    if down { child.width } else { child.height }
}

// Tree (item 4): each parent centred over its children, levels a gap and a half apart, each as
// thick as its thickest child; several trees side by side. Along: the direction; across: the
// siblings' axis
fn place_tree(children: &[LayoutBox], graph: &Graph, gap: f64, down: bool, out: &mut Out) {
    let count = children.len();
    let tree = tree_of(count, graph);
    let levels = level_starts(
        count,
        &tree.depth,
        &graph.linked,
        |i| along_of(children[i], down),
        gap,
    );
    // Each subtree's extent across, leaves first
    let mut extent = vec![0.0f64; count];
    let mut cursor = 0.0;

    for &top in &tree.tops {
        measure(top, &tree, children, down, gap, &mut extent);
        place_node(top, cursor, &tree, &levels, &extent, down, gap, out);
        cursor += extent[top] + gap;
    }
}

fn measure(
    node: usize,
    tree: &Tree,
    children: &[LayoutBox],
    down: bool,
    gap: f64,
    extent: &mut [f64],
) -> f64 {
    let mut sum = 0.0;

    for (k, &kid) in tree.kids[node].iter().enumerate() {
        sum += measure(kid, tree, children, down, gap, extent) + if k > 0 { gap } else { 0.0 };
    }

    extent[node] = across_of(children[node], down).max(sum);
    extent[node]
}

#[allow(clippy::too_many_arguments)]
fn place_node(
    node: usize,
    start: f64,
    tree: &Tree,
    levels: &Levels,
    extent: &[f64],
    down: bool,
    gap: f64,
    out: &mut Out,
) {
    let kids = &tree.kids[node];
    let mut middle = start + extent[node] / 2.0;

    if !kids.is_empty() {
        let mut total = 0.0;

        for (k, &kid) in kids.iter().enumerate() {
            total += extent[kid] + if k > 0 { gap } else { 0.0 };
        }

        let mut cursor = start + (extent[node] - total) / 2.0;

        for &kid in kids {
            place_node(kid, cursor, tree, levels, extent, down, gap, out);
            cursor += extent[kid] + gap;
        }

        let first = across_at(out.centres[kids[0]], down);
        let last = across_at(out.centres[kids[kids.len() - 1]], down);
        middle = (first + last) / 2.0;
    }

    let level = tree.depth[node];
    let centre_along = levels.starts[level] + levels.sizes[level] / 2.0;
    set_centre(&mut out.centres[node], down, centre_along, middle);
    out.placed[node] = true;
    out.rank[node] = level;
}

// Layers (item 5): each child one layer after the furthest child linking to it, the links closing
// a loop reversed for this count; a link that skips layers cut into one-layer steps through a
// virtual node on each layer it skips, which keeps it a lane (docs/specs/layers-long-edges.md);
// each layer ordered by its neighbours' places (barycentres), virtual nodes included, then laid
// along the siblings' axis, centred on the widest layer. Returns each link's way through its lane
fn place_layers(
    children: &[LayoutBox],
    graph: &Graph,
    links: &[GraphLink],
    gap: f64,
    down: bool,
    out: &mut Out,
) -> Vec<Option<Vec<Point>>> {
    let count = children.len();
    // A virtual node takes no room across: its line runs a gap from its neighbours
    let across = |i: usize| {
        if i >= count {
            0.0
        } else {
            across_of(children[i], down)
        }
    };
    let (next, previous) = acyclic(count, graph);
    // The longest path from a root: Kahn's order, the children in their reading order
    let mut layer = vec![0usize; count];
    let mut waiting: Vec<usize> = previous.iter().map(Vec::len).collect();
    let mut ready: Vec<usize> = (0..count)
        .filter(|&i| graph.linked[i] && waiting[i] == 0)
        .collect();
    let mut head = 0;

    while head < ready.len() {
        let node = ready[head];
        head += 1;

        for &successor in &next[node] {
            layer[successor] = layer[successor].max(layer[node] + 1);
            waiting[successor] -= 1;

            if waiting[successor] == 0 {
                ready.push(successor);
            }
        }
    }

    let deepest = (0..count)
        .filter(|&i| graph.linked[i])
        .map(|i| layer[i] + 1)
        .max()
        .unwrap_or(0);

    // The links in one-layer steps, from the upper layer to the lower: a link that skips layers
    // through a virtual node on each, numbered after the children in the links' order
    let mut below: Vec<Vec<usize>> = vec![Vec::new(); count];
    let mut above: Vec<Vec<usize>> = vec![Vec::new(); count];
    let mut chains: Vec<(usize, Vec<usize>)> = Vec::new();

    for (i, link) in links.iter().enumerate() {
        if link.from == link.to
            || link.from >= count
            || link.to >= count
            || layer[link.from] == layer[link.to]
        {
            continue;
        }

        let (upper, lower) = if layer[link.from] < layer[link.to] {
            (link.from, link.to)
        } else {
            (link.to, link.from)
        };
        let mut nodes = Vec::new();
        let mut last = upper;

        for k in layer[upper] + 1..layer[lower] {
            let virtual_node = layer.len();
            layer.push(k);
            below.push(Vec::new());
            above.push(vec![last]);
            below[last].push(virtual_node);
            nodes.push(virtual_node);
            last = virtual_node;
        }

        below[last].push(lower);
        above[lower].push(last);

        if !nodes.is_empty() {
            chains.push((i, nodes));
        }
    }

    let total = layer.len();
    let mut layers: Vec<Vec<usize>> = vec![Vec::new(); deepest];

    for i in 0..total {
        if i >= count || graph.linked[i] {
            layers[layer[i]].push(i);
        }
    }

    // The crossings reduced: a node's place in its layer, then the barycentre of its neighbours'
    let mut position = vec![0usize; total];
    let number = |layers: &[Vec<usize>], position: &mut [usize]| {
        for row in layers {
            for (i, &node) in row.iter().enumerate() {
                position[node] = i;
            }
        }
    };
    number(&layers, &mut position);

    for pass in 0..CROSSING_PASSES {
        let downward = pass % 2 == 0;
        let order: Vec<usize> = (0..layers.len())
            .map(|i| if downward { i } else { layers.len() - 1 - i })
            .collect();

        for &index in order.iter().skip(1) {
            let centre = |node: usize| -> f64 {
                let neighbours = if downward { &above[node] } else { &below[node] };
                let mut sum = 0.0;

                for &neighbour in neighbours {
                    sum += position[neighbour] as f64;
                }

                if neighbours.is_empty() {
                    position[node] as f64
                } else {
                    sum / neighbours.len() as f64
                }
            };
            let mut keyed: Vec<(usize, f64, usize)> = layers[index]
                .iter()
                .map(|&node| (node, centre(node), position[node]))
                .collect();
            keyed.sort_by(|a, b| {
                a.1.partial_cmp(&b.1)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then(a.2.cmp(&b.2))
            });
            layers[index] = keyed.into_iter().map(|(node, _, _)| node).collect();
            number(&layers, &mut position);
        }
    }

    let levels = level_starts(
        count,
        &layer,
        &graph.linked,
        |i| along_of(children[i], down),
        gap,
    );
    let lengths: Vec<f64> = layers
        .iter()
        .map(|row| {
            let mut length = 0.0;

            for (k, &node) in row.iter().enumerate() {
                length += across(node) + if k > 0 { gap } else { 0.0 };
            }

            length
        })
        .collect();
    let widest = lengths.iter().copied().fold(0.0, f64::max);
    // Each node's centre across
    let mut middle = vec![0.0; total];

    for (index, row) in layers.iter().enumerate() {
        let mut cursor = (widest - lengths[index]) / 2.0;

        for &node in row {
            middle[node] = cursor + across(node) / 2.0;
            cursor += across(node) + gap;

            if node < count {
                let centre_along = levels.starts[index] + levels.sizes[index] / 2.0;
                set_centre(&mut out.centres[node], down, centre_along, middle[node]);
                out.placed[node] = true;
                out.rank[node] = index;
            }
        }
    }

    // Each long link's way: from its start to the middle of the gap past its layer, across to its
    // lane, along it (across again in a gap where it shifts), across to its end in the gap before
    // the end's layer; points in line merged
    let gap_after = |k: usize| levels.starts[k] + levels.sizes[k] + (gap * LEVEL_GAPS) / 2.0;
    // The gap a link crosses leaving layer k, going down the layers or back up them
    let gap_from = |k: usize, forward: bool| gap_after(if forward { k } else { k - 1 });
    let mut lanes: Vec<Option<Vec<Point>>> = vec![None; links.len()];

    for (i, nodes) in chains {
        let link = links[i];
        let forward = layer[link.from] < layer[link.to];
        let mut points: Vec<Point> = Vec::new();
        let mut add = |across: f64, along: f64| {
            let point = if down {
                Point {
                    x: across,
                    y: along,
                }
            } else {
                Point {
                    x: along,
                    y: across,
                }
            };
            let n = points.len();

            if n >= 1 && points[n - 1] == point {
                return;
            }

            if n >= 2 {
                let (before, last) = (points[n - 2], points[n - 1]);

                if (before.x == last.x && last.x == point.x)
                    || (before.y == last.y && last.y == point.y)
                {
                    points[n - 1] = point;
                    return;
                }
            }

            points.push(point);
        };
        let mut along = gap_from(layer[link.from], forward);
        add(middle[link.from], along);
        let way: Vec<usize> = if forward {
            nodes
        } else {
            nodes.into_iter().rev().collect()
        };

        for node in way {
            add(middle[node], along);
            along = gap_from(layer[node], forward);
            add(middle[node], along);
        }

        add(middle[link.to], along);
        lanes[i] = Some(points);
    }

    lanes
}

// The links with the ones closing a loop reversed: depth first from the roots in their order, then
// from each child not reached; a link to a child on the current path is turned around
fn acyclic(count: usize, graph: &Graph) -> (Vec<Vec<usize>>, Vec<Vec<usize>>) {
    let mut next = vec![Vec::new(); count];
    let mut previous = vec![Vec::new(); count];
    // 0 not reached, 1 on the path, 2 done
    let mut state = vec![0u8; count];
    let mut visit = |root: usize, state: &mut Vec<u8>| {
        // Each entry: a node and the index of its next link to follow
        let mut stack: Vec<(usize, usize)> = vec![(root, 0)];
        state[root] = 1;

        while let Some(top) = stack.last_mut() {
            let node = top.0;
            let successors = &graph.next[node];

            if top.1 >= successors.len() {
                state[node] = 2;
                stack.pop();
                continue;
            }

            let successor = successors[top.1];
            top.1 += 1;

            if state[successor] == 1 {
                next[successor].push(node);
                previous[node].push(successor);
            } else {
                next[node].push(successor);
                previous[successor].push(node);

                if state[successor] == 0 {
                    state[successor] = 1;
                    stack.push((successor, 0));
                }
            }
        }
    };

    for &root in &graph.roots {
        if state[root] == 0 {
            visit(root, &mut state);
        }
    }

    for i in 0..count {
        if graph.linked[i] && state[i] == 0 {
            visit(i, &mut state);
        }
    }

    (next, previous)
}

// Where Radial's first child starts: the top, the board's y pointing down, going clockwise
const RADIAL_START: f64 = -PI / 2.0;

// Radial (item 6): the first tree's root in the centre, each level on a ring around it, each child
// within its parent's angle, the angle shared by the leaves under each child; the other trees are
// left to the row under the graph
fn place_radial(children: &[LayoutBox], graph: &Graph, gap: f64, out: &mut Out) {
    let count = children.len();
    let mut tree = tree_of(count, graph);
    let Some(&root) = tree.tops.first() else {
        return;
    };
    let size = |i: usize| children[i].width.max(children[i].height);
    // Each node's children taken in the order of their angles around the root, clockwise from the
    // top: once placed they keep that order, so arranging the graph again leaves it as it is, where
    // the reading order would turn it at each change
    let middle = |i: usize| {
        (
            children[i].x + children[i].width / 2.0,
            children[i].y + children[i].height / 2.0,
        )
    };
    let centre = middle(root);
    let turn = |i: usize| {
        let point = middle(i);
        let angle = (point.1 - centre.1).atan2(point.0 - centre.0) - RADIAL_START;
        ((angle % (2.0 * PI)) + 2.0 * PI) % (2.0 * PI)
    };

    for kids in &mut tree.kids {
        kids.sort_by(|&a, &b| turn(a).total_cmp(&turn(b)).then(a.cmp(&b)));
    }

    // The tree's nodes by level, breadth first
    let mut levels: Vec<Vec<usize>> = vec![vec![root]];
    let mut level = 0;

    while level < levels.len() {
        let row: Vec<usize> = levels[level]
            .iter()
            .flat_map(|&node| tree.kids[node].iter().copied())
            .collect();

        if !row.is_empty() {
            levels.push(row);
        }

        level += 1;
    }

    let mut leaves = vec![1.0f64; count];

    for row in levels.iter().rev() {
        for &node in row {
            let kids = &tree.kids[node];

            if !kids.is_empty() {
                let mut sum = 0.0;

                for &kid in kids {
                    sum += leaves[kid];
                }

                leaves[node] = sum;
            }
        }
    }

    // Each ring far enough out to clear the one inside it, and long enough for its children
    let mut radii = vec![0.0f64];
    let widest = |row: &[usize]| {
        row.iter()
            .map(|&i| size(i))
            .fold(f64::NEG_INFINITY, f64::max)
    };

    for level in 1..levels.len() {
        let inner = widest(&levels[level - 1]);
        let outer = widest(&levels[level]);
        let clear = radii[level - 1] + inner / 2.0 + gap + outer / 2.0;
        let room = (levels[level].len() as f64 * (outer + gap)) / (2.0 * PI);
        radii.push(clear.max(room));
    }

    spread(root, RADIAL_START, 2.0 * PI, &tree, &leaves, &radii, out);
}

fn spread(
    node: usize,
    from: f64,
    span: f64,
    tree: &Tree,
    leaves: &[f64],
    radii: &[f64],
    out: &mut Out,
) {
    let level = tree.depth[node];
    let angle = from + span / 2.0;
    let radius = radii[level];
    let centre = &mut out.centres[node];
    centre.x = if level == 0 {
        0.0
    } else {
        angle.cos() * radius
    };
    centre.y = if level == 0 {
        0.0
    } else {
        angle.sin() * radius
    };
    out.placed[node] = true;
    out.rank[node] = level;
    let mut cursor = from;

    for &kid in &tree.kids[node] {
        let share = (span * leaves[kid]) / leaves[node];
        spread(kid, cursor, share, tree, leaves, radii, out);
        cursor += share;
    }
}

// Where each level (or layer) starts along the direction and how thick it is: its thickest child,
// the levels LEVEL_GAPS gaps apart
struct Levels {
    starts: Vec<f64>,
    sizes: Vec<f64>,
}

fn level_starts(
    count: usize,
    level: &[usize],
    linked: &[bool],
    along: impl Fn(usize) -> f64,
    gap: f64,
) -> Levels {
    let mut sizes: Vec<f64> = Vec::new();

    for i in 0..count {
        if linked[i] {
            let index = level[i];

            while sizes.len() <= index {
                sizes.push(0.0);
            }

            sizes[index] = sizes[index].max(along(i));
        }
    }

    let mut starts = Vec::with_capacity(sizes.len());
    let mut cursor = 0.0;

    for &thickness in &sizes {
        starts.push(cursor);
        cursor += thickness + gap * LEVEL_GAPS;
    }

    Levels { starts, sizes }
}

// A link's sides (item 8): across the levels, the side facing the other end along the direction;
// within a level, the sides facing across; around a centre, the nearest sides
fn sides_of(
    mode: u32,
    down: bool,
    link: GraphLink,
    centres: &[Point],
    rank: &[usize],
    children: &[LayoutBox],
) -> (u8, u8) {
    let count = children.len();

    if link.from == link.to || link.from >= count || link.to >= count {
        return if down {
            (SIDE_S, SIDE_N)
        } else {
            (SIDE_E, SIDE_W)
        };
    }

    let from = centres[link.from];
    let to = centres[link.to];
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    // Around a centre, each axis weighed by the room the two boxes take on it: wide boxes stacked
    // with some offset face each other top to bottom, as a person would link them
    let vertical = if mode == LAYOUT_RADIAL {
        let (a, b) = (children[link.from], children[link.to]);
        dy.abs() * (a.width + b.width) > dx.abs() * (a.height + b.height)
    } else if rank[link.from] == rank[link.to] {
        !down
    } else {
        down
    };

    if vertical {
        return if dy >= 0.0 {
            (SIDE_S, SIDE_N)
        } else {
            (SIDE_N, SIDE_S)
        };
    }

    if dx >= 0.0 {
        (SIDE_E, SIDE_W)
    } else {
        (SIDE_W, SIDE_E)
    }
}

fn set_centre(centre: &mut Point, down: bool, along: f64, across: f64) {
    centre.x = if down { across } else { along };
    centre.y = if down { along } else { across };
}

fn across_at(centre: Point, down: bool) -> f64 {
    if down { centre.x } else { centre.y }
}

fn box_at(child: LayoutBox, centre: Point) -> LayoutBox {
    LayoutBox {
        x: centre.x - child.width / 2.0,
        y: centre.y - child.height / 2.0,
        width: child.width,
        height: child.height,
    }
}

// A value rounded to 1/32 unit, half away from zero (f64::round), as the TypeScript does
fn round32(value: f64) -> f64 {
    (value * 32.0).round() / 32.0
}

fn round_box(b: LayoutBox) -> LayoutBox {
    LayoutBox {
        x: round32(b.x),
        y: round32(b.y),
        width: round32(b.width),
        height: round32(b.height),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{DEFAULT_LAYOUT, LAYOUT_TREE};

    fn boxes(count: usize) -> Vec<LayoutBox> {
        vec![
            LayoutBox {
                x: 0.0,
                y: 0.0,
                width: 100.0,
                height: 40.0,
            };
            count
        ]
    }

    fn links(pairs: &[(usize, usize)]) -> Vec<GraphLink> {
        pairs
            .iter()
            .map(|&(from, to)| GraphLink { from, to })
            .collect()
    }

    // Gap index 0 (16 units), padding index 0 (none)
    fn layout(mode: u32, direction: u32) -> Layout {
        Layout {
            mode,
            gap: 0,
            padding: 0,
            direction,
            ..DEFAULT_LAYOUT
        }
    }

    const FRAME: LayoutBox = LayoutBox {
        x: 1000.0,
        y: 2000.0,
        width: 50.0,
        height: 50.0,
    };

    fn centres(placed: &GraphPlaced) -> Vec<(f64, f64)> {
        placed
            .children
            .iter()
            .map(|b| (b.x + b.width / 2.0, b.y + b.height / 2.0))
            .collect()
    }

    #[test]
    fn a_tree_puts_each_parent_over_its_children_levels_a_gap_and_a_half_apart() {
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_TREE, 0),
            &boxes(4),
            &links(&[(0, 1), (0, 2), (1, 3)]),
            &LayoutMore::default(),
        );
        let c = centres(&placed);
        let (root, left, right, leaf) = (c[0], c[1], c[2], c[3]);

        assert_eq!(root.1, 2020.0);
        assert_eq!(left.1, 2020.0 + 40.0 + 24.0);
        assert_eq!(leaf.1, 2020.0 + 2.0 * (40.0 + 24.0));
        assert_eq!(root.0, (left.0 + right.0) / 2.0);
        assert_eq!(leaf.0, left.0);
        // Siblings a gap apart, the frame fitted with its corner kept
        assert_eq!(right.0 - left.0, 116.0);
        assert_eq!(
            placed.frame,
            LayoutBox {
                x: 1000.0,
                y: 2000.0,
                width: 216.0,
                height: 40.0 * 3.0 + 24.0 * 2.0,
            }
        );
        assert_eq!(placed.sides, vec![(SIDE_S, SIDE_N); 3]);
    }

    #[test]
    fn a_tree_grows_right_sets_several_trees_side_by_side_and_the_lone_children_under_them() {
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_TREE, DIRECTION_RIGHT),
            &boxes(5),
            &links(&[(0, 1), (2, 3)]),
            &LayoutMore::default(),
        );
        let c = centres(&placed);
        let (a, b, cc, d, lone) = (c[0], c[1], c[2], c[3], c[4]);

        assert_eq!(b.0 - a.0, 100.0 + 24.0);
        assert_eq!(b.1, a.1);
        // The second tree under the first, along the siblings' axis
        assert_eq!(cc.1 - a.1, 40.0 + 16.0);
        assert_eq!(d.1, cc.1);
        // The lone child in the row under the graph
        assert!(lone.1 > d.1);
        assert_eq!(placed.sides[0], (SIDE_E, SIDE_W));
    }

    #[test]
    fn a_tree_roots_a_loop_with_no_root_at_its_first_child() {
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_TREE, 0),
            &boxes(3),
            &links(&[(0, 1), (1, 2), (2, 0)]),
            &LayoutMore::default(),
        );
        let ys: Vec<f64> = centres(&placed).iter().map(|c| c.1).collect();

        assert_eq!(ys, [2020.0, 2084.0, 2148.0]);
        // The link back up leaves the top of its child for the bottom of the root
        assert_eq!(placed.sides[2], (SIDE_N, SIDE_S));
    }

    #[test]
    fn layers_put_each_child_a_layer_after_the_furthest_linking_to_it_a_loop_reversed() {
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_LAYERS, DIRECTION_RIGHT),
            &boxes(3),
            &links(&[(0, 1), (1, 2), (0, 2), (2, 1)]),
            &LayoutMore::default(),
        );
        let xs: Vec<f64> = centres(&placed).iter().map(|c| c.0).collect();

        assert_eq!(xs, [1050.0, 1050.0 + 124.0, 1050.0 + 248.0]);
        assert_eq!(placed.sides[3], (SIDE_W, SIDE_E));
    }

    #[test]
    fn layers_order_a_layer_by_its_neighbours_so_the_links_do_not_cross() {
        // 0 → 3, 1 → 2: read as given, the links would cross
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_LAYERS, 0),
            &boxes(4),
            &links(&[(0, 3), (1, 2)]),
            &LayoutMore::default(),
        );
        let c = centres(&placed);

        assert!(c[0].0 < c[1].0);
        assert!(c[3].0 < c[2].0);
    }

    #[test]
    fn radial_puts_the_root_in_the_middle_and_its_children_on_a_ring_around_it() {
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_RADIAL, 0),
            &boxes(5),
            &links(&[(0, 1), (0, 2), (0, 3), (0, 4)]),
            &LayoutMore::default(),
        );
        let c = centres(&placed);
        let radii: Vec<f64> = c[1..]
            .iter()
            .map(|p| (p.0 - c[0].0).hypot(p.1 - c[0].1))
            .collect();

        for radius in &radii {
            assert!((radius - radii[0]).abs() < 0.1);
        }

        // Clear of the root: half of its size, a gap, half of a child's
        assert!(radii[0] >= 50.0 + 16.0 + 50.0 - 0.1);
        assert_eq!(placed.frame.x, 1000.0);
        assert_eq!(graph_route(LAYOUT_RADIAL), ROUTE_STRAIGHT);
        assert_eq!(graph_route(LAYOUT_TREE), ROUTE_ELBOW);
    }

    #[test]
    fn radial_leaves_a_graph_it_placed_where_it_is_whatever_the_order_its_children_are_read_in() {
        let pairs = [(0, 1), (0, 2), (0, 3), (0, 4), (1, 5), (1, 6)];
        let first = arrange_graph(
            FRAME,
            layout(LAYOUT_RADIAL, 0),
            &boxes(7),
            &links(&pairs),
            &LayoutMore::default(),
        );
        // Read again in another order, as the page reads the placed bricks top to bottom
        let order = [3, 0, 6, 2, 5, 1, 4];
        let place = |i: usize| order.iter().position(|&k| k == i).unwrap_or(0);
        let again = arrange_graph(
            first.frame,
            layout(LAYOUT_RADIAL, 0),
            &order.map(|i| first.children[i]),
            &links(&pairs.map(|(from, to)| (place(from), place(to)))),
            &LayoutMore::default(),
        );

        for (k, &i) in order.iter().enumerate() {
            assert_eq!(again.children[k], first.children[i]);
        }
    }

    #[test]
    fn no_children_keep_the_frame() {
        assert_eq!(
            arrange_graph(
                FRAME,
                layout(LAYOUT_TREE, 0),
                &[],
                &[],
                &LayoutMore::default()
            ),
            GraphPlaced {
                frame: FRAME,
                children: Vec::new(),
                sides: Vec::new(),
                bends: Vec::new(),
            }
        );
    }

    // The least distance from a link's route (its start's anchor, its bends, its end's anchor, each
    // piece along an axis) to the boxes other than its ends'
    fn clearance(placed: &GraphPlaced, link: GraphLink, i: usize) -> f64 {
        let anchor = |b: LayoutBox, side: u8| {
            let x = match side {
                SIDE_E => b.x + b.width,
                SIDE_W => b.x,
                _ => b.x + b.width / 2.0,
            };
            let y = match side {
                SIDE_S => b.y + b.height,
                SIDE_N => b.y,
                _ => b.y + b.height / 2.0,
            };
            (x, y)
        };
        let (start, end) = placed.sides[i];
        let mut route = vec![anchor(placed.children[link.from], start)];
        route.extend(placed.bends[i].chunks(2).map(|pair| (pair[0], pair[1])));
        route.push(anchor(placed.children[link.to], end));
        let mut least = f64::INFINITY;

        for piece in route.windows(2) {
            let ((x0, y0), (x1, y1)) = (piece[0], piece[1]);
            assert!(x0 == x1 || y0 == y1);

            for (n, b) in placed.children.iter().enumerate() {
                if n != link.from && n != link.to {
                    let dx = (b.x - x0.max(x1))
                        .max(x0.min(x1) - (b.x + b.width))
                        .max(0.0);
                    let dy = (b.y - y0.max(y1))
                        .max(y0.min(y1) - (b.y + b.height))
                        .max(0.0);
                    least = least.min(dx.max(dy));
                }
            }
        }

        least
    }

    #[test]
    fn layers_run_a_link_that_skips_layers_through_a_lane_going_down_or_right() {
        // The MCP trial's graph: the apps (4, 5) reach the database (7) past the cache (6), the job
        // queue (8) and the workers (9)
        let mut system = boxes(10);
        system[0].width = 108.0;
        system[1].width = 88.0;
        system[2].width = 88.0;
        system[3].width = 142.0;
        let pairs = links(&[
            (0, 1),
            (0, 2),
            (2, 3),
            (3, 4),
            (3, 5),
            (4, 6),
            (5, 6),
            (4, 7),
            (5, 7),
            (4, 8),
            (5, 8),
            (8, 9),
            (9, 7),
        ]);

        for direction in [0, DIRECTION_RIGHT] {
            let placed = arrange_graph(
                FRAME,
                layout(LAYOUT_LAYERS, direction),
                &system,
                &pairs,
                &LayoutMore::default(),
            );

            // Along a lane a gap (16) from its neighbours; across, in the middle of a gap and a half
            assert!(clearance(&placed, pairs[7], 7) >= 12.0);
            assert!(clearance(&placed, pairs[8], 8) >= 12.0);
            let counts: Vec<usize> = placed.bends.iter().map(|b| b.len() / 2).collect();
            assert_eq!(counts, [0, 0, 0, 0, 0, 0, 0, 6, 6, 0, 0, 0, 0]);
        }
    }

    #[test]
    fn layers_run_a_link_closing_a_loop_back_up_its_own_lane() {
        let pairs = links(&[(0, 1), (1, 2), (2, 3), (2, 0)]);
        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_LAYERS, 0),
            &boxes(4),
            &pairs,
            &LayoutMore::default(),
        );

        assert_eq!(placed.sides[3], (SIDE_N, SIDE_S));
        assert_eq!(placed.bends[3].len(), 8);
        assert!(clearance(&placed, pairs[3], 3) >= 12.0);
        assert_eq!(placed.frame.width, 100.0 + 16.0);
    }

    #[test]
    fn no_bends_for_a_link_of_one_layer_nor_in_a_tree_or_around_a_centre() {
        let pairs = links(&[(0, 1), (1, 2), (0, 2)]);

        for mode in [LAYOUT_TREE, LAYOUT_RADIAL] {
            let placed = arrange_graph(
                FRAME,
                layout(mode, 0),
                &boxes(3),
                &pairs,
                &LayoutMore::default(),
            );
            assert!(placed.bends.iter().all(Vec::is_empty));
        }

        let placed = arrange_graph(
            FRAME,
            layout(LAYOUT_LAYERS, 0),
            &boxes(3),
            &pairs,
            &LayoutMore::default(),
        );
        assert!(placed.bends[0].is_empty());
        assert!(!placed.bends[2].is_empty());
    }
}
