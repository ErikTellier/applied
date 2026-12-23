// The gallery's pages drawn step by step (gallery.rs), as an agent draws one: each step is a call of the
// MCP's own tools (edit_whiteboard, edit_database, make_prefab, place_page_card), read from a page's file in gallery/
// with the bricks named by keys instead of ids. A key given by a step is known to the steps after it, and
// `"choose-dates/Label"` is the brick named Label within the copy (or the original) `choose-dates`,
// found by reading that copy opened. What no tool does is asked of the server's own functions: pencil
// strokes, locks and groups, the variants of a prefab, the screen a page's Play starts from, a formula
// among the words of a text, and the parts a block shows. The check sheets are placed by gallery_sheets.rs.

use std::collections::{BTreeMap, HashMap};

use applied_contracts::change::parse_changes;
use applied_contracts::stroke::{MAX_STROKE_POINTS, STROKE_FORMAT, STROKE_HIGHLIGHTER, STROKE_PEN};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::agents::board::{edit_whiteboard, place_page_card, read_whiteboard};
use crate::agents::database::edit_database_tool;
use crate::agents::formulas::with_formulas;
use crate::agents::prefab_tools::make_prefab_tool;
use crate::agents::variables::with_variables;
use crate::agents::{Region, ToolError, page_of};
use crate::blocks::set_blocks;
use crate::changes::{apply_changes, read_brick};
use crate::db::DbError;
use crate::gallery_sheets::sheet_changes;
use crate::play::write_start;
use crate::prefabs::{add_variant, prefab_named, set_properties};
use crate::variables::variable_named;

// The fields of a change that name a brick, when they hold a string
const NAMING: [&str; 4] = ["id", "frame", "from", "to"];

/// Drawing
///
/// Usage:  a page being drawn: Drawing::new(connection, page), then draw(step) for each, in turn,
/// and start(key) for the screen its Play starts from.
pub struct Drawing<'a> {
    connection: &'a Connection,
    page: i64,
    ids: HashMap<String, i64>,
    opened: HashMap<String, HashMap<String, i64>>,
}

impl<'a> Drawing<'a> {
    pub fn new(connection: &'a Connection, page: i64) -> Self {
        Self {
            connection,
            page,
            ids: HashMap::new(),
            opened: HashMap::new(),
        }
    }

    /// draw
    ///
    /// Args:    step: `{ tool, ... }`, the tool's arguments without the page, its bricks named by
    ///          keys
    /// Returns: once it is drawn, the keys it gives known; the tool's refusal otherwise
    pub fn draw(&mut self, step: &Value) -> Result<(), ToolError> {
        match step["tool"].as_str() {
            Some("edit_whiteboard") => {
                self.edit(step["changes"].as_array().cloned().unwrap_or_default())?;
            }
            Some("edit_database") => {
                let args = json!({ "page": self.page, "changes": step["changes"] });
                edit_database_tool(self.connection, &args)?;
            }
            Some("make_prefab") => {
                let mut args = step.clone();
                args["page"] = json!(self.page);
                args["ids"] = step["ids"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|key| self.id(key.as_str().unwrap_or("")).map(Value::from))
                    .collect::<Result<_, _>>()?;
                make_prefab_tool(self.connection, &args)?;
            }
            Some("check_sheet") => {
                let (changes, strokes) = sheet_changes(step)?;
                self.edit(changes)?;
                self.strokes(&json!({ "strokes": strokes }))?;
            }
            Some("place_cards") => self.cards(step)?,
            Some("draw_strokes") => self.strokes(step)?,
            Some("set_fields") => self.fields(step)?,
            Some("add_variants") => self.variants(step)?,
            Some("write_texts") => self.texts(step)?,
            _ => return Err(ToolError(format!("no such step: {}", step["tool"]))),
        }

        Ok(())
    }

    /// start
    ///
    /// Args:    key: a screen's
    /// Returns: once the page's Play starts from it
    pub fn start(&mut self, key: &str) -> Result<(), DbError> {
        let screen = self
            .id(key)
            .map_err(|error| DbError::from(error.0.clone()))?;

        write_start(self.connection, self.page, screen)
    }

