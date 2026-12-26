// A batch of the page's changes written once, however many times it is sent (docs/specs/live-layer.md, "The page
// goes"). A page that goes cannot wait for the answer to the batch in flight, nor know whether it was written: it sends
// one last request holding that batch again (`before`), then what was waiting behind it. Whichever of the two requests
// is first writes the batch, under the writer's lock; the other finds it by its name and is answered the same.
// The formulas it had not sent come last (`blocks`), as POST /v1/blocks takes them, for a box may be numbered by this very
// request: it is named by its reference then. Each is written apart, so that one refused costs nothing else.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use applied_contracts::change::{BoardChange, parse_changes};
use rusqlite::{Connection, TransactionBehavior};
use serde_json::{Map, Value, json};

use crate::changes::{BatchError, SavedBatch, refused, save_changes_with};
use crate::colours::{names_colours, resolve_colours};
use crate::db::{DbError, board_version};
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
pub struct SavedOnce(
    Mutex<VecDeque<(String, SavedBatch)>>,
    // Those whose formulas are written, with what each was answered: apart, as a batch may have come before without them
    Mutex<VecDeque<(String, Vec<Value>)>>,
);

impl SavedOnce {
    fn answer(&self, name: &str) -> Result<Option<SavedBatch>, DbError> {
        Ok(lock(&self.0)?
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, saved)| saved.clone()))
    }

    fn remember(&self, name: String, saved: &SavedBatch) -> Result<(), DbError> {
        keep(&mut *lock(&self.0)?, name, saved.clone());
        Ok(())
    }

    fn blocks(&self, name: &str) -> Result<Option<Vec<Value>>, DbError> {
        Ok(lock(&self.1)?
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, answers)| answers.clone()))
    }

    fn remember_blocks(&self, name: String, answers: &[Value]) -> Result<(), DbError> {
        keep(&mut *lock(&self.1)?, name, answers.to_vec());
        Ok(())
    }
}

fn keep<T>(known: &mut VecDeque<(String, T)>, name: String, answer: T) {
    if known.len() == REMEMBERED {
        known.pop_front();
    }

    known.push_back((name, answer));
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
    let name = name_of(body)?;

    Ok(Batch {
        name,
        changes,
        // The bricks created as parts of a prefab's copies, beside the changes: `parts: { ref: the original's
        // brick }` (docs/specs/variables-and-prefabs.md, step 3)
        parts: crate::prefab_routes::parts_of(body),
        updated,
    })
}

fn name_of(body: &Value) -> Result<Option<String>, DbError> {
    match body.get("batch") {
        None => Ok(None),
        Some(Value::String(name)) if !name.is_empty() && name.len() <= MAX_NAME => {
            Ok(Some(name.clone()))
        }
        Some(_) => Err(refused("batch: not a name".into())),
    }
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

/// Left
///
/// Usage:  what a page's last request wrote: its batch's answer, and one entry for each of its formulas, `{}` or
///         `{ "error" }`, why that one alone was refused.
pub struct Left {
    pub saved: SavedBatch,
    pub blocks: Vec<Value>,
}

/// write_leaving
///
/// Args:    connection, once, version: as write_once; before: the batch the page had no answer to, if any; body: what
///          waited behind it, which names by its reference what that batch created; its changes may be none when there
///          are blocks; blocks: the formulas not sent yet, each as an entry of POST /v1/blocks (crate::blocks::set_blocks),
///          its object named by `ref` (and `kind: "arrow"`) when the page did not know its id
/// Returns: what was written; as write_once when the batch is refused, the formulas written all the same
/// Purpose: the whole in one go, for a page that is gone cannot send the rest
pub fn write_leaving(
    connection: &mut Connection,
    once: &SavedOnce,
    version: i64,
    before: Option<Value>,
    mut body: Value,
    blocks: Option<Value>,
) -> Result<Left, DbError> {
    let mut ids: HashMap<String, i64> = HashMap::new();
    let mut saved = SavedBatch {
        seq: 0,
        ids: Vec::new(),
    };

    if let Some(before) = before {
        match write_body(connection, once, version, before) {
            Ok(written) => {
                ids.extend(written.ids.iter().cloned());
                saved.seq = written.seq;
            }
            // Refused, it was written by neither request: what waited is written without it
            Err(error) if error.is::<BatchError>() => {}
            Err(error) => return Err(error),
        }
    }

    let name = name_of(&body)?;
    let only_blocks = blocks.is_some()
        && body
            .get("changes")
            .and_then(Value::as_array)
            .is_some_and(Vec::is_empty);
    let written = if only_blocks {
        Ok(saved)
    } else {
        name_by_id(&mut body, &ids);
        write_body(connection, once, version, body)
    };

    if let Ok(written) = &written {
        ids.extend(written.ids.iter().cloned());
    }

    let blocks = match blocks {
        Some(blocks) => write_blocks_once(connection, once, version, name, &blocks, &ids)?,
        None => Vec::new(),
    };

    Ok(Left {
        saved: written?,
        blocks,
    })
}

// The formulas of a last request, each in a transaction of its own, in the order they were typed. One that is refused, or
// cannot be read, is said and left; a fault of the file's own too, for the changes before it are written and answered
fn write_blocks_once(
    connection: &mut Connection,
    once: &SavedOnce,
    version: i64,
    name: Option<String>,
    blocks: &Value,
    ids: &HashMap<String, i64>,
) -> Result<Vec<Value>, DbError> {
    if let Some(name) = &name
        && let Some(answers) = once.blocks(name)?
    {
        return Ok(answers);
    }

    let Some(blocks) = blocks.as_array() else {
        return Ok(vec![json!({ "error": "blocks: not a list" })]);
    };
    let answers: Vec<Value> = blocks
        .iter()
        .map(
            |block| match write_block(connection, version, block.clone(), ids) {
                Ok(()) => json!({}),
                Err(error) => json!({ "error": error.to_string() }),
            },
        )
        .collect();

    if let Some(name) = name {
        once.remember_blocks(name, &answers)?;
    }

    Ok(answers)
}

fn write_block(
    connection: &mut Connection,
    version: i64,
    mut block: Value,
    ids: &HashMap<String, i64>,
) -> Result<(), DbError> {
    if let Some(block) = block.as_object_mut()
        && let Some(reference) = block.remove("ref")
    {
        let id = reference
            .as_str()
            .and_then(|name| ids.get(name))
            .ok_or_else(|| refused("ref: no such object".into()))?;
        let arrow = block.remove("kind") == Some(json!("arrow"));
        block.insert(if arrow { "arrow" } else { "brick" }.into(), json!(id));
    }

    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;

    // Another board since: its ids are other objects'
    if board_version(&transaction)? != Some(version) {
        return Err(refused("Not the board’s current version.".into()));
    }

    crate::blocks::set_blocks(&transaction, &json!({ "blocks": [block] }))?;
    transaction.commit()?;

    Ok(())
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
