// What a child no layout places does when an agent's change gives its frame another size
// (docs/specs/inspector-looks.md, item 18): it follows its frame's start, end, both, middle or whole
// side along each axis, as the word `pins` of its settings says, at any depth. The same as the front
// does for a person's change (apps/web/src/board/pins.ts), by the contracts' pin_side, on the bricks
// read in memory (tree.rs): layout.rs asks it for each frame the call or a layout gives another size.
//
// A frame may take several sizes while its layout settles: a child's place is worked out from where it
// was before the first of them, so a side that reached its least on the way is not lost.

use std::collections::{BTreeSet, HashMap};

use applied_contracts::brick::{
    MAX_BRICK_SIDE, SHAPE_FRAME, SHAPE_ICON, SHAPE_STROKE, SHAPE_TEXT, SIZING_FILL, SIZING_FIXED,
    SIZING_HUG,
};
use applied_contracts::change::BrickFields;
use applied_contracts::layout::{
    LAYOUT_COLUMN, LAYOUT_NONE, LAYOUT_ROW, LayoutBox, Sizes, is_graph_mode,
};
use applied_contracts::layout_more::{Pin, PinnedSide, parse_more, pin_side};
use applied_contracts::look::min_side_of;

use super::ToolError;
use super::board::SAME;
use super::journal::Recorder;
use super::layout::{child_sizes, hugged_box};
use super::tree::Tree;
use super::visual::{hugs_text, mode_of};

// A child as it was before its frame's size changed: its frame, that frame's sides, and its box from
// the frame's corner
struct Origin {
    frame: i64,
    room: (f64, f64),
    placed: LayoutBox,
}

/// Pins
///
/// Usage:  the pinned children of one change: where each was before, and the layout frames their pins
/// gave another size, whose own children are to be placed again (take_stretched).
#[derive(Default)]
pub struct Pins {
    origins: HashMap<i64, Origin>,
    stretched: BTreeSet<i64>,
}

/// stretches
///
/// Args:    pin: what a child follows along an axis
/// Returns: whether its side changes with its frame's
pub fn stretches(pin: Pin) -> bool {
    matches!(pin, Pin::Both | Pin::Scaled)
}

/// own_sizes
///
/// Args:    brick
/// Returns: how each of its sides is sized where no layout places it (layouts.ts, shownSizes): as it
///          was set, one that filled a frame Fixed; else a layout frame hugs along its direction, a
///          free text its lines, and the rest is as long as it was given
pub fn own_sizes(brick: &BrickFields) -> Sizes {
    let mode = mode_of(brick);

    if is_graph_mode(mode) {
        return Sizes {
            width: SIZING_HUG,
            height: SIZING_HUG,
        };
    }

    if let Some(sizes) = child_sizes(brick) {
        let held = |sizing: u8| {
            if sizing == SIZING_FILL {
                SIZING_FIXED
            } else {
                sizing
            }
        };

        return Sizes {
            width: held(sizes.width),
            height: held(sizes.height),
        };
    }

    let wraps = matches!(mode, LAYOUT_COLUMN | LAYOUT_ROW) && parse_more(&brick.layout_more).wrap;
    let free = brick.shape == SHAPE_TEXT;
    let side = |wide: bool| {
        let along = mode != LAYOUT_NONE && (wide == (mode == LAYOUT_ROW)) != wraps;

        if along || (free && (!wide || !brick.hand_sized)) {
            SIZING_HUG
        } else {
            SIZING_FIXED
        }
    };

    Sizes {
        width: side(true),
        height: side(false),
    }
}

impl Pins {
    /// take_stretched
    ///
    /// Returns: the layout frames given another size since the last call
    pub fn take_stretched(&mut self) -> BTreeSet<i64> {
        std::mem::take(&mut self.stretched)
    }

    /// follow_given
    ///
    /// Args:    tree; recorder: the step's, its change saved; ids: the bricks the call changed
    /// Returns: once the pinned children of each frame it gave another size are placed. What a moved
    ///          frame holds has followed its corner already (tree.rs, settle)
    pub fn follow_given(
        &mut self,
        tree: &mut Tree,
        recorder: &Recorder,
        ids: &[i64],
    ) -> Result<(), ToolError> {
        for &id in ids {
            let Some(Some(was)) = recorder.before(id) else {
                continue;
            };

            if let Some(now) = tree.brick(id)? {
                let corner = (now.x, now.y);
                self.follow(tree, recorder, id, (was.width, was.height), corner)?;
            }
        }

        Ok(())
    }

