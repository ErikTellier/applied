// Playing the screens (docs/specs/variables-and-prefabs.md, step 5) in the server: the links of the
// objects, kept in `brick_action` beside the bricks rather than in their columns, so that a board with
// none pays nothing and no chunk changes; and the screen each page's Play starts from (`play_start`).
//
// A link is read with its target's box and page, so that Play flies to a screen it has not loaded
// yet, and with whether it is broken: its target deleted, or no longer a frame. A broken link is kept
// as it is, shown so in the inspector and passed over in Play, and comes back to life with nothing to
// do if its target is put back under the same id. The agents' tools write and read links through the
// same functions (agents/board.rs).

use std::collections::HashMap;
use std::sync::Arc;

use applied_contracts::brick::{SHAPE_FRAME, inside_at};
use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::routing::{get, put};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::db::DbError;
use crate::http::{Answer, App, HttpError, blocking, json_response, lock};

/// The actions a link may take, as `brick_action` holds them.
pub const ACTIONS: [&str; 6] = ["screen", "overlay", "close", "back", "variant", "page"];

/// The ways a screen comes, at once first.
pub const TRANSITIONS: [&str; 6] = ["instant", "fade", "left", "right", "up", "down"];

/// How long a screen takes to come by default, and at most, in ms.
pub const DEFAULT_DURATION: i64 = 200;
pub const MAX_DURATION: i64 = 5_000;

/// The events a link is taken on: a press, and the mouse over the object.
pub const EVENTS: [&str; 2] = ["press", "hover"];

/// Link
///
/// Usage:  an object's link as it is written: its action, its target (a frame's brick for a screen or
/// a frame opened over, a page's id for a page, none for the others), how its screen comes and in how
/// long, and the variant chosen by "change a variant" (its properties' values, named by the prefabs).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Link {
    pub action: String,
    pub target: Option<i64>,
    pub transition: String,
    pub duration: i64,
    pub value: String,
}

// Whether an action leads to a frame, or to a page, by its target
fn to_frame(action: &str) -> bool {
    action == "screen" || action == "overlay"
}

/// parse_link
///
/// Args:    value: a link as the API and the agents give it: `{ "action", "target"?, "transition"?,
///          "duration"?, "value"? }`, or null for none
/// Returns: the link, None for null; the reason it is refused otherwise. Whether its target exists
///          is told by write_link, which reads the board
pub fn parse_link(value: &Value) -> Result<Option<Link>, String> {
    if value.is_null() {
        return Ok(None);
    }

    let Some(fields) = value.as_object() else {
        return Err("A link is an object, or null.".into());
    };

    if let Some(unknown) = fields.keys().find(|key| {
        !["action", "target", "transition", "duration", "value"].contains(&key.as_str())
    }) {
        return Err(format!("A link has no field \"{unknown}\"."));
    }

    let action = fields
        .get("action")
        .and_then(Value::as_str)
        .filter(|action| ACTIONS.contains(action))
        .ok_or_else(|| format!("A link's action is one of {}.", ACTIONS.join(", ")))?;
    let needs_target = to_frame(action) || action == "page";
    let target = match fields.get("target") {
        None | Some(Value::Null) => None,
        Some(target) => Some(
            target
                .as_i64()
                .filter(|target| *target > 0)
                .ok_or("A link's target is an id.")?,
        ),
    };

    if needs_target != target.is_some() {
        return Err(if needs_target {
            format!("A link that does \"{action}\" needs a target.")
        } else {
            format!("A link that does \"{action}\" takes no target.")
        });
    }

    let transition = match fields.get("transition") {
        None | Some(Value::Null) => "instant",
        Some(transition) => transition
            .as_str()
            .filter(|transition| TRANSITIONS.contains(transition))
            .ok_or_else(|| format!("A transition is one of {}.", TRANSITIONS.join(", ")))?,
    };
    let duration = match fields.get("duration") {
        None | Some(Value::Null) => DEFAULT_DURATION,
        Some(duration) => duration
            .as_i64()
            .filter(|duration| (0..=MAX_DURATION).contains(duration))
            .ok_or_else(|| format!("A duration is 0 to {MAX_DURATION} ms."))?,
    };
    let value = match fields.get("value") {
        None | Some(Value::Null) => "",
        Some(value) => value
            .as_str()
            .filter(|value| value.len() <= 200)
            .ok_or("A link's value is a short text.")?,
    };

    Ok(Some(Link {
        action: action.into(),
        target,
        transition: transition.into(),
        duration,
        value: value.into(),
    }))
}

