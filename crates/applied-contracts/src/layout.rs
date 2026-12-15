// A frame's layout (docs/specs/container-layout.md), as packages/contracts/src/board.layout.ts
// defines it: the frame places what it holds in a column, a row or a grid, with a gap and a padding,
// and fits itself around them along that direction. The layout is a small number on the frame;
// placing its children is a pure function of the frame's box, that number and the children's boxes,
// written once in each language so the page that edits a board and the server that seeds one place
// a table the same way. The shared fixtures (packages/contracts/fixtures/layouts.json) hold both
// sides to the same boxes.
//
// The graph modes (docs/specs/auto-layout.md): Tree, Layers and Radial place the children from the
// arrows between them (graph.rs). They take the mode's high bit (13) and a direction (14).
//
// The frame and each child may be sized per axis (docs/specs/frame-sizing.md): Fixed, Hug or Fill,
// read from a brick's `sizing` by sizes_of; without any, a layout places as it did before them.

use crate::brick::{SIZING_FILL, SIZING_FIXED, SIZING_HUG, sizing_of};

/// The layouts a frame may have: none (as every frame before), a column, a row or a grid.
pub const LAYOUT_NONE: u32 = 0;
pub const LAYOUT_COLUMN: u32 = 1;
pub const LAYOUT_ROW: u32 = 2;
pub const LAYOUT_GRID: u32 = 3;

/// The graph modes (docs/specs/auto-layout.md): a tree, layers, rings around a centre.
pub const LAYOUT_TREE: u32 = 4;
pub const LAYOUT_LAYERS: u32 = 5;
pub const LAYOUT_RADIAL: u32 = 6;

/// The directions a Tree and Layers grow in: down, or right.
pub const DIRECTION_DOWN: u32 = 0;
pub const DIRECTION_RIGHT: u32 = 1;

/// The gaps of the graph modes, in board units, by the same index as LAYOUT_GAPS.
pub const GRAPH_GAPS: [f64; 5] = [16.0, 24.0, 32.0, 48.0, 64.0];

/// is_graph_mode
///
/// Args:    mode: a layout's mode
/// Returns: whether it places the children from their links: Tree, Layers or Radial
pub fn is_graph_mode(mode: u32) -> bool {
    (LAYOUT_TREE..=LAYOUT_RADIAL).contains(&mode)
}

/// The gaps between children, in board units, by index.
pub const LAYOUT_GAPS: [f64; 5] = [0.0, 8.0, 16.0, 24.0, 32.0];

/// The paddings between the frame's border and its children, in board units, by index.
pub const LAYOUT_PADDINGS: [f64; 4] = [0.0, 8.0, 16.0, 24.0];

/// The fewest and the most columns a grid may have.
pub const MIN_LAYOUT_COLUMNS: u32 = 2;
pub const MAX_LAYOUT_COLUMNS: u32 = 12;

/// How the children are sized across the layout: filling, or their own size at the start, the
/// middle or the end.
pub const CHILDREN_FILL: u32 = 0;
pub const CHILDREN_START: u32 = 1;
pub const CHILDREN_MIDDLE: u32 = 2;
pub const CHILDREN_END: u32 = 3;

/// A frame with no layout: the value of every brick before layouts.
pub const NO_LAYOUT: u32 = 0;

/// The largest value a packed layout may have.
pub const MAX_LAYOUT_VALUE: u32 = (1 << 15) - 1;

// The bits of a packed layout: the mode's low bits (0–1), the gap (2–4), the padding (5–6), the
// columns less MIN_LAYOUT_COLUMNS (7–10), the children (11–12), the mode's high bit (13) and the
// direction (14). A layout of free values (docs/specs/figma-like-pocs.md) sets bit 31 and holds its
// gap in bits 15-22 and its padding in 23-30, in board units, its bits 2-6 then 0
const GAP_SHIFT: u32 = 2;
const FREE_GAP_SHIFT: u32 = 15;
const FREE_PADDING_SHIFT: u32 = 23;

