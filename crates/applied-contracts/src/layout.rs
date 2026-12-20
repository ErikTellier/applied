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
//
// What does not fit that number (docs/specs/layouts-without-limits.md, step 4: paddings by side,
// lines, where the children are packed, a grid's columns, a child's own alignment, bounds and
// spans) comes beside it, read by parse_more (layout_more.rs); without any, nothing changes.

use std::collections::HashSet;

use crate::brick::{MIN_SIDE, SIZING_FILL, SIZING_FIXED, SIZING_HUG, sizing_of};
use crate::layout_more::{
    ALIGN_END, ALIGN_START, JUSTIFY_BETWEEN, JUSTIFY_END, JUSTIFY_MIDDLE, LayoutMore,
    MAX_GRID_COLUMNS, MAX_SPACING, Track,
};
use crate::numbers::js_round;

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

// The smallest side a layout gives its frame, in board units: a brick's
const MIN_FRAME_SIDE: f64 = MIN_SIDE;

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

/// Paddings
///
/// Usage:  the space between each of a frame's edges and what it holds, in board units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Paddings {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

/// gap_of, line_gap_of, columns_of, paddings_of
///
/// Args:    layout: a frame's layout, unpacked; more: what it says past it
/// Returns: in board units, the gap between the children, the one between the lines or a grid's rows
/// (the gap when it is not set), a grid's columns, and the paddings
pub fn gap_of(layout: Layout, more: &LayoutMore) -> f64 {
    more.gap.map_or_else(|| layout_gap(layout), f64::from)
}

pub fn line_gap_of(layout: Layout, more: &LayoutMore) -> f64 {
    more.line_gap
        .map_or_else(|| gap_of(layout, more), f64::from)
}

pub fn columns_of(layout: Layout, more: &LayoutMore) -> u32 {
    more.columns.unwrap_or(layout.columns)
}

pub fn paddings_of(layout: Layout, more: &LayoutMore) -> Paddings {
    let [top, right, bottom, left] = more
        .padding
        .map_or([layout_padding(layout); 4], |sides| sides.map(f64::from));

    Paddings {
        top,
        right,
        bottom,
        left,
    }
}

/// Spacing
///
/// Usage:  what with_spacing sets, None for what it keeps: a gap, the paddings (top, right, bottom,
/// left), a grid's columns.
#[derive(Clone, Copy, Debug, Default)]
pub struct Spacing {
    pub gap: Option<f64>,
    pub padding: Option<[f64; 4]>,
    pub columns: Option<f64>,
}

/// with_spacing
///
/// Args:    layout: a frame's layout, unpacked; more: what it says past it; spacing: what to set
/// Returns: the layout with it, in its number as long as it fits it (the presets by their indexes,
/// so a frame of today's sizes keeps its bits), past it else: one way to write each setting
pub fn with_spacing(
    mut layout: Layout,
    mut more: LayoutMore,
    spacing: Spacing,
) -> (Layout, LayoutMore) {
    if let Some(columns) = spacing.columns {
        let columns = js_round(columns).clamp(1.0, f64::from(MAX_GRID_COLUMNS)) as u32;
        layout.columns = columns.clamp(MIN_LAYOUT_COLUMNS, MAX_LAYOUT_COLUMNS);
        more.columns = Some(columns).filter(|&columns| columns != layout.columns);
    }

    if spacing.gap.is_none() && spacing.padding.is_none() {
        return (layout, more);
    }

    let unit = |value: f64| js_round(value).clamp(0.0, f64::from(MAX_SPACING)) as u32;
    let pads = paddings_of(layout, &more);
    let gap = unit(spacing.gap.unwrap_or_else(|| gap_of(layout, &more)));
    let sides = spacing
        .padding
        .unwrap_or([pads.top, pads.right, pads.bottom, pads.left])
        .map(unit);
    let least = sides[0].min(sides[1]).min(sides[2]).min(sides[3]);
    let kept = sides == [least; 4] && least <= MAX_FREE_SPACING;
    let packed_gap = gap.min(MAX_FREE_SPACING);
    let packed_padding = least.min(MAX_FREE_SPACING);
    let gaps: &[f64] = if is_graph_mode(layout.mode) {
        &GRAPH_GAPS
    } else {
        &LAYOUT_GAPS
    };
    let preset =
        |values: &[f64], value: u32| values.iter().position(|one| *one == f64::from(value));

    (layout.gap, layout.padding, layout.free) = match (
        preset(gaps, packed_gap),
        preset(&LAYOUT_PADDINGS, packed_padding),
    ) {
        (Some(gap), Some(padding)) => (gap as u32, padding as u32, false),
        _ => (packed_gap, packed_padding, true),
    };
    more.gap = (gap != packed_gap).then_some(gap);
    more.padding = (!kept).then_some(sides);

    (layout, more)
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
/// measured by the caller), the least width and height a Fill gives it (None: no bound), and what it
/// asks of the layout (its alignment, its bounds, its spans).
#[derive(Clone, Debug, PartialEq)]
pub struct SizedChild {
    pub child: LayoutChild,
    pub sizes: Option<Sizes>,
    pub least: Option<(f64, f64)>,
    pub more: LayoutMore,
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
            more: LayoutMore::default(),
        })
        .collect();

    place_sized(frame, None, layout, &LayoutMore::default(), &sized)
}

