// The agent journal (docs/specs/mcp.md, Key functionality 8): each write an agent makes is one
// step, kept in the project (agent_step), with what puts it back. The person sees the last steps
// in File › Agents and may undo the last one, provided nothing changed what it touched since:
// an agent writes in the person's documents, and the person's own Ctrl+Z stays theirs.
//
// A step's undo is JSON: the board's bricks and arrows as they were (changes in the page's own
// format, checked again when they are applied), the links of Play the step changed, as they were and
// as it left them (no field of a brick: written apart, play.rs), and the notebook's sections and pages
// to delete, rename or put back in their places.

use std::collections::{BTreeMap, BTreeSet};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::change::{BrickFields, BrickRef};
use applied_contracts::stroke::to_base64;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use super::board::save_changes_json_with;
use super::{ToolError, refuse};
use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::read_brick;
use crate::db::{DbError, board_version};
use crate::notebook::{
    delete_page, delete_section, notebook_json, read_page_settings, update_page, write_order,
};
use crate::play::{EVENTS, Link, Links, link_json, parse_link, put_link, read_links};
use crate::prefab_links::link_changed;
use crate::prefabs::{Parts, copy_root_of, link_again, part_rows};
use crate::store::arrow_json;

/// How many steps the journal keeps: the older ones are forgotten.
pub const STEPS_KEPT: i64 = 200;

/// How many steps File › Agents lists.
pub const STEPS_SHOWN: i64 = 20;

/// Recorder
///
/// Usage:  what a step does to the board, gathered while it runs: each brick and arrow it touches,
/// as it was before (None for one it created), the prefabs' copies among them: each brick's row
/// (brick, root, source, changed), which a deletion takes away; and the links of Play of each brick
/// it gives one, as they were.
#[derive(Default)]
pub struct Recorder {
    parts: BTreeMap<i64, [i64; 4]>,
    bricks: BTreeMap<i64, Option<BrickFields>>,
    arrows: BTreeMap<i64, Option<ArrowFields>>,
    links: BTreeMap<i64, Links>,
    from: i64,
}

impl Recorder {
    /// start
    ///
    /// Args:    connection: in the step's transaction, before it writes
    /// Returns: the recorder, knowing the last change's number before the step
    pub fn start(connection: &Connection) -> Result<Self, DbError> {
        Ok(Self {
            from: change_counter(connection)?,
            ..Self::default()
        })
    }

    /// touch_brick
    ///
    /// Args:    connection; id: a brick the step is about to change or delete
    /// Returns: once its state before the step is kept (the first time only)
    pub fn touch_brick(&mut self, connection: &Connection, id: i64) -> Result<(), DbError> {
        if !self.bricks.contains_key(&id)
            && let Some(brick) = read_brick(connection, id)?
        {
            self.bricks.insert(id, Some(brick));

            for row in part_rows(connection, id)? {
                self.parts.entry(row[0]).or_insert(row);
            }
        }

        Ok(())
    }

    /// touch_links
    ///
    /// Args:    connection; id: a brick whose links the step is about to write
    /// Returns: once its links before the step are kept (the first time only); none for a brick the
    ///          step made, which its undo deletes
    pub fn touch_links(&mut self, connection: &Connection, id: i64) -> Result<(), DbError> {
        if !self.links.contains_key(&id) && !matches!(self.bricks.get(&id), Some(None)) {
            self.links.insert(id, read_links(connection, id)?);
        }

        Ok(())
    }

    /// touch_arrow
    ///
    /// Args:    connection; id: an arrow the step is about to change or delete
    /// Returns: once its state before the step is kept (the first time only)
    pub fn touch_arrow(&mut self, connection: &Connection, id: i64) -> Result<(), DbError> {
        if !self.arrows.contains_key(&id)
            && let Some(arrow) = read_arrow(connection, id)?
        {
            self.arrows.insert(id, Some(arrow));
        }

        Ok(())
    }

    /// created_brick
    ///
    /// Args:    id: a brick the step created
    /// Returns: once it is kept as the step's own
    pub fn created_brick(&mut self, id: i64) {
        self.bricks.entry(id).or_insert(None);
    }

