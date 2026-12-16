// The layout frames placed again after an agent's change (docs/specs/mcp.md, Key functionality 5),
// as the front's layouts.ts places them after a person's (docs/specs/container-layout.md,
// docs/specs/auto-layout.md): the frames the change touches (a frame changed, a brick changed that
// is or was inside one, a brick joining one, an arrow drawn or deleted between two children of a
// graph), innermost first, each from the contracts' rules (place_sized, arrange_graph) over its
// children in their reading order, its children's moves and its own fit written in the same
// transaction, then the frames holding it, since it may have grown.
//
// The board itself is the state: each frame's moves are saved before the next frame is read. Who
// holds whom is read once, before anything moves (Holding): a frame that grows over the brick after
// it does not swallow it, and frames made inside one another in one call, which lie nowhere yet,
// hold what was said to join them. The links of a graph are read in the order of the front's arrow
// keys ("a#<id>"), so that the front, arranging the same graph again, finds it as it is.
//
// A frame and its children sized per axis (docs/specs/frame-sizing.md) are placed so here too, a
// child that hugs its text measured in the board's own fonts (lettering.rs) as the front does.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::{
    MAX_BRICK_SIDE, MIN_BRICK_SIDE, MIN_TEXT_SIDE, SHAPE_FRAME, SHAPE_ICON, SHAPE_STROKE,
    SHAPE_TEXT, SIZING_FILL, SIZING_FIXED, SIZING_HUG, border_halves, text_size_code,
};
use applied_contracts::change::BrickFields;
use applied_contracts::graph::{GraphLink, arrange_graph, graph_route};
use applied_contracts::layout::{
    CHILDREN_FILL, LAYOUT_COLUMN, LAYOUT_NONE, LAYOUT_ROW, Layout, LayoutBox, LayoutChild,
    SizedChild, Sizes, is_graph_mode, place_sized, read_order, sizes_of, unpack_layout,
};
use applied_contracts::look::min_side_of;
use rusqlite::Connection;
use serde_json::{Value, json};

use super::board::{SAME, bricks_in, contents_of, save_changes_json, within};
use super::journal::Recorder;
use super::visual::{can_hug, hugs_text};
use super::{Region, ToolError, refuse};
use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::read_brick;
use crate::lettering::{Lettered, TextFont, hugged_width, text_height};

// How many frames one change may lay out, nested frames placed again included: far more than a
// change needs, a bound against two frames that would never agree
const MAX_PLACEMENTS: usize = 2_000;

/// Touch
///
/// Usage:  what a change touched, for the layouts: the boxes of the bricks it changed (before and
/// after), the layout frames it made or changed, and the bricks joining a layout frame (named by
/// id, or by reference until the change is saved).
#[derive(Default)]
pub struct Touch {
    pub boxes: Vec<(f64, f64, f64, f64)>,
    pub frames: Vec<Value>,
    pub joining: Vec<(Value, Value)>,
    frame_ids: Vec<i64>,
    joining_ids: Vec<(i64, i64)>,
}

impl Touch {
    /// resolve
    ///
    /// Args:    id_of: a brick's id from its id or its reference
    /// Returns: once the frames and the joining bricks are named by id, the change saved
    pub fn resolve(&mut self, id_of: &dyn Fn(&Value) -> Option<i64>) {
        self.frame_ids = self.frames.iter().filter_map(id_of).collect();
        self.joining_ids = self
            .joining
            .iter()
            .filter_map(|(frame, child)| Some((id_of(frame)?, id_of(child)?)))
            .collect();
    }
}

/// relayout
///
/// Args:    connection: in the step's transaction, the change saved; region: the page's;
///          touch: what the change touched (resolved); recorder: the step's
/// Returns: once every layout frame the change touched is placed again, its moves saved and
///          recorded; a refusal when a frame would outgrow a brick's largest side
pub fn relayout(
    connection: &Connection,
    region: &Region,
    touch: &Touch,
    recorder: &mut Recorder,
) -> Result<(), ToolError> {
    let frames = layout_frames(connection, region)?;

    if frames.is_empty() {
        return Ok(());
    }

    let mut queue: BTreeSet<i64> = touch.frame_ids.iter().copied().collect();
    queue.extend(touch.joining_ids.iter().map(|(frame, _)| *frame));

    for (x, y, width, height) in &touch.boxes {
        for (id, frame) in &frames {
            if holds_box(frame, *x, *y, *width, *height) {
                queue.insert(*id);
            }
        }
    }

    let holding = Holding::read(connection, &frames, &queue, &touch.joining_ids)?;
    let mut placements = 0;

    // The innermost first: its size is what the frames holding it place
    while let Some(id) = queue
        .iter()
        .copied()
        .max_by_key(|id| (holding.holders(*id).len(), std::cmp::Reverse(*id)))
    {
        placements += 1;

        if placements > MAX_PLACEMENTS {
            break;
        }

        queue.remove(&id);
        let placed = place(connection, &holding, id, recorder)?;

        // It grew or moved: the layout frames holding it are placed again. One it sized anew
        // places its own children in it
        if placed.fitted {
            queue.extend(holding.holders(id));
        }

        queue.extend(placed.resized);
    }

    Ok(())
}