    fn edit(&mut self, mut changes: Vec<Value>) -> Result<(), ToolError> {
        // What a press opens may be added after the brick pressed, so the links are given last
        let mut links = Vec::new();
        let mut faces = Vec::new();
        // All at once when one says what it shows: they read one another
        let chosen = changes.iter().any(|change| change.get("shown").is_some());

        for (index, change) in changes.iter_mut().enumerate() {
            if chosen && let Some(face) = self.face(change, index)? {
                faces.push(face);
            }

            if change["op"] == json!("add")
                && let Some(link) = change.as_object_mut().and_then(|one| one.remove("link"))
            {
                if change["key"].is_null() {
                    change["key"] = json!(format!("pressed-{}-{index}", self.ids.len()));
                }

                links.push(json!({ "op": "update", "id": change["key"], "link": link }));
            }

            for name in NAMING {
                if let Some(value) = change.get_mut(name) {
                    self.name(value)?;
                }
            }

            for (_, link) in change
                .get_mut("link")
                .and_then(Value::as_object_mut)
                .into_iter()
                .flatten()
            {
                if let Some(target) = link.get_mut("target") {
                    self.name(target)?;
                }
            }
        }

        let args = json!({ "page": self.page, "changes": changes });
        let drawn = with_formulas(
            self.connection,
            "edit_whiteboard",
            &args,
            |connection, args| with_variables(connection, "edit_whiteboard", args, edit_whiteboard),
        )?;

        for (key, id) in drawn["ids"].as_object().into_iter().flatten() {
            self.ids.extend(id.as_i64().map(|id| (key.clone(), id)));
        }

        if !faces.is_empty() {
            for face in &mut faces {
                self.name(&mut face["brick"])?;
            }

            set_blocks(self.connection, &json!({ "blocks": faces }))?;
        }

        if links.is_empty() {
            return Ok(());
        }

        self.edit(links)
    }

    // What a box calculates, taken out of the change that adds it, for no tool chooses what it shows of it:
    // `shown`, the parts of its line, added (blocks.rs), and `show`, a line of a variables page put on the
    // board, with its section. Set with its formula, so that the box is as large as what is seen of it
    fn face(&self, change: &mut Value, index: usize) -> Result<Option<Value>, ToolError> {
        if change["op"] != json!("add")
            || !["formula", "value", "show"]
                .iter()
                .any(|field| change.get(*field).is_some())
        {
            return Ok(None);
        }

        if change["key"].is_null() {
            change["key"] = json!(format!("shown-{}-{index}", self.ids.len()));
        }

        let mut face = json!({ "brick": change["key"] });

        if let Some(one) = change.as_object_mut() {
            for field in ["name", "unit", "shown", "written"] {
                if let Some(value) = one.remove(field) {
                    face[field] = value;
                }
            }

            if let Some(typed) = one.remove("formula").or_else(|| one.remove("value")) {
                let typed = typed.as_str().map_or(typed.to_string(), str::to_owned);
                face["input"] = json!(format!("= {typed}"));
            }

            if let Some(name) = one.remove("show").as_ref().and_then(Value::as_str) {
                let line = variable_named(self.connection, name)?
                    .ok_or_else(|| ToolError(format!("no line {name}")))?;
                face["show"] = json!(line.id);
            }
        }

        Ok(Some(face))
    }

    // A key of an earlier step replaced by its brick's id; one of this very call left to the tool
    fn name(&mut self, value: &mut Value) -> Result<(), ToolError> {
        if let Some(key) = value.as_str().map(str::to_owned)
            && (key.contains('/') || self.ids.contains_key(&key))
        {
            *value = json!(self.id(&key)?);
        }

        Ok(())
    }

    /// id
    ///
    /// Args:    key: a brick's, or `holder/part`
    /// Returns: the brick's id; refused when no step gave the key
    pub fn id(&mut self, key: &str) -> Result<i64, ToolError> {
        if let Some(id) = self.ids.get(key) {
            return Ok(*id);
        }

        let Some((holder, part)) = key.split_once('/') else {
            return Err(ToolError(format!("no brick under the key {key}")));
        };

        if !self.opened.contains_key(holder) {
            let parts = self.open(holder)?;
            self.opened.insert(holder.to_owned(), parts);
        }

        self.opened[holder]
            .get(part)
            .copied()
            .ok_or_else(|| ToolError(format!("{holder} holds no {part}")))
    }