/// The bit marking a layout of free values: its gap and padding in board units.
pub const FREE_LAYOUT: u32 = 0x8000_0000;

/// The largest free gap or padding, in board units.
pub const MAX_FREE_SPACING: u32 = 255;
const PADDING_SHIFT: u32 = 5;
const COLUMNS_SHIFT: u32 = 7;
const CHILDREN_SHIFT: u32 = 11;
const MODE_HIGH_SHIFT: u32 = 13;
const DIRECTION_SHIFT: u32 = 14;

// The smallest side a layout gives its frame, in board units: a brick's (MIN_BRICK_SIDE)
const MIN_FRAME_SIDE: f64 = 40.0;

/// Layout
///
/// Usage:  a frame's layout, unpacked: its mode, the index of its gap and of its padding, a grid's
/// columns (kept for the others), how its children are sized, and the direction a Tree and Layers
/// grow in (DIRECTION_DOWN or DIRECTION_RIGHT, kept for the others); `free` for free values
/// (docs/specs/figma-like-pocs.md), its gap and padding then in board units (0 to
/// MAX_FREE_SPACING), not indexes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Layout {
    pub mode: u32,
    pub gap: u32,
    pub padding: u32,
    pub columns: u32,
    pub children: u32,
    pub direction: u32,
    pub free: bool,
}

/// The layout a frame gets when one is set with nothing else said: a column, gap 0, padding 16.
pub const DEFAULT_LAYOUT: Layout = Layout {
    mode: LAYOUT_COLUMN,
    gap: 0,
    padding: 2,
    columns: MIN_LAYOUT_COLUMNS,
    children: CHILDREN_FILL,
    direction: DIRECTION_DOWN,
    free: false,
};

/// pack_layout
///
/// Args:    layout: a frame's layout, every field in its range
/// Returns: the number stored on the frame; NO_LAYOUT for a mode of LAYOUT_NONE
pub fn pack_layout(layout: Layout) -> u32 {
    if layout.mode == LAYOUT_NONE {
        return NO_LAYOUT;
    }

    let shape = (layout.mode & 3)
        | ((layout.mode >> 2) << MODE_HIGH_SHIFT)
        | (layout.direction << DIRECTION_SHIFT)
        | ((layout.columns - MIN_LAYOUT_COLUMNS) << COLUMNS_SHIFT)
        | (layout.children << CHILDREN_SHIFT);

    if layout.free {
        return FREE_LAYOUT
            | shape
            | ((layout.gap & 0xff) << FREE_GAP_SHIFT)
            | ((layout.padding & 0xff) << FREE_PADDING_SHIFT);
    }

    shape | (layout.gap << GAP_SHIFT) | (layout.padding << PADDING_SHIFT)
}

/// unpack_layout
///
/// Args:    value: a packed layout, as is_layout accepts it
/// Returns: its fields; NO_LAYOUT gives LAYOUT_NONE with the default's other fields
pub fn unpack_layout(value: u32) -> Layout {
    if value == NO_LAYOUT {
        return Layout {
            mode: LAYOUT_NONE,
            ..DEFAULT_LAYOUT
        };
    }

    let free = value & FREE_LAYOUT != 0;

    Layout {
        mode: (value & 3) | (((value >> MODE_HIGH_SHIFT) & 1) << 2),
        gap: if free {
            (value >> FREE_GAP_SHIFT) & 0xff
        } else {
            (value >> GAP_SHIFT) & 7
        },
        padding: if free {
            (value >> FREE_PADDING_SHIFT) & 0xff
        } else {
            (value >> PADDING_SHIFT) & 3
        },
        columns: ((value >> COLUMNS_SHIFT) & 15) + MIN_LAYOUT_COLUMNS,
        children: (value >> CHILDREN_SHIFT) & 3,
        direction: (value >> DIRECTION_SHIFT) & 1,
        free,
    }
}