/// Holding
///
/// Usage:  who holds whom as a change starts being laid out: the layout frames, the bricks in those
/// it may place, and the bricks that join one, which lie nowhere yet.
struct Holding {
    frames: Vec<(i64, BrickFields)>,
    bricks: BTreeMap<i64, BrickFields>,
    joined: HashMap<i64, i64>,
}

impl Holding {
    // Read for the frames queued: the contents of each and of those holding it
    fn read(
        connection: &Connection,
        frames: &[(i64, BrickFields)],
        queue: &BTreeSet<i64>,
        joining: &[(i64, i64)],
    ) -> Result<Self, ToolError> {
        let mut holding = Self {
            frames: frames.to_vec(),
            bricks: BTreeMap::new(),
            joined: joining
                .iter()
                .map(|(frame, child)| (*child, *frame))
                .collect(),
        };
        let mut roots: BTreeSet<i64> = BTreeSet::new();

        for &id in queue {
            roots.extend(holding.holders(id));
            roots.insert(id);
        }

        for (id, frame) in frames {
            if roots.contains(id) {
                holding.bricks.insert(*id, frame.clone());

                if !holding.joined.contains_key(id) {
                    holding.bricks.extend(contents_of(connection, *id, frame)?);
                }
            }
        }

        for (_, child) in joining {
            if let Some(brick) = read_brick(connection, *child)? {
                holding.bricks.insert(*child, brick);
            }
        }

        Ok(holding)
    }

    // The layout frames holding a frame: those it joined, one in the other, then those around the
    // outermost
    fn holders(&self, id: i64) -> Vec<i64> {
        let mut found: Vec<i64> = Vec::new();
        let mut top = id;

        while let Some(&frame) = self.joined.get(&top) {
            if frame == id || found.contains(&frame) {
                break;
            }

            found.push(frame);
            top = frame;
        }

        if let Some((_, own)) = self.frames.iter().find(|(other, _)| *other == top) {
            let around: Vec<i64> = self
                .frames
                .iter()
                .filter(|(other, frame)| {
                    *other != top
                        && !self.joined.contains_key(other)
                        && !found.contains(other)
                        && within(frame, own)
                })
                .map(|(other, _)| *other)
                .collect();
            found.extend(around);
        }

        found
    }

    // What a frame holds, and what it holds itself: not inside a frame it holds, nor a stroke, nor
    // locked. A brick that joined a frame is in that one, wherever it lies
    fn contents(&self, id: i64) -> Contents {
        let mut all: Vec<i64> = match self.bricks.get(&id) {
            Some(frame) if !self.joined.contains_key(&id) => self
                .bricks
                .iter()
                .filter(|(other, brick)| {
                    **other != id && !self.joined.contains_key(other) && within(frame, brick)
                })
                .map(|(other, _)| *other)
                .collect(),
            _ => Vec::new(),
        };
        let lying: Vec<(i64, &BrickFields)> = all
            .iter()
            .filter_map(|other| Some((*other, self.bricks.get(other)?)))
            .filter(|(_, brick)| brick.shape == SHAPE_FRAME)
            .collect();
        let placed = |brick: &BrickFields| brick.shape != SHAPE_STROKE && !brick.locked;
        let mut children: Vec<i64> = all
            .iter()
            .copied()
            .filter(|child| {
                self.bricks.get(child).is_some_and(|brick| {
                    placed(brick)
                        && !lying
                            .iter()
                            .any(|(other, frame)| other != child && within(frame, brick))
                })
            })
            .collect();
        children.extend(
            self.joined
                .iter()
                .filter(|(_, frame)| **frame == id)
                .map(|(child, _)| *child),
        );
        children.sort_unstable();

        // What joined it or a frame in it, one in the other
        let mut holders = all.clone();
        holders.push(id);

        while let Some(holder) = holders.pop() {
            for (child, frame) in &self.joined {
                if *frame == holder && !all.contains(child) {
                    all.push(*child);
                    holders.push(*child);
                }
            }
        }

        Contents { all, children }
    }
}