    // What a copy or an original holds, by name
    fn open(&self, holder: &str) -> Result<HashMap<String, i64>, ToolError> {
        let Some(frame) = self.ids.get(holder) else {
            return Err(ToolError(format!("no brick under the key {holder}")));
        };
        let read = read_whiteboard(
            self.connection,
            &json!({ "page": self.page, "frame": frame, "open": true }),
        )?;

        Ok(read["bricks"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|brick| {
                // A frame's name is its title
                let name = brick["name"].as_str().or(brick["text"].as_str())?;
                Some((name.to_owned(), brick["id"].as_i64()?))
            })
            .collect())
    }

    // Texts written piece by piece, the words as they are and each formula as a person types it: one may
    // read those before it, so the text holds each before the next is made
    fn texts(&mut self, step: &Value) -> Result<(), ToolError> {
        for given in step["texts"].as_array().into_iter().flatten() {
            let brick = self.id(given["id"].as_str().unwrap_or(""))?;
            let mut text = String::new();

            for part in given["parts"].as_array().into_iter().flatten() {
                if let Some(words) = part.as_str() {
                    text.push_str(words);
                } else {
                    let mut body = part.clone();
                    body["page"] = json!(self.page);
                    let made = crate::text_formulas::make(self.connection, &body)?;
                    text.push_str(made["text"].as_str().unwrap_or(""));
                }

                let changes = parse_changes(&json!({ "changes": [
                    { "op": "update", "id": brick, "fields": { "text": text, "rich": true } }
                ] }))
                .map_err(|error| ToolError(error.0))?;
                apply_changes(self.connection, &changes)?;
            }
        }

        Ok(())
    }

    // Cards of other pages, at the size and with the words given
    fn cards(&mut self, step: &Value) -> Result<(), ToolError> {
        for card in step["cards"].as_array().into_iter().flatten() {
            let made = place_page_card(
                self.connection,
                &json!({ "page": self.page, "card": card["card"], "x": card["x"], "y": card["y"] }),
            )?;
            let id = made["ids"]["card"]
                .as_i64()
                .ok_or_else(|| ToolError(format!("no card of {}", card["card"])))?;

            if let Some(key) = card["key"].as_str() {
                self.ids.insert(key.to_owned(), id);
            }

            if card["fields"].is_object() {
                self.change(json!({ "op": "update", "id": id, "fields": card["fields"] }))?;
            }
        }

        Ok(())
    }

    // Lines drawn by hand: each a smooth curve through the few points given, the pen's pressure easing in
    // and out
    fn strokes(&mut self, step: &Value) -> Result<(), ToolError> {
        let region = page_of(self.connection, self.page)?.region;
        let origin = Region::of(region).origin;
        let mut coloured = Vec::new();

        for stroke in step["strokes"].as_array().into_iter().flatten() {
            let points = through(&points_of(&stroke["points"]));
            let (mut left, mut top) = (f64::MAX, f64::MAX);
            let (mut right, mut bottom) = (f64::MIN, f64::MIN);

            for &(x, y) in &points {
                (left, top) = (left.min(x), top.min(y));
                (right, bottom) = (right.max(x), bottom.max(y));
            }

            let (width, height) = ((right - left).max(1.0), (bottom - top).max(1.0));
            let kind = if stroke["highlighter"] == json!(true) {
                STROKE_HIGHLIGHTER
            } else {
                STROKE_PEN
            };
            let line = stroke["width"].as_u64().unwrap_or(1) as u8;
            let mut bytes = vec![STROKE_FORMAT, line, kind, 0];
            let unit = |value: f64| (value * 65_535.0).round().clamp(0.0, 65_535.0) as u16;

            for (at, &(x, y)) in points.iter().enumerate() {
                let along = at as f64 / (points.len() - 1).max(1) as f64;
                let pressure = 170.0 + 85.0 * (along * std::f64::consts::PI).sin();
                bytes.extend_from_slice(&unit((x - left) / width).to_le_bytes());
                bytes.extend_from_slice(&unit((y - top) / height).to_le_bytes());
                bytes.push(pressure as u8);
            }

            let id = self.change(json!({ "op": "create", "ref": "n1", "brick": {
                "x": origin.0 + left, "y": origin.1 + top, "width": width, "height": height,
                "fill": 0, "border": 0, "dashed": false, "text": "", "textSize": 0,
                "shape": applied_contracts::brick::SHAPE_STROKE,
                "points": STANDARD.encode(&bytes),
            } }))?;

            if let (Some(key), Some(id)) = (stroke["key"].as_str(), id) {
                self.ids.insert(key.to_owned(), id);
            }

            coloured.push(json!({ "op": "update", "id": id, "color": stroke["color"] }));
        }

        if coloured.is_empty() {
            return Ok(());
        }

        self.edit(coloured)
    }

