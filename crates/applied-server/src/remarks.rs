// The remarks (docs/specs/variables-and-prefabs.md, step 7): what an element should do or what is
// wrong with it, left on a brick, an arrow or a place of a page by a person or an agent, answered
// under it, and put away by "Done" without being deleted. They are no drawing: no chunk, preview
// nor thumbnail holds them, and a page reads its own in one request. A remark goes with its object:
// the triggers of the migration put it aside when its object is deleted, and `carry_remarks`
// brings it back on the object an undo re-creates, or copies it on the copies of its object.
// Each change grows `meta.remark_rev` and the notebook's revision, so the board's description
// changes and every page open reads its remarks again. The HTTP routes (/v1/pages/{id}/remarks,
// /v1/remarks/...) and the agents' tools (agents/remarks.rs) both write through here.

use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::db::DbError;
use crate::http::{Answer, App, HttpError, blocking, json_response, lock};
use crate::notebook::{Outcome, Refused};

/// The longest text of a remark, in characters.
pub const MAX_REMARK_TEXT: usize = 2000;

/// The longest name of an author.
pub const MAX_AUTHOR: usize = 60;

/// The most pairs one carry names.
pub const MAX_CARRIED: usize = 5000;

// The columns a remark is read with, in remark_of's order
const COLUMNS: &str = "id, page, brick, arrow, x, y, text, author, agent, day, done, answers";

/// Anchor
///
/// Usage:  what a remark is on: a brick, an arrow (by id), or a place of the board (its units).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Anchor {
    Brick(i64),
    Arrow(i64),
    Place(f64, f64),
}

/// Remark
///
/// Usage:  a remark as read: its id, page, object, text, author ('' for the person), whether an
/// agent wrote it, its day, whether it is done, and the remark it answers (None for a remark of
/// its own).
#[derive(Clone, Debug, PartialEq)]
pub struct Remark {
    pub id: i64,
    pub page: i64,
    pub on: Anchor,
    pub text: String,
    pub author: String,
    pub agent: bool,
    pub day: String,
    pub done: bool,
    pub answers: Option<i64>,
}

impl Remark {
    /// to_json
    ///
    /// Returns: the remark as the API gives it: `{ id, page, brick, arrow, x, y, text, author,
    ///          agent, day, done, answers }`, the object's fields it is not on null
    pub fn to_json(&self) -> Value {
        let (brick, arrow, x, y) = match self.on {
            Anchor::Brick(id) => (Some(id), None, None, None),
            Anchor::Arrow(id) => (None, Some(id), None, None),
            Anchor::Place(x, y) => (None, None, Some(x), Some(y)),
        };

        json!({
            "id": self.id,
            "page": self.page,
            "brick": brick,
            "arrow": arrow,
            "x": x,
            "y": y,
            "text": self.text,
            "author": self.author,
            "agent": self.agent,
            "day": self.day,
            "done": self.done,
            "answers": self.answers,
        })
    }
}

// A remark from a row read with COLUMNS
fn remark_of(row: &rusqlite::Row) -> rusqlite::Result<Remark> {
    let brick: Option<i64> = row.get(2)?;
    let arrow: Option<i64> = row.get(3)?;
    let x: Option<f64> = row.get(4)?;
    let y: Option<f64> = row.get(5)?;
    let on = match (brick, arrow) {
        (Some(id), _) => Anchor::Brick(id),
        (None, Some(id)) => Anchor::Arrow(id),
        (None, None) => Anchor::Place(x.unwrap_or(0.0), y.unwrap_or(0.0)),
    };

    Ok(Remark {
        id: row.get(0)?,
        page: row.get(1)?,
        on,
        text: row.get(6)?,
        author: row.get(7)?,
        agent: row.get::<_, i64>(8)? == 1,
        day: row.get(9)?,
        done: row.get::<_, i64>(10)? == 1,
        answers: row.get(11)?,
    })
}

fn refused<T>(status: u16, message: impl Into<String>) -> Outcome<T> {
    Ok(Err(Refused {
        status,
        message: message.into(),
    }))
}

