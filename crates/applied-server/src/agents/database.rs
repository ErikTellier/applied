// The Database pages' tools (docs/specs/diagram-pages.md, items 8 and 19): `edit_database` changes
// a Database page at its own level, tables and columns named rather than numbered, so an agent
// never computes geometry: a table it adds is placed after the page's content and laid out by its
// frame; a relation joins the rows it names. `check_page` gives a diagram page's problems. Each
// edit is one step of the journal, as a person's would be one step of the history, and answers
// the page's problems so the agent can fix what it broke.
//
// A table's sizes are the table block's (docs/specs/database-tables.md, as
// apps/web/src/diagrams/database.ts writes them): a frame laid out in a column padded 8, a header
// brick 46 high (the band of 44 and the body's 10, less the padding), rows 36 high (a row of 34
// and the gap of 2), 280 wide at least. A table's icon, a name of the icon library, is its frame's
// text.

use std::collections::HashMap;

use applied_contracts::arrow::{HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE};
use applied_contracts::brick::{
    ALIGN_LEFT, ORDER_STEP, SHAPE_FRAME, SHAPE_RECTANGLE, is_icon_name,
};
use applied_contracts::change::BrickFields;
use applied_contracts::layout::{
    CHILDREN_FILL, DIRECTION_DOWN, LAYOUT_COLUMN, Layout, pack_layout,
};
use rusqlite::Connection;
use serde_json::{Value, json};

use super::board::{Placer, Plan, Target, box_of, color_named, run_plan};
use super::{Page, Region, ToolError, ToolResult, page_of, refuse, required_integer, text_arg};
use crate::changes::read_brick;
use crate::diagram_rules::database::{
    ROLE_COLUMN, ROLE_ENUM, ROLE_ENUM_VALUE, ROLE_GROUP, ROLE_RELATION, ROLE_TABLE,
    ROLE_TABLE_NAME, Table, tables_of,
};
use crate::diagram_rules::{Problem, page_contents, problems_of_page};

// A brick's borders: none, thin (as board.rs names them)
const BORDER_NONE: u8 = 0;
const BORDER_THIN: u8 = 1;

// A table's width, its layout's padding (LAYOUT_PADDINGS[1]), its header brick's height and a row
// brick's, an enum's width and its value bricks' height, in board units
// (apps/web/src/diagrams/database.ts)
const TABLE_WIDTH: f64 = 280.0;
const TABLE_PADDING: f64 = 8.0;
const TABLE_PADDING_INDEX: u32 = 1;
const HEADER_HEIGHT: f64 = 46.0;
const ROW_HEIGHT: f64 = 36.0;
const ENUM_WIDTH: f64 = 200.0;
const ENUM_ROW_HEIGHT: f64 = 32.0;
const GROUP_MARGIN: f64 = 24.0;
const GROUP_TITLE_ROOM: f64 = 28.0;

// A table's, an enum's and a group's colours when none is given: Blue, Green, Purple
const TABLE_COLOR: u8 = 2;
const ENUM_COLOR: u8 = 3;
const GROUP_COLOR: u8 = 7;

/// The most operations one call holds.
pub const MAX_OPERATIONS: usize = 200;

/// database_of
///
/// Args:    connection; id: a page's
/// Returns: the page, when it is a Database page; a refusal naming what it is otherwise
pub fn database_of(connection: &Connection, id: i64) -> Result<Page, ToolError> {
    let page = page_of(connection, id)?;

    if page.kind != "diagram" || page.diagram.as_deref() != Some("database") {
        return refuse(format!(
            "Page {id} (\"{}\") is not a Database page: make one with create_page, kind \"diagram\", type \"database\".",
            page.title
        ));
    }

    Ok(page)
}

/// check_page
///
/// Args:    connection: the reader; args: `{ page }`
/// Returns: the page's problems (a diagram page's; none for a whiteboard or a note), errors first
pub fn check_page(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let problems = problems_of_page(connection, id)?
        .ok_or_else(|| ToolError(format!("There is no page {id}.")))?;

    Ok(json!({ "page": id, "problems": problems.iter().map(Problem::json).collect::<Vec<_>>() }))
}