    /// created_arrow
    ///
    /// Args:    id: an arrow the step created
    /// Returns: once it is kept as the step's own
    pub fn created_arrow(&mut self, id: i64) {
        self.arrows.entry(id).or_insert(None);
    }

    /// before
    ///
    /// Args:    id: a brick's
    /// Returns: it as it was before the step, when the step touched it: none inside for one it made
    pub fn before(&self, id: i64) -> Option<Option<&BrickFields>> {
        self.bricks.get(&id).map(Option::as_ref)
    }

    /// is_empty
    ///
    /// Returns: whether the step touched no brick and no arrow
    pub fn is_empty(&self) -> bool {
        self.bricks.is_empty() && self.arrows.is_empty() && self.links.is_empty()
    }

    /// counts
    ///
    /// Returns: how many bricks and arrows the step touched
    pub fn counts(&self) -> (usize, usize) {
        (self.bricks.len(), self.arrows.len())
    }

    /// undo
    ///
    /// Args:    connection: in the step's transaction, once its changes are written
    /// Returns: what puts the board back: the board's version, the last change's number, the
    ///          bricks' and arrows' ids, the changes to apply (only the fields that differ), the
    ///          rows of the prefabs' copies it unlinked, and each link it changed: `{ brick, event,
    ///          was, left }`
    pub fn undo(&self, connection: &Connection) -> Result<Value, DbError> {
        let mut changes: Vec<Value> = Vec::new();
        // A brick the step deleted comes back under a reference its arrows name
        let recreated: BTreeSet<i64> = self
            .bricks
            .iter()
            .filter(|(id, before)| before.is_some() && !brick_exists(connection, **id))
            .map(|(id, _)| *id)
            .collect();
        let end_brick = |brick: Option<u64>| -> Value {
            match brick {
                Some(id) if recreated.contains(&(id as i64)) => json!(format!("b{id}")),
                Some(id) => json!(id),
                None => Value::Null,
            }
        };
        let arrow_value = |arrow: &ArrowFields| -> Value {
            let mut value = arrow_json(arrow);

            for end in ["start", "end"] {
                if let Some(fields) = value.get_mut(end).and_then(Value::as_object_mut) {
                    let brick = if end == "start" {
                        arrow.start.brick
                    } else {
                        arrow.end.brick
                    };
                    fields.insert("brick".into(), end_brick(brick));
                }
            }

            value
        };

        // A frame the step deleted comes back under a reference: what it held names it so
        let held = |mut fields: Value, brick: &BrickFields| -> Value {
            if let Some(parent) = brick.parent_id()
                && recreated.contains(&(parent as i64))
                && let Some(record) = fields.as_object_mut()
            {
                record.insert("parent".into(), json!(format!("b{parent}")));
            }

            fields
        };

        // The arrows the step made go first, so no brick goes with an arrow on it
        for (id, before) in &self.arrows {
            if before.is_none() && read_arrow(connection, *id)?.is_some() {
                changes.push(json!({ "kind": "arrow", "op": "delete", "id": id }));
            }
        }

        for (id, before) in &self.bricks {
            match before {
                Some(brick) if recreated.contains(id) => {
                    changes.push(json!({
                        "op": "create",
                        "ref": format!("b{id}"),
                        "brick": held(brick_json(brick), brick),
                    }));
                }
                Some(brick) => {
                    if let Some(now) = read_brick(connection, *id)? {
                        let fields = held(Value::Object(brick_difference(&now, brick)), brick);

                        if fields.as_object().is_some_and(|fields| !fields.is_empty()) {
                            changes.push(json!({ "op": "update", "id": id, "fields": fields }));
                        }
                    }
                }
                None => {}
            }
        }

        for (id, before) in &self.arrows {
            let Some(arrow) = before else {
                continue;
            };

            match read_arrow(connection, *id)? {
                Some(now) => {
                    if now != *arrow {
                        let mut fields = arrow_value(arrow);

                        if let Some(record) = fields.as_object_mut() {
                            record.remove("groups");

                            // What it had not and may have now: back to its value for none
                            for name in ["lineWidth", "textPx", "lineHeight"] {
                                record.entry(name).or_insert(json!(0));
                            }

                            record.entry("dotted").or_insert(json!(false));
                            record.entry("order").or_insert(Value::Null);
                            record.entry("hidden").or_insert(json!(false));
                            record.entry("name").or_insert(json!(""));
                            record.entry("definition").or_insert(json!(""));
                        }

                        changes.push(json!({
                            "kind": "arrow", "op": "update", "id": id, "fields": fields,
                        }));
                    }
                }
                None => changes.push(json!({
                    "kind": "arrow", "op": "create", "ref": format!("a{id}"),
                    "arrow": arrow_value(arrow),
                })),
            }
        }

        for (id, before) in &self.bricks {
            if before.is_none() && brick_exists(connection, *id) {
                changes.push(json!({ "op": "delete", "id": id }));
            }
        }

        // The copies' bricks that are none any more
        let mut parts: Vec<[i64; 4]> = Vec::new();

        for (id, row) in &self.parts {
            if copy_root_of(connection, *id)?.is_none() {
                parts.push(*row);
            }
        }

        // The links it changed, as they were and as it left them
        let mut links: Vec<Value> = Vec::new();

        for (id, was) in &self.links {
            let left = read_links(connection, *id)?;

            for (event, name) in EVENTS.iter().enumerate() {
                if was[event] != left[event] {
                    links.push(json!({
                        "brick": id,
                        "event": name,
                        "was": was[event].as_ref().map_or(Value::Null, link_json),
                        "left": left[event].as_ref().map_or(Value::Null, link_json),
                    }));
                }
            }
        }

        Ok(json!({
            "version": board_version(connection)?,
            "from": self.from,
            "after": change_counter(connection)?,
            "bricks": self.bricks.keys().collect::<Vec<_>>(),
            "arrows": self.arrows.keys().collect::<Vec<_>>(),
            "changes": changes,
            "parts": parts,
            "links": links,
        }))
    }
}