/// layout_gap
///
/// Args:    layout: a frame's layout, unpacked
/// Returns: its gap in board units: a free layout's as it is, a graph mode's from GRAPH_GAPS,
/// another's from LAYOUT_GAPS
pub fn layout_gap(layout: Layout) -> f64 {
    if layout.free {
        return f64::from(layout.gap);
    }

    if is_graph_mode(layout.mode) {
        GRAPH_GAPS
            .get(layout.gap as usize)
            .copied()
            .unwrap_or(GRAPH_GAPS[0])
    } else {
        LAYOUT_GAPS.get(layout.gap as usize).copied().unwrap_or(0.0)
    }
}

/// layout_padding
///
/// Args:    layout: a frame's layout, unpacked
/// Returns: its padding in board units: a free layout's as it is, another's from LAYOUT_PADDINGS
pub fn layout_padding(layout: Layout) -> f64 {
    if layout.free {
        return f64::from(layout.padding);
    }

    LAYOUT_PADDINGS
        .get(layout.padding as usize)
        .copied()
        .unwrap_or(0.0)
}

/// is_layout
///
/// Args:    value: a number
/// Returns: whether it is a packed layout: NO_LAYOUT, or a value whose mode is one of the six and
/// whose gap and columns are within their ranges; of free values (bit 31), its bits 2-6 clear
/// (docs/specs/figma-like-pocs.md)
pub fn is_layout(value: u32) -> bool {
    if value == NO_LAYOUT {
        return true;
    }

    let free = value & FREE_LAYOUT != 0;
    let index_bits = (7 << GAP_SHIFT) | (3 << PADDING_SHIFT);

    if if free {
        value & index_bits != 0
    } else {
        value > MAX_LAYOUT_VALUE
    } {
        return false;
    }

    let layout = unpack_layout(value);
    layout.mode != LAYOUT_NONE
        && layout.mode <= LAYOUT_RADIAL
        && (free || (layout.gap as usize) < LAYOUT_GAPS.len())
        && layout.columns <= MAX_LAYOUT_COLUMNS
}

/// LayoutBox
///
/// Usage:  a box placed by a layout, in board units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayoutBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// LayoutChild
///
/// Usage:  a child as the layout reads it: its box and its border's width in board units (0 for
/// none), so neighbours at gap 0 share their border.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayoutChild {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub border: f64,
}

/// Sizes
///
/// Usage:  how a brick is sized along each axis, once someone set it (docs/specs/frame-sizing.md):
/// SIZING_FIXED, SIZING_HUG or SIZING_FILL.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sizes {
    pub width: u8,
    pub height: u8,
}

// Hug both ways: what Fixed both ways is stored as too, on a brick sized by hand
const HUG_BOTH: u8 = SIZING_HUG | (SIZING_HUG << 2);

/// sizes_of, stored_sizes
///
/// Args:    sizing: a brick's, as stored; hand_sized: whether it was sized by hand
/// Returns: (sizes_of) how it is sized, or None for a sizing of 0: never set, so the layouts' own
/// defaults (a frame hugs along its direction, a child takes the frame's Children setting across);
/// (stored_sizes) the sizing and the hand_sized a brick stores for them
/// Purpose: 0 is every brick before, which must lay out as it did, so Fixed both ways needs a value
/// of its own: Hug both ways on a brick sized by hand, which says nothing else, as such a brick no
/// longer follows its content
pub fn sizes_of(sizing: u8, hand_sized: bool) -> Option<Sizes> {
    match sizing {
        0 => None,
        HUG_BOTH if hand_sized => Some(Sizes {
            width: SIZING_FIXED,
            height: SIZING_FIXED,
        }),
        _ => Some(Sizes {
            width: sizing & 3,
            height: (sizing >> 2) & 3,
        }),
    }
}

