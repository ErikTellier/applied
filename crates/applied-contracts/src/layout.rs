// A frame's layout (docs/specs/container-layout.md), as packages/contracts/src/board.layout.ts
// defines it: the frame places what it holds in a column, a row or a grid, with a gap and a padding,
// and fits itself around them along that direction. The layout is a small number on the frame;
// placing its children is a pure function of the frame's box, that number and the children's boxes,
// written once in each language so the page that edits a board and the server that seeds one place
// a table the same way. The shared fixtures (packages/contracts/fixtures/layouts.json) hold both
// sides to the same boxes.

/// The layouts a frame may have: none (as every frame before), a column, a row or a grid.
pub const LAYOUT_NONE: u32 = 0;
pub const LAYOUT_COLUMN: u32 = 1;
pub const LAYOUT_ROW: u32 = 2;
pub const LAYOUT_GRID: u32 = 3;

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
pub const MAX_LAYOUT_VALUE: u32 = (1 << 13) - 1;

// The bits of a packed layout: the mode (0–1), the gap (2–4), the padding (5–6), the columns less
// MIN_LAYOUT_COLUMNS (7–10) and the children (11–12)
const GAP_SHIFT: u32 = 2;
const PADDING_SHIFT: u32 = 5;
const COLUMNS_SHIFT: u32 = 7;
const CHILDREN_SHIFT: u32 = 11;

// The smallest side a layout gives its frame, in board units: a brick's (MIN_BRICK_SIDE)
const MIN_FRAME_SIDE: f64 = 40.0;

/// Layout
///
/// Usage:  a frame's layout, unpacked: its mode, the index of its gap and of its padding, a grid's
/// columns (kept for the others) and how its children are sized.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Layout {
    pub mode: u32,
    pub gap: u32,
    pub padding: u32,
    pub columns: u32,
    pub children: u32,
}

/// The layout a frame gets when one is set with nothing else said: a column, gap 0, padding 16.
pub const DEFAULT_LAYOUT: Layout = Layout {
    mode: LAYOUT_COLUMN,
    gap: 0,
    padding: 2,
    columns: MIN_LAYOUT_COLUMNS,
    children: CHILDREN_FILL,
};

/// pack_layout
///
/// Args:    layout: a frame's layout, every field in its range
/// Returns: the number stored on the frame; NO_LAYOUT for a mode of LAYOUT_NONE
pub fn pack_layout(layout: Layout) -> u32 {
    if layout.mode == LAYOUT_NONE {
        return NO_LAYOUT;
    }

    layout.mode
        | (layout.gap << GAP_SHIFT)
        | (layout.padding << PADDING_SHIFT)
        | ((layout.columns - MIN_LAYOUT_COLUMNS) << COLUMNS_SHIFT)
        | (layout.children << CHILDREN_SHIFT)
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

    Layout {
        mode: value & 3,
        gap: (value >> GAP_SHIFT) & 7,
        padding: (value >> PADDING_SHIFT) & 3,
        columns: ((value >> COLUMNS_SHIFT) & 15) + MIN_LAYOUT_COLUMNS,
        children: (value >> CHILDREN_SHIFT) & 3,
    }
}