// The fields every brick of a Database page starts from
fn base(role: u8, (x, y, width, height): (f64, f64, f64, f64), text: &str) -> BrickFields {
    BrickFields {
        x,
        y,
        width,
        height,
        fill: 0,
        color: 0,
        border: BORDER_NONE,
        dashed: false,
        text: text.to_owned(),
        text_size: 0,
        align: ALIGN_LEFT,
        shape: SHAPE_RECTANGLE,
        hand_sized: true,
        points: Vec::new(),
        order: None,
        groups: Vec::new(),
        angle: 0.0,
        locked: false,
        image: String::new(),
        inside: None,
        inside_scale: None,
        layout: None,
        look: None,
        rich: None,
        role,
    }
}

// A table's or an enum's layout: a column, no gap, padded 8, the rows as wide as its inside
fn table_layout() -> u32 {
    pack_layout(Layout {
        mode: LAYOUT_COLUMN,
        gap: 0,
        padding: TABLE_PADDING_INDEX,
        columns: 2,
        children: CHILDREN_FILL,
        direction: DIRECTION_DOWN,
    })
}

// A brick's box: x, y, width, height
type Bounds = (f64, f64, f64, f64);

// What the call knows of the page's tables and enums as it goes: each by its name (lower case),
// its frame (an id, or a reference added in this call), its box, and its rows by name
#[derive(Clone)]
struct Known {
    name: String,
    frame: Value,
    frame_id: Option<i64>,
    header: Option<Value>,
    bounds: (f64, f64, f64, f64),
    // Each row: its name (lower case), its brick (id or reference), its id when it has one
    rows: Vec<(String, Value, Option<i64>)>,
    enumeration: bool,
    // The table's colour, its header's: its rows take it, an enum's name as a type drawn in it
    color: u8,
}

// The page's tables and enums as saved
fn known_of(connection: &Connection, page: &Page) -> Result<Vec<Known>, ToolError> {
    let (bricks, _) = page_contents(connection, page.region)?;
    let by_id: HashMap<i64, &BrickFields> = bricks.iter().map(|(id, b)| (*id, b)).collect();
    let mut known = Vec::new();

    for (role, enumeration) in [(ROLE_TABLE, false), (ROLE_ENUM, true)] {
        for Table { id, name, rows } in tables_of(&bricks, role) {
            let Some(frame) = by_id.get(&id) else {
                continue;
            };
            let header_brick = bricks.iter().find(|(_, brick)| {
                brick.role == ROLE_TABLE_NAME
                    && brick.x >= frame.x - 0.5
                    && brick.y >= frame.y - 0.5
                    && brick.x + brick.width <= frame.x + frame.width + 0.5
                    && brick.y + brick.height <= frame.y + frame.height + 0.5
            });
            let header = header_brick.map(|(id, _)| json!(id));
            let color = header_brick.map_or(TABLE_COLOR, |(_, brick)| brick.color);
            known.push(Known {
                name,
                frame: json!(id),
                frame_id: Some(id),
                header,
                bounds: box_of(frame),
                rows: rows
                    .into_iter()
                    .map(|(row, column)| (column.name.to_lowercase(), json!(row), Some(row)))
                    .collect(),
                enumeration,
                color,
            });
        }
    }

    Ok(known)
}