    /// follow
    ///
    /// Args:    tree; recorder: the step's; frame: one given another size, as it now is; was: its sides
    ///          before; corner: the one its children now lie from
    /// Returns: once each child no layout places is where its pins say, and theirs in turn. One the call
    ///          itself placed, sized or made is left there, as is a locked one
    pub fn follow(
        &mut self,
        tree: &mut Tree,
        recorder: &Recorder,
        frame: i64,
        was: (f64, f64),
        corner: (f64, f64),
    ) -> Result<(), ToolError> {
        let Some(room) = tree.brick(frame)?.filter(|one| one.shape == SHAPE_FRAME) else {
            return Ok(());
        };

        if !sized(was, (room.width, room.height)) {
            return Ok(());
        }

        let laid = mode_of(&room) != LAYOUT_NONE;

        for child in tree.children(frame)? {
            let Some(brick) = tree.brick(child)? else {
                continue;
            };
            let Some(pins) = parse_more(&brick.layout_more).pins else {
                continue;
            };

            if brick.locked || (laid && !brick.absolute) || placed_by_call(tree, recorder, child)? {
                continue;
            }

            if self
                .origins
                .get(&child)
                .is_none_or(|origin| origin.frame != frame)
            {
                let placed = LayoutBox {
                    x: brick.x - corner.0,
                    y: brick.y - corner.1,
                    width: brick.width,
                    height: brick.height,
                };
                self.origins.insert(
                    child,
                    Origin {
                        frame,
                        room: was,
                        placed,
                    },
                );
            }

            let placed = pinned_box(&brick, pins, &self.origins[&child], &room);
            self.put(tree, recorder, child, &brick, &placed)?;
        }

        Ok(())
    }

    // A pinned child given its box: a frame carries what it holds, then its own pinned children follow
    fn put(
        &mut self,
        tree: &mut Tree,
        recorder: &Recorder,
        id: i64,
        brick: &BrickFields,
        placed: &LayoutBox,
    ) -> Result<(), ToolError> {
        let (dx, dy) = (placed.x - brick.x, placed.y - brick.y);
        let moved = dx.abs() >= SAME || dy.abs() >= SAME;
        let was = (brick.width, brick.height);
        let resized = sized(was, (placed.width, placed.height));

        if !moved && !resized {
            return Ok(());
        }

        if moved && brick.shape == SHAPE_FRAME {
            tree.carry(id, dx, dy, &BTreeSet::new())?;
        }

        tree.change(id, |brick| {
            brick.x = placed.x;
            brick.y = placed.y;
            brick.width = placed.width;
            brick.height = placed.height;
        })?;

        if resized && brick.shape == SHAPE_FRAME {
            if mode_of(brick) != LAYOUT_NONE {
                self.stretched.insert(id);
            }

            self.follow(tree, recorder, id, was, (placed.x, placed.y))?;
        }

        Ok(())
    }
}

// Whether two sizes differ
fn sized(was: (f64, f64), now: (f64, f64)) -> bool {
    (now.0 - was.0).abs() >= SAME || (now.1 - was.1).abs() >= SAME
}

// Whether the call itself made a brick, or gave it its box or its frame: it is where it was asked
fn placed_by_call(tree: &mut Tree, recorder: &Recorder, id: i64) -> Result<bool, ToolError> {
    let Some(before) = recorder.before(id) else {
        return Ok(false);
    };
    let (Some(before), Some(saved)) = (before, tree.saved(id)?) else {
        return Ok(true);
    };

    Ok((saved.x - before.x).abs() >= SAME
        || (saved.y - before.y).abs() >= SAME
        || sized((before.width, before.height), (saved.width, saved.height))
        || before.parent_id() != saved.parent_id())
}

// A pinned child's box, on the board (pins.ts, pinnedBox)
fn pinned_box(
    brick: &BrickFields,
    [across, down]: [Pin; 2],
    origin: &Origin,
    room: &BrickFields,
) -> LayoutBox {
    let more = parse_more(&brick.layout_more);
    let sizes = own_sizes(brick);
    // An icon is square and a stroke is its points: both are moved, never stretched
    let still = matches!(brick.shape, SHAPE_ICON | SHAPE_STROKE);
    let least = min_side_of(brick.shape);
    let keeps = |pin: Pin, sizing: u8| still || !stretches(pin) || sizing == SIZING_HUG;
    let hold = |own: Option<f64>, side: f64, min: Option<u32>, max: Option<u32>| PinnedSide {
        own,
        least: least.min(side).max(min.map_or(0.0, f64::from)),
        most: max.map_or(MAX_BRICK_SIDE, f64::from),
    };
    let was = &origin.placed;

    let (x, width) = pin_side(
        across,
        was.x,
        was.width,
        origin.room.0,
        room.width,
        hold(
            keeps(across, sizes.width).then_some(brick.width),
            was.width,
            more.min_width,
            more.max_width,
        ),
    );
    // A text's height is its lines' in the width it was just given
    let lines = (sizes.height == SIZING_HUG && hugs_text(brick.shape)).then(|| {
        let hugs = Sizes {
            width: SIZING_FIXED,
            height: SIZING_HUG,
        };
        hugged_box(brick, Some(hugs), Some(width)).1
    });
    let (y, height) = pin_side(
        down,
        was.y,
        was.height,
        origin.room.1,
        room.height,
        hold(
            lines.or_else(|| keeps(down, sizes.height).then_some(brick.height)),
            was.height,
            more.min_height,
            more.max_height,
        ),
    );

    // The start moves nothing: the child stays where it is on the board
    LayoutBox {
        x: if across == Pin::Start {
            brick.x
        } else {
            room.x + x
        },
        y: if down == Pin::Start {
            brick.y
        } else {
            room.y + y
        },
        width,
        height,
    }
}