/// link_json
///
/// Args:    link: one
/// Returns: it as the API and the agents read it, what says nothing left out
pub fn link_json(link: &Link) -> Value {
    let mut fields = Map::new();
    fields.insert("action".into(), json!(link.action));

    if let Some(target) = link.target {
        fields.insert("target".into(), json!(target));
    }

    if link.transition != "instant" {
        fields.insert("transition".into(), json!(link.transition));
    }

    if link.duration != DEFAULT_DURATION {
        fields.insert("duration".into(), json!(link.duration));
    }

    if !link.value.is_empty() {
        fields.insert("value".into(), json!(link.value));
    }

    Value::Object(fields)
}

/// write_link
///
/// Args:    connection: in a transaction; brick: the object's id; event: 0 for a press, 1 for the
///          mouse over it; link: its link, None for none
/// Returns: Ok(Err(reason)) when the target of a screen or of a frame opened over is no frame, or a
///          page's is no page: nothing is written then
pub fn write_link(
    connection: &Connection,
    brick: i64,
    event: i64,
    link: Option<&Link>,
) -> Result<Result<(), String>, DbError> {
    if let Some(link) = link {
        let target = link.target.unwrap_or(0);

        if to_frame(&link.action) {
            let shape: Option<i64> = connection
                .prepare_cached("SELECT shape FROM brick WHERE id = ?1")?
                .query_row([target], |row| row.get(0))
                .optional()?;

            if shape != Some(i64::from(SHAPE_FRAME)) {
                return Ok(Err(format!("The target {target} is no frame.")));
            }
        } else if link.action == "page" {
            let found: Option<i64> = connection
                .prepare_cached("SELECT id FROM page WHERE id = ?1")?
                .query_row([target], |row| row.get(0))
                .optional()?;

            if found.is_none() {
                return Ok(Err(format!("The target {target} is no page.")));
            }
        }
    }

    connection
        .prepare_cached("DELETE FROM brick_action WHERE brick = ?1 AND event = ?2")?
        .execute(params![brick, event])?;

    if let Some(link) = link {
        connection
            .prepare_cached(
                "INSERT INTO brick_action (brick, event, action, target, transition, duration, value)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?
            .execute(params![
                brick,
                event,
                link.action,
                link.target,
                link.transition,
                link.duration,
                link.value
            ])?;
    }

    Ok(Ok(()))
}

/// write_start
///
/// Args:    connection; page: a page's id; brick: a frame of it
/// Returns: once the page's Play starts from that screen when none is selected
pub fn write_start(connection: &Connection, page: i64, brick: i64) -> Result<(), DbError> {
    connection
        .prepare_cached(
            "INSERT INTO play_start (page, brick) VALUES (?1, ?2)
             ON CONFLICT (page) DO UPDATE SET brick = excluded.brick",
        )?
        .execute(params![page, brick])?;

    Ok(())
}

/// links_of
///
/// Args:    connection; brick: an object's id
/// Returns: its links by event (`{ "press": …, "hover": … }`), None when it has none
pub fn links_of(connection: &Connection, brick: i64) -> Result<Option<Value>, DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT event, action, target, transition, duration, value FROM brick_action
         WHERE brick = ?1 ORDER BY event",
    )?;
    let mut rows = statement.query([brick])?;
    let mut links = Map::new();

    while let Some(row) = rows.next()? {
        let event: i64 = row.get(0)?;
        let link = Link {
            action: row.get(1)?,
            target: row.get(2)?,
            transition: row.get(3)?,
            duration: row.get(4)?,
            value: row.get(5)?,
        };
        links.insert(EVENTS[usize::from(event == 1)].into(), link_json(&link));
    }

    Ok((!links.is_empty()).then_some(Value::Object(links)))
}

/// any_links
///
/// Args:    connection
/// Returns: whether an object of the board has a link: the agents' guidance and reading skip them
///          when none has, at no cost
pub fn any_links(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached("SELECT 1 FROM brick_action LIMIT 1")?
        .query_row([], |_| Ok(()))
        .optional()?
        .is_some())
}