/// is_layout
///
/// Args:    value: a number
/// Returns: whether it is a packed layout: NO_LAYOUT, or a value whose mode is not none and whose
/// gap and columns are within their ranges
pub fn is_layout(value: u32) -> bool {
    if value == NO_LAYOUT {
        return true;
    }

    if value > MAX_LAYOUT_VALUE {
        return false;
    }

    let layout = unpack_layout(value);
    layout.mode != LAYOUT_NONE
        && (layout.gap as usize) < LAYOUT_GAPS.len()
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
/// Returns: the frame's box, fitted to its children along the layout's direction (never under
/// MIN_BRICK_SIDE; past MAX_BRICK_SIDE when they are too many, which the caller refuses), and each
/// child's box, every value rounded to 1/32 unit half away from zero. A frame with no child keeps
/// its box.
/// Purpose: the one rule of the layouts (docs/specs/container-layout.md, items 1, 3 and 4)
pub fn place_children(frame: LayoutBox, layout: Layout, children: &[LayoutChild]) -> Placed {
    if children.is_empty() || layout.mode == LAYOUT_NONE {
        return Placed {
            frame: round_box(frame),
            children: children
                .iter()
                .map(|child| round_box(box_of(child)))
                .collect(),
        };
    }

    let gap = LAYOUT_GAPS.get(layout.gap as usize).copied().unwrap_or(0.0);
    let padding = LAYOUT_PADDINGS
        .get(layout.padding as usize)
        .copied()
        .unwrap_or(0.0);

    if layout.mode == LAYOUT_GRID {
        return place_grid(frame, layout, children, gap, padding);
    }

    // Along: the axis children follow each other on; across: the other
    let column = layout.mode == LAYOUT_COLUMN;
    let across = (if column { frame.width } else { frame.height }) - padding * 2.0;
    let start_along = (if column { frame.y } else { frame.x }) + padding;
    let start_across = (if column { frame.x } else { frame.y }) + padding;
    let mut placed = Vec::with_capacity(children.len());
    let mut cursor = start_along;
    let mut previous: Option<&LayoutChild> = None;

    for child in children {
        if let Some(before) = previous {
            cursor += gap - shared(before, child, gap);
        }

        let length = if column { child.height } else { child.width };
        let size = if layout.children == CHILDREN_FILL {
            across
        } else if column {
            child.width
        } else {
            child.height
        };
        let offset = aligned(layout.children, across, size);
        placed.push(round_box(if column {
            LayoutBox {
                x: start_across + offset,
                y: cursor,
                width: size,
                height: length,
            }
        } else {
            LayoutBox {
                x: cursor,
                y: start_across + offset,
                width: length,
                height: size,
            }
        }));
        cursor += length;
        previous = Some(child);
    }

    let along = MIN_FRAME_SIDE.max(cursor - start_along + padding * 2.0);

    Placed {
        frame: round_box(if column {
            LayoutBox {
                height: along,
                ..frame
            }
        } else {
            LayoutBox {
                width: along,
                ..frame
            }
        }),
        children: placed,
    }
}

// A grid: the frame's inside cut into `columns` cells a row, each row as tall as its tallest child
fn place_grid(
    frame: LayoutBox,
    layout: Layout,
    children: &[LayoutChild],
    gap: f64,
    padding: f64,
) -> Placed {
    let columns = layout.columns as usize;
    let inner = frame.width - padding * 2.0;
    // At gap 0 the cells overlap by the children's border, the first child's for every cell
    let overlap = if gap == 0.0 {
        children.first().map_or(0.0, |child| child.border)
    } else {
        0.0
    };
    let cell = (inner - (columns as f64 - 1.0) * (gap - overlap)) / columns as f64;
    let mut placed = Vec::with_capacity(children.len());
    let mut top = frame.y + padding;

    for row in children.chunks(columns) {
        let height = row
            .iter()
            .map(|child| child.height)
            .fold(f64::NEG_INFINITY, f64::max);

        for (i, child) in row.iter().enumerate() {
            let width = if layout.children == CHILDREN_FILL {
                cell
            } else {
                child.width
            };
            let left = frame.x + padding + i as f64 * (cell + gap - overlap);
            placed.push(round_box(LayoutBox {
                x: left + aligned(layout.children, cell, width),
                y: top,
                width,
                height: child.height,
            }));
        }

        top += height + gap - overlap;
    }

    // The last row added its gap: take it back
    let bottom = top - (gap - overlap);

    Placed {
        frame: round_box(LayoutBox {
            height: MIN_FRAME_SIDE.max(bottom - frame.y + padding),
            ..frame
        }),
        children: placed,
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
    fn packs_every_layout_and_back() {
        for mode in [LAYOUT_COLUMN, LAYOUT_ROW, LAYOUT_GRID] {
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
}
