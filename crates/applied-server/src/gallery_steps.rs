// The gallery's product drawn step by step (gallery.rs), as an agent draws one: each step is a call of
// the MCP's own tools (set_variables, edit_whiteboard, make_prefab), read from gallery-poc.json with
// the bricks named by keys instead of ids. A key given by a step is known to the steps after it,
// and `"choose-dates/Label"` is the brick named Label within the copy (or the original) `choose-dates`,
// found by reading that copy opened. Three things no tool does yet are asked of the server's own
// functions: the variants of a prefab, the screen a page's Play starts from, and a formula among the
// words of a text.

use std::collections::{BTreeMap, HashMap};

use applied_contracts::change::parse_changes;
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::agents::ToolError;
use crate::agents::board::{edit_whiteboard, read_whiteboard};
use crate::agents::formulas::with_formulas;
use crate::agents::prefab_tools::make_prefab_tool;
use crate::agents::variables::{set_variables_tool, with_variables};
use crate::changes::{apply_changes, read_brick};
use crate::db::DbError;
use crate::play::write_start;
use crate::prefabs::{add_variant, prefab_named, set_properties};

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
    // The variables page its variables are in, made beside it at the first step that sets some
    tokens: Option<i64>,
}

impl<'a> Drawing<'a> {
    pub fn new(connection: &'a Connection, page: i64) -> Self {
        Self {
            connection,
            page,
            ids: HashMap::new(),
            opened: HashMap::new(),
            tokens: None,
        }
    }

    /// draw
    ///
    /// Args:    step: `{ tool, ... }`, the tool's arguments without the page, its bricks named by
    ///          keys
    /// Returns: once it is drawn, the keys it gives known; the tool's refusal otherwise
    pub fn draw(&mut self, step: &Value) -> Result<(), ToolError> {
        match step["tool"].as_str() {
            Some("set_variables") => {
                let page = self.tokens()?;
                set_variables_tool(
                    self.connection,
                    &json!({ "page": page, "variables": step["variables"] }),
                )?;
            }
            Some("edit_whiteboard") => {
                self.edit(step["changes"].as_array().cloned().unwrap_or_default())?;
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
            Some("add_variants") => self.variants(step)?,
            Some("write_texts") => self.texts(step)?,
            _ => return Err(ToolError(format!("no such step: {}", step["tool"]))),
        }

        Ok(())
    }

    // The page's variables page, "Design tokens", made as its subpage the first time
    fn tokens(&mut self) -> Result<i64, ToolError> {
        if let Some(page) = self.tokens {
            return Ok(page);
        }

        let section: i64 = self
            .connection
            .query_row(
                "SELECT section FROM page WHERE id = ?1",
                [self.page],
                |row| row.get(0),
            )
            .map_err(ToolError::from)?;
        let made = crate::notebook::create_page(
            self.connection,
            &json!({ "section": section, "title": "Design tokens", "parent": self.page, "kind": "variables" }),
        )?
        .map_err(|refused| ToolError(refused.message))?;
        let page = made["id"].as_i64().unwrap_or(0);
        self.tokens = Some(page);

        Ok(page)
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
        for change in &mut changes {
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

        Ok(())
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
            .filter_map(|brick| Some((brick["name"].as_str()?.to_owned(), brick["id"].as_i64()?)))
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