/// read_arrow
///
/// Args:    connection; id: an arrow's
/// Returns: its stored values, None when there is no such arrow
pub fn read_arrow(connection: &Connection, id: i64) -> Result<Option<ArrowFields>, DbError> {
    Ok(connection
        .query_row(
            &format!("SELECT {ARROW_COLUMNS} FROM arrow WHERE id = ?1"),
            [id],
            |row| fields_of(row, 0),
        )
        .optional()?)
}

fn brick_exists(connection: &Connection, id: i64) -> bool {
    connection
        .query_row("SELECT 1 FROM brick WHERE id = ?1", [id], |_| Ok(()))
        .optional()
        .ok()
        .flatten()
        .is_some()
}

/// change_counter
///
/// Args:    connection
/// Returns: the last change's number given, bricks and arrows alike (one counter numbers both)
pub fn change_counter(connection: &Connection) -> Result<i64, DbError> {
    Ok(connection
        .query_row(
            "SELECT value FROM meta WHERE key = 'change_seq'",
            [],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(0))
}

/// brick_json
///
/// Args:    brick: a brick's values
/// Returns: them as a change creating it carries them (the page's format)
pub fn brick_json(brick: &BrickFields) -> Value {
    let mut value = json!({
        "x": brick.x,
        "y": brick.y,
        "width": brick.width,
        "height": brick.height,
        "fill": brick.fill,
        "border": brick.border,
        "dashed": brick.dashed,
        "text": brick.text,
        "textSize": brick.text_size,
        "align": brick.align,
        "shape": brick.shape,
        "color": brick.color,
        "handSized": brick.hand_sized,
        "groups": brick.groups,
        "angle": brick.angle,
        "locked": brick.locked,
    });

    if let Some(record) = value.as_object_mut() {
        if !brick.points.is_empty() {
            record.insert("points".into(), json!(to_base64(&brick.points)));
        }

        if !brick.image.is_empty() {
            record.insert("image".into(), json!(brick.image));
        }

        if let Some(order) = brick.order {
            record.insert("order".into(), json!(order));
        }

        if let Some(inside) = brick.inside.filter(|&inside| inside != 0) {
            record.insert("inside".into(), json!(inside));
            record.insert(
                "insideScale".into(),
                json!(f64::from(brick.inside_scale.unwrap_or(1.0))),
            );
        }

        if let Some(layout) = brick.layout.filter(|&layout| layout != 0) {
            record.insert("layout".into(), json!(layout));
        }

        if let Some(look) = brick.look.filter(|&look| look != 0) {
            record.insert("look".into(), json!(look));
        }

        if brick.rich == Some(true) {
            record.insert("rich".into(), json!(true));
        }

        // The POCs' values only when they are not today's (docs/specs/figma-like-pocs.md), as the
        // width and the size of its own (docs/specs/free-values.md)
        for (name, given) in [
            ("borderWidth", u32::from(brick.border_width)),
            ("textPx", u32::from(brick.text_px)),
            ("font", u32::from(brick.font)),
            ("lineHeight", u32::from(brick.line_height)),
            ("shadow", brick.shadow),
            ("sizing", u32::from(brick.sizing)),
            ("imageFit", u32::from(brick.image_fit)),
        ] {
            if given != 0 {
                record.insert(name.into(), json!(given));
            }
        }

        if brick.dotted {
            record.insert("dotted".into(), json!(true));
        }

        // Its border's own colour (docs/specs/stroke-colour.md)
        if let Some(color) = brick.stroke_color {
            record.insert("strokeColor".into(), json!(color));
        }

        // The frame it is in (docs/specs/layouts-without-limits.md)
        match &brick.parent {
            BrickRef::None => {}
            BrickRef::Id(parent) => {
                record.insert("parent".into(), json!(parent));
            }
            BrickRef::Ref(parent) => {
                record.insert("parent".into(), json!(parent));
            }
        }

        if brick.absolute {
            record.insert("absolute".into(), json!(true));
        }

        if brick.clip {
            record.insert("clip".into(), json!(true));
        }

        if brick.hidden {
            record.insert("hidden".into(), json!(true));
        }

        if !brick.name.is_empty() {
            record.insert("name".into(), json!(brick.name));
        }

        if !brick.layout_more.is_empty() {
            record.insert("layoutMore".into(), json!(brick.layout_more));
        }

        if !brick.style_more.is_empty() {
            record.insert("styleMore".into(), json!(brick.style_more));
        }

        if !brick.definition.is_empty() {
            record.insert("definition".into(), json!(brick.definition));
        }
    }

    value
}

/// brick_difference
///
/// Args:    now, before: two states of a brick
/// Returns: the fields of `before` that differ from `now`, as an update carries them: what turns
///          the first into the second
pub fn brick_difference(now: &BrickFields, before: &BrickFields) -> Map<String, Value> {
    let full = brick_json(before);
    let current = brick_json(now);
    let mut fields = Map::new();

    if let (Some(full), Some(current)) = (full.as_object(), current.as_object()) {
        for (name, value) in full {
            if current.get(name) != Some(value) {
                fields.insert(name.clone(), value.clone());
            }
        }

        // A field the brick has now and had not: back to its value for none
        for name in current.keys() {
            if !full.contains_key(name) {
                let none = match name.as_str() {
                    "points" | "image" => json!(""),
                    "inside" | "layout" | "look" | "borderWidth" | "textPx" | "font"
                    | "lineHeight" | "shadow" | "sizing" | "imageFit" => json!(0),
                    "insideScale" => json!(1),
                    "layoutMore" | "name" | "styleMore" | "definition" => json!(""),
                    "rich" | "dotted" | "absolute" | "clip" | "hidden" => json!(false),
                    "strokeColor" | "parent" => Value::Null,
                    _ => continue,
                };
                fields.insert(name.clone(), none);
            }
        }
    }

    fields
}

/// record
///
/// Args:    connection: in the step's transaction; tool: the tool's name; page: the page it
///          worked on, if one; summary: one line saying what it did; undo: what puts it back
/// Returns: the step's id, the journal kept to STEPS_KEPT steps
pub fn record(
    connection: &Connection,
    tool: &str,
    page: Option<i64>,
    summary: &str,
    undo: &Value,
) -> Result<i64, DbError> {
    connection.execute(
        "INSERT INTO agent_step (tool, page, summary, undo) VALUES (?1, ?2, ?3, ?4)",
        params![tool, page, summary, undo.to_string()],
    )?;
    let id = connection.last_insert_rowid();
    connection.execute("DELETE FROM agent_step WHERE id <= ?1", [id - STEPS_KEPT])?;

    Ok(id)
}

/// steps
///
/// Args:    connection
/// Returns: the last STEPS_SHOWN steps, the latest first: `{ id, at, tool, page, summary,
///          undone }`
pub fn steps(connection: &Connection) -> Result<Value, DbError> {
    let steps: Vec<Value> = connection
        .prepare(
            "SELECT id, at, tool, page, summary, undone FROM agent_step ORDER BY id DESC LIMIT ?1",
        )?
        .query_map([STEPS_SHOWN], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "at": row.get::<_, String>(1)?,
                "tool": row.get::<_, String>(2)?,
                "page": row.get::<_, Option<i64>>(3)?,
                "summary": row.get::<_, String>(4)?,
                "undone": row.get::<_, i64>(5)? != 0,
            }))
        })?
        .collect::<Result<_, _>>()?;

    Ok(json!(steps))
}

