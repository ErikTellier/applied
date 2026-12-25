// The remarks (docs/specs/one-simple-app.md, items 27 to 29): pins on the objects and the places of the pages, each with
// its thread, written by the person and by their agents (agents/remarks.rs). They are no bricks: they are drawn over the
// board, never in a picture of it nor in a Play, and a copy of an object has none of its remarks.
//
// A pin is on an object by its id alone: it follows it, it is shown nowhere once the object is deleted, and it moves to
// the one an undo makes again in its place. Every open page learns of a change by the revision the description holds
// (`remarkRev`), then reads the list whole: a project has a few dozen of them. One that shows an open remark is also
// told at once (`News`): an agent's answer does not wait for the next description.

use std::convert::Infallible;
use std::sync::Arc;

use applied_contracts::brick::MAX_TEXT_LENGTH;
use applied_contracts::change::BoardChange;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::sse::{Event, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use futures_util::stream::unfold;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};
use tokio::sync::watch;

use crate::blocks::page_of;
use crate::changes::BatchError;
use crate::db::{DbError, next_value};
use crate::http::{Answer, App, HttpError, blocking, integer, json_body, json_response};
use crate::prefabs::Parts;
use crate::text_links::object_name;
use crate::trace::{reading, spawn_working, writing};

/// The remarks' revision as the description says it, 0 for a project without any: one that never had a remark sends
/// nothing more, and its pages load nothing.
pub(crate) const REMARK_REV_SQL: &str = "CASE WHEN EXISTS (SELECT 1 FROM remark_pin)
     THEN (SELECT value FROM meta WHERE key = 'remarks_rev') ELSE 0 END";

fn refused(status: u16, message: &str) -> DbError {
    Box::new(BatchError {
        status,
        message: message.to_owned(),
    })
}

/// bump
///
/// Args:    connection: in a write transaction
/// Returns: once every open page is to read the remarks again
pub(crate) fn bump(connection: &Connection) -> Result<(), DbError> {
    next_value(connection, "remarks_rev")?;
    Ok(())
}

/// Pin
///
/// Usage:  a remark that can be seen: its page, its object with what it is called, else its place, whether it is
///         settled, and its thread, the oldest text first.
pub struct Pin {
    pub id: i64,
    pub page: i64,
    pub title: String,
    pub brick: Option<(i64, String)>,
    pub place: (f64, f64),
    pub settled: bool,
    pub texts: Vec<Text>,
}

/// Text
///
/// Usage:  a text of a thread: who wrote it ('' for the person), what it says and when.
pub struct Text {
    pub id: i64,
    pub author: String,
    pub text: String,
    pub at: String,
}