/// read_play
///
/// Args:    connection
/// Returns: what Play reads: `links`, each object's link with its target's box and page, and whether
///          it is broken; `starts`, the screen each page's Play starts from, by the page's id. Links
///          of objects deleted are left out (their rows are kept, and serve again if the object is put
///          back under its id)
pub fn read_play(connection: &Connection) -> Result<Value, DbError> {
    // The page of each region: the first of it, as the notebook lists them
    let mut pages: HashMap<i64, i64> = HashMap::new();
    let mut known_pages: Vec<i64> = Vec::new();
    {
        let mut statement = connection.prepare_cached("SELECT id, region FROM page ORDER BY id")?;
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            let (id, region): (i64, i64) = (row.get(0)?, row.get(1)?);
            pages.entry(region).or_insert(id);
            known_pages.push(id);
        }
    }
    let page_of = |x: f64, y: f64| pages.get(&i64::from(inside_at(x, y))).copied();

    let mut links = Vec::new();
    {
        let mut statement = connection.prepare_cached(
            "SELECT a.brick, a.event, a.action, a.target, a.transition, a.duration, a.value,
                    b.x, b.y, t.x, t.y, t.width, t.height, t.shape
             FROM brick_action a
             JOIN brick b ON b.id = a.brick
             LEFT JOIN brick t ON t.id = a.target AND a.action IN ('screen', 'overlay')
             ORDER BY a.brick, a.event",
        )?;
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            let event: i64 = row.get(1)?;
            let link = Link {
                action: row.get(2)?,
                target: row.get(3)?,
                transition: row.get(4)?,
                duration: row.get(5)?,
                value: row.get(6)?,
            };
            let mut entry = link_json(&link);
            let fields = entry.as_object_mut().expect("a link is an object");
            let (bx, by): (f64, f64) = (row.get(7)?, row.get(8)?);
            let target_shape: Option<i64> = row.get(13)?;
            fields.insert("brick".into(), json!(row.get::<_, i64>(0)?));
            fields.insert("event".into(), json!(EVENTS[usize::from(event == 1)]));

            if let Some(page) = page_of(bx, by) {
                fields.insert("page".into(), json!(page));
            }

            let broken = if to_frame(&link.action) {
                match target_shape {
                    Some(shape) if shape == i64::from(SHAPE_FRAME) => {
                        let (x, y, width, height): (f64, f64, f64, f64) =
                            (row.get(9)?, row.get(10)?, row.get(11)?, row.get(12)?);
                        fields.insert(
                            "box".into(),
                            json!({ "x": x, "y": y, "width": width, "height": height }),
                        );

                        if let Some(page) = page_of(x, y) {
                            fields.insert("targetPage".into(), json!(page));
                        }

                        false
                    }
                    _ => true,
                }
            } else if link.action == "page" {
                !known_pages.contains(&link.target.unwrap_or(0))
            } else {
                false
            };

            if broken {
                fields.insert("broken".into(), json!(true));
            }

            links.push(entry);
        }
    }

    let mut starts = Map::new();
    {
        let mut statement = connection.prepare_cached(
            "SELECT s.page, s.brick FROM play_start s
             JOIN brick b ON b.id = s.brick AND b.shape = ?1",
        )?;
        let mut rows = statement.query([i64::from(SHAPE_FRAME)])?;

        while let Some(row) = rows.next()? {
            let (page, brick): (i64, i64) = (row.get(0)?, row.get(1)?);
            starts.insert(page.to_string(), json!(brick));
        }
    }

    Ok(json!({ "links": links, "starts": starts }))
}

/// play_routes
///
/// Returns: Play's routes, for the API's (http.rs): GET /v1/play, what Play reads;
///          PUT /v1/bricks/{id}/links, an object's links set (`{ "press": link | null, "hover": link |
///          null }`, an event left out kept as it is); PUT /v1/pages/{id}/play-start, the screen a
///          page's Play starts from (`{ "brick": id | null }`)
pub fn play_routes() -> axum::Router<Arc<App>> {
    axum::Router::new()
        .route("/v1/play", get(play_get))
        .route("/v1/bricks/{id}/links", put(links_put))
        .route("/v1/pages/{id}/play-start", put(start_put))
}