/// remark_rev
///
/// Args:    connection
/// Returns: the remarks' revision: it grows at each change of a remark
pub fn remark_rev(connection: &Connection) -> Result<i64, DbError> {
    Ok(connection
        .query_row(
            "SELECT value FROM meta WHERE key = 'remark_rev'",
            [],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(0))
}

// A change of the remarks told: their revision and the board's description's
fn changed(connection: &Connection) -> Result<(), DbError> {
    connection.execute(
        "UPDATE meta SET value = value + 1 WHERE key = 'remark_rev'",
        [],
    )?;
    connection.execute("UPDATE board SET notebook_rev = notebook_rev + 1", [])?;
    Ok(())
}

/// page_remarks
///
/// Args:    connection; page: a page's id
/// Returns: the page's remarks whose object is still there, in the order they were written, the
///          answers among them
pub fn page_remarks(connection: &Connection, page: i64) -> Result<Vec<Remark>, DbError> {
    let mut statement = connection.prepare_cached(&format!(
        "SELECT {COLUMNS} FROM remark WHERE page = ?1 AND gone = 0 ORDER BY id"
    ))?;
    let remarks = statement
        .query_map([page], remark_of)?
        .collect::<Result<_, _>>()?;
    Ok(remarks)
}

/// read_remark
///
/// Args:    connection; id: a remark's
/// Returns: it, None when there is none (or its object is deleted)
pub fn read_remark(connection: &Connection, id: i64) -> Result<Option<Remark>, DbError> {
    Ok(connection
        .query_row(
            &format!("SELECT {COLUMNS} FROM remark WHERE id = ?1 AND gone = 0"),
            [id],
            remark_of,
        )
        .optional()?)
}

/// NewRemark
///
/// Usage:  a remark to write: its page, its object (an answer takes its remark's), its text, its
/// author ('' for the person), whether an agent writes it, and the remark it answers.
pub struct NewRemark {
    pub page: i64,
    pub on: Option<Anchor>,
    pub text: String,
    pub author: String,
    pub agent: bool,
    pub answers: Option<i64>,
}

/// add_remark
///
/// Args:    connection; remark: what to write
/// Returns: the remark written; refused (400, 404) when its text is empty or too long, its page,
///          its object or the remark it answers is not there, or it answers an answer
pub fn add_remark(connection: &Connection, remark: NewRemark) -> Outcome<Remark> {
    let text = remark.text.trim();

    if text.is_empty() {
        return refused(400, "text: empty");
    }

    if text.chars().count() > MAX_REMARK_TEXT {
        return refused(
            400,
            format!("text: longer than {MAX_REMARK_TEXT} characters"),
        );
    }

    if remark.author.chars().count() > MAX_AUTHOR {
        return refused(400, format!("author: longer than {MAX_AUTHOR} characters"));
    }

    let page_there: Option<i64> = connection
        .query_row("SELECT id FROM page WHERE id = ?1", [remark.page], |row| {
            row.get(0)
        })
        .optional()?;

    if page_there.is_none() {
        return refused(404, format!("There is no page {}.", remark.page));
    }

    // An answer is on its remark's object, so that it goes with it
    let (page, on) = match remark.answers {
        Some(answered) => {
            let Some(first) = read_remark(connection, answered)? else {
                return refused(404, format!("There is no remark {answered}."));
            };

            if first.answers.is_some() {
                return refused(400, "answers: an answer is answered under its remark");
            }

            (first.page, first.on)
        }
        None => match remark.on {
            Some(on) => {
                if let Some(missing) = missing_object(connection, on)? {
                    return refused(404, missing);
                }

                (remark.page, on)
            }
            None => return refused(400, "brick, arrow or x and y: missing"),
        },
    };
    let (brick, arrow, x, y) = match on {
        Anchor::Brick(id) => (Some(id), None, None, None),
        Anchor::Arrow(id) => (None, Some(id), None, None),
        Anchor::Place(x, y) => (None, None, Some(x), Some(y)),
    };
    connection.execute(
        "INSERT INTO remark (page, brick, arrow, x, y, text, author, agent, answers)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            page,
            brick,
            arrow,
            x,
            y,
            text,
            remark.author,
            remark.agent as i64,
            remark.answers
        ],
    )?;
    let id = connection.last_insert_rowid();
    changed(connection)?;

    match read_remark(connection, id)? {
        Some(written) => Ok(Ok(written)),
        None => Err(DbError::from("A remark written is not read back.")),
    }
}