// What a frame holds: every brick in it, and those its layout places
struct Contents {
    all: Vec<i64>,
    children: Vec<i64>,
}

// Whether a frame holds a box wholly
fn holds_box(frame: &BrickFields, x: f64, y: f64, width: f64, height: f64) -> bool {
    x >= frame.x - SAME
        && y >= frame.y - SAME
        && x + width <= frame.x + frame.width + SAME
        && y + height <= frame.y + frame.height + SAME
}

// The layout frames of a page (not a portal: what a portal holds lies in its inside)
fn layout_frames(
    connection: &Connection,
    region: &Region,
) -> Result<Vec<(i64, BrickFields)>, ToolError> {
    bricks_in(
        connection,
        region.min,
        region.max,
        &format!(" AND shape = {SHAPE_FRAME} AND layout <> 0 AND inside = 0"),
    )
}

// What placing a frame did: whether its own box changed, and the layout frames in it given another
// size
#[derive(Default)]
struct Placing {
    fitted: bool,
    resized: Vec<i64>,
}

// A frame placed: its children in their reading order, placed by its layout, and it fitted; its
// moves saved
fn place(
    connection: &Connection,
    holding: &Holding,
    id: i64,
    recorder: &mut Recorder,
) -> Result<Placing, ToolError> {
    let Some(frame) = read_brick(connection, id)? else {
        return Ok(Placing::default());
    };
    let layout = unpack_layout(frame.layout.unwrap_or(0));

    if frame.shape != SHAPE_FRAME || layout.mode == LAYOUT_NONE || frame.inside.unwrap_or(0) != 0 {
        return Ok(Placing::default());
    }

    let children = ordered_children(connection, holding, id, layout)?;
    let ordered: Vec<&(i64, BrickFields)> = children.iter().collect();
    let mut changes: Vec<Value> = Vec::new();
    let mut resized: Vec<i64> = Vec::new();

    let frame_box = if is_graph_mode(layout.mode) {
        let links = graph_links(connection, &ordered)?;
        let placed = arrange_graph(
            box_of(&frame),
            layout,
            &ordered
                .iter()
                .map(|(_, brick)| {
                    // One that hugs its text takes its size first
                    let (width, height) = hugged_box(brick, child_sizes(brick), None);
                    LayoutBox {
                        width,
                        height,
                        ..box_of(brick)
                    }
                })
                .collect::<Vec<_>>(),
            &links.iter().map(|(_, _, link)| *link).collect::<Vec<_>>(),
        );
        check_size(&placed.frame)?;

        for ((child, brick), placed) in ordered.iter().zip(&placed.children) {
            moved(connection, holding, &mut changes, *child, brick, placed)?;
        }

        // The links' sides and routes, where they differ; a locked arrow is left as it is
        let route = graph_route(layout.mode);

        for (((arrow, fields, _), sides), bends) in
            links.iter().zip(&placed.sides).zip(&placed.bends)
        {
            let (start, end) = *sides;

            // A link that skips layers keeps the bends of its lane (docs/specs/layers-long-edges.md)
            if fields.locked
                || (fields.start.side == start
                    && fields.end.side == end
                    && fields.start.at == 0.5
                    && fields.end.at == 0.5
                    && fields.route == route
                    && same_bends(&fields.bends, bends))
            {
                continue;
            }

            let mut value = crate::store::arrow_json(fields);
            let ends = |name: &str, side: u8| -> Value {
                let mut end = value.get(name).cloned().unwrap_or(Value::Null);

                if let Some(record) = end.as_object_mut() {
                    record.insert("side".into(), json!(side));
                    record.insert("at".into(), json!(0.5));
                }

                end
            };
            let start_end = ends("start", start);
            let end_end = ends("end", end);

            if let Some(record) = value.as_object_mut() {
                record.clear();
                record.insert("start".into(), start_end);
                record.insert("end".into(), end_end);
                record.insert("route".into(), json!(route));
                record.insert("bends".into(), json!(bends));
            }

            changes.push(json!({ "kind": "arrow", "op": "update", "id": arrow, "fields": value }));
        }

        placed.frame
    } else {
        let mut boxes = sized_children(connection, holding, &children)?;
        let sizes = child_sizes(&frame);
        let mut placed = place_sized(box_of(&frame), sizes, layout, &boxes);

        // A text that hugs its height is as tall as its lines wrapped in the width it was just
        // given: placed again with it
        if fit_heights(holding, &children, &mut boxes, &placed.children) {
            placed = place_sized(box_of(&frame), sizes, layout, &boxes);
        }

        check_size(&placed.frame)?;

        for (((child, brick), sized), placed) in ordered.iter().zip(&boxes).zip(&placed.children) {
            let kept = if sized.sizes.is_some() {
                *placed
            } else {
                keep_across(*placed, brick, layout)
            };
            moved(connection, holding, &mut changes, *child, brick, &kept)?;

            if brick.shape == SHAPE_FRAME
                && brick.layout.unwrap_or(0) != 0
                && ((kept.width - brick.width).abs() >= SAME
                    || (kept.height - brick.height).abs() >= SAME)
            {
                resized.push(*child);
            }
        }

        placed.frame
    };

    let fitted = differs(&frame, &frame_box);

    if fitted {
        changes.push(box_change(id, &frame_box));
    }

    if !changes.is_empty() {
        save_changes_json(connection, Some(recorder), changes)?;
    }

    Ok(Placing { fitted, resized })
}