/// pins
///
/// Args:    connection
/// Returns: the remarks that can be seen, the oldest first: not those of an object or a page that is deleted
pub fn pins(connection: &Connection) -> Result<Vec<Pin>, DbError> {
    type Row = (i64, i64, Option<i64>, (f64, f64), bool);
    let rows: Vec<Row> = connection
        .prepare_cached("SELECT id, page, brick, x, y, settled FROM remark_pin ORDER BY id")?
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                (row.get(3)?, row.get(4)?),
                row.get(5)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    let mut pins = Vec::with_capacity(rows.len());

    for (id, page, brick, place, settled) in rows {
        let (page, brick) = match brick {
            Some(brick) => match (page_of(connection, brick)?, object_name(connection, brick)?) {
                (Some(page), Some(name)) => (page, Some((brick, name))),
                _ => continue,
            },
            None => (page, None),
        };
        let title: Option<String> = connection
            .prepare_cached("SELECT title FROM page WHERE id = ?1")?
            .query_row([page], |row| row.get(0))
            .optional()?;
        let Some(title) = title else {
            continue;
        };
        let texts = connection
            .prepare_cached(
                "SELECT id, author, text, at FROM remark_text WHERE pin = ?1 ORDER BY id",
            )?
            .query_map([id], |row| {
                Ok(Text {
                    id: row.get(0)?,
                    author: row.get(1)?,
                    text: row.get(2)?,
                    at: row.get(3)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        pins.push(Pin {
            id,
            page,
            title,
            brick,
            place,
            settled,
            texts,
        });
    }

    Ok(pins)
}

// The body of every answer: the revision, and each remark with its object's box, for a page whose bricks there are not
// loaded: `{ rev, remarks: [{ id, page, title, brick?, on?, box?, x, y, settled, texts: [{ id, author, text, at }] }] }`
fn list_json(connection: &Connection) -> Result<Value, DbError> {
    let mut remarks = Vec::new();

    for pin in pins(connection)? {
        let mut value = json!({
            "id": pin.id,
            "page": pin.page,
            "title": pin.title,
            "x": pin.place.0,
            "y": pin.place.1,
            "settled": pin.settled,
            "texts": pin.texts.iter().map(|text| json!({
                "id": text.id, "author": text.author, "text": text.text, "at": text.at,
            })).collect::<Vec<_>>(),
        });

        if let Some((brick, name)) = pin.brick {
            value["brick"] = json!(brick);
            value["on"] = json!(name);
            value["box"] = connection
                .prepare_cached("SELECT x, y, width, height, angle FROM brick WHERE id = ?1")?
                .query_row([brick], |row| {
                    let side = |at: usize| row.get::<_, f64>(at);
                    Ok(json!({
                        "x": side(0)?, "y": side(1)?, "width": side(2)?, "height": side(3)?,
                        "angle": side(4)?,
                    }))
                })?;
        }

        remarks.push(value);
    }

    let rev: i64 =
        connection.query_row(&format!("SELECT {REMARK_REV_SQL}"), [], |row| row.get(0))?;

    Ok(json!({ "rev": rev, "remarks": remarks }))
}

// ---------------------------------------------------------------------------------------------
// What changes them

/// said
///
/// Args:    text: as it was typed
/// Returns: it without the spaces around it; refused when nothing is left, or too much
fn said(text: &str) -> Result<&str, DbError> {
    let text = text.trim();

    if text.is_empty() {
        return Err(refused(400, "text: empty"));
    }

    if text.chars().count() > MAX_TEXT_LENGTH {
        return Err(refused(400, "text: too long"));
    }

    Ok(text)
}

/// pin
///
/// Args:    connection: in a write transaction; page; brick: the object it is on, None for the place `at`, in the
///          board's units; author: '' for the person; text: what is remarked
/// Returns: the remark's id; refused when the page or the object is not there
pub fn pin(
    connection: &Connection,
    page: i64,
    brick: Option<i64>,
    at: (f64, f64),
    author: &str,
    text: &str,
) -> Result<i64, DbError> {
    let text = said(text)?;
    let there: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM page WHERE id = ?1)",
        [page],
        |row| row.get(0),
    )?;

    if !there {
        return Err(refused(404, "No such page."));
    }

    if let Some(brick) = brick
        && page_of(connection, brick)? != Some(page)
    {
        return Err(refused(404, "No such object on the page."));
    }

    if !at.0.is_finite() || !at.1.is_finite() {
        return Err(refused(400, "x, y: not a place"));
    }

    connection.execute(
        "INSERT INTO remark_pin (page, brick, x, y) VALUES (?1, ?2, ?3, ?4)",
        params![page, brick, at.0, at.1],
    )?;
    let id = connection.last_insert_rowid();
    write_text(connection, id, author, text)?;

    Ok(id)
}

fn write_text(connection: &Connection, pin: i64, author: &str, text: &str) -> Result<i64, DbError> {
    connection.execute(
        "INSERT INTO remark_text (pin, author, text) VALUES (?1, ?2, ?3)",
        params![pin, author, text],
    )?;
    let id = connection.last_insert_rowid();
    bump(connection)?;

    Ok(id)
}

/// answer
///
/// Args:    connection: in a write transaction; pin: a remark; author, text
/// Returns: the text's id. One settled is open again: what is said there is to be seen
pub fn answer(connection: &Connection, pin: i64, author: &str, text: &str) -> Result<i64, DbError> {
    let text = said(text)?;
    settle(connection, pin, false)?;
    write_text(connection, pin, author, text)
}

/// settle
///
/// Args:    connection: in a write transaction; pin: a remark; settled: whether it is put away, or open again
/// Returns: once it is; refused when there is no such remark
pub fn settle(connection: &Connection, pin: i64, settled: bool) -> Result<(), DbError> {
    let changed = connection.execute(
        "UPDATE remark_pin SET settled = ?2 WHERE id = ?1",
        params![pin, settled],
    )?;

    if changed == 0 {
        return Err(refused(404, "No such remark."));
    }

    bump(connection)
}

/// remove_text
///
/// Args:    connection: in a write transaction; text: a text's id
/// Returns: once it is deleted, and its remark with it when it was its last text; nothing for one already deleted
pub fn remove_text(connection: &Connection, text: i64) -> Result<(), DbError> {
    let pin: Option<i64> = connection
        .query_row(
            "DELETE FROM remark_text WHERE id = ?1 RETURNING pin",
            [text],
            |row| row.get(0),
        )
        .optional()?;

    if let Some(pin) = pin {
        connection.execute(
            "DELETE FROM remark_pin
             WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM remark_text WHERE pin = ?1)",
            [pin],
        )?;
        bump(connection)?;
    }

    Ok(())
}

// A text the person wrote, the only ones they edit and delete
fn own(connection: &Connection, text: i64) -> Result<(), DbError> {
    let author: Option<String> = connection
        .query_row(
            "SELECT author FROM remark_text WHERE id = ?1",
            [text],
            |row| row.get(0),
        )
        .optional()?;

    match author.as_deref() {
        Some("") => Ok(()),
        Some(_) => Err(refused(403, "Written by an agent.")),
        None => Err(refused(404, "No such text.")),
    }
}

/// after_batch
///
/// Args:    connection: in the batch's transaction, the batch written; changes: the batch; created: the ids it
///          created, by reference; parts: those made from another brick
/// Returns: once the remarks of an object an undo made again are on it, by its new id. A copy takes none: what it was
///          made from is still there
pub fn after_batch(
    connection: &Connection,
    changes: &[BoardChange],
    created: &[(String, i64)],
    parts: &Parts,
) -> Result<(), DbError> {
    let deletes = changes
        .iter()
        .any(|change| matches!(change, BoardChange::DeleteBrick { .. }));

    if !deletes && parts.links.is_empty() {
        return Ok(());
    }

    let pinned: bool = connection
        .prepare_cached("SELECT EXISTS (SELECT 1 FROM remark_pin WHERE brick IS NOT NULL)")?
        .query_row([], |row| row.get(0))?;

    if !pinned {
        return Ok(());
    }

    let mut moved = 0;

    for (reference, id) in created {
        if let Some(&from) = parts.links.get(reference) {
            moved += connection
                .prepare_cached(
                    "UPDATE remark_pin SET brick = ?2
                     WHERE brick = ?1 AND NOT EXISTS (SELECT 1 FROM brick WHERE id = ?1)",
                )?
                .execute([from, *id])?;
        }
    }

    if deletes || moved > 0 {
        bump(connection)?;
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The routes: each write answers the list as it leaves it, so that the page that made it draws it at once

/// routes
///
/// Returns: the remarks' routes, under /v1, for api_routes
pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/v1/remarks", get(remarks_get).post(remark_post))
        .route("/v1/remarks/news", get(news_get))
        .route("/v1/remarks/{id}", put(remark_put))
        .route("/v1/remarks/{id}/texts", post(answer_post))
        .route("/v1/remark-texts/{id}", put(text_put).delete(text_delete))
}

/// News
///
/// Usage:  what tells the pages that show an open remark that the remarks may have changed: `changed` after a write of
///         the person's or a call of an agent's, `end` as the server stops, whose last answers it would else wait for
#[derive(Clone)]
pub struct News(watch::Sender<bool>);

impl Default for News {
    fn default() -> Self {
        Self(watch::Sender::new(true))
    }
}

impl News {
    pub(crate) fn changed(&self) {
        self.0.send_modify(|_| ());
    }

    pub(crate) fn end(&self) {
        self.0.send_replace(false);
    }
}

// An event at each change from now on, until the page or the server closes it
async fn news_get(State(app): State<Arc<App>>) -> Response {
    let events = unfold(app.news.0.subscribe(), async |mut told| {
        told.changed().await.ok()?;
        let open = *told.borrow_and_update();
        open.then(|| (Ok::<_, Infallible>(Event::default().data("changed")), told))
    });

    Sse::new(events).into_response()
}

fn ok(value: &Value) -> Answer {
    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(value).unwrap_or_default(),
    ))
}