    // Fields no tool sets (locked, groups), in the words of the page's own changes
    fn fields(&mut self, step: &Value) -> Result<(), ToolError> {
        for id in step["ids"].as_array().into_iter().flatten() {
            let id = self.id(id.as_str().unwrap_or(""))?;
            self.change(json!({ "op": "update", "id": id, "fields": step["fields"] }))?;
        }

        Ok(())
    }

    // A change as the page itself sends it; the id of what it made
    fn change(&self, change: Value) -> Result<Option<i64>, ToolError> {
        let changes =
            parse_changes(&json!({ "changes": [change] })).map_err(|error| ToolError(error.0))?;
        let saved = apply_changes(self.connection, &changes)?;

        Ok(saved.ids.first().map(|(_, id)| *id))
    }

    // A prefab's variants, each made from its first original and given its values
    fn variants(&mut self, step: &Value) -> Result<(), ToolError> {
        let words = |value: &Value| -> Vec<String> {
            value
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|word| word.as_str().map(str::to_owned))
                .collect()
        };
        let text = |name: &str| step[name].as_str().unwrap_or("").to_owned();
        let original = self.id(&text("original"))?;
        let Some(prefab) = prefab_named(self.connection, &text("prefab"))? else {
            return Err(ToolError(format!("no prefab {}", step["prefab"])));
        };
        let mut values = BTreeMap::from([(original, words(&step["values"]))]);

        for variant in step["variants"].as_array().into_iter().flatten() {
            let made = add_variant(self.connection, original)?;
            values.insert(made, words(&variant["values"]));
            self.ids
                .insert(variant["key"].as_str().unwrap_or("").to_owned(), made);
        }

        set_properties(
            self.connection,
            prefab,
            &words(&step["properties"]),
            &values,
        )?;

        // The frame made around them all
        if let Some(frame) =
            read_brick(self.connection, original)?.and_then(|brick| brick.parent_id())
        {
            self.ids.insert(text("frame"), frame as i64);
        }

        Ok(())
    }
}

fn points_of(given: &Value) -> Vec<(f64, f64)> {
    given
        .as_array()
        .into_iter()
        .flatten()
        .map(|point| {
            (
                point[0].as_f64().unwrap_or(0.0),
                point[1].as_f64().unwrap_or(0.0),
            )
        })
        .collect()
}

// A curve through the points given (Catmull-Rom), as a hand would draw it
fn through(given: &[(f64, f64)]) -> Vec<(f64, f64)> {
    const STEPS: usize = 10;
    let last = given.len().saturating_sub(1);
    let mut curve = Vec::new();

    for at in 0..last {
        let [before, from, to, after] = [
            given[at.saturating_sub(1)],
            given[at],
            given[at + 1],
            given[(at + 2).min(last)],
        ];

        for step in 0..STEPS {
            let t = step as f64 / STEPS as f64;
            let along = |before: f64, from: f64, to: f64, after: f64| {
                0.5 * (2.0 * from
                    + (to - before) * t
                    + (2.0 * before - 5.0 * from + 4.0 * to - after) * t * t
                    + (3.0 * from - before - 3.0 * to + after) * t * t * t)
            };
            curve.push((
                along(before.0, from.0, to.0, after.0),
                along(before.1, from.1, to.1, after.1),
            ));
        }
    }

    curve.extend(given.last());
    curve.truncate(MAX_STROKE_POINTS);
    curve
}