// What is missing of an object a remark is put on, None when it is there
fn missing_object(connection: &Connection, on: Anchor) -> Result<Option<String>, DbError> {
    let (table, id) = match on {
        Anchor::Brick(id) => ("brick", id),
        Anchor::Arrow(id) => ("arrow", id),
        Anchor::Place(x, y) => {
            return Ok((!x.is_finite() || !y.is_finite())
                .then(|| "x and y: not finite numbers".to_owned()));
        }
    };
    let there: Option<i64> = connection
        .query_row(
            &format!("SELECT id FROM {table} WHERE id = ?1"),
            [id],
            |row| row.get(0),
        )
        .optional()?;

    Ok(there
        .is_none()
        .then(|| format!("There is no {table} {id}.")))
}

/// finish_remark
///
/// Args:    connection; id: a remark's (an answer's is its remark's); done: put away or back
/// Returns: the remark; refused (404) when there is none
pub fn finish_remark(connection: &Connection, id: i64, done: bool) -> Outcome<Remark> {
    let Some(remark) = read_remark(connection, id)? else {
        return refused(404, format!("There is no remark {id}."));
    };
    let first = remark.answers.unwrap_or(remark.id);
    connection.execute(
        "UPDATE remark SET done = ?2 WHERE id = ?1",
        params![first, done as i64],
    )?;
    changed(connection)?;

    match read_remark(connection, first)? {
        Some(remark) => Ok(Ok(remark)),
        None => refused(404, format!("There is no remark {first}.")),
    }
}

/// edit_remark
///
/// Args:    connection; id: a remark's; text: its new text
/// Returns: the remark; refused as add_remark refuses a text, or (404) when there is none
pub fn edit_remark(connection: &Connection, id: i64, text: &str) -> Outcome<Remark> {
    let text = text.trim();

    if text.is_empty() {
        return refused(400, "text: empty");
    }

    if text.chars().count() > MAX_REMARK_TEXT {
        return refused(
            400,
            format!("text: longer than {MAX_REMARK_TEXT} characters"),
        );
    }

    if connection.execute(
        "UPDATE remark SET text = ?2 WHERE id = ?1 AND gone = 0",
        params![id, text],
    )? == 0
    {
        return refused(404, format!("There is no remark {id}."));
    }

    changed(connection)?;

    match read_remark(connection, id)? {
        Some(remark) => Ok(Ok(remark)),
        None => refused(404, format!("There is no remark {id}.")),
    }
}

/// delete_remark
///
/// Args:    connection; id: a remark's
/// Returns: `{ deleted }`, how many were deleted: the remark and its answers; refused (404) when
///          there is none
pub fn delete_remark(connection: &Connection, id: i64) -> Outcome {
    let deleted = connection.execute("DELETE FROM remark WHERE id = ?1 OR answers = ?1", [id])?;

    if deleted == 0 {
        return refused(404, format!("There is no remark {id}."));
    }

    changed(connection)?;
    Ok(Ok(json!({ "deleted": deleted })))
}