/// Undone
///
/// Usage:  what undoing the last step did: its summary, and whether it changed the board (the
/// baker is then told).
pub struct Undone {
    pub summary: String,
    pub board: bool,
}

/// undo_last
///
/// Args:    connection: the writer
/// Returns: the last step not undone, undone; a refusal saying what is in the way when what it
///          touched changed since, or when there is none
pub fn undo_last(connection: &Connection) -> Result<Undone, ToolError> {
    let transaction = connection.unchecked_transaction()?;
    let last: Option<(i64, String, String)> = transaction
        .query_row(
            "SELECT id, summary, undo FROM agent_step WHERE undone = 0 ORDER BY id DESC LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let Some((id, summary, undo)) = last else {
        return refuse("No agent change to undo.");
    };
    let undo: Value = serde_json::from_str(&undo).unwrap_or(Value::Null);
    let mut board = false;
    let undo_from = change_counter(&transaction)?;
    super::formulas::blocks_left(&transaction, &undo)?;

    if let Some(state) = undo.get("board").filter(|state| !state.is_null()) {
        undo_board(&transaction, id, state)?;
        board = true;
    }

    board |= super::formulas::undo_blocks(&transaction, &undo)?;

    for page in undo
        .get("pages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        undo_page(&transaction, page)?;
    }

    super::remarks::undo_remarks(&transaction, &undo)?;

    let undo_to = change_counter(&transaction)?;
    // A page's name given back is written on its cards
    board |= undo_to != undo_from;
    transaction.execute(
        "UPDATE agent_step SET undone = 1, undo_from = ?2, undo_to = ?3 WHERE id = ?1",
        params![id, undo_from, undo_to],
    )?;
    transaction.commit()?;

    Ok(Undone { summary, board })
}