/// place_sized
///
/// Args:    frame: the frame's box; sizes: its own, once set (sizes_of); layout: its layout, not
///          LAYOUT_NONE; more: what it says past its number (parse_more); children: its children in
///          their order (read_order)
/// Returns: the frame's box, and each child's. Along the layout's direction the frame fits its
/// children (never under MIN_SIDE; past MAX_BRICK_SIDE when they are too many, which the
/// caller refuses), or keeps its length when Fixed, never under what its children need, the ones
/// that fill sharing what the others leave equally; across, it keeps its side (never under the least
/// of a child that fills it), or is as wide as its widest child when it hugs. One that wraps goes to
/// the next line when the next child does not fit, and holds every line across. The room left along a
/// line goes where `justify` says. No box is under its least nor over its largest side. Every value
/// is rounded to 1/32 unit half away from zero. A frame with no child keeps its box.
/// Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4;
/// docs/specs/frame-sizing.md, items 2 and 3; docs/specs/layouts-without-limits.md, items 16 to 22)
pub fn place_sized(
    frame: LayoutBox,
    sizes: Option<Sizes>,
    layout: Layout,
    more: &LayoutMore,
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

    if layout.mode == LAYOUT_GRID {
        return place_grid(frame, sizes, layout, more, children);
    }

    let gap = gap_of(layout, more);
    let pads = paddings_of(layout, more);
    // Along: the axis children follow each other on; across: the other
    let column = layout.mode == LAYOUT_COLUMN;
    let (along_axis, across_axis) = if column {
        (Axis::Height, Axis::Width)
    } else {
        (Axis::Width, Axis::Height)
    };
    let (pad_along, pad_across) = if column {
        (pads.top + pads.bottom, pads.left + pads.right)
    } else {
        (pads.left + pads.right, pads.top + pads.bottom)
    };
    let (start_along, start_across) = if column {
        (frame.y + pads.top, frame.x + pads.left)
    } else {
        (frame.x + pads.left, frame.y + pads.top)
    };
    let wraps = more.wrap;
    // One that wraps and was never sized keeps its length and holds its lines
    let hugs_across = sizes.map_or(wraps, |own| across_axis.sizing(own) == SIZING_HUG);
    let mut fixed = sizes.map_or(wraps, |own| along_axis.sizing(own) != SIZING_HUG);
    let mut own = along_axis.bounded(along_axis.of(frame), more);
    // The most a line holds
    let mut limit = if fixed {
        own
    } else {
        along_axis.bounded(f64::INFINITY, more)
    } - pad_along;

    // A frame that hugs is as long as its children, until one of its bounds holds it
    if !fixed && !wraps {
        let natural = length_of(children, along_axis, gap, None) + pad_along;
        let held = along_axis.bounded(natural, more);

        if held != natural {
            fixed = true;
            own = held;
            limit = own - pad_along;
        }
    }

    let lines: Vec<Line> = if wraps {
        lines_of(children, along_axis, gap, limit)
    } else {
        vec![children]
    }
    .into_iter()
    .map(|children| {
        let share = fixed.then(|| share_of(children, along_axis, limit, gap));
        Line {
            children,
            share,
            length: length_of(children, along_axis, gap, share),
            thick: least_room(children, widest(children, across_axis), across_axis, layout),
        }
    })
    .collect();
    let longest = lines
        .iter()
        .map(|line| line.length)
        .fold(f64::NEG_INFINITY, f64::max);
    let room_along = if fixed {
        limit
    } else {
        longest.max(along_axis.bounded(0.0, more) - pad_along)
    };

    // Across: one line alone has the frame's inside, several are each as thick as their children
    let own_across = across_axis.bounded(across_axis.of(frame), more);
    let line_gap = line_gap_of(layout, more);
    // At gap 0 the lines overlap by the children's border, as a grid's rows
    let line_step = line_gap - overlap_of(children, line_gap);
    let single = lines.len() == 1;
    let mut room = 0.0;
    let mut block_at = 0.0;

    let across = if single {
        let inner = if hugs_across {
            let hugged = widest(children, across_axis).max(MIN_FRAME_SIDE - pad_across);
            across_axis.bounded(hugged + pad_across, more) - pad_across
        } else {
            own_across - pad_across
        };
        // Never under the least side of a child that fills it
        room = least_room(children, inner, across_axis, layout);

        if hugs_across || room > inner {
            room + pad_across
        } else {
            own_across
        }
    } else {
        let total =
            lines.iter().map(|line| line.thick).sum::<f64>() + (lines.len() - 1) as f64 * line_step;
        let needed = MIN_FRAME_SIDE.max(total + pad_across);
        let across = if hugs_across {
            across_axis.bounded(needed, more)
        } else {
            held_over(own_across, needed)
        };
        block_at = aligned(layout.children, across - pad_across, total).max(0.0);
        across
    };

    let mut placed = Vec::with_capacity(children.len());
    let mut line_at = start_across + block_at;

    for line in &lines {
        let thickness = if single { room } else { line.thick };
        let (before, between) = packed(more.justify, room_along - line.length, line.children.len());
        let mut cursor = start_along + before;
        let mut previous: Option<&SizedChild> = None;

        for child in line.children {
            if let Some(before) = previous {
                cursor += gap - shared(&before.child, &child.child, gap) + between;
            }

            let length = length_in(child, along_axis, line.share);
            let size = if fills_across(child, across_axis, layout) {
                across_axis.bounded(thickness, &child.more)
            } else {
                side_of(child, across_axis)
            };
            let offset = aligned(align_of(child, layout), thickness, size);
            // A share's end is rounded rather than its length, so the shares never add up past the
            // frame
            let long = if line.share.is_some() && fills(child, along_axis) {
                round32(cursor + length) - round32(cursor)
            } else {
                length
            };
            placed.push(round_box(if column {
                LayoutBox {
                    x: line_at + offset,
                    y: cursor,
                    width: size,
                    height: long,
                }
            } else {
                LayoutBox {
                    x: cursor,
                    y: line_at + offset,
                    width: long,
                    height: size,
                }
            }));
            cursor += length;
            previous = Some(child);
        }

        line_at += thickness + line_step;
    }

    let needed = MIN_FRAME_SIDE.max(if fixed { longest } else { room_along } + pad_along);
    let along = if fixed {
        held_over(own, needed)
    } else {
        needed
    };
    let (width, height) = if column {
        (across, along)
    } else {
        (along, across)
    };

    Placed {
        frame: round_box(LayoutBox {
            width: at_most(width, more, Axis::Width),
            height: at_most(height, more, Axis::Height),
            ..frame
        }),
        children: placed,
    }
}