/// carry_remarks
///
/// Args:
///   - connection
///   - page:  the page the objects `to` are on
///   - pairs: each an object and the object its remarks go to (bricks to bricks, arrows to arrows)
///   - copy:  true: the remarks of each object copied on the other, with their answers, their
///     authors, days and done kept (a copy, a paste; those of an object cut since included); false:
///     the remarks put aside when the
///     first was deleted brought back on the second (an undo re-creating it)
///
/// Returns: `{ carried }`, how many remarks were written or brought back; an object `to` that is
///          not there is skipped
pub fn carry_remarks(
    connection: &Connection,
    page: i64,
    pairs: &[(Anchor, Anchor)],
    copy: bool,
) -> Result<usize, DbError> {
    let mut carried = 0;

    for (from, to) in pairs {
        let (column, from_id, to_id) = match (from, to) {
            (Anchor::Brick(from), Anchor::Brick(to)) => ("brick", *from, *to),
            (Anchor::Arrow(from), Anchor::Arrow(to)) => ("arrow", *from, *to),
            _ => continue,
        };

        if missing_object(connection, *to)?.is_some() {
            continue;
        }

        if !copy {
            carried += connection.execute(
                &format!("UPDATE remark SET {column} = ?2, page = ?3, gone = 0 WHERE {column} = ?1 AND gone = 1"),
                params![from_id, to_id, page],
            )?;
            continue;
        }

        let mut statement = connection.prepare_cached(&format!(
            "SELECT {COLUMNS} FROM remark WHERE {column} = ?1 ORDER BY id"
        ))?;
        let remarks: Vec<Remark> = statement
            .query_map([from_id], remark_of)?
            .collect::<Result<_, _>>()?;
        // A copied remark's id, by its original's, for its answers
        let mut copies: HashMap<i64, i64> = HashMap::new();

        for remark in remarks {
            let answers = match remark.answers {
                Some(first) => match copies.get(&first) {
                    Some(copy) => Some(*copy),
                    None => continue,
                },
                None => None,
            };
            connection.execute(
                &format!(
                    "INSERT INTO remark (page, {column}, text, author, agent, day, done, answers)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
                ),
                params![
                    page,
                    to_id,
                    remark.text,
                    remark.author,
                    remark.agent as i64,
                    remark.day,
                    remark.done as i64,
                    answers
                ],
            )?;
            copies.insert(remark.id, connection.last_insert_rowid());
            carried += 1;
        }
    }

    if carried > 0 {
        changed(connection)?;
    }

    Ok(carried)
}

// The HTTP routes ---------------------------------------------------------------------------

// A path's id, as the other routes take it
fn path_id(value: &str) -> Result<i64, HttpError> {
    value
        .parse::<i64>()
        .map_err(|_| HttpError::new(400, "Validation failed (numeric string is expected)"))
}

fn body_json(body: &Bytes) -> Result<Value, HttpError> {
    if body.is_empty() {
        return Ok(json!({}));
    }

    serde_json::from_slice(body).map_err(|_| HttpError::new(400, "The body is not JSON."))
}

// A write on the writer, its refusal answered as the notebook's are
async fn written(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Outcome + Send + 'static,
) -> Answer {
    let writer = app.writer.clone();
    let outcome = blocking(move || {
        let connection = lock(&writer)?;
        let transaction = connection.unchecked_transaction()?;
        let outcome = work(&transaction)?;

        if outcome.is_ok() {
            transaction.commit()?;
        }

        Ok(outcome)
    })
    .await?;

    match outcome {
        Ok(value) => Ok(json_response(
            StatusCode::OK,
            serde_json::to_vec(&value).unwrap_or_default(),
        )),
        Err(refused) => Err(HttpError::new(refused.status, refused.message)),
    }
}