// The board put back as a step left it, provided nothing touched its bricks and arrows since but
// the later agent steps, all undone (their writes and their undos' writes)
fn undo_board(connection: &Connection, step: i64, state: &Value) -> Result<(), ToolError> {
    let version = state.get("version").and_then(Value::as_i64);

    if board_version(connection)? != version {
        return refuse("The board was replaced since: this change cannot be undone.");
    }

    let after = state.get("after").and_then(Value::as_i64).unwrap_or(0);
    let ids = |name: &str| -> Vec<i64> {
        state
            .get(name)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_i64)
            .collect()
    };
    // The changes' numbers the later steps wrote, and their undos
    let mut agents: Vec<(i64, i64)> = Vec::new();
    let mut later = connection
        .prepare("SELECT undo, undo_from, undo_to FROM agent_step WHERE id > ?1 AND undone = 1")?;
    let rows = later.query_map([step], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<i64>>(1)?,
            row.get::<_, Option<i64>>(2)?,
        ))
    })?;

    for row in rows {
        let (undo, undo_from, undo_to) = row?;
        let undo: Value = serde_json::from_str(&undo).unwrap_or(Value::Null);

        for (from, to) in [("/board/from", "/board/after"), ("/wrote/0", "/wrote/1")] {
            if let (Some(from), Some(to)) = (
                undo.pointer(from).and_then(Value::as_i64),
                undo.pointer(to).and_then(Value::as_i64),
            ) {
                agents.push((from, to));
            }
        }

        if let (Some(from), Some(to)) = (undo_from, undo_to) {
            agents.push((from, to));
        }
    }

    let by_agents = |seq: i64| agents.iter().any(|(from, to)| seq > *from && seq <= *to);

    for (table, column, list) in [
        ("brick_change", "brick_id", ids("bricks")),
        ("arrow_change", "arrow_id", ids("arrows")),
    ] {
        for chunk in list.chunks(500) {
            let marks = vec!["?"; chunk.len()].join(", ");
            let mut values: Vec<i64> = vec![after];
            values.extend(chunk);
            let mut statement = connection.prepare(&format!(
                "SELECT seq FROM {table} WHERE seq > ?1 AND {column} IN ({marks})"
            ))?;
            let seqs: Vec<i64> = statement
                .query_map(rusqlite::params_from_iter(values.iter()), |row| row.get(0))?
                .collect::<Result<_, _>>()?;

            if seqs.into_iter().any(|seq| !by_agents(seq)) {
                return refuse(
                    "What this agent change drew was changed since: undo or remove it by hand.",
                );
            }
        }
    }

    // The links it changed: each as the step left it, or a later step since undone left it
    let step_links: Vec<StepLink> = state
        .get("links")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(StepLink::of)
        .collect();

    for link in &step_links {
        if read_links(connection, link.brick)?[link.event] != link.left {
            return refuse(
                "A link of Play this agent change set was changed since: undo or change it by hand.",
            );
        }
    }

    let changes: Vec<Value> = state
        .get("changes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // The bricks the undo makes again, by the ids they had
    let mut made: BTreeMap<i64, i64> = BTreeMap::new();

    // A brick the step deleted is made again under the reference that says its id (Recorder::undo):
    // its links of Play are still there to take, and what led to it leads to it again
    let links = changes
        .iter()
        .filter(|change| change.get("op").and_then(Value::as_str) == Some("create"))
        .filter(|change| change.get("kind").and_then(Value::as_str) != Some("arrow"))
        .filter_map(|change| {
            let reference = change.get("ref")?.as_str()?;
            Some((
                reference.to_owned(),
                reference.strip_prefix('b')?.parse().ok()?,
            ))
        })
        .collect();

    if !changes.is_empty() {
        let parts = Parts {
            links,
            ..Parts::default()
        };
        let saved = save_changes_json_with(connection, None, changes, &parts)?;

        // A copy deleted is a copy again, its bricks under their new ids
        made = saved
            .ids
            .iter()
            .filter_map(|(reference, id)| Some((reference.strip_prefix('b')?.parse().ok()?, *id)))
            .collect();
        let now = |id: i64| made.get(&id).copied().unwrap_or(id);
        let rows: Vec<[i64; 4]> = state
            .get("parts")
            .and_then(|rows| serde_json::from_value::<Vec<[i64; 4]>>(rows.clone()).ok())
            .unwrap_or_default()
            .into_iter()
            .map(|[brick, root, source, changed]| [now(brick), now(root), now(source), changed])
            .collect();
        link_again(connection, &rows)?;
    }

    // Each link as it was, written as a person's is (an original's carried to its copies, a copy's
    // marked or no longer), on the brick and to the frame as they are now
    let now = |id: i64| made.get(&id).copied().unwrap_or(id);

    for link in step_links {
        let brick = now(link.brick);

        if !brick_exists(connection, brick) {
            continue;
        }

        let was = link.was.map(|mut was| {
            if was.action == "screen" || was.action == "overlay" {
                was.target = was.target.map(now);
            }

            was
        });
        put_link(connection, brick, link.event as i64, was.as_ref())?;
        link_changed(connection, brick, link.event as i64)?;
    }

    Ok(())
}

