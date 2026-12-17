// draw_diagram (docs/specs/mcp.md, Key functionality 5): an agent describes a diagram, nodes and
// edges, and applied draws it: each node a box fitted to its text, the edges arrows between
// them, the whole a frame laid out by one of applied's own modes (Tree, Layers, Radial, Column,
// Row, Grid), placed by the same rules as when a person arranges a frame (layout.rs). The agent
// says what the diagram means; applied decides where everything goes, so the result reads as a
// person's diagram and stays arranged when the person or the agent edits it later.
//
// With no layout ("none"), the nodes go where the agent places them, in the diagram's own
// coordinates, and the frame is fitted around them.

use std::collections::HashMap;

use applied_contracts::brick::{MAX_BRICK_SIDE, SHAPE_FRAME};
use applied_contracts::change::{BrickFields, BrickRef};
use applied_contracts::layout::{
    LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_ROW, gap_of, paddings_of, unpack_layout,
};
use applied_contracts::layout_more::parse_more;
use serde_json::{Value, json};

use super::board::{Placer, Plan, Target, box_of, is_table, new_brick, run_plan, shown_layout};
use super::layout_args::layout_named;
use super::play_args::{apply_play, link_given};
use super::prefab_tools::{CopyTree, copy_tree, placed_root};
use super::{
    Region, ToolError, ToolResult, number_arg, refuse, required_integer, text_arg, whiteboard_of,
};
use crate::changes::read_brick;

/// The most nodes one diagram holds.
pub const MAX_NODES: usize = 500;

/// The most edges one diagram holds.
pub const MAX_EDGES: usize = 1_000;

// The space between a free diagram's nodes and its frame, and a free node's place when the agent
// gives none: a grid of this step
const FREE_PADDING: f64 = 24.0;
const FREE_STEP: (f64, f64) = (200.0, 120.0);
// What the diagram's frame takes of the call's own values
const FRAME_FIELDS: [&str; 13] = [
    "fill",
    "fills",
    "color",
    "stroke",
    "corners",
    "opacity",
    "layerOpacity",
    "shadow",
    "effects",
    "font",
    "clip",
    "hidden",
    "scroll",
];
const FREE_COLUMNS: usize = 4;
// How much wider than tall the nodes of a layout that wraps are, about
const WRAP_RATIO: f64 = 1.5;

