// The layout frames placed again after an agent's change (docs/specs/mcp.md, Key functionality 5),
// as the front's layouts.ts places them after a person's (docs/specs/container-layout.md,
// docs/specs/auto-layout.md): the frames the change touches (a frame changed, the one holding a
// brick changed, the one a brick left or joins, the one holding two bricks an arrow links),
// innermost first, each from the contracts' rules (place_sized, arrange_graph) over its children in
// their reading order, then the frame holding it, since it may have grown.
//
// It is done in memory, on the bricks read once (tree.rs), and written in one batch at the end
// (docs/specs/layouts-without-limits.md, item 11). Who holds whom is what each brick says: a frame
// that grows over the brick after it does not swallow it. The links of a graph are read in the
// order of the front's arrow keys ("a#<id>"), so that the front, arranging the same graph again,
// finds it as it is.
//
// A frame and its children sized per axis (docs/specs/frame-sizing.md) are placed so here too, a
// child that hugs its text measured in the board's own fonts (lettering.rs) as the front does.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::{
    MAX_BRICK_SIDE, SHAPE_FRAME, SHAPE_GRID, SHAPE_ICON, SHAPE_STROKE, SHAPE_TEXT, SIZING_FILL,
    SIZING_FIXED, SIZING_HUG, border_halves, text_size_code,
};
use applied_contracts::change::BrickFields;
use applied_contracts::graph::{GraphLink, arrange_graph, graph_route};
use applied_contracts::layout::{
    CHILDREN_FILL, LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_NONE, LAYOUT_ROW, Layout, LayoutBox,
    LayoutChild, SizedChild, Sizes, flow_of, hidden_places, hidden_slots, is_graph_mode,
    place_sized, read_order, sizes_of, unpack_layout,
};
use applied_contracts::layout_more::parse_more;
use applied_contracts::look::min_side_of;
use rusqlite::Connection;
use serde_json::{Value, json};

use super::board::{SAME, save_changes_json};
use super::journal::Recorder;
use super::pins::Pins;
use super::tree::{Touched, Tree, settle};
use super::visual::{can_hug, hugs_text};
use super::{Region, ToolError};
use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::lettering::{Lettered, TextFont, hugged_width, text_height};

// How many frames one change may lay out, nested frames placed again included: far more than a
// change needs, a bound against two frames that would never agree
const MAX_PLACEMENTS: usize = 2_000;

/// relayout
///
/// Args:    connection: in the step's transaction, the change saved; region: the page's;
///          touched: what the change touched; recorder: the step's
/// Returns: the frames that stop at a brick's largest side, what they hold going on past their
///          edge, once each brick has its frame (tree.rs) and every layout frame the change touched
///          is placed again: one batch saved and recorded
pub fn relayout(
    connection: &Connection,
    region: &Region,
    touched: &Touched,
    recorder: &mut Recorder,
) -> Result<Vec<i64>, ToolError> {
    let mut tree = Tree::new(connection);
    let mut queue = settle(&mut tree, region, touched)?;
    tree.keep_given();
    let mut pass = Pass {
        tree,
        recorder,
        orders: HashMap::new(),
        fresh: touched
            .placed
            .iter()
            .chain(&touched.joined)
            .copied()
            .collect(),
        links: HashMap::new(),
        arrows: BTreeMap::new(),
        stopped: BTreeSet::new(),
        pins: Pins::default(),
    };
    // The frames the call itself gave another size: what is pinned in them follows first
    pass.pins
        .follow_given(&mut pass.tree, pass.recorder, &touched.changed)?;
    queue.extend(pass.pins.take_stretched());
    let mut depths: HashMap<i64, usize> = HashMap::new();
    let mut placements = 0;

    // The innermost first: its size is what the frames holding it place
    loop {
        for &id in &queue {
            if let std::collections::hash_map::Entry::Vacant(entry) = depths.entry(id) {
                entry.insert(pass.tree.ancestors(id)?.len());
            }
        }

        let Some(id) = queue
            .iter()
            .copied()
            .max_by_key(|id| (depths[id], std::cmp::Reverse(*id)))
        else {
            break;
        };
        placements += 1;

        if placements > MAX_PLACEMENTS {
            break;
        }

        queue.remove(&id);
        let placed = pass.place(id)?;

        // It grew or moved: the frame holding it is placed again. One it sized anew places its own
        // children in it
        if placed.fitted {
            queue.extend(pass.tree.parent(id)?);
        }

        queue.extend(placed.resized);
        queue.extend(pass.pins.take_stretched());
    }

    let mut changes = pass.tree.changes();
    changes.extend(pass.arrows.into_values());
    let stopped = pass.stopped.into_iter().collect();
    save_changes_json(connection, Some(recorder), changes)?;

    Ok(stopped)
}