pub fn stored_sizes(sizes: Sizes) -> (u8, bool) {
    let packed = sizing_of(sizes.width, sizes.height);

    (
        if packed == 0 { HUG_BOTH } else { packed },
        packed != HUG_BOTH,
    )
}

/// SizedChild
///
/// Usage:  a child with its sizes, once set (a child that hugs comes with its content's size,
/// measured by the caller), and the least width and height a Fill gives it (None: no bound).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SizedChild {
    pub child: LayoutChild,
    pub sizes: Option<Sizes>,
    pub least: Option<(f64, f64)>,
}

/// Placed
///
/// Usage:  what a layout gives: the frame's box and each child's, in the children's order.
#[derive(Clone, Debug, PartialEq)]
pub struct Placed {
    pub frame: LayoutBox,
    pub children: Vec<LayoutBox>,
}

/// place_children
///
/// Args:    frame: the frame's box; layout: its layout, not LAYOUT_NONE; children: its children in
///          their order (read_order)
/// Returns: place_sized for a frame and children whose sizes were never set
pub fn place_children(frame: LayoutBox, layout: Layout, children: &[LayoutChild]) -> Placed {
    let sized: Vec<SizedChild> = children
        .iter()
        .map(|&child| SizedChild {
            child,
            sizes: None,
            least: None,
        })
        .collect();

    place_sized(frame, None, layout, &sized)
}