// A layout frame's children as they are now, in their reading order
fn ordered_children(
    connection: &Connection,
    holding: &Holding,
    id: i64,
    layout: Layout,
) -> Result<Vec<(i64, BrickFields)>, ToolError> {
    let mut children: Vec<(i64, BrickFields)> = Vec::new();

    for child in holding.contents(id).children {
        if let Some(brick) = read_brick(connection, child)? {
            children.push((child, brick));
        }
    }

    let order = read_order(
        layout.mode,
        &children
            .iter()
            .map(|(child, brick)| (box_of(brick), *child as u32))
            .collect::<Vec<_>>(),
    );

    Ok(order
        .iter()
        .filter_map(|&i| children.get(i).cloned())
        .collect())
}

// A brick's text, as it is measured
fn lettered(brick: &BrickFields) -> Lettered<'_> {
    Lettered {
        text: &brick.text,
        size: text_size_code(brick.text_size, brick.text_px),
        shape: brick.shape,
        look: brick.look.unwrap_or(0),
        rich: brick.rich == Some(true),
        font: TextFont {
            font: brick.font,
            line_height: brick.line_height,
        },
    }
}

/// hugged_box
///
/// Args:    brick; sizes: how each of its sides is sized; width: the width its layout gave it, if
///          it did
/// Returns: its size, along the axes it hugs its text's (layouts.ts, huggedBox): as wide as its
///          longest line, as tall as its lines wrapped; its own along the others
pub fn hugged_box(brick: &BrickFields, sizes: Option<Sizes>, width: Option<f64>) -> (f64, f64) {
    let mut own = (width.unwrap_or(brick.width), brick.height);
    let Some(sizes) = sizes.filter(|_| hugs_text(brick.shape)) else {
        return own;
    };
    let text = lettered(brick);

    if sizes.width == SIZING_HUG && width.is_none() {
        own.0 = hugged_width(&text).unwrap_or(own.0);
    }

    if sizes.height == SIZING_HUG {
        own.1 = text_height(&text, own.0).unwrap_or(own.1);
    }

    own
}

// The children that hug their height fitted to the width they were given (layouts.ts, fitHeights):
// whether any is taller or shorter. A box just added that its column narrows grows too, as it does
// when a person types in it
fn fit_heights(
    holding: &Holding,
    children: &[(i64, BrickFields)],
    boxes: &mut [SizedChild],
    placed: &[LayoutBox],
) -> bool {
    let mut changed = false;

    for (((id, brick), sized), placed) in children.iter().zip(boxes).zip(placed) {
        let height = match sized.sizes {
            Some(sizes) if sizes.height == SIZING_HUG => {
                hugged_box(brick, sized.sizes, Some(placed.width)).1
            }
            None if placed.width < brick.width
                && !brick.hand_sized
                && hugs_text(brick.shape)
                && holding.joined.contains_key(id) =>
            {
                let hugs = Sizes {
                    width: SIZING_FIXED,
                    height: SIZING_HUG,
                };
                hugged_box(brick, Some(hugs), Some(placed.width))
                    .1
                    .max(sized.child.height)
            }
            _ => sized.child.height,
        };

        if (height - sized.child.height).abs() >= SAME {
            sized.child.height = height;
            changed = true;
        }
    }

    changed
}