// A line of a layout: its children, what each that fills takes, how long it is and how thick
struct Line<'a> {
    children: &'a [SizedChild],
    share: Option<f64>,
    length: f64,
    thick: f64,
}

// The children of a layout that wraps, line by line: one goes to the next line when it does not fit
// after those before it, one that fills counted at its least. Each line has one child at least
fn lines_of(children: &[SizedChild], axis: Axis, gap: f64, limit: f64) -> Vec<&[SizedChild]> {
    let mut lines = Vec::new();
    let mut start = 0;
    let mut used = 0.0;

    for (i, child) in children.iter().enumerate() {
        let length = length_in(child, axis, Some(0.0));

        if i == start {
            used = length;
            continue;
        }

        let next = used + gap - shared(&children[i - 1].child, &child.child, gap) + length;

        // Less than a step over is the sum's rounding
        if next > limit + 1.0 / 32.0 {
            lines.push(&children[start..i]);
            start = i;
            used = length;
        } else {
            used = next;
        }
    }

    lines.push(&children[start..]);
    lines
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
// (one that fills its height aside, when another does not). A child may take several columns and
// rows, the next ones going to the first cells free after it; a column may have a width of its own
fn place_grid(
    frame: LayoutBox,
    sizes: Option<Sizes>,
    layout: Layout,
    more: &LayoutMore,
    children: &[SizedChild],
) -> Placed {
    let gap = gap_of(layout, more);
    let line_gap = line_gap_of(layout, more);
    let pads = paddings_of(layout, more);
    let pad_across = pads.left + pads.right;
    let columns = columns_of(layout, more) as usize;
    let own_width = more.bound_width(frame.width);
    let inner = own_width - pad_across;
    // At gap 0 the cells overlap by the children's border, the first child's for every cell
    let step = gap - overlap_of(children, gap);
    let line_step = line_gap - overlap_of(children, line_gap);
    let cell = (inner - (columns as f64 - 1.0) * step) / columns as f64;
    let cells = cells_of(children, columns);
    // Where each column starts, from the frame's inside, and where one after the last would: only
    // for columns of their own widths, the others being all alike
    let starts = (!more.tracks.is_empty())
        .then(|| starts_of(&more.tracks, columns, children, &cells, inner, step));
    let left_of = |at: &Cell| {
        starts
            .as_ref()
            .map_or(at.column as f64 * (cell + step), |starts| starts[at.column])
    };
    let width_of = |at: &Cell| {
        starts.as_ref().map_or(
            cell * at.across as f64 + (at.across as f64 - 1.0) * step,
            |starts| starts[at.column + at.across] - starts[at.column] - step,
        )
    };
    let heights = rows_of(children, &cells, line_step);
    let mut tops = Vec::with_capacity(heights.len());
    let mut top = frame.y + pads.top;

    for height in &heights {
        tops.push(top);
        top += height + line_step;
    }

    let placed = children
        .iter()
        .zip(&cells)
        .map(|(child, at)| {
            let room = width_of(at);
            let width = if fills_across(child, Axis::Width, layout) {
                child
                    .more
                    .bound_width(room.max(Axis::Width.least(child).unwrap_or(room)))
            } else {
                side_of(child, Axis::Width)
            };

            round_box(LayoutBox {
                x: frame.x
                    + pads.left
                    + left_of(at)
                    + aligned(align_of(child, layout), room, width),
                y: tops[at.row],
                width,
                height: length_in(
                    child,
                    Axis::Height,
                    Some(height_of(at, &heights, line_step)),
                ),
            })
        })
        .collect();

    // The last row added its gap: take it back
    let bottom = top - line_step;
    let needed = MIN_FRAME_SIDE.max(bottom - frame.y + pads.bottom);
    let height = if sizes.is_some_and(|own| own.height != SIZING_HUG) {
        held_over(more.bound_height(frame.height), needed)
    } else {
        more.bound_height(needed)
    };
    // Columns of their own widths may need more than the frame has
    let width = starts.as_ref().map_or(own_width, |starts| {
        held_over(own_width, starts[columns] - step + pad_across)
    });

    Placed {
        frame: round_box(LayoutBox {
            width: at_most(width, more, Axis::Width),
            height: at_most(height, more, Axis::Height),
            ..frame
        }),
        children: placed,
    }
}

// The cells a child of a grid takes: its first row and column, and how many of each
struct Cell {
    row: usize,
    column: usize,
    across: usize,
    down: usize,
}

// The cells of a grid's children, in their order: one after the other, a child that takes several
// going to the first place after the one before where they are all free
fn cells_of(children: &[SizedChild], columns: usize) -> Vec<Cell> {
    let mut taken: HashSet<usize> = HashSet::new();
    let mut at = 0;

    children
        .iter()
        .map(|child| {
            let across = (child.more.span_columns.unwrap_or(1) as usize).min(columns);
            let down = child.more.span_rows.unwrap_or(1) as usize;
            let places = |from: usize| {
                (0..down).flat_map(move |r| (0..across).map(move |c| from + r * columns + c))
            };

            while at % columns + across > columns || places(at).any(|place| taken.contains(&place))
            {
                at += 1;
            }

            let cell = Cell {
                row: at / columns,
                column: at % columns,
                across,
                down,
            };

            // Only a child over several rows takes a cell after the next child's
            if down > 1 {
                taken.extend(places(at));
            }

            at += across;
            cell
        })
        .collect()
}

// Where each of a grid's columns starts, from the frame's inside, and where one after the last would:
// each has its own width, its widest child's, or an equal part of what the others leave (one unit at
// least)
fn starts_of(
    tracks: &[Track],
    columns: usize,
    children: &[SizedChild],
    cells: &[Cell],
    inner: f64,
    step: f64,
) -> Vec<f64> {
    let widths: Vec<Option<f64>> = (0..columns)
        .map(
            |column| match tracks.get(column).copied().unwrap_or(Track::Shared) {
                Track::Shared => None,
                Track::Fixed(width) => Some(f64::from(width)),
                Track::Hug => {
                    let held: Vec<SizedChild> = children
                        .iter()
                        .zip(cells)
                        .filter(|(_, at)| at.column == column && at.across == 1)
                        .map(|(child, _)| child.clone())
                        .collect();
                    Some(if held.is_empty() {
                        MIN_FRAME_SIDE
                    } else {
                        widest(&held, Axis::Width)
                    })
                }
            },
        )
        .collect();
    let sharing = widths.iter().filter(|width| width.is_none()).count();
    let left = inner - (columns as f64 - 1.0) * step - widths.iter().flatten().sum::<f64>();
    let share = MIN_FRAME_SIDE.max(left / sharing.max(1) as f64);
    let mut starts = vec![0.0];
    let mut start = 0.0;

    for width in widths {
        start += width.unwrap_or(share) + step;
        starts.push(start);
    }

    starts
}

// The height of each of a grid's rows: its tallest child's, of those that take it alone; then the
// last row of a child over several grows when they leave it too little (one that fills takes the rows
// as the others make them, unless they are empty)
fn rows_of(children: &[SizedChild], cells: &[Cell], line_step: f64) -> Vec<f64> {
    let count = cells.iter().map(|at| at.row + at.down).max().unwrap_or(0);
    let mut rows: Vec<Vec<SizedChild>> = vec![Vec::new(); count];

    for (child, at) in children.iter().zip(cells) {
        if at.down == 1 {
            rows[at.row].push(child.clone());
        }
    }

    let mut heights: Vec<f64> = rows
        .iter()
        .map(|row| {
            if row.is_empty() {
                0.0
            } else {
                widest(row, Axis::Height)
            }
        })
        .collect();

    for (child, at) in children.iter().zip(cells) {
        if at.down > 1 {
            let room = height_of(at, &heights, line_step);
            let missing = side_of(child, Axis::Height) - room;
            let empty = room <= (at.down as f64 - 1.0) * line_step;

            if missing > 0.0 && (!fills(child, Axis::Height) || empty) {
                heights[at.row + at.down - 1] += missing;
            }
        }
    }

    heights
}

// How tall the rows a child takes are, with the gaps between them
fn height_of(at: &Cell, heights: &[f64], line_step: f64) -> f64 {
    heights[at.row + 1..at.row + at.down]
        .iter()
        .fold(heights[at.row], |height, next| height + (line_step + next))
}

// An axis of a box, to read a side, a sizing, a least side or a bound along it
#[derive(Clone, Copy)]
enum Axis {
    Width,
    Height,
}

impl Axis {
    fn of(self, b: LayoutBox) -> f64 {
        match self {
            Axis::Width => b.width,
            Axis::Height => b.height,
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

    fn bounded(self, value: f64, more: &LayoutMore) -> f64 {
        match self {
            Axis::Width => more.bound_width(value),
            Axis::Height => more.bound_height(value),
        }
    }
}

// Whether a child was set to fill an axis
fn fills(child: &SizedChild, axis: Axis) -> bool {
    child
        .sizes
        .is_some_and(|sizes| axis.sizing(sizes) == SIZING_FILL)
}

// Whether a child is as large as the frame's room across: its own setting, else the frame's, unless
// it is aligned apart
fn fills_across(child: &SizedChild, axis: Axis, layout: Layout) -> bool {
    child
        .sizes
        .map_or(align_of(child, layout) == CHILDREN_FILL, |sizes| {
            axis.sizing(sizes) == SIZING_FILL
        })
}

// Where a child lies across: its own alignment (ALIGN_START to ALIGN_END are the frame's values),
// else the frame's
fn align_of(child: &SizedChild, layout: Layout) -> u32 {
    child
        .more
        .align
        .filter(|align| (ALIGN_START..=ALIGN_END).contains(align))
        .unwrap_or(layout.children)
}

// A child's side, within its bounds
fn side_of(child: &SizedChild, axis: Axis) -> f64 {
    let side = match axis {
        Axis::Width => child.child.width,
        Axis::Height => child.child.height,
    };

    axis.bounded(side, &child.more)
}

// How long a child is along an axis: what each that fills takes, never under its least, or its own
// side (always, with no share)
fn length_in(child: &SizedChild, axis: Axis, share: Option<f64>) -> f64 {
    match share.filter(|_| fills(child, axis)) {
        Some(share) => axis.bounded(share.max(axis.least(child).unwrap_or(0.0)), &child.more),
        None => side_of(child, axis),
    }
}

// How long children following each other are, their gaps and the borders they share included
fn length_of(children: &[SizedChild], axis: Axis, gap: f64, share: Option<f64>) -> f64 {
    let mut length = 0.0;
    let mut previous: Option<&SizedChild> = None;

    for child in children {
        if let Some(before) = previous {
            length += gap - shared(&before.child, &child.child, gap);
        }

        length += length_in(child, axis, share);
        previous = Some(child);
    }

    length
}

// Where the room left along a line goes: before its first child, and between each two
fn packed(justify: Option<u32>, left: f64, count: usize) -> (f64, f64) {
    match justify {
        Some(JUSTIFY_MIDDLE) if left > 0.0 => (left / 2.0, 0.0),
        Some(JUSTIFY_END) if left > 0.0 => (left, 0.0),
        Some(JUSTIFY_BETWEEN) if left > 0.0 && count > 1 => (0.0, left / (count as f64 - 1.0)),
        _ => (0.0, 0.0),
    }
}

// The largest side of the children along an axis: those that fill it aside, whose side is the
// frame's, unless every one fills
fn widest(children: &[SizedChild], axis: Axis) -> f64 {
    let all = children.iter().all(|child| fills(child, axis));

    children
        .iter()
        .filter(|child| all || !fills(child, axis))
        .map(|child| side_of(child, axis))
        .fold(f64::NEG_INFINITY, f64::max)
}

// A line's thickness, never under the least side of a child that fills it
fn least_room(children: &[SizedChild], room: f64, axis: Axis, layout: Layout) -> f64 {
    children
        .iter()
        .filter(|child| fills_across(child, axis, layout))
        .filter_map(|child| axis.least(child))
        .fold(room, f64::max)
}

// What each child that fills takes of a frame's inside along the layout: the space the others, the
// gaps and the borders shared leave, in equal parts; the ones a bound holds take it, and the others
// share what that leaves
fn share_of(children: &[SizedChild], axis: Axis, inner: f64, gap: f64) -> f64 {
    let mut left = inner;
    // The least and the most of each that fills
    let mut filling: Vec<(f64, f64)> = Vec::new();
    let mut previous: Option<&SizedChild> = None;

    for child in children {
        if let Some(before) = previous {
            left -= gap - shared(&before.child, &child.child, gap);
        }

        if fills(child, axis) {
            filling.push((
                length_in(child, axis, Some(0.0)),
                length_in(child, axis, Some(f64::INFINITY)),
            ));
        } else {
            left -= side_of(child, axis);
        }

        previous = Some(child);
    }

    loop {
        let share = if filling.is_empty() {
            0.0
        } else {
            left.max(0.0) / filling.len() as f64
        };
        // What the least sides ask past the share, less what the largest ones leave of it: the side
        // that weighs more is settled, as the other may no longer be held once it is
        let mut over = 0.0;

        for (least, most) in &filling {
            over += (least - share).max(0.0) - (share - most).max(0.0);
        }

        let (rest, settled): (Vec<_>, Vec<_>) = filling.into_iter().partition(|&(least, most)| {
            if over > 0.0 {
                least <= share
            } else {
                most >= share
            }
        });

        if over == 0.0 || rest.is_empty() {
            return share;
        }

        for (least, most) in settled {
            left -= if over > 0.0 { least } else { most };
        }

        filling = rest;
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

// A frame's side, no larger than it may be: past that, what it holds goes on past its edge
fn at_most(side: f64, more: &LayoutMore, axis: Axis) -> f64 {
    let most = match axis {
        Axis::Width => more.max_width,
        Axis::Height => more.max_height,
    };

    most.map_or(side, |_| axis.bounded(side, more))
}

// How much two neighbours overlap at gap 0: the thinner of their borders, so the lines coincide
fn shared(a: &LayoutChild, b: &LayoutChild, gap: f64) -> f64 {
    if gap == 0.0 {
        a.border.min(b.border)
    } else {
        0.0
    }
}

// How much the lines or the cells overlap at gap 0: the first child's border, for all of them
fn overlap_of(children: &[SizedChild], gap: f64) -> f64 {
    if gap == 0.0 {
        children.first().map_or(0.0, |child| child.child.border)
    } else {
        0.0
    }
}

// Where a child of `size` lies within `room`, by an alignment
fn aligned(align: u32, room: f64, size: f64) -> f64 {
    match align {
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

/// Flow
///
/// Usage:  how a layout's children follow each other, past its mode: whether it wraps, whether one of
/// a grid's children takes several rows, and how much its lines overlap (the border they share at
/// gap 0). The default is one line.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Flow {
    pub wraps: bool,
    pub spans: bool,
    pub overlap: f64,
}

/// flow_of
///
/// Args:    layout: a frame's, unpacked; more: what it says past it; children: each child's border,
///          and the rows it takes
/// Returns: how they follow each other, for read_order
pub fn flow_of(
    layout: Layout,
    more: &LayoutMore,
    children: impl IntoIterator<Item = (f64, u32)>,
) -> Flow {
    let touches = line_gap_of(layout, more) == 0.0;
    let mut flow = Flow {
        wraps: more.wrap,
        ..Flow::default()
    };

    for (border, rows) in children {
        flow.spans |= rows > 1;
        flow.overlap = flow.overlap.max(if touches { border } else { 0.0 });
    }

    flow
}

// How much a line may start before the last one's end and still be another, in board units: the
// boxes' corners and sides are each rounded to 1/32
const LINE_SLACK: f64 = 1.0 / 16.0;

/// read_order
///
/// Args:    mode: a layout's mode, not LAYOUT_NONE; boxes: the children's boxes, each with its id;
///          flow: how they follow each other (flow_of)
/// Returns: the indexes of the boxes in their reading order: top to bottom in a column, left to
/// right in a row, row by row in a grid and in a row that wraps (a box starts a new row when its top
/// lies below the bottom of every box of the row before, or of one of them when some take several
/// rows), column by column in a column that wraps; ties go to the lower id
pub fn read_order(mode: u32, boxes: &[(LayoutBox, u32)], flow: Flow) -> Vec<usize> {
    let mut indexes: Vec<usize> = (0..boxes.len()).collect();
    let by = |a: f64, b: f64| a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal);
    let by_left = |a: &usize, b: &usize| {
        let (p, q) = (&boxes[*a], &boxes[*b]);
        by(p.0.x, q.0.x).then(by(p.0.y, q.0.y)).then(p.1.cmp(&q.1))
    };
    let by_top = |a: &usize, b: &usize| {
        let (p, q) = (&boxes[*a], &boxes[*b]);
        by(p.0.y, q.0.y).then(by(p.0.x, q.0.x)).then(p.1.cmp(&q.1))
    };

    if mode != LAYOUT_GRID && (!flow.wraps || is_graph_mode(mode)) {
        if mode == LAYOUT_ROW {
            indexes.sort_by(by_left);
        } else {
            indexes.sort_by(by_top);
        }

        return indexes;
    }

    // The lines are rows, but for a Column that wraps
    let rowed = mode != LAYOUT_COLUMN;

    if rowed {
        indexes.sort_by(by_top);
    } else {
        indexes.sort_by(by_left);
    }

    let mut lines: Vec<Vec<usize>> = Vec::new();
    let mut end = f64::NEG_INFINITY;

    for i in indexes {
        let b = boxes[i].0;
        let (start, until) = if rowed {
            (b.y, b.y + b.height)
        } else {
            (b.x, b.x + b.width)
        };

        match lines.last_mut() {
            Some(line) if start < end - flow.overlap - LINE_SLACK => {
                line.push(i);
                end = if flow.spans {
                    end.min(until)
                } else {
                    end.max(until)
                };
            }
            _ => {
                lines.push(vec![i]);
                end = until;
            }
        }
    }

    lines
        .into_iter()
        .flat_map(|mut line| {
            line.sort_by(|&a, &b| {
                let (p, q) = (&boxes[a], &boxes[b]);
                if rowed {
                    by(p.0.x, q.0.x)
                } else {
                    by(p.0.y, q.0.y)
                }
                .then(p.1.cmp(&q.1))
            });
            line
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

/// How far before the child that follows it a hidden child is kept, in board units: the step places
/// are stored by, so that the order still reads from where each is.
pub const HIDDEN_STEP: f64 = 1.0 / 32.0;

/// hidden_slots
///
/// Args:    mode: a layout's mode, not LAYOUT_NONE; shown: the boxes of the children shown, in their
///          order; hidden: the hidden ones' places
/// Returns: the hidden ones in their order, each as its index among them and how many of the shown
///          come before it
/// Purpose: a hidden child leaves its slot and takes it back when it is shown
///          (docs/specs/layers-and-modes.md, item 27): the layout keeps it a HIDDEN_STEP before the
///          child that follows it (hidden_places), where it is found here; one the layout has not
///          placed yet is read where it lies
pub fn hidden_slots(mode: u32, shown: &[LayoutBox], hidden: &[(f64, f64)]) -> Vec<(usize, usize)> {
    let column = mode == LAYOUT_COLUMN;
    // Along the layout's axis, then across it
    let axes = |x: f64, y: f64| if column { (y, x) } else { (x, y) };
    let reach = (hidden.len() as f64 + 0.5) * HIDDEN_STEP;
    let mut slots: Vec<(usize, usize)> = hidden
        .iter()
        .enumerate()
        .map(|(index, &(x, y))| {
            let (along, across) = axes(x, y);
            let mut found = None;
            let mut nearest = reach;

            for (i, child) in shown.iter().enumerate() {
                let (child_along, child_across) = axes(child.x, child.y);
                let before = child_along - along;

                if before > 0.0
                    && before < nearest
                    && (child_across - across).abs() < HIDDEN_STEP / 2.0
                {
                    found = Some(i);
                    nearest = before;
                }
            }

            (index, found.unwrap_or_else(|| slot_at(mode, shown, x, y)))
        })
        .collect();

    slots.sort_by(|a, b| {
        let along = |index: usize| axes(hidden[index].0, hidden[index].1).0;

        a.1.cmp(&b.1)
            .then(along(a.0).total_cmp(&along(b.0)))
            .then(a.0.cmp(&b.0))
    });

    slots
}

/// hidden_places
///
/// Args:    mode: a layout's mode, not LAYOUT_NONE; slots: the hidden children in their order, as
///          how many of the shown come before each; shown: the boxes the layout gave those; frame:
///          its own box
/// Returns: the place of each hidden child: HIDDEN_STEP before the one that follows it, hidden or
///          not; the last ones after the last child's end, in the frame's corner when none is shown
pub fn hidden_places(
    mode: u32,
    slots: &[usize],
    shown: &[LayoutBox],
    frame: &LayoutBox,
) -> Vec<(f64, f64)> {
    let column = mode == LAYOUT_COLUMN;
    let moved = |(x, y): (f64, f64), by: f64| if column { (x, y + by) } else { (x + by, y) };
    let end = shown.last().map_or((frame.x, frame.y), |last| {
        moved(
            (last.x, last.y),
            if column { last.height } else { last.width },
        )
    });

    slots
        .iter()
        .enumerate()
        .map(|(k, slot)| match shown.get(*slot) {
            Some(next) => {
                let left = slots[k..].iter().filter(|other| *other == slot).count();
                moved((next.x, next.y), -(left as f64) * HIDDEN_STEP)
            }
            None => {
                let first = slots.iter().position(|other| other == slot).unwrap_or(k);
                moved(end, (k - first + 1) as f64 * HIDDEN_STEP)
            }
        })
        .collect()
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