/// remarks_get
///
/// Usage:  GET /v1/pages/{id}/remarks: `{ rev, remarks }`, the page's remarks
pub async fn remarks_get(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let page = path_id(&id)?;
    let worker = app.clone();
    let value = blocking(move || {
        let reader = lock(&worker.reader)?;
        let remarks = page_remarks(&reader, page)?;
        Ok(json!({
            "rev": remark_rev(&reader)?,
            "remarks": remarks.iter().map(Remark::to_json).collect::<Vec<_>>(),
        }))
    })
    .await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

// What a remark is on, from a body's brick, arrow, or x and y
fn anchor_of(body: &Value) -> Option<Anchor> {
    if let Some(id) = body.get("brick").and_then(Value::as_i64) {
        return Some(Anchor::Brick(id));
    }

    if let Some(id) = body.get("arrow").and_then(Value::as_i64) {
        return Some(Anchor::Arrow(id));
    }

    match (
        body.get("x").and_then(Value::as_f64),
        body.get("y").and_then(Value::as_f64),
    ) {
        (Some(x), Some(y)) => Some(Anchor::Place(x, y)),
        _ => None,
    }
}

/// remarks_post
///
/// Usage:  POST /v1/pages/{id}/remarks `{ brick | arrow | x, y, text, answers? }`: a person's
///         remark, or answer, written; the remark
pub async fn remarks_post(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let page = path_id(&id)?;
    let body = body_json(&body)?;
    let Some(text) = body.get("text").and_then(Value::as_str).map(str::to_owned) else {
        return Err(HttpError::new(400, "text: missing"));
    };
    let new = NewRemark {
        page,
        on: anchor_of(&body),
        text,
        author: String::new(),
        agent: false,
        answers: body.get("answers").and_then(Value::as_i64),
    };

    written(&app, move |connection| {
        Ok(add_remark(connection, new)?.map(|remark| remark.to_json()))
    })
    .await
}

/// remark_patch
///
/// Usage:  PATCH /v1/remarks/{id} `{ done?, text? }`: a remark put away or back, or its text
///         changed; the remark
pub async fn remark_patch(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = path_id(&id)?;
    let body = body_json(&body)?;
    let done = body.get("done").and_then(Value::as_bool);
    let text = body.get("text").and_then(Value::as_str).map(str::to_owned);

    if done.is_none() && text.is_none() {
        return Err(HttpError::new(400, "done or text: missing"));
    }

    written(&app, move |connection| {
        let mut remark = None;

        if let Some(text) = text {
            match edit_remark(connection, id, &text)? {
                Ok(edited) => remark = Some(edited),
                Err(refusal) => return Ok(Err(refusal)),
            }
        }

        if let Some(done) = done {
            match finish_remark(connection, id, done)? {
                Ok(finished) => remark = Some(finished),
                Err(refusal) => return Ok(Err(refusal)),
            }
        }

        Ok(Ok(remark.map_or(Value::Null, |remark| remark.to_json())))
    })
    .await
}

/// remark_delete
///
/// Usage:  DELETE /v1/remarks/{id}: a remark and its answers deleted; `{ deleted }`
pub async fn remark_delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = path_id(&id)?;
    written(&app, move |connection| delete_remark(connection, id)).await
}

// The pairs of a carry's body: `[[from, to], ...]` under its name, made anchors
fn pairs_of(body: &Value, name: &str, anchor: fn(i64) -> Anchor) -> Option<Vec<(Anchor, Anchor)>> {
    let Some(list) = body.get(name) else {
        return Some(Vec::new());
    };

    list.as_array()?
        .iter()
        .map(|pair| {
            let pair = pair.as_array()?;
            match pair.as_slice() {
                [from, to] => Some((anchor(from.as_i64()?), anchor(to.as_i64()?))),
                _ => None,
            }
        })
        .collect()
}

/// remarks_carry
///
/// Usage:  POST /v1/remarks/carry `{ page, bricks: [[from, to]], arrows: [[from, to]], copy }`:
///         the remarks of objects copied on their copies (copy: true), or brought back on the
///         objects an undo re-created (copy: false); `{ carried }`
pub async fn remarks_carry(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = body_json(&body)?;
    let page = body
        .get("page")
        .and_then(Value::as_i64)
        .ok_or_else(|| HttpError::new(400, "page: missing"))?;
    let copy = body.get("copy").and_then(Value::as_bool).unwrap_or(true);
    let bricks = pairs_of(&body, "bricks", Anchor::Brick)
        .ok_or_else(|| HttpError::new(400, "bricks: not a list of [from, to]"))?;
    let arrows = pairs_of(&body, "arrows", Anchor::Arrow)
        .ok_or_else(|| HttpError::new(400, "arrows: not a list of [from, to]"))?;

    if bricks.len() + arrows.len() > MAX_CARRIED {
        return Err(HttpError::new(
            400,
            format!("bricks and arrows: more than {MAX_CARRIED} pairs"),
        ));
    }

    let pairs: Vec<(Anchor, Anchor)> = bricks.into_iter().chain(arrows).collect();

    written(&app, move |connection| {
        Ok(Ok(json!({
            "carried": carry_remarks(connection, page, &pairs, copy)?
        })))
    })
    .await
}