/// draw_diagram
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, title?, layout?,
///          nodes: [...], edges?: [...], x?, y? }`
/// Returns: the frame's id, each node's id by key, the edges' ids, and the diagram's box on the
///          page; the step recorded in the journal
pub fn draw_diagram(connection: &rusqlite::Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let Some(nodes) = args.get("nodes").and_then(Value::as_array) else {
        return refuse("nodes: not a list");
    };
    let empty = Vec::new();
    let edges = args
        .get("edges")
        .and_then(Value::as_array)
        .unwrap_or(&empty);

    if nodes.is_empty() {
        return refuse("nodes: empty");
    }

    if nodes.len() > MAX_NODES || edges.len() > MAX_EDGES {
        return refuse(format!(
            "A diagram holds {MAX_NODES} nodes and {MAX_EDGES} edges at most: split it into several"
        ));
    }

    let (layout, layout_more) = match args.get("layout").filter(|value| !value.is_null()) {
        Some(value) => layout_named(value, None, "")?,
        None => layout_named(&json!("layers"), None, "")?,
    };
    let title = text_arg(args, "title")?.unwrap_or_default();
    let origin = match (number_arg(args, "x")?, number_arg(args, "y")?) {
        (Some(x), Some(y)) => (region.origin.0 + x, region.origin.1 + y),
        (None, None) => Placer::new(connection, &region)?.next(0.0),
        _ => {
            return refuse(
                "x and y: give both, or neither (then it goes after the page's content)",
            );
        }
    };
    let mut plan = Plan::default();
    // In a table or a free diagram, the arrows leave and reach the sides that face each other
    // once the nodes are placed (a graph's layout sets its own)
    plan.face_arrows = layout == 0 || is_table(layout);

    // The nodes, fitted to their texts: in a laid out diagram, side by side in the order given
    // (the order the layout reads them in); in a free one, where the agent puts them
    let mut boxes: Vec<BrickFields> = Vec::with_capacity(nodes.len());
    let mut keys: Vec<String> = Vec::with_capacity(nodes.len());
    // The nodes that are a prefab's copies (`"prefab": "Card"`), by the nodes' order
    let mut copies: Vec<Option<CopyTree>> = Vec::with_capacity(nodes.len());
    let mut along = origin.0;

    for (index, node) in nodes.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("nodes[{index}]: {}", error.0));
        let key = match node.get("key") {
            Some(Value::String(key)) => key.clone(),
            Some(Value::Number(key)) => key.to_string(),
            _ => {
                return Err(at(ToolError(
                    "key: missing (a text naming the node for the edges)".into(),
                )));
            }
        };

        if keys.contains(&key) {
            return Err(at(ToolError(format!("key: \"{key}\" is given twice"))));
        }

        let mut spec = node.clone();

        if let Some(record) = spec.as_object_mut() {
            record.remove("x");
            record.remove("y");
            record.remove("key");

            if !record.contains_key("kind") {
                record.insert("kind".into(), json!("box"));
            }
        }

        let copy = copy_tree(connection, node).map_err(at)?;
        let mut brick = match &copy {
            Some(copy) => super::board::NewBrick {
                fields: placed_root(copy),
                placed: false,
            },
            None => new_brick(connection, &spec, &region, page.id, None).map_err(at)?,
        };

        if copy.is_none() && brick.fields.shape == SHAPE_FRAME {
            return Err(at(ToolError(
                "kind: a node is a box, a note, a text, an icon or a picture".into(),
            )));
        }

        if layout == 0 {
            let column = index % FREE_COLUMNS;
            let row = index / FREE_COLUMNS;
            let x = number_arg(node, "x").map_err(at)?;
            let y = number_arg(node, "y").map_err(at)?;
            brick.fields.x = origin.0 + FREE_PADDING + x.unwrap_or(column as f64 * FREE_STEP.0);
            brick.fields.y = origin.1 + FREE_PADDING + y.unwrap_or(row as f64 * FREE_STEP.1);
        } else {
            brick.fields.x = along;
            brick.fields.y = origin.1 + MAX_BRICK_SIDE;
            along += brick.fields.width + 1.0;
        }

        keys.push(key);
        boxes.push(brick.fields);
        copies.push(copy);
    }

    // The frame: under its nodes, laid out by the layout, or fitted around free nodes
    let frame_box = if layout == 0 {
        let max_x = boxes.iter().map(|b| b.x + b.width).fold(origin.0, f64::max);
        let max_y = boxes
            .iter()
            .map(|b| b.y + b.height)
            .fold(origin.1, f64::max);
        (
            origin.0,
            origin.1,
            max_x - origin.0 + FREE_PADDING,
            max_y - origin.1 + FREE_PADDING,
        )
    } else {
        // A list's children fill the frame across: it starts as wide (a column) or as tall (a
        // row), within its padding, as its largest node, which the layout then keeps. A grid
        // starts as both. A graph sizes its frame itself.
        let settings = unpack_layout(layout);
        let more = parse_more(&layout_more);
        let pads = paddings_of(settings, &more);
        let (pad_x, pad_y) = (pads.left + pads.right, pads.top + pads.bottom);
        let widest = boxes.iter().map(|b| b.width).fold(0.0, f64::max) + pad_x;
        let tallest = boxes.iter().map(|b| b.height).fold(0.0, f64::max) + pad_y;
        // One that wraps is given a length to do it in: that of a block half as wide again as tall
        let gap = gap_of(settings, &more);
        let area: f64 = boxes
            .iter()
            .map(|b| (b.width + gap) * (b.height + gap))
            .sum();

        match settings.mode {
            LAYOUT_COLUMN if more.wrap => (
                origin.0,
                origin.1,
                widest,
                tallest.max((area / WRAP_RATIO).sqrt().round() + pad_y),
            ),
            LAYOUT_ROW if more.wrap => (
                origin.0,
                origin.1,
                widest.max((area * WRAP_RATIO).sqrt().round() + pad_x),
                tallest,
            ),
            LAYOUT_COLUMN => (origin.0, origin.1, widest, 40.0),
            LAYOUT_ROW => (origin.0, origin.1, 40.0, tallest),
            LAYOUT_GRID => (origin.0, origin.1, widest, tallest),
            _ => (origin.0, origin.1, 40.0, 40.0),
        }
    };

    let mut frame_spec = json!({ "kind": "frame", "text": title });

    if let Some(record) = frame_spec.as_object_mut() {
        for name in FRAME_FIELDS {
            if let Some(value) = args.get(name) {
                record.insert(name.into(), value.clone());
            }
        }
    }

    let mut frame = new_brick(connection, &frame_spec, &region, page.id, None)?.fields;
    frame.x = frame_box.0;
    frame.y = frame_box.1;
    // Past the largest side it stops there, and its nodes go on past its edge
    frame.width = frame_box.2.min(MAX_BRICK_SIDE);
    frame.height = frame_box.3.min(MAX_BRICK_SIDE);
    frame.layout = (layout != 0).then_some(layout);
    frame.hand_sized = layout == 0;
    frame.layout_more = layout_more;
    // Its scroll is written in the same text as its layout, so it is set again over it
    apply_play(&frame_spec, &mut frame)?;
    let frame_ref = plan.add_brick(Some("frame"), frame)?;
    let mut node_refs: HashMap<String, String> = HashMap::new();

    for ((key, mut brick), copy) in keys.iter().zip(boxes).zip(copies) {
        brick.parent = BrickRef::Ref(frame_ref.clone());
        let node_key = format!("node:{key}");
        let reference = match copy {
            Some(copy) => plan.add_copy(Some(&node_key), brick, copy)?,
            None => plan.add_brick(Some(&node_key), brick)?,
        };
        node_refs.insert(key.clone(), reference);
    }

    // A node's link may lead to another node, by its key, made in the same call
    for (index, (node, key)) in nodes.iter().zip(&keys).enumerate() {
        let at = |error: ToolError| ToolError(format!("nodes[{index}]: {}", error.0));

        if let (Some(link), Some(reference)) = (
            link_given(node, &node_refs).map_err(at)?,
            node_refs.get(key),
        ) {
            plan.links.push((json!(reference), link));
        }
    }

    let mut edge_keys: Vec<String> = Vec::with_capacity(edges.len());

    for (index, edge) in edges.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("edges[{index}]: {}", error.0));
        let end = |name: &str| -> Result<Target, ToolError> {
            let key = match edge.get(name) {
                Some(Value::String(key)) => key.clone(),
                Some(Value::Number(key)) => key.to_string(),
                _ => return refuse(format!("{name}: missing (a node's key)")),
            };

            match node_refs.get(&key) {
                Some(reference) => Ok(Target::Brick(json!(reference))),
                None => refuse(format!("{name}: no node has the key \"{key}\"")),
            }
        };
        let from = end("from").map_err(at)?;
        let to = end("to").map_err(at)?;
        let key = format!("edge:{index}");
        plan.add_arrow(connection, &region, Some(&key), from, to, edge)
            .map_err(at)?;
        edge_keys.push(key);
    }

    let summary = format!(
        "Drew {} diagram{} of {} node{} on “{}”",
        match shown_layout(layout) {
            "none" => "a free".to_owned(),
            mode => format!("a {mode}"),
        },
        if title.is_empty() {
            String::new()
        } else {
            format!(" “{title}”")
        },
        nodes.len(),
        if nodes.len() == 1 { "" } else { "s" },
        page.title
    );
    let answer = run_plan(connection, &page, &region, plan, "draw_diagram", &summary)?;
    let ids = answer.get("ids").cloned().unwrap_or(Value::Null);
    let frame_id = ids.get("frame").cloned().unwrap_or(Value::Null);
    let node_ids: serde_json::Map<String, Value> = keys
        .iter()
        .filter_map(|key| {
            ids.get(format!("node:{key}"))
                .map(|id| (key.clone(), id.clone()))
        })
        .collect();
    let edge_ids: Vec<Value> = edge_keys
        .iter()
        .map(|key| ids.get(key).cloned().unwrap_or(Value::Null))
        .collect();

    let frame_brick = frame_id
        .as_i64()
        .map(|id| read_brick(connection, id))
        .transpose()?
        .flatten();

    Ok(json!({
        "page": page.id,
        "frame": frame_id,
        "nodes": node_ids,
        "edges": edge_ids,
        "box": frame_brick.map(|frame| {
            let (x, y, width, height) = box_of(&frame);
            json!({
                "x": x - region.origin.0,
                "y": y - region.origin.1,
                "width": width,
                "height": height,
            })
        }),
    }))
}