// A change in one transaction on the writer, then the list; a refusal answered with its status
async fn write(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Result<(), DbError> + Send + 'static,
) -> Answer {
    let writer = app.writer.clone();
    let done = spawn_working(move || -> Result<Value, DbError> {
        let mut connection = writing(&writer)?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        work(&transaction)?;
        let list = list_json(&transaction)?;
        transaction.commit()?;
        Ok(list)
    })
    .await
    .map_err(|error| HttpError::from(DbError::from(error.to_string())))?
    .map_err(|error| match error.downcast::<BatchError>() {
        Ok(error) => HttpError::new(error.status, error.message),
        Err(error) => HttpError::from(error),
    })?;
    app.news.changed();

    ok(&done)
}

fn text_of(body: &Value) -> Result<String, HttpError> {
    body.get("text")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| HttpError::new(400, "text: missing"))
}

async fn remarks_get(State(app): State<Arc<App>>) -> Answer {
    let list = blocking(move || {
        let mut connection = reading(&app.reader)?;
        let snapshot = connection.transaction()?;
        list_json(&snapshot)
    })
    .await?;

    ok(&list)
}

// `{ page, brick?, x?, y?, text }`
async fn remark_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let text = text_of(&body)?;
    let page = body
        .get("page")
        .and_then(Value::as_i64)
        .ok_or_else(|| HttpError::new(400, "page: missing"))?;
    let brick = body.get("brick").and_then(Value::as_i64);
    let side = |name: &str| body.get(name).and_then(Value::as_f64);
    let at = match (brick, side("x"), side("y")) {
        (Some(_), _, _) => (0.0, 0.0),
        (None, Some(x), Some(y)) => (x, y),
        _ => return Err(HttpError::new(400, "brick, or x and y: missing")),
    };

    write(&app, move |connection| {
        pin(connection, page, brick, at, "", &text).map(|_| ())
    })
    .await
}

// `{ settled }`
async fn remark_put(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let settled = json_body(&body)?
        .get("settled")
        .and_then(Value::as_bool)
        .ok_or_else(|| HttpError::new(400, "settled: missing"))?;

    write(&app, move |connection| settle(connection, id, settled)).await
}

// `{ text }`
async fn answer_post(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let text = text_of(&json_body(&body)?)?;

    write(&app, move |connection| {
        answer(connection, id, "", &text).map(|_| ())
    })
    .await
}

// `{ text }`
async fn text_put(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let text = text_of(&json_body(&body)?)?;

    write(&app, move |connection| {
        own(connection, id)?;
        connection.execute(
            "UPDATE remark_text SET text = ?2 WHERE id = ?1",
            params![id, said(&text)?],
        )?;
        bump(connection)
    })
    .await
}

async fn text_delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;

    write(&app, move |connection| {
        own(connection, id)?;
        remove_text(connection, id)
    })
    .await
}