// The children as they are placed, with their sizes and the least side a Fill gives them
// (layouts.ts, childOf)
fn sized_children(
    connection: &Connection,
    holding: &Holding,
    children: &[(i64, BrickFields)],
) -> Result<Vec<SizedChild>, ToolError> {
    children
        .iter()
        .map(|(id, brick)| {
            let sizes = child_sizes(brick);
            let (width, height) = hugged_box(brick, sizes, None);

            Ok(SizedChild {
                child: LayoutChild {
                    x: brick.x,
                    y: brick.y,
                    width,
                    height,
                    // Its own width, or its preset's (docs/specs/free-values.md)
                    border: f64::from(border_halves(brick.border, brick.border_width)) / 2.0,
                },
                sizes,
                least: Some(least_filled(connection, holding, *id, brick, sizes)?),
            })
        })
        .collect()
}

// A child's sizes as set (layouts.ts, childSizes): an icon is square and a graph fits itself, so
// neither is ever stretched; a side with nothing to hug is Fixed, and a free text's height is its
// lines'
fn child_sizes(brick: &BrickFields) -> Option<Sizes> {
    let sizes = sizes_of(brick.sizing, brick.hand_sized);
    let graph =
        brick.shape == SHAPE_FRAME && is_graph_mode(unpack_layout(brick.layout.unwrap_or(0)).mode);

    if brick.shape == SHAPE_ICON || (sizes.is_some() && graph) {
        return Some(Sizes {
            width: SIZING_FIXED,
            height: SIZING_FIXED,
        });
    }

    let held = |sizing: u8, wide: bool| {
        if sizing == SIZING_HUG && !can_hug(brick, wide) {
            SIZING_FIXED
        } else {
            sizing
        }
    };

    sizes.map(|sizes| Sizes {
        width: held(sizes.width, true),
        height: if brick.shape == SHAPE_TEXT {
            SIZING_HUG
        } else {
            held(sizes.height, false)
        },
    })
}

// The least sides a layout gives a child that fills: its shape's, and for a frame that fills along
// its own layout what its children need (layouts.ts, leastFilled)
fn least_filled(
    connection: &Connection,
    holding: &Holding,
    id: i64,
    brick: &BrickFields,
    sizes: Option<Sizes>,
) -> Result<(f64, f64), ToolError> {
    let side = min_side_of(brick.shape).unwrap_or(if brick.shape == SHAPE_TEXT {
        MIN_TEXT_SIDE
    } else {
        MIN_BRICK_SIDE
    });
    let least = (side, side);
    let layout = unpack_layout(brick.layout.unwrap_or(0));

    if brick.shape != SHAPE_FRAME || layout.mode == LAYOUT_NONE || brick.inside.unwrap_or(0) != 0 {
        return Ok(least);
    }

    let wide = layout.mode == LAYOUT_ROW;
    let fills = sizes.is_some_and(|own| {
        (if wide { own.width } else { own.height }) == SIZING_FILL && !is_graph_mode(layout.mode)
    });

    if !fills {
        return Ok(least);
    }

    let children = ordered_children(connection, holding, id, layout)?;
    let own = box_of(brick);
    let shut = if wide {
        LayoutBox { width: 0.0, ..own }
    } else {
        LayoutBox { height: 0.0, ..own }
    };
    let boxes = sized_children(connection, holding, &children)?;
    let needed = place_sized(shut, sizes, layout, &boxes).frame;

    Ok(if wide {
        (side.max(needed.width), side)
    } else {
        (side, side.max(needed.height))
    })
}

// A frame larger than a brick may be: the agent is told what to do instead
fn check_size(frame: &LayoutBox) -> Result<(), ToolError> {
    if frame.width > MAX_BRICK_SIDE || frame.height > MAX_BRICK_SIDE {
        return refuse(format!(
            "The layout would make a frame {:.0} × {:.0} units, past a frame's largest side \
             ({MAX_BRICK_SIDE:.0}): put fewer bricks in it (split the diagram into several), \
             shorten their texts, or turn a tree or layers to the other direction.",
            frame.width, frame.height
        ));
    }

    Ok(())
}