// The layouts of one change being placed: the page's bricks, as they were before the step, the order
// of each frame's children, those it adds to a frame, the arrows read with the changes made to them,
// the frames stopped at the largest side, and the pinned bricks (pins.rs)
struct Pass<'c> {
    tree: Tree<'c>,
    recorder: &'c Recorder,
    orders: HashMap<i64, Vec<i64>>,
    fresh: BTreeSet<i64>,
    links: HashMap<i64, ArrowFields>,
    arrows: BTreeMap<i64, Value>,
    stopped: BTreeSet<i64>,
    pins: Pins,
}

// What placing a frame did: whether its own box changed, and the layout frames in it given another
// size
#[derive(Default)]
struct Placing {
    fitted: bool,
    resized: Vec<i64>,
}

impl Pass<'_> {
    // A frame placed: its children in their reading order, placed by its layout, and it fitted
    fn place(&mut self, id: i64) -> Result<Placing, ToolError> {
        let Some(frame) = self.tree.brick(id)? else {
            return Ok(Placing::default());
        };
        let layout = unpack_layout(frame.layout.unwrap_or(0));

        if frame.shape != SHAPE_FRAME || layout.mode == LAYOUT_NONE {
            return Ok(Placing::default());
        }

        let more = parse_more(&frame.layout_more);
        let children = self.ordered_children(id)?;
        let mut resized: Vec<i64> = Vec::new();

        let (mut frame_box, boxes) = if is_graph_mode(layout.mode) {
            let links = self.graph_links(&children)?;
            let placed = arrange_graph(
                box_of(&frame),
                layout,
                &children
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
                &links.iter().map(|(_, link)| *link).collect::<Vec<_>>(),
                &more,
            );

            for ((child, _), placed) in children.iter().zip(&placed.children) {
                self.moved(*child, placed)?;
            }

            // The links' sides and routes, where they differ; a locked arrow is left as it is
            let route = graph_route(layout.mode);

            for (((arrow, _), sides), bends) in links.iter().zip(&placed.sides).zip(&placed.bends) {
                self.linked(*arrow, *sides, route, bends);
            }

            (placed.frame, placed.children)
        } else {
            let mut boxes = self.sized_children(&children)?;
            let sizes = child_sizes(&frame);
            let mut placed = place_sized(box_of(&frame), sizes, layout, &more, &boxes);

            // A text that hugs its height is as tall as its lines wrapped in the width it was just
            // given: placed again with it
            if fit_heights(&self.fresh, &children, &mut boxes, &placed.children) {
                placed = place_sized(box_of(&frame), sizes, layout, &more, &boxes);
            }

            for (((child, brick), sized), placed) in
                children.iter().zip(&boxes).zip(&placed.children)
            {
                let kept = if sized.sizes.is_some() {
                    *placed
                } else {
                    keep_across(*placed, brick, layout)
                };
                self.moved(*child, &kept)?;

                if brick.shape == SHAPE_FRAME
                    && brick.layout.unwrap_or(0) != 0
                    && ((kept.width - brick.width).abs() >= SAME
                        || (kept.height - brick.height).abs() >= SAME)
                {
                    resized.push(*child);
                }
            }

            (placed.frame, placed.children)
        };
        self.keep_hidden(id, layout.mode, &boxes, &frame_box)?;

        // Past a brick's largest side it stops there, and what it holds goes on past its edge
        if frame_box.width > MAX_BRICK_SIDE || frame_box.height > MAX_BRICK_SIDE {
            frame_box.width = frame_box.width.min(MAX_BRICK_SIDE);
            frame_box.height = frame_box.height.min(MAX_BRICK_SIDE);
            self.stopped.insert(id);
        } else {
            self.stopped.remove(&id);
        }

        let fitted = differs(&frame, &frame_box);

        if fitted {
            self.boxed(id, &frame_box)?;
            self.follow(id, &frame, (frame.x, frame.y))?;
        }

        Ok(Placing { fitted, resized })
    }

    // The hidden children of a frame kept beside the child that follows them, as layouts.ts does, so
    // that each takes its slot back when it is shown (docs/specs/layers-and-modes.md, item 27):
    // `shown` is where the layout put the others
    fn keep_hidden(
        &mut self,
        id: i64,
        mode: u32,
        shown: &[LayoutBox],
        frame: &LayoutBox,
    ) -> Result<(), ToolError> {
        let mut hidden = Vec::new();
        let mut slots = Vec::new();
        let mut before = 0;

        for (child, brick) in self.in_order(id)? {
            if brick.hidden {
                hidden.push((child, brick));
                slots.push(before);
            } else {
                before += 1;
            }
        }

        for ((child, brick), (x, y)) in hidden.iter().zip(hidden_places(mode, &slots, shown, frame))
        {
            self.moved(
                *child,
                &LayoutBox {
                    x,
                    y,
                    ..box_of(brick)
                },
            )?;
        }

        Ok(())
    }

    // The children a frame's layout places, in their order: not a pencil stroke, nor a locked brick,
    // nor one out of the layout (absolute), nor a hidden one
    fn ordered_children(&mut self, id: i64) -> Result<Vec<(i64, BrickFields)>, ToolError> {
        let mut children = self.in_order(id)?;
        children.retain(|(_, brick)| !brick.hidden);

        Ok(children)
    }

    // The same with the hidden ones, each in its slot
    fn in_order(&mut self, id: i64) -> Result<Vec<(i64, BrickFields)>, ToolError> {
        let order = match self.orders.get(&id) {
            Some(order) => order.clone(),
            None => {
                let order = self.order_of(id)?;
                self.orders.insert(id, order.clone());
                order
            }
        };
        let mut children = Vec::with_capacity(order.len());

        for child in order {
            if let Some(brick) = self.tree.brick(child)? {
                children.push((child, brick));
            }
        }

        Ok(children)
    }

    // The order of a frame's children, read once a step from where they were before any layout placed
    // them (layouts.ts, orderOf). Those that were in it are read as its layout had left them, by the
    // layout and the sizes of then, so that one made taller does not join the next line, nor a layout
    // changed shuffle them; unless the call moved one, which is then read where it was put. Those
    // added wait under the frame, in the order they were made, and come last
    fn order_of(&mut self, id: i64) -> Result<Vec<i64>, ToolError> {
        let Some(now) = self.tree.given(id)? else {
            return Ok(Vec::new());
        };
        let was = self.before(id)?;
        let (dx, dy) = was
            .as_ref()
            .map_or((0.0, 0.0), |was| (now.x - was.x, now.y - was.y));
        // Each child as the call left it, and as it was in the frame
        let mut children: Vec<(i64, BrickFields, Option<BrickFields>)> = Vec::new();
        let mut waiting: Vec<i64> = Vec::new();
        let mut moved = false;

        for child in self.tree.children(id)? {
            let Some(brick) = self.tree.given(child)?.filter(flows) else {
                continue;
            };
            let old = self
                .before(child)?
                .filter(|old| was.is_some() && old.parent_id() == Some(id as u64) && flows(old));

            match &old {
                None if brick.y >= now.y + now.height => {
                    waiting.push(child);
                    continue;
                }
                None => {}
                Some(old) => {
                    moved |= ((brick.x - old.x - dx).abs() >= SAME
                        || (brick.y - old.y - dy).abs() >= SAME)
                        && (brick.width - old.width).abs() < SAME
                        && (brick.height - old.height).abs() < SAME;
                }
            }

            children.push((child, brick, old));
        }

        let was_hidden: HashMap<i64, bool> = children
            .iter()
            .filter_map(|(child, _, old)| Some((*child, old.as_ref()?.hidden)))
            .collect();
        let mode = |brick: &BrickFields| unpack_layout(brick.layout.unwrap_or(0)).mode;
        let earlier = was.filter(|was| {
            !moved
                && mode(was) != LAYOUT_NONE
                && !is_graph_mode(mode(was))
                && !is_graph_mode(mode(&now))
        });
        let mut read: Vec<(i64, BrickFields)> = children
            .into_iter()
            .map(
                |(child, brick, old)| match old.filter(|_| earlier.is_some()) {
                    Some(old) => (
                        child,
                        BrickFields {
                            x: old.x + dx,
                            y: old.y + dy,
                            ..old
                        },
                    ),
                    None => (child, brick),
                },
            )
            .collect();
        let frame = earlier.as_ref().unwrap_or(&now);
        let layout = unpack_layout(frame.layout.unwrap_or(0));
        // One that was hidden is read by the child it was kept beside (keep_hidden)
        let kept: Vec<(i64, BrickFields)> = read
            .extract_if(.., |(child, brick)| {
                was_hidden.get(child).copied().unwrap_or(brick.hidden)
            })
            .collect();
        let flow = flow_of(
            layout,
            &parse_more(&frame.layout_more),
            read.iter().map(|(_, brick)| {
                (
                    border_of(brick),
                    parse_more(&brick.layout_more).span_rows.unwrap_or(1),
                )
            }),
        );
        let boxes: Vec<(LayoutBox, u32)> = read
            .iter()
            .map(|(child, brick)| (box_of(brick), *child as u32))
            .collect();

        let order = read_order(layout.mode, &boxes, flow);
        // In lines, a place is found as in a grid's
        let lined = if flow.wraps && layout.mode == LAYOUT_ROW {
            LAYOUT_GRID
        } else {
            layout.mode
        };
        let shown: Vec<LayoutBox> = order.iter().map(|&i| boxes[i].0).collect();
        let places: Vec<(f64, f64)> = kept.iter().map(|(_, brick)| (brick.x, brick.y)).collect();
        let mut slots = hidden_slots(lined, &shown, &places).into_iter().peekable();
        let mut found = Vec::with_capacity(order.len() + kept.len());

        for at in 0..=order.len() {
            while let Some((index, _)) = slots.next_if(|&(_, slot)| slot == at) {
                found.push(kept[index].0);
            }

            found.extend(order.get(at).map(|&i| read[i].0));
        }

        found.extend(waiting);

        Ok(found)
    }

    // A brick as it was before the step, None for one the step made
    fn before(&mut self, id: i64) -> Result<Option<BrickFields>, ToolError> {
        match self.recorder.before(id) {
            Some(brick) => Ok(brick.cloned()),
            None => self.tree.saved(id),
        }
    }

    // A brick given a new box
    fn boxed(&mut self, id: i64, placed: &LayoutBox) -> Result<(), ToolError> {
        self.tree.change(id, |brick| {
            brick.x = placed.x;
            brick.y = placed.y;
            brick.width = placed.width;
            brick.height = placed.height;
        })
    }

    // A child given a new box when it differs: a frame moved carries its contents along
    fn moved(&mut self, id: i64, placed: &LayoutBox) -> Result<(), ToolError> {
        let Some(brick) = self.tree.brick(id)? else {
            return Ok(());
        };

        if !differs(&brick, placed) {
            return Ok(());
        }

        let dx = placed.x - brick.x;
        let dy = placed.y - brick.y;

        if brick.shape == SHAPE_FRAME && (dx.abs() >= SAME || dy.abs() >= SAME) {
            self.tree.carry(id, dx, dy, &BTreeSet::new())?;
        }

        self.boxed(id, placed)?;
        self.follow(id, &brick, (placed.x, placed.y))
    }

    // What is pinned in a brick that was given another size placed again, from the corner it now lies
    // from
    fn follow(&mut self, id: i64, was: &BrickFields, corner: (f64, f64)) -> Result<(), ToolError> {
        self.pins.follow(
            &mut self.tree,
            self.recorder,
            id,
            (was.width, was.height),
            corner,
        )
    }

    // A graph's link given its sides, its route and its bends when they differ (a link that skips
    // layers keeps the bends of its lane, docs/specs/layers-long-edges.md); a locked one is left
    fn linked(&mut self, arrow: i64, (start, end): (u8, u8), route: u8, bends: &[f64]) {
        let Some(fields) = self.links.get_mut(&arrow) else {
            return;
        };

        if fields.locked
            || (fields.start.side == start
                && fields.end.side == end
                && fields.start.at == 0.5
                && fields.end.at == 0.5
                && fields.route == route
                && same_bends(&fields.bends, bends))
        {
            return;
        }

        fields.start.side = start;
        fields.start.at = 0.5;
        fields.end.side = end;
        fields.end.at = 0.5;
        fields.route = route;
        fields.bends = bends.to_vec();
        let value = crate::store::arrow_json(fields);
        self.arrows.insert(
            arrow,
            json!({
                "kind": "arrow",
                "op": "update",
                "id": arrow,
                "fields": {
                    "start": value["start"],
                    "end": value["end"],
                    "route": value["route"],
                    "bends": value["bends"],
                },
            }),
        );
    }
}