// A link a step changed: its brick, its event (an index of EVENTS), as it was and as the step left it
struct StepLink {
    brick: i64,
    event: usize,
    was: Option<Link>,
    left: Option<Link>,
}

impl StepLink {
    // Read from the step's undo; None for one that does not read
    fn of(value: &Value) -> Option<Self> {
        let event = EVENTS
            .iter()
            .position(|name| value.get("event").and_then(Value::as_str) == Some(name))?;
        let link = |name: &str| parse_link(value.get(name).unwrap_or(&Value::Null)).ok();

        Some(Self {
            brick: value.get("brick")?.as_i64()?,
            event,
            was: link("was")?,
            left: link("left")?,
        })
    }
}

// A section or a page put back: deleted when the step made it (and it holds nothing since),
// renamed back, or its old arrangement written again
fn undo_page(connection: &Connection, page: &Value) -> Result<(), ToolError> {
    let op = page.get("op").and_then(Value::as_str).unwrap_or("");
    let id = page.get("id").and_then(Value::as_i64).unwrap_or(0);

    let outcome = match op {
        "delete_page" => {
            if page_holds_work(connection, id)? {
                return refuse(format!(
                    "Page {id} holds work since it was made: delete it by hand if it should go."
                ));
            }

            delete_page(connection, id)?
        }
        "delete_section" => {
            let pages: i64 = connection.query_row(
                "SELECT count(*) FROM page WHERE section = ?1",
                [id],
                |row| row.get(0),
            )?;

            if pages > 0 {
                return refuse(format!(
                    "Section {id} holds pages since it was made: delete it by hand if it should go."
                ));
            }

            delete_section(connection, id)?
        }
        "rename_page" => {
            let now: Option<String> = connection
                .query_row("SELECT title FROM page WHERE id = ?1", [id], |row| {
                    row.get(0)
                })
                .optional()?;

            if now.as_deref() != page.get("now").and_then(Value::as_str) {
                return refuse(format!("Page {id} was renamed since."));
            }

            update_page(
                connection,
                id,
                &json!({ "title": page.get("title").cloned().unwrap_or(Value::Null) }),
            )?
        }
        "page_style" => {
            let settings = read_page_settings(connection, id)?;
            let set = page.get("now").and_then(Value::as_object);

            if set.is_some_and(|set| {
                set.iter()
                    .any(|(name, value)| settings.get(name) != Some(value))
            }) {
                let what = match set.is_some_and(|set| set.contains_key("database")) {
                    true => "roles, functions, schemas or extensions were",
                    false => "style was",
                };
                return refuse(format!("Page {id}'s {what} changed since."));
            }

            update_page(connection, id, page.get("settings").unwrap_or(&Value::Null))?
        }
        "order" => {
            if order_of(connection)? != page.get("now").cloned().unwrap_or(Value::Null) {
                return refuse("The notebook's pages were moved since.");
            }

            write_order(connection, page.get("order").unwrap_or(&Value::Null))?
        }
        _ => return Ok(()),
    };

    match outcome {
        Ok(_) => Ok(()),
        Err(refused) => refuse(refused.message),
    }
}