/// place_sized
///
/// Args:    frame: the frame's box; sizes: its own, once set (sizes_of); layout: its layout, not
///          LAYOUT_NONE; children: its children in their order (read_order)
/// Returns: the frame's box, and each child's. Along the layout's direction the frame fits its
/// children (never under MIN_BRICK_SIDE; past MAX_BRICK_SIDE when they are too many, which the
/// caller refuses), or keeps its length when Fixed, never under what its children need, the ones
/// that fill sharing what the others leave equally; across, it keeps its side (never under the least
/// of a child that fills it), or is as wide as its widest child when it hugs. Every value is rounded to 1/32 unit half away from zero. A frame with
/// no child keeps its box.
/// Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4;
/// docs/specs/frame-sizing.md, items 2 and 3)
pub fn place_sized(
    frame: LayoutBox,
    sizes: Option<Sizes>,
    layout: Layout,
    children: &[SizedChild],
) -> Placed {
    if children.is_empty() || layout.mode == LAYOUT_NONE {
        return Placed {
            frame: round_box(frame),
            children: children
                .iter()
                .map(|child| round_box(box_of(&child.child)))
                .collect(),
        };
    }

    let gap = layout_gap(layout);
    let padding = layout_padding(layout);

    if layout.mode == LAYOUT_GRID {
        return place_grid(frame, sizes, layout, children, gap, padding);
    }

    // Along: the axis children follow each other on; across: the other
    let column = layout.mode == LAYOUT_COLUMN;
    let (along_axis, across_axis) = if column {
        (Axis::Height, Axis::Width)
    } else {
        (Axis::Width, Axis::Height)
    };
    let (own_along, own_across) = if column {
        (frame.height, frame.width)
    } else {
        (frame.width, frame.height)
    };
    let hugs_across = sizes.is_some_and(|own| across_axis.sizing(own) == SIZING_HUG);
    let inner = if hugs_across {
        widest(children, across_axis).max(MIN_FRAME_SIDE - padding * 2.0)
    } else {
        own_across - padding * 2.0
    };
    // Never under the least side of a child that fills it
    let room = children
        .iter()
        .filter(|child| fills_across(child, across_axis, layout))
        .filter_map(|child| across_axis.least(child))
        .fold(inner, f64::max);
    let start_along = (if column { frame.y } else { frame.x }) + padding;
    let start_across = (if column { frame.x } else { frame.y }) + padding;
    // None: the frame hugs its children, and one that fills keeps its own length, as there is no
    // space left to share
    let share = sizes
        .filter(|own| along_axis.sizing(*own) != SIZING_HUG)
        .map(|_| share_of(children, along_axis, own_along - padding * 2.0, gap));
    let mut placed = Vec::with_capacity(children.len());
    let mut cursor = start_along;
    let mut previous: Option<&SizedChild> = None;

    for child in children {
        if let Some(before) = previous {
            cursor += gap - shared(&before.child, &child.child, gap);
        }

        let shares = share.filter(|_| fills(child, along_axis));
        let length = shares.map_or(along_axis.side(child), |share| {
            share.max(along_axis.least(child).unwrap_or(0.0))
        });
        let size = if fills_across(child, across_axis, layout) {
            room
        } else {
            across_axis.side(child)
        };
        let offset = aligned(layout.children, room, size);
        // A share's end is rounded rather than its length, so the shares never add up past the frame
        let long = if shares.is_some() {
            round32(cursor + length) - round32(cursor)
        } else {
            length
        };
        placed.push(round_box(if column {
            LayoutBox {
                x: start_across + offset,
                y: cursor,
                width: size,
                height: long,
            }
        } else {
            LayoutBox {
                x: cursor,
                y: start_across + offset,
                width: long,
                height: size,
            }
        }));
        cursor += length;
        previous = Some(child);
    }

    let needed = MIN_FRAME_SIDE.max(cursor - start_along + padding * 2.0);
    let along = if share.is_none() {
        needed
    } else {
        held_over(own_along, needed)
    };
    let across = if hugs_across || room > inner {
        room + padding * 2.0
    } else {
        own_across
    };
    let (width, height) = if column {
        (across, along)
    } else {
        (along, across)
    };

    Placed {
        frame: round_box(LayoutBox {
            width,
            height,
            ..frame
        }),
        children: placed,
    }
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
// (one that fills its height aside, when another does not)
fn place_grid(
    frame: LayoutBox,
    sizes: Option<Sizes>,
    layout: Layout,
    children: &[SizedChild],
    gap: f64,
    padding: f64,
) -> Placed {
    let columns = layout.columns as usize;
    let inner = frame.width - padding * 2.0;
    // At gap 0 the cells overlap by the children's border, the first child's for every cell
    let overlap = if gap == 0.0 {
        children.first().map_or(0.0, |child| child.child.border)
    } else {
        0.0
    };
    let cell = (inner - (columns as f64 - 1.0) * (gap - overlap)) / columns as f64;
    let mut placed = Vec::with_capacity(children.len());
    let mut top = frame.y + padding;

    for row in children.chunks(columns) {
        let height = widest(row, Axis::Height);

        for (i, child) in row.iter().enumerate() {
            let width = if fills_across(child, Axis::Width, layout) {
                cell.max(Axis::Width.least(child).unwrap_or(cell))
            } else {
                child.child.width
            };
            let left = frame.x + padding + i as f64 * (cell + gap - overlap);
            placed.push(round_box(LayoutBox {
                x: left + aligned(layout.children, cell, width),
                y: top,
                width,
                height: if fills(child, Axis::Height) {
                    height.max(Axis::Height.least(child).unwrap_or(0.0))
                } else {
                    child.child.height
                },
            }));
        }

        top += height + gap - overlap;
    }

    // The last row added its gap: take it back
    let bottom = top - (gap - overlap);
    let needed = MIN_FRAME_SIDE.max(bottom - frame.y + padding);

    Placed {
        frame: round_box(LayoutBox {
            height: if sizes.is_some_and(|own| own.height != SIZING_HUG) {
                held_over(frame.height, needed)
            } else {
                needed
            },
            ..frame
        }),
        children: placed,
    }
}

// An axis of a box, to read a side, a sizing or a least side along it
#[derive(Clone, Copy)]
enum Axis {
    Width,
    Height,
}

impl Axis {
    fn side(self, child: &SizedChild) -> f64 {
        match self {
            Axis::Width => child.child.width,
            Axis::Height => child.child.height,
        }
    }

    fn sizing(self, sizes: Sizes) -> u8 {
        match self {
            Axis::Width => sizes.width,
            Axis::Height => sizes.height,
        }
    }

    fn least(self, child: &SizedChild) -> Option<f64> {
        child.least.map(|(width, height)| match self {
            Axis::Width => width,
            Axis::Height => height,
        })
    }
}

// Whether a child was set to fill an axis
fn fills(child: &SizedChild, axis: Axis) -> bool {
    child
        .sizes
        .is_some_and(|sizes| axis.sizing(sizes) == SIZING_FILL)
}

// Whether a child is as large as the frame's room across: its own setting, else the frame's
fn fills_across(child: &SizedChild, axis: Axis, layout: Layout) -> bool {
    child
        .sizes
        .map_or(layout.children == CHILDREN_FILL, |sizes| {
            axis.sizing(sizes) == SIZING_FILL
        })
}

// The largest side of the children along an axis: those that fill it aside, whose side is the
// frame's, unless every one fills
fn widest(children: &[SizedChild], axis: Axis) -> f64 {
    let all = children.iter().all(|child| fills(child, axis));

    children
        .iter()
        .filter(|child| all || !fills(child, axis))
        .map(|child| axis.side(child))
        .fold(f64::NEG_INFINITY, f64::max)
}

// What each child that fills takes of a frame's inside along the layout: the space the others, the
// gaps and the borders shared leave, in equal parts; the ones under their least side take it, and
// the others share what that leaves
fn share_of(children: &[SizedChild], axis: Axis, inner: f64, gap: f64) -> f64 {
    let mut left = inner;
    let mut filling: Vec<f64> = Vec::new();
    let mut previous: Option<&SizedChild> = None;

    for child in children {
        if let Some(before) = previous {
            left -= gap - shared(&before.child, &child.child, gap);
        }

        if fills(child, axis) {
            filling.push(axis.least(child).unwrap_or(0.0));
        } else {
            left -= axis.side(child);
        }

        previous = Some(child);
    }

    loop {
        let share = if filling.is_empty() {
            0.0
        } else {
            left.max(0.0) / filling.len() as f64
        };
        let held: Vec<f64> = filling
            .iter()
            .copied()
            .filter(|&least| least <= share)
            .collect();

        if held.len() == filling.len() {
            return share;
        }

        for least in filling {
            left -= if least > share { least } else { 0.0 };
        }

        filling = held;
    }
}

// A fixed frame's length: its own, or what its children need when they need more, so that none
// lies outside it (a brick outside a frame is none of its children). Less than a step over is the
// sum's rounding
fn held_over(own: f64, needed: f64) -> f64 {
    if needed > own + 1.0 / 32.0 {
        needed
    } else {
        own
    }
}

// How much two neighbours overlap at gap 0: the thinner of their borders, so the lines coincide
fn shared(a: &LayoutChild, b: &LayoutChild, gap: f64) -> f64 {
    if gap == 0.0 {
        a.border.min(b.border)
    } else {
        0.0
    }
}

// Where a child of `size` lies within `room`, by the children's setting
fn aligned(children: u32, room: f64, size: f64) -> f64 {
    match children {
        CHILDREN_MIDDLE => (room - size) / 2.0,
        CHILDREN_END => room - size,
        _ => 0.0,
    }
}

fn box_of(child: &LayoutChild) -> LayoutBox {
    LayoutBox {
        x: child.x,
        y: child.y,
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

/// read_order
///
/// Args:    mode: a layout's mode, not LAYOUT_NONE; boxes: the children's boxes, each with its id
/// Returns: the indexes of the boxes in their reading order: top to bottom in a column, left to
/// right in a row, row by row in a grid (a box starts a new row when its top lies below the bottom
/// of every box of the row before); ties go to the lower id
pub fn read_order(mode: u32, boxes: &[(LayoutBox, u32)]) -> Vec<usize> {
    let mut indexes: Vec<usize> = (0..boxes.len()).collect();
    let by = |a: f64, b: f64| a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal);

    if mode == LAYOUT_ROW {
        indexes.sort_by(|&a, &b| {
            let (p, q) = (&boxes[a], &boxes[b]);
            by(p.0.x, q.0.x).then(by(p.0.y, q.0.y)).then(p.1.cmp(&q.1))
        });
        return indexes;
    }

    indexes.sort_by(|&a, &b| {
        let (p, q) = (&boxes[a], &boxes[b]);
        by(p.0.y, q.0.y).then(by(p.0.x, q.0.x)).then(p.1.cmp(&q.1))
    });

    if mode != LAYOUT_GRID {
        return indexes;
    }

    let mut rows: Vec<Vec<usize>> = Vec::new();
    let mut bottom = f64::NEG_INFINITY;

    for i in indexes {
        let b = boxes[i].0;

        match rows.last_mut() {
            Some(row) if b.y < bottom => {
                row.push(i);
                bottom = bottom.max(b.y + b.height);
            }
            _ => {
                rows.push(vec![i]);
                bottom = b.y + b.height;
            }
        }
    }

    rows.into_iter()
        .flat_map(|mut row| {
            row.sort_by(|&a, &b| by(boxes[a].0.x, boxes[b].0.x).then(boxes[a].1.cmp(&boxes[b].1)));
            row
        })
        .collect()
}

/// slot_at
///
/// Args:    mode: a layout's mode, not LAYOUT_NONE; children: the children's boxes in their order,
///          the dragged ones left out; x, y: the pointer, in board units
/// Returns: the slot a child dropped there takes, 0 to children.len(): the count of children that
/// come before the pointer in reading order
pub fn slot_at(mode: u32, children: &[LayoutBox], x: f64, y: f64) -> usize {
    children
        .iter()
        .filter(|child| {
            let middle_x = child.x + child.width / 2.0;
            let middle_y = child.y + child.height / 2.0;

            match mode {
                LAYOUT_COLUMN => middle_y < y,
                LAYOUT_ROW => middle_x < x,
                _ => child.y + child.height < y || (child.y <= y && middle_x < x),
            }
        })
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn child(x: f64, y: f64, width: f64, height: f64, border: f64) -> LayoutChild {
        LayoutChild {
            x,
            y,
            width,
            height,
            border,
        }
    }

    const FRAME: LayoutBox = LayoutBox {
        x: 100.0,
        y: 200.0,
        width: 300.0,
        height: 50.0,
    };

    #[test]
    fn packs_every_layout_in_15_bits_and_back_the_graph_modes_and_their_direction_too() {
        for mode in [
            LAYOUT_COLUMN,
            LAYOUT_ROW,
            LAYOUT_GRID,
            LAYOUT_TREE,
            LAYOUT_LAYERS,
            LAYOUT_RADIAL,
        ] {
            for gap in 0..5 {
                for padding in 0..4 {
                    for columns in [2, 7, 12] {
                        for children in 0..4 {
                            let layout = Layout {
                                mode,
                                gap,
                                padding,
                                columns,
                                children,
                                direction: children % 2,
                                free: false,
                            };
                            let packed = pack_layout(layout);
                            assert!(packed > 0 && packed <= MAX_LAYOUT_VALUE);
                            assert!(is_layout(packed));
                            assert_eq!(unpack_layout(packed), layout);
                        }
                    }
                }
            }
        }

        assert_eq!(unpack_layout(NO_LAYOUT).mode, LAYOUT_NONE);
        assert!(is_layout(NO_LAYOUT));
    }

    #[test]
    fn refuses_what_is_not_a_layout() {
        for value in [
            MAX_LAYOUT_VALUE + 1,
            1 << 2,
            LAYOUT_COLUMN | (5 << 2),
            LAYOUT_GRID | (11 << 7),
            // A seventh mode, a sixteenth bit
            LAYOUT_GRID | (1 << 13),
            1 << 15,
        ] {
            assert!(!is_layout(value), "{value}");
        }
    }

    #[test]
    fn stacks_a_table_sharing_its_borders() {
        let rows = [
            child(0.0, 0.0, 50.0, 34.0, 1.5),
            child(9.0, 9.0, 80.0, 34.0, 1.5),
            child(5.0, 5.0, 60.0, 34.0, 1.5),
        ];
        let placed = place_children(FRAME, DEFAULT_LAYOUT, &rows);
        let ys: Vec<f64> = placed.children.iter().map(|b| b.y).collect();

        assert_eq!(ys, [216.0, 248.5, 281.0]);
        assert!(
            placed
                .children
                .iter()
                .all(|b| b.x == 116.0 && b.width == 268.0)
        );
        assert_eq!(placed.frame.height, 34.0 * 3.0 - 3.0 + 32.0);
        assert_eq!(placed.frame.width, 300.0);
    }

    #[test]
    fn cuts_a_grid_in_equal_cells() {
        let layout = Layout {
            mode: LAYOUT_GRID,
            columns: 2,
            gap: 2,
            padding: 1,
            children: CHILDREN_FILL,
            direction: DIRECTION_DOWN,
            free: false,
        };
        let frame = LayoutBox {
            x: 0.0,
            y: 0.0,
            width: 216.0,
            height: 10.0,
        };
        let placed = place_children(
            frame,
            layout,
            &[
                child(0.0, 0.0, 10.0, 40.0, 1.5),
                child(0.0, 0.0, 10.0, 70.0, 1.5),
                child(0.0, 0.0, 10.0, 40.0, 1.5),
            ],
        );

        assert_eq!(placed.children[1].x, 116.0);
        assert_eq!(placed.children[2].y, 94.0);
        assert_eq!(placed.frame.height, 142.0);
    }

    #[test]
    fn keeps_an_empty_frame_and_rounds_half_away_from_zero() {
        assert_eq!(place_children(FRAME, DEFAULT_LAYOUT, &[]).frame, FRAME);
        assert_eq!(round32(-12.3), -12.3125);
    }

    #[test]
    fn tells_a_sizing_never_set_from_fixed_both_ways() {
        assert_eq!(sizes_of(0, false), None);
        assert_eq!(sizes_of(0, true), None);

        for width in [SIZING_FIXED, SIZING_HUG, SIZING_FILL] {
            for height in [SIZING_FIXED, SIZING_HUG, SIZING_FILL] {
                let sizes = Sizes { width, height };
                let (sizing, hand_sized) = stored_sizes(sizes);
                assert!(sizing != 0 && crate::brick::is_sizing(sizing));
                assert_eq!(sizes_of(sizing, hand_sized), Some(sizes));
            }
        }
    }

    #[test]
    fn reads_the_graph_modes_bits_as_the_typescript_does() {
        // 1 << 13 alone: a Tree going down, gap 16, no padding
        let tree = unpack_layout(1 << 13);
        assert_eq!(tree.mode, LAYOUT_TREE);
        assert_eq!(tree.direction, DIRECTION_DOWN);
        assert!(is_layout(1 << 13));
        assert!(is_graph_mode(tree.mode));
        assert!(!is_graph_mode(LAYOUT_GRID) && !is_graph_mode(7));

        // A Radial going right: the mode's high bit and the direction's
        let radial = Layout {
            mode: LAYOUT_RADIAL,
            direction: DIRECTION_RIGHT,
            ..DEFAULT_LAYOUT
        };
        assert_eq!(pack_layout(radial), 2 | (1 << 13) | (1 << 14) | (2 << 5));
        assert_eq!(unpack_layout(pack_layout(radial)), radial);
        assert_eq!(MAX_LAYOUT_VALUE, 32767);
    }
}