// A brick's text, as it is measured
fn lettered(brick: &BrickFields) -> Lettered<'_> {
    Lettered {
        text: &brick.text,
        size: text_size_code(brick.text_size, brick.text_px),
        shape: brick.shape,
        look: brick.look.unwrap_or(0),
        rich: brick.rich == Some(true),
        font: TextFont::of(brick.font, brick.line_height, &brick.style_more),
    }
}

/// hugged_box
///
/// Args:    brick; sizes: how each of its sides is sized; width: the width its layout gave it, if
///          it did
/// Returns: its size, along the axes it hugs its text's (layouts.ts, huggedBox): as wide as its
///          longest line, as tall as its lines wrapped; its own along the others. Within its own
///          least and largest sides, its lines wrapped in the width these leave it
pub fn hugged_box(brick: &BrickFields, sizes: Option<Sizes>, width: Option<f64>) -> (f64, f64) {
    let more = parse_more(&brick.layout_more);
    let mut own = (
        more.bound_width(width.unwrap_or(brick.width)),
        more.bound_height(brick.height),
    );
    let Some(sizes) = sizes.filter(|_| hugs_text(brick.shape)) else {
        return own;
    };
    let text = lettered(brick);

    if sizes.width == SIZING_HUG && width.is_none() {
        own.0 = more.bound_width(hugged_width(&text).unwrap_or(own.0));
    }

    if sizes.height == SIZING_HUG {
        own.1 = more.bound_height(text_height(&text, own.0).unwrap_or(own.1));
    }

    own
}