/// edit_database
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, operations: [...] }`,
///          each operation one of `add_table` (name, columns: lines, color?, icon?, x?, y?),
///          `add_column` (table, line), `rename` (table, column?, to), `remove` (table, column?),
///          `relate` (from: "table.column", to: "table.column", cardinality?, optional?),
///          `add_enum` (name, values, x?, y?), `group` (name, tables, color?)
/// Returns: the ids made by name, the counts, and the page's problems once it is saved; the step
///          recorded in the journal
pub fn edit_database(connection: &Connection, args: &Value) -> ToolResult {
    let page = database_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let Some(operations) = args.get("operations").and_then(Value::as_array) else {
        return refuse("operations: not a list");
    };

    if operations.is_empty() || operations.len() > MAX_OPERATIONS {
        return refuse(format!("operations: 1 to {MAX_OPERATIONS} of them"));
    }

    let mut known = known_of(connection, &page)?;
    let mut plan = Plan::default();
    let mut placer = Placer::new(connection, &region)?;
    let mut made: Vec<(String, String)> = Vec::new();

    for (index, operation) in operations.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("operations[{index}]: {}", error.0));
        let op = text_arg(operation, "op").map_err(at)?.unwrap_or_default();

        match op.as_str() {
            "add_table" | "add_enum" => {
                let enumeration = op == "add_enum";
                let name = name_arg(operation, "name").map_err(at)?;

                if find(&known, &name, enumeration).is_some() {
                    return Err(at(ToolError(format!(
                        "There is already a{} named {name}.",
                        if enumeration { "n enum" } else { " table" }
                    ))));
                }

                let lines = lines_arg(operation, if enumeration { "values" } else { "columns" })
                    .map_err(at)?;
                let color = match text_arg(operation, "color").map_err(at)? {
                    Some(color) => color_named(&color).map_err(at)?,
                    None if enumeration => ENUM_COLOR,
                    None => TABLE_COLOR,
                };
                let icon = icon_arg(operation, enumeration).map_err(at)?;
                let (width, row_height) = if enumeration {
                    (ENUM_WIDTH, ENUM_ROW_HEIGHT)
                } else {
                    (TABLE_WIDTH, ROW_HEIGHT)
                };
                let (x, y) = match (
                    operation.get("x").and_then(Value::as_f64),
                    operation.get("y").and_then(Value::as_f64),
                ) {
                    (Some(x), Some(y)) => (region.origin.0 + x, region.origin.1 + y),
                    _ => placer.next(width),
                };
                let height = 2.0 * TABLE_PADDING + HEADER_HEIGHT + row_height * lines.len() as f64;
                // Its icon is its frame's text: none says the table's (an enum's list)
                let mut frame = base(
                    if enumeration { ROLE_ENUM } else { ROLE_TABLE },
                    (x, y, width, height),
                    &icon,
                );
                frame.shape = SHAPE_FRAME;
                frame.color = 1;
                frame.border = BORDER_THIN;
                frame.layout = Some(table_layout());
                // Hugging its rows: a row added or removed grows or shrinks it
                frame.hand_sized = false;
                let frame_ref = plan.add_brick(Some(&name), frame, None)?;
                // Inside the frame's padding, where its layout places them
                let (left, top, inner) = (
                    x + TABLE_PADDING,
                    y + TABLE_PADDING,
                    width - 2.0 * TABLE_PADDING,
                );
                let mut header = base(
                    ROLE_TABLE_NAME,
                    (left, top, inner, HEADER_HEIGHT),
                    &format!("**{name}**"),
                );
                header.fill = color;
                header.color = color;
                header.text_size = 1;
                header.rich = Some(true);
                let header_ref = plan.add_brick(None, header, Some(json!(frame_ref)))?;
                let mut rows = Vec::new();

                for (i, line) in lines.iter().enumerate() {
                    let mut row = base(
                        if enumeration {
                            ROLE_ENUM_VALUE
                        } else {
                            ROLE_COLUMN
                        },
                        (
                            left,
                            top + HEADER_HEIGHT + row_height * i as f64,
                            inner,
                            row_height,
                        ),
                        line,
                    );
                    // The table's colour, an enum's name as a type drawn in it
                    row.color = color;
                    let row_name = first_word(line);
                    let key = format!("{name}.{row_name}");
                    let reference = plan.add_brick(Some(&key), row, Some(json!(frame_ref)))?;
                    rows.push((row_name.to_lowercase(), json!(reference), None));
                    made.push((key.clone(), key));
                }

                made.push((name.clone(), name.clone()));
                known.push(Known {
                    name,
                    frame: json!(frame_ref),
                    frame_id: None,
                    header: Some(json!(header_ref)),
                    bounds: (x, y, width, height),
                    rows,
                    enumeration,
                    color,
                });
            }
            "add_column" => {
                let table = name_arg(operation, "table").map_err(at)?;
                let line = operation
                    .get("line")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|line| !line.is_empty())
                    .ok_or_else(|| at(ToolError("line: missing (`name type [flags]`)".into())))?
                    .to_owned();
                let Some(at_table) = find(&known, &table, false) else {
                    return Err(at(ToolError(format!("There is no table named {table}."))));
                };
                let entry = &mut known[at_table];
                let (x, y, width, height) = entry.bounds;
                // At the table's foot: the layout reads the order from the rows' tops
                let mut row = base(
                    ROLE_COLUMN,
                    (
                        x + TABLE_PADDING,
                        y + height - TABLE_PADDING,
                        width - 2.0 * TABLE_PADDING,
                        ROW_HEIGHT,
                    ),
                    &line,
                );
                row.color = entry.color;
                let row_name = first_word(&line);
                let key = format!("{}.{}", entry.name, row_name);
                let reference = plan.add_brick(Some(&key), row, Some(entry.frame.clone()))?;
                entry
                    .rows
                    .push((row_name.to_lowercase(), json!(reference), None));
                entry.bounds.3 += ROW_HEIGHT;
                made.push((key.clone(), key));
            }
            "rename" => {
                let table = name_arg(operation, "table").map_err(at)?;
                let to = name_arg(operation, "to").map_err(at)?;
                let column = text_arg(operation, "column").map_err(at)?;
                let at_table = find(&known, &table, false)
                    .or_else(|| find(&known, &table, true))
                    .ok_or_else(|| at(ToolError(format!("There is no table named {table}."))))?;

                match column {
                    None => {
                        let Some(header) = known[at_table].header.clone() else {
                            return Err(at(ToolError(format!("{table} has no header."))));
                        };
                        update_text(&mut plan, &header, &format!("**{to}**")).map_err(at)?;
                        known[at_table].name = to;
                    }
                    Some(column) => {
                        let (_, row, id) = row_of(&known[at_table], &column).ok_or_else(|| {
                            at(ToolError(format!("{table} has no column {column}.")))
                        })?;
                        let Some(id) = id else {
                            return Err(at(ToolError(
                                "A row added in this call is renamed by adding it so.".into(),
                            )));
                        };
                        let Some(brick) = read_brick(connection, id)? else {
                            return Err(at(ToolError(format!("There is no brick {id}."))));
                        };
                        let rest: Vec<&str> = brick.text.split_whitespace().skip(1).collect();
                        let line = std::iter::once(to.as_str())
                            .chain(rest)
                            .collect::<Vec<_>>()
                            .join(" ");
                        update_text(&mut plan, &row, &line).map_err(at)?;
                    }
                }
            }
            "remove" => {
                let table = name_arg(operation, "table").map_err(at)?;
                let column = text_arg(operation, "column").map_err(at)?;
                let at_table = find(&known, &table, false)
                    .or_else(|| find(&known, &table, true))
                    .ok_or_else(|| at(ToolError(format!("There is no table named {table}."))))?;
                let entry = known[at_table].clone();
                let ids: Vec<i64> = match &column {
                    Some(column) => {
                        let (_, _, id) = row_of(&entry, column).ok_or_else(|| {
                            at(ToolError(format!("{table} has no column {column}.")))
                        })?;
                        vec![id.ok_or_else(|| {
                            at(ToolError("Remove what was added before this call.".into()))
                        })?]
                    }
                    None => {
                        let mut ids: Vec<i64> = entry.rows.iter().filter_map(|row| row.2).collect();
                        ids.extend(entry.header.as_ref().and_then(Value::as_i64));
                        ids.extend(entry.frame_id);
                        ids
                    }
                };

                for id in ids {
                    if let Some(brick) = read_brick(connection, id)? {
                        plan.touch.boxes.push(box_of(&brick));
                    }

                    // Its relations go with it: a relation is about two rows
                    let arrows: Vec<i64> = connection
                        .prepare_cached(
                            "SELECT id FROM arrow WHERE start_brick = ?1 OR end_brick = ?1",
                        )?
                        .query_map([id], |row| row.get(0))?
                        .collect::<Result<_, _>>()?;

                    for arrow in arrows {
                        plan.changes
                            .push(json!({ "kind": "arrow", "op": "delete", "id": arrow }));
                    }

                    plan.changes.push(json!({ "op": "delete", "id": id }));
                    plan.deleted += 1;
                }

                match column {
                    Some(column) => {
                        let lower = column.to_lowercase();
                        known[at_table].rows.retain(|row| row.0 != lower);
                    }
                    None => {
                        known.remove(at_table);
                    }
                }
            }
            "relate" => {
                let (from_table, from_column) = dotted(operation, "from").map_err(at)?;
                let (to_table, to_column) = dotted(operation, "to").map_err(at)?;
                let end = |table: &str, column: &str| -> Result<(Value, Bounds), ToolError> {
                    let at_table = find(&known, table, false)
                        .ok_or_else(|| ToolError(format!("There is no table named {table}.")))?;
                    let (_, row, _) = row_of(&known[at_table], column)
                        .ok_or_else(|| ToolError(format!("{table} has no column {column}.")))?;

                    Ok((row, known[at_table].bounds))
                };
                let (from, from_box) = end(&from_table, &from_column).map_err(at)?;
                let (to, to_box) = end(&to_table, &to_column).map_err(at)?;
                let optional = operation
                    .get("optional")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let one_to_one = match text_arg(operation, "cardinality").map_err(at)?.as_deref() {
                    None | Some("one_to_many" | "many_to_one") => false,
                    Some("one_to_one") => true,
                    Some("many_to_many") => {
                        return Err(at(ToolError(
                            "A relation is one to one or one to many: for many to many, add a join table with a column for each side and relate both.".into(),
                        )));
                    }
                    Some(other) => {
                        return Err(at(ToolError(format!(
                            "cardinality: \"{other}\" is not one_to_one nor one_to_many"
                        ))));
                    }
                };
                // Each end on the side of its row nearer the other table
                let (from_side, to_side) =
                    if from_box.0 + from_box.2 / 2.0 <= to_box.0 + to_box.2 / 2.0 {
                        ("right", "left")
                    } else {
                        ("left", "right")
                    };
                let start_head = match (one_to_one, optional) {
                    (true, true) => HEAD_ZERO_OR_ONE,
                    (true, false) => HEAD_ONE,
                    (false, true) => HEAD_ZERO_OR_MANY,
                    (false, false) => HEAD_ONE_OR_MANY,
                };
                let style = json!({ "fromSide": from_side, "toSide": to_side, "route": "elbow" });
                let key = format!("{from_table}.{from_column} -> {to_table}.{to_column}");
                plan.add_arrow(
                    connection,
                    &region,
                    Some(&key),
                    Target::Brick(from),
                    Target::Brick(to),
                    &style,
                )
                .map_err(at)?;

                // The heads say the cardinality, and the arrow is a relation
                if let Some(Value::Object(change)) = plan.changes.last_mut()
                    && let Some(Value::Object(arrow)) = change.get_mut("arrow")
                {
                    arrow.insert("startHead".into(), json!(start_head));
                    arrow.insert("endHead".into(), json!(HEAD_ONE));
                    arrow.insert("role".into(), json!(ROLE_RELATION));
                }

                made.push((key.clone(), key));
            }
            "group" => {
                let name = name_arg(operation, "name").map_err(at)?;
                let Some(tables) = operation.get("tables").and_then(Value::as_array) else {
                    return Err(at(ToolError("tables: not a list of tables' names".into())));
                };
                let mut boxes = Vec::new();
                let mut lowest: Option<u32> = None;

                for table in tables {
                    let table = table.as_str().unwrap_or_default();
                    let at_table = find(&known, table, false)
                        .or_else(|| find(&known, table, true))
                        .ok_or_else(|| {
                            at(ToolError(format!("There is no table named {table}.")))
                        })?;
                    boxes.push(known[at_table].bounds);

                    if let Some(id) = known[at_table].frame_id
                        && let Some(frame) = read_brick(connection, id)?
                    {
                        lowest = Some(lowest.map_or(frame.order.unwrap_or(0), |low: u32| {
                            low.min(frame.order.unwrap_or(0))
                        }));
                    }
                }

                if boxes.is_empty() {
                    return Err(at(ToolError("tables: name one at least".into())));
                }

                let color = match text_arg(operation, "color").map_err(at)? {
                    Some(color) => color_named(&color).map_err(at)?,
                    None => GROUP_COLOR,
                };
                let left = boxes.iter().map(|b| b.0).fold(f64::INFINITY, f64::min) - GROUP_MARGIN;
                let top = boxes.iter().map(|b| b.1).fold(f64::INFINITY, f64::min)
                    - GROUP_MARGIN
                    - GROUP_TITLE_ROOM;
                let right = boxes
                    .iter()
                    .map(|b| b.0 + b.2)
                    .fold(f64::NEG_INFINITY, f64::max)
                    + GROUP_MARGIN;
                let bottom = boxes
                    .iter()
                    .map(|b| b.1 + b.3)
                    .fold(f64::NEG_INFINITY, f64::max)
                    + GROUP_MARGIN;
                let mut group = base(ROLE_GROUP, (left, top, right - left, bottom - top), &name);
                group.shape = SHAPE_FRAME;
                group.fill = color;
                group.color = color;
                group.border = BORDER_THIN;
                group.text_size = 1;
                // Under its tables, so they are its contents (a frame holds the frames after it);
                // tables added in this call are made after it, so over it already
                group.order =
                    Some(lowest.map_or(ORDER_STEP, |low| low.saturating_sub(ORDER_STEP).max(1)));
                plan.add_brick(Some(&name), group, None)?;
                made.push((name.clone(), name));
            }
            "" => return Err(at(ToolError("op: missing".into()))),
            other => {
                return Err(at(ToolError(format!(
                    "op: \"{other}\" is not add_table, add_column, rename, remove, relate, add_enum nor group"
                ))));
            }
        }
    }

    let summary = format!(
        "Changed the database “{}” ({} operation{})",
        page.title,
        operations.len(),
        if operations.len() == 1 { "" } else { "s" }
    );
    let answer = run_plan(connection, &page, &region, plan, "edit_database", &summary)?;
    let ids = answer.get("ids").cloned().unwrap_or(Value::Null);
    let named: serde_json::Map<String, Value> = made
        .into_iter()
        .filter_map(|(name, key)| ids.get(&key).map(|id| (name, id.clone())))
        .collect();
    let problems = problems_of_page(connection, page.id)?.unwrap_or_default();

    Ok(json!({
        "page": page.id,
        "ids": named,
        "added": answer.get("added"),
        "changed": answer.get("changed"),
        "deleted": answer.get("deleted"),
        "problems": problems.iter().map(Problem::json).collect::<Vec<_>>(),
    }))
}

// A table or an enum by its name, case aside
fn find(known: &[Known], name: &str, enumeration: bool) -> Option<usize> {
    let lower = name.to_lowercase();

    known
        .iter()
        .position(|entry| entry.enumeration == enumeration && entry.name.to_lowercase() == lower)
}

// A row of a table by its column's name, case aside
fn row_of(entry: &Known, column: &str) -> Option<(String, Value, Option<i64>)> {
    let lower = column.to_lowercase();

    entry.rows.iter().find(|row| row.0 == lower).cloned()
}

// A row's text changed: an update of a saved brick, or of one added in this call
fn update_text(plan: &mut Plan, brick: &Value, text: &str) -> Result<(), ToolError> {
    match brick {
        Value::String(reference) => {
            for change in &mut plan.changes {
                if change.get("ref") == Some(brick)
                    && let Some(Value::Object(fields)) = change.get_mut("brick")
                {
                    fields.insert("text".into(), json!(text));
                    return Ok(());
                }
            }

            refuse(format!("Nothing was added as {reference}."))
        }
        id => {
            plan.changes
                .push(json!({ "op": "update", "id": id, "fields": { "text": text } }));
            plan.changed += 1;
            Ok(())
        }
    }
}

// A name argument: one word, as SQL names are
fn name_arg(args: &Value, name: &str) -> Result<String, ToolError> {
    let value = text_arg(args, name)?.unwrap_or_default();
    let value = value.trim();

    if value.is_empty() || value.contains(char::is_whitespace) || value.chars().count() > 100 {
        return refuse(format!("{name}: one word, as a table's or column's name"));
    }

    Ok(value.to_owned())
}

// The lines of a table's columns or of an enum's values
fn lines_arg(args: &Value, name: &str) -> Result<Vec<String>, ToolError> {
    let Some(list) = args.get(name).and_then(Value::as_array) else {
        return refuse(format!("{name}: not a list of lines"));
    };

    if list.len() > 200 {
        return refuse(format!("{name}: 200 at most"));
    }

    list.iter()
        .map(|line| match line.as_str().map(str::trim) {
            Some(line) if !line.is_empty() && !line.contains('\n') => Ok(line.to_owned()),
            _ => refuse(format!(
                "{name}: each a line of text, as `email text unique`"
            )),
        })
        .collect()
}

// A table's icon argument: a name of the icon library (`user`, `shopping-cart`…), none for the
// table's own; an enum takes none, its icon being a list
fn icon_arg(args: &Value, enumeration: bool) -> Result<String, ToolError> {
    let Some(icon) = text_arg(args, "icon")? else {
        return Ok(String::new());
    };
    let icon = icon.trim().to_owned();

    if enumeration {
        return refuse("icon: an enum's icon is a list, it takes none");
    }

    if !is_icon_name(&icon) {
        return refuse("icon: an icon library's name, as user, shopping-cart or credit-card");
    }

    Ok(icon)
}

// A "table.column" argument
fn dotted(args: &Value, name: &str) -> Result<(String, String), ToolError> {
    let value = text_arg(args, name)?.unwrap_or_default();

    match value.split_once('.') {
        Some((table, column)) if !table.is_empty() && !column.is_empty() => {
            Ok((table.to_owned(), column.to_owned()))
        }
        _ => refuse(format!("{name}: \"table.column\"")),
    }
}

// A column line's name: its first word
fn first_word(line: &str) -> String {
    line.split_whitespace()
        .next()
        .unwrap_or_default()
        .to_owned()
}