// The arrows between a graph's children, as links by their indexes in reading order, each once,
// in the order of the front's keys
fn graph_links(
    connection: &Connection,
    ordered: &[&(i64, BrickFields)],
) -> Result<Vec<(i64, ArrowFields, GraphLink)>, ToolError> {
    let ids: Vec<i64> = ordered.iter().map(|(id, _)| *id).collect();
    let index_of = |brick: Option<u64>| -> Option<usize> {
        let brick = brick? as i64;
        ids.iter().position(|id| *id == brick)
    };
    let mut links = Vec::new();

    for chunk in ids.chunks(400) {
        let marks = vec!["?"; chunk.len()].join(", ");
        let mut statement = connection.prepare(&format!(
            "SELECT id, {ARROW_COLUMNS} FROM arrow WHERE start_brick IN ({marks})"
        ))?;
        let rows = statement.query_map(rusqlite::params_from_iter(chunk.iter()), |row| {
            Ok((row.get::<_, i64>(0)?, fields_of(row, 1)?))
        })?;

        for row in rows {
            let (id, arrow) = row?;

            if let (Some(from), Some(to)) = (index_of(arrow.start.brick), index_of(arrow.end.brick))
                && from != to
            {
                links.push((id, arrow, GraphLink { from, to }));
            }
        }
    }

    links.sort_by_key(|(id, _, _)| format!("a#{id}"));

    Ok(links)
}

// Whether an arrow's stored bends are the ones a layout gives, within what a float32 keeps
fn same_bends(stored: &[f64], wanted: &[f64]) -> bool {
    stored.len() == wanted.len() && stored.iter().zip(wanted).all(|(a, b)| (a - b).abs() < SAME)
}

// Whether a box is another than a brick's
fn differs(brick: &BrickFields, placed: &LayoutBox) -> bool {
    (placed.x - brick.x).abs() >= SAME
        || (placed.y - brick.y).abs() >= SAME
        || (placed.width - brick.width).abs() >= SAME
        || (placed.height - brick.height).abs() >= SAME
}

// A brick's new box, as a change
fn box_change(id: i64, placed: &LayoutBox) -> Value {
    json!({
        "op": "update",
        "id": id,
        "fields": {
            "x": placed.x,
            "y": placed.y,
            "width": placed.width,
            "height": placed.height,
        },
    })
}

// A child given a new box when it differs: a frame moved carries its contents along
fn moved(
    connection: &Connection,
    holding: &Holding,
    changes: &mut Vec<Value>,
    id: i64,
    brick: &BrickFields,
    placed: &LayoutBox,
) -> Result<(), ToolError> {
    if !differs(brick, placed) {
        return Ok(());
    }

    let dx = placed.x - brick.x;
    let dy = placed.y - brick.y;

    if brick.shape == SHAPE_FRAME && (dx.abs() >= SAME || dy.abs() >= SAME) {
        for inner in holding.contents(id).all {
            if let Some(fields) = read_brick(connection, inner)? {
                changes.push(json!({
                    "op": "update",
                    "id": inner,
                    "fields": { "x": fields.x + dx, "y": fields.y + dy },
                }));
            }
        }
    }

    changes.push(box_change(id, placed));

    Ok(())
}

fn box_of(brick: &BrickFields) -> LayoutBox {
    LayoutBox {
        x: brick.x,
        y: brick.y,
        width: brick.width,
        height: brick.height,
    }
}

// A child that is a layout frame keeps its own length along its own axis when its parent fills it
// across (layouts.ts, keepAcross): a Column frame in a Row keeps its height, a Row in a Column its
// width, and a graph frame fits itself both ways
fn keep_across(placed: LayoutBox, brick: &BrickFields, layout: Layout) -> LayoutBox {
    if layout.children != CHILDREN_FILL || brick.shape != SHAPE_FRAME {
        return placed;
    }

    let own = unpack_layout(brick.layout.unwrap_or(0)).mode;

    if is_graph_mode(own) {
        return LayoutBox {
            width: brick.width,
            height: brick.height,
            ..placed
        };
    }

    if own == LAYOUT_NONE {
        return placed;
    }

    let along_is_width = own == LAYOUT_ROW;

    if layout.mode == LAYOUT_ROW && !along_is_width {
        return LayoutBox {
            height: brick.height,
            ..placed
        };
    }

    if layout.mode == LAYOUT_COLUMN && along_is_width {
        return LayoutBox {
            width: brick.width,
            ..placed
        };
    }

    placed
}