// The children that hug their height fitted to the width they were given (layouts.ts, fitHeights):
// whether any is taller or shorter. A box just added that its column narrows grows too, as it does
// when a person types in it
fn fit_heights(
    fresh: &BTreeSet<i64>,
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
                && fresh.contains(id) =>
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

// A child's sizes as set (layouts.ts, childSizes): an icon is square and a graph fits itself, so
// neither is ever stretched; a side with nothing to hug is Fixed, and a free text's height is its
// lines'
pub(super) fn child_sizes(brick: &BrickFields) -> Option<Sizes> {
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
        height: if matches!(brick.shape, SHAPE_TEXT | SHAPE_GRID) {
            SIZING_HUG
        } else {
            held(sizes.height, false)
        },
    })
}

impl Pass<'_> {
    // The children as they are placed, with their sizes and the least side a Fill gives them
    // (layouts.ts, childOf)
    fn sized_children(
        &mut self,
        children: &[(i64, BrickFields)],
    ) -> Result<Vec<SizedChild>, ToolError> {
        let mut boxes = Vec::with_capacity(children.len());

        for (id, brick) in children {
            let sizes = child_sizes(brick);
            let (width, height) = hugged_box(brick, sizes, None);
            boxes.push(SizedChild {
                child: LayoutChild {
                    x: brick.x,
                    y: brick.y,
                    width,
                    height,
                    border: border_of(brick),
                },
                sizes,
                least: Some(self.least_filled(*id, brick, sizes)?),
                more: parse_more(&brick.layout_more),
            });
        }

        Ok(boxes)
    }

    // The least sides a layout gives a child that fills: its shape's, and for a frame that fills
    // along its own layout what its children need (layouts.ts, leastFilled)
    fn least_filled(
        &mut self,
        id: i64,
        brick: &BrickFields,
        sizes: Option<Sizes>,
    ) -> Result<(f64, f64), ToolError> {
        let side = min_side_of(brick.shape);
        let least = (side, side);
        let layout = unpack_layout(brick.layout.unwrap_or(0));

        if brick.shape != SHAPE_FRAME || layout.mode == LAYOUT_NONE {
            return Ok(least);
        }

        let wide = layout.mode == LAYOUT_ROW;
        let fills = sizes.is_some_and(|own| {
            (if wide { own.width } else { own.height }) == SIZING_FILL
                && !is_graph_mode(layout.mode)
        });

        if !fills {
            return Ok(least);
        }

        let children = self.ordered_children(id)?;
        let own = box_of(brick);
        let shut = if wide {
            LayoutBox { width: 0.0, ..own }
        } else {
            LayoutBox { height: 0.0, ..own }
        };
        let boxes = self.sized_children(&children)?;
        let needed =
            place_sized(shut, sizes, layout, &parse_more(&brick.layout_more), &boxes).frame;

        Ok(if wide {
            (side.max(needed.width), side)
        } else {
            (side, side.max(needed.height))
        })
    }

    // The arrows between a graph's children, as links by their indexes in reading order, each
    // once, in the order of the front's keys
    fn graph_links(
        &mut self,
        ordered: &[(i64, BrickFields)],
    ) -> Result<Vec<(i64, GraphLink)>, ToolError> {
        let ids: Vec<i64> = ordered.iter().map(|(id, _)| *id).collect();
        let places: HashMap<i64, usize> =
            ids.iter().enumerate().map(|(at, &id)| (id, at)).collect();
        let index_of = |brick: Option<u64>| places.get(&(brick? as i64)).copied();
        let mut links = Vec::new();

        for chunk in ids.chunks(400) {
            let marks = vec!["?"; chunk.len()].join(", ");
            let mut statement = self.tree.connection.prepare(&format!(
                "SELECT id, {ARROW_COLUMNS} FROM arrow WHERE start_brick IN ({marks})"
            ))?;
            let rows = statement.query_map(rusqlite::params_from_iter(chunk.iter()), |row| {
                Ok((row.get::<_, i64>(0)?, fields_of(row, 1)?))
            })?;

            for row in rows {
                let (id, arrow) = row?;

                if let (Some(from), Some(to)) =
                    (index_of(arrow.start.brick), index_of(arrow.end.brick))
                    && from != to
                {
                    self.links.entry(id).or_insert(arrow);
                    links.push((id, GraphLink { from, to }));
                }
            }
        }

        links.sort_by_key(|(id, _)| format!("a#{id}"));

        Ok(links)
    }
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

// A brick's border's width: its own, or its preset's (docs/specs/free-values.md)
fn border_of(brick: &BrickFields) -> f64 {
    f64::from(border_halves(brick.border, brick.border_width)) / 2.0
}

// Whether a layout places a brick it holds: not a pencil stroke, nor a locked one, nor one left where
// it is
fn flows(brick: &BrickFields) -> bool {
    brick.shape != SHAPE_STROKE && !brick.locked && !brick.absolute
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