async fn play_get(State(app): State<Arc<App>>) -> Answer {
    let worker = app.clone();
    let value = blocking(move || read_play(&*lock(&worker.reader)?)).await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

// The id of a path, a whole number past 0
fn id_of(text: &str) -> Result<i64, HttpError> {
    text.parse::<i64>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or_else(|| HttpError::new(400, "Validation failed (numeric string is expected)"))
}

fn body_of(body: &Bytes) -> Result<Map<String, Value>, HttpError> {
    let value: Value = if body.is_empty() {
        json!({})
    } else {
        serde_json::from_slice(body).map_err(|error| HttpError::new(400, error.to_string()))?
    };

    value
        .as_object()
        .cloned()
        .ok_or_else(|| HttpError::new(400, "The body is an object."))
}

async fn links_put(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let brick = id_of(&id)?;
    let body = body_of(&body)?;
    let mut asked: Vec<(i64, Option<Link>)> = Vec::new();

    for (key, value) in &body {
        let Some(event) = EVENTS.iter().position(|event| event == key) else {
            return Err(HttpError::new(
                400,
                format!("No event \"{key}\": press or hover."),
            ));
        };
        let link = parse_link(value).map_err(|reason| HttpError::new(400, reason))?;
        asked.push((i64::try_from(event).unwrap_or(0), link));
    }

    let writer = app.writer.clone();
    let outcome = blocking(move || {
        let mut connection = lock(&writer)?;
        let transaction = connection.transaction()?;
        let found: Option<i64> = transaction
            .prepare_cached("SELECT id FROM brick WHERE id = ?1")?
            .query_row([brick], |row| row.get(0))
            .optional()?;

        if found.is_none() {
            return Ok(Err((404, format!("No object {brick}."))));
        }

        for (event, link) in &asked {
            if let Err(reason) = write_link(&transaction, brick, *event, link.as_ref())? {
                return Ok(Err((400, reason)));
            }
        }

        let links = links_of(&transaction, brick)?;
        transaction.commit()?;
        Ok(Ok(links.unwrap_or_else(|| json!({}))))
    })
    .await?;

    match outcome {
        Ok(links) => Ok(json_response(
            StatusCode::OK,
            serde_json::to_vec(&links).unwrap_or_default(),
        )),
        Err((status, message)) => Err(HttpError::new(status, message)),
    }
}

async fn start_put(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let page = id_of(&id)?;
    let body = body_of(&body)?;
    let brick = match body.get("brick") {
        None | Some(Value::Null) => None,
        Some(brick) => Some(
            brick
                .as_i64()
                .filter(|brick| *brick > 0)
                .ok_or_else(|| HttpError::new(400, "A screen is a frame's id."))?,
        ),
    };
    let writer = app.writer.clone();
    let outcome = blocking(move || {
        let connection = lock(&writer)?;
        let known: Option<i64> = connection
            .prepare_cached("SELECT id FROM page WHERE id = ?1")?
            .query_row([page], |row| row.get(0))
            .optional()?;

        if known.is_none() {
            return Ok(Err((404, format!("No page {page}."))));
        }

        let Some(brick) = brick else {
            connection
                .prepare_cached("DELETE FROM play_start WHERE page = ?1")?
                .execute([page])?;
            return Ok(Ok(json!({ "page": page, "brick": null })));
        };
        let shape: Option<i64> = connection
            .prepare_cached("SELECT shape FROM brick WHERE id = ?1")?
            .query_row([brick], |row| row.get(0))
            .optional()?;

        if shape != Some(i64::from(SHAPE_FRAME)) {
            return Ok(Err((400, format!("The screen {brick} is no frame."))));
        }

        write_start(&connection, page, brick)?;
        Ok(Ok(json!({ "page": page, "brick": brick })))
    })
    .await?;

    match outcome {
        Ok(value) => Ok(json_response(
            StatusCode::OK,
            serde_json::to_vec(&value).unwrap_or_default(),
        )),
        Err((status, message)) => Err(HttpError::new(status, message)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_read_and_refused() {
        let link = parse_link(&json!({ "action": "screen", "target": 4, "transition": "left" }))
            .expect("a link")
            .expect("not null");
        assert_eq!(link.duration, DEFAULT_DURATION);
        assert_eq!(
            link_json(&link),
            json!({ "action": "screen", "target": 4, "transition": "left" })
        );
        assert_eq!(parse_link(&Value::Null), Ok(None));
        assert!(parse_link(&json!({ "action": "screen" })).is_err());
        assert!(parse_link(&json!({ "action": "back", "target": 3 })).is_err());
        assert!(parse_link(&json!({ "action": "fly" })).is_err());
        assert!(parse_link(&json!({ "action": "back", "duration": 9000 })).is_err());
        assert!(parse_link(&json!({ "action": "back", "colour": 1 })).is_err());
        assert!(parse_link(&json!({ "action": "close", "transition": "spin" })).is_err());
    }
}