// Whether a page holds what a person or another step put in it: bricks in its region
fn page_holds_work(connection: &Connection, id: i64) -> Result<bool, DbError> {
    let found: Option<i64> = connection
        .query_row("SELECT region FROM page WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()?;
    let Some(region) = found else {
        return Ok(false);
    };

    let region = super::Region::of(region.clamp(0, i64::from(u32::MAX)) as u32);
    let count: i64 = connection.query_row(
        "SELECT count(*) FROM brick WHERE x >= ?1 AND x < ?2 AND y >= ?3 AND y < ?4",
        params![region.min.0, region.max.0, region.min.1, region.max.1],
        |row| row.get(0),
    )?;

    Ok(count > 0)
}

/// order_of
///
/// Args:    connection
/// Returns: the notebook's arrangement as write_order takes it: each section's id and parent (the
///          folder it lies in, docs/specs/page-tree-nesting.md), and each page's id, section and
///          parent, in their order
pub fn order_of(connection: &Connection) -> Result<Value, DbError> {
    let notebook = notebook_json(connection)?;
    let sections: Vec<Value> = notebook
        .get("sections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|section| json!({ "id": section.get("id"), "parent": section.get("parent") }))
        .collect();
    let pages: Vec<Value> = notebook
        .get("pages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|page| {
            json!({
                "id": page.get("id"),
                "section": page.get("section"),
                "parent": page.get("parent"),
            })
        })
        .collect();

    Ok(json!({ "sections": sections, "pages": pages }))
}
