// A batch of the page's changes written once, however many times it is sent (docs/specs/live-layer.md, "The page
// goes"). A page that goes cannot wait for the answer to the batch in flight, nor know whether it was written: it sends
// one last request holding that batch again (`before`), then what was waiting behind it. Whichever of the two requests
// is first writes the batch, under the writer's lock; the other finds it by its name and is answered the same.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use applied_contracts::change::{BoardChange, parse_changes};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::changes::{BatchError, SavedBatch, refused, save_changes_with};
use crate::colours::{names_colours, resolve_colours};
use crate::db::DbError;
use crate::http::lock;
use crate::prefabs::Parts;

// The batches remembered: a page has one in flight, so this is many pages' last ones. In memory only: a server
// started again has no request of before still to come
const REMEMBERED: usize = 256;

// The longest name of a batch
const MAX_NAME: usize = 64;

/// SavedOnce
///
/// Usage:  the last batches written that had a name, with their answers; the server's, read and changed only while
///         the writer is held.
#[derive(Default)]
pub struct SavedOnce(Mutex<VecDeque<(String, SavedBatch)>>);

impl SavedOnce {
    fn answer(&self, name: &str) -> Result<Option<SavedBatch>, DbError> {
        Ok(lock(&self.0)?
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, saved)| saved.clone()))
    }

    fn remember(&self, name: String, saved: &SavedBatch) -> Result<(), DbError> {
        let mut known = lock(&self.0)?;

        if known.len() == REMEMBERED {
            known.pop_front();
        }

        known.push_back((name, saved.clone()));
        Ok(())
    }
}

/// Batch
///
/// Usage:  a request's batch, checked: its changes, what it says of the bricks it creates, its name if it has one.
pub struct Batch {
    name: Option<String>,
    changes: Vec<BoardChange>,
    parts: Parts,
    // The bricks changed: a link to a number or a style holds while its brick holds the variable's value
    // (docs/specs/variables-and-prefabs.md, item 12)
    updated: Vec<i64>,
}

/// checked
///
/// Args:    body: a batch as received, its colours numbered
/// Returns: it checked; a BatchError (boxed) of status 400 for what the contracts refuse
pub fn checked(body: &Value) -> Result<Batch, DbError> {
    let changes = parse_changes(body).map_err(|error| refused(error.0))?;
    let updated = body
        .get("changes")
        .and_then(Value::as_array)
        .map(|changes| {
            changes
                .iter()
                .filter(|change| change.get("op").and_then(Value::as_str) == Some("update"))
                .filter(|change| change.get("kind").and_then(Value::as_str) != Some("arrow"))
                .filter_map(|change| change.get("id").and_then(Value::as_i64))
                .collect()
        })
        .unwrap_or_default();
    let name = match body.get("batch") {
        None => None,
        Some(Value::String(name)) if !name.is_empty() && name.len() <= MAX_NAME => {
            Some(name.clone())
        }
        Some(_) => return Err(refused("batch: not a name".into())),
    };

    Ok(Batch {
        name,
        changes,
        // The bricks created as parts of a prefab's copies, beside the changes: `parts: { ref: the original's
        // brick }` (docs/specs/variables-and-prefabs.md, step 3)
        parts: crate::prefab_routes::parts_of(body),
        updated,
    })
}

/// write_once
///
/// Args:    connection: the writer, held; once: the batches written; version: the board's version the page changed;
///          batch: checked
/// Returns: the batch's answer, written now or before; a BatchError (boxed) when nothing was written for one of the
///          reasons it says
pub fn write_once(
    connection: &mut Connection,
    once: &SavedOnce,
    version: i64,
    batch: Batch,
) -> Result<SavedBatch, DbError> {
    if let Some(name) = &batch.name
        && let Some(saved) = once.answer(name)?
    {
        return Ok(saved);
    }

    let saved = save_changes_with(connection, version, &batch.changes, &batch.parts)?;

    // Remembered as soon as it is written: what follows may fail, and it must not be written again then
    if let Some(name) = batch.name {
        once.remember(name, &saved)?;
    }

    if !batch.updated.is_empty() {
        crate::variables::lengths_drawn(connection, &batch.updated)?;
        crate::variables::cut_differing(connection, &batch.updated)?;
    }

    Ok(saved)
}

/// write_leaving
///
/// Args:    connection, once, version: as write_once; before: the batch the page had no answer to; body: what waited
///          behind it, which names by its reference what that batch created
/// Returns: the last batch's answer; as write_once when it is refused
/// Purpose: the whole in one go, for a page that is gone cannot send the rest
pub fn write_leaving(
    connection: &mut Connection,
    once: &SavedOnce,
    version: i64,
    before: Value,
    mut body: Value,
) -> Result<SavedBatch, DbError> {
    let ids = match write_body(connection, once, version, before) {
        Ok(saved) => saved.ids.into_iter().collect(),
        // Refused, it was written by neither request: what waited is written without it
        Err(error) if error.is::<BatchError>() => HashMap::new(),
        Err(error) => return Err(error),
    };
    name_by_id(&mut body, &ids);

    write_body(connection, once, version, body)
}

fn write_body(
    connection: &mut Connection,
    once: &SavedOnce,
    version: i64,
    mut body: Value,
) -> Result<SavedBatch, DbError> {
    if names_colours(&body) {
        resolve_colours(connection, &mut body)?;
    }

    write_once(connection, once, version, checked(&body)?)
}

// What a batch names by the reference another created it by, named by its id: the brick or the arrow changed or deleted,
// a brick's frame, an arrow's ends. One that other batch did not create after all has nothing to change: left out
fn name_by_id(body: &mut Value, ids: &HashMap<String, i64>) {
    let Some(changes) = body.get_mut("changes").and_then(Value::as_array_mut) else {
        return;
    };

    changes.retain_mut(|change| {
        let Some(change) = change.as_object_mut() else {
            return true;
        };

        for fields in ["brick", "arrow", "fields"] {
            if let Some(fields) = change.get_mut(fields).and_then(Value::as_object_mut) {
                name_in(fields, "parent", ids);

                for end in ["start", "end"] {
                    if let Some(end) = fields.get_mut(end).and_then(Value::as_object_mut) {
                        name_in(end, "brick", ids);
                        name_in(end, "arrow", ids);
                    }
                }
            }
        }

        if change.get("op").and_then(Value::as_str) == Some("create") {
            return true;
        }

        match change.remove("ref") {
            None => true,
            Some(reference) => match reference.as_str().and_then(|name| ids.get(name)) {
                Some(id) => {
                    change.insert("id".into(), json!(id));
                    true
                }
                None => false,
            },
        }
    });
}

fn name_in(fields: &mut Map<String, Value>, key: &str, ids: &HashMap<String, i64>) {
    if let Some(id) = fields
        .get(key)
        .and_then(Value::as_str)
        .and_then(|name| ids.get(name))
    {
        fields.insert(key.into(), json!(id));
    }
}
