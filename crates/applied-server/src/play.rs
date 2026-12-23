// Playing the screens (docs/specs/variables-and-prefabs.md, step 5) in the server: the links of the
// objects, kept in `brick_action` beside the bricks rather than in their columns, so that a board with
// none pays nothing and no chunk changes; and the screen each page's Play starts from (`play_start`).
//
// A link is read with its target's box and page, so that Play flies to a screen it has not loaded
// yet, and with whether it is broken: its target deleted, or no longer a frame. A broken link is kept
// as it is, shown so in the inspector and passed over in Play, and comes back to life with nothing to
// do if its target is put back under the same id. The agents' tools write and read links through the
// same functions (agents/board.rs). What a link is to a prefab's copies, and what "change a variant"
// leads to, are in prefab_links.rs.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use applied_contracts::brick::{SHAPE_FRAME, inside_at};
use axum::body::Bytes;
use axum::extract::{Path as UrlPath, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, put};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Map, Value, json};

use crate::db::DbError;
use crate::http::{Answer, App, HttpError, blocking, json_response};
use crate::prefab_links::{Switch, link_changed, preview, variant_choices, variant_lead};
use crate::prefabs::MAX_PROPERTIES;
use crate::trace::{reading, writing};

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
/// long, and the variant chosen by "change a variant": the values its prefab's properties take, by
/// their names, the properties left out kept as they are.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Link {
    pub action: String,
    pub target: Option<i64>,
    pub transition: String,
    pub duration: i64,
    pub variant: BTreeMap<String, String>,
}

/// An object's links, by event (EVENTS).
pub type Links = [Option<Link>; 2];

// Whether an action leads to a frame, or to a page, by its target
fn to_frame(action: &str) -> bool {
    action == "screen" || action == "overlay"
}

/// parse_link
///
/// Args:    value: a link as the API and the agents give it: `{ "action", "target"?, "transition"?,
///          "duration"?, "variant"? }`, or null for none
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
        !["action", "target", "transition", "duration", "variant"].contains(&key.as_str())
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
    let variant = match fields.get("variant") {
        None | Some(Value::Null) => BTreeMap::new(),
        Some(Value::Object(values)) => values
            .iter()
            .map(|(property, value)| {
                value
                    .as_str()
                    .filter(|value| value.chars().count() <= 40 && property.chars().count() <= 40)
                    .map(|value| (property.clone(), value.to_owned()))
                    .ok_or("A variant is { property: value }, as the prefab names them.")
            })
            .collect::<Result<_, _>>()?,
        Some(_) => {
            return Err("A variant is { property: value }, as the prefab names them.".into());
        }
    };

    if (action == "variant") == variant.is_empty() || variant.len() > MAX_PROPERTIES {
        return Err(if action == "variant" {
            format!(
                "A link that does \"variant\" needs the variant: 1 to {MAX_PROPERTIES} properties."
            )
        } else {
            format!("A link that does \"{action}\" takes no variant.")
        });
    }

    Ok(Some(Link {
        action: action.into(),
        target,
        transition: transition.into(),
        duration,
        variant,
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

    if !link.variant.is_empty() {
        fields.insert("variant".into(), json!(link.variant));
    }

    Value::Object(fields)
}

/// write_link
///
/// Args:    connection: in a transaction; brick: the object's id; event: 0 for a press, 1 for the
///          mouse over it; link: its link, None for none
/// Returns: Ok(Err(reason)) when the target of a screen or of a frame opened over is no frame, a
///          page's is no page, or no prefab holding the object has the variant: nothing is written
///          then. The link of a prefab's original is carried to its copies, a copy's marked as its own
///          change (prefab_links.rs)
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
        } else if link.action == "variant"
            && variant_lead(connection, brick, &link.variant)?.is_none()
        {
            return Ok(Err(format!(
                "Brick {brick} is in no prefab that has the variant {}.",
                json!(link.variant)
            )));
        }
    }

    put_link(connection, brick, event, link)?;
    link_changed(connection, brick, event)?;

    Ok(Ok(()))
}

/// put_link
///
/// Args:    as write_link
/// Returns: once the row is written as it is, its target not checked and nothing carried: for a link
///          that follows another, broken or not
pub(crate) fn put_link(
    connection: &Connection,
    brick: i64,
    event: i64,
    link: Option<&Link>,
) -> Result<(), DbError> {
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
                if link.variant.is_empty() {
                    String::new()
                } else {
                    json!(link.variant).to_string()
                }
            ])?;
    }

    Ok(())
}

// A link from a row's action, target, transition, duration and value, from column `at`
fn link_of_row(row: &rusqlite::Row<'_>, at: usize) -> rusqlite::Result<Link> {
    Ok(Link {
        action: row.get(at)?,
        target: row.get(at + 1)?,
        transition: row.get(at + 2)?,
        duration: row.get(at + 3)?,
        variant: serde_json::from_str(&row.get::<_, String>(at + 4)?).unwrap_or_default(),
    })
}

/// read_links
///
/// Args:    connection; brick: an object's id
/// Returns: its links, by event: its rows are read even once it is deleted
pub(crate) fn read_links(connection: &Connection, brick: i64) -> Result<Links, DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT event, action, target, transition, duration, value FROM brick_action
         WHERE brick = ?1",
    )?;
    let mut rows = statement.query([brick])?;
    let mut links: Links = [None, None];

    while let Some(row) = rows.next()? {
        let event: i64 = row.get(0)?;
        links[usize::from(event == 1)] = Some(link_of_row(row, 1)?);
    }

    Ok(links)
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
    let mut links = Map::new();

    for (event, link) in EVENTS.iter().zip(read_links(connection, brick)?) {
        if let Some(link) = link {
            links.insert((*event).into(), link_json(&link));
        }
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
/// Returns: what Play reads: `links`, each object's link with its target's box and page (for a
///          variant, the prefab's copy or original it changes, `instance`, and the original it is
///          then shown as, `original`), and whether it is broken; `starts`, the screen each page's Play starts from, by the page's id. Links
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
            let link = link_of_row(row, 2)?;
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
            } else if link.action == "variant" {
                match variant_lead(connection, row.get(0)?, &link.variant)? {
                    Some(lead) => {
                        fields.insert("instance".into(), json!(lead.instance));
                        fields.insert("original".into(), json!(lead.original));
                        false
                    }
                    None => true,
                }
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
///          page's Play starts from (`{ "brick": id | null }`); GET /v1/play/variants?switches=…, what
///          Play shows once variants are switched, nothing written; GET /v1/bricks/{id}/variants, the
///          variants a link of the object may change
pub fn play_routes() -> axum::Router<Arc<App>> {
    axum::Router::new()
        .route("/v1/play", get(play_get))
        .route("/v1/play/variants", get(variants_get))
        .route("/v1/bricks/{id}/variants", get(choices_get))
        .route("/v1/bricks/{id}/links", put(links_put))
        .route("/v1/pages/{id}/play-start", put(start_put))
}

async fn play_get(State(app): State<Arc<App>>) -> Answer {
    let worker = app.clone();
    let value = blocking(move || read_play(&*reading(&worker.reader)?)).await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

// What Play shows with variants switched: `switches=<instance>:<original>,…`, an instance a brick's
// id, then, for one that only a switch before made, the original's bricks it follows (`12.40`). The
// switches are made as a person's are, in a transaction never committed, so that a page is shown
// exactly what the board would be, and the board is left as it is
async fn variants_get(
    State(app): State<Arc<App>>,
    Query(query): Query<HashMap<String, String>>,
) -> Answer {
    let mut switches: Vec<Switch> = Vec::new();

    for one in query
        .get("switches")
        .map_or("", String::as_str)
        .split(',')
        .filter(|one| !one.is_empty())
    {
        let wrong = || HttpError::new(400, format!("No switch \"{one}\": instance:original."));
        let (instance, original) = one.split_once(':').ok_or_else(wrong)?;
        let path: Vec<i64> = instance
            .split('.')
            .map(str::parse)
            .collect::<Result<_, _>>()
            .map_err(|_| wrong())?;
        switches.push((path, original.parse().map_err(|_| wrong())?));
    }

    let writer = app.writer.clone();
    let value = blocking(move || {
        let mut connection = writing(&writer)?;
        // Dropped, never committed: undone
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        preview(&transaction, &switches)
    })
    .await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

async fn choices_get(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let brick = id_of(&id)?;
    let worker = app.clone();
    let value = blocking(move || variant_choices(&*reading(&worker.reader)?, brick)).await?;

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
        let mut connection = writing(&writer)?;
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
        let connection = writing(&writer)?;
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

        let switch = json!({ "action": "variant", "variant": { "State": "On" } });
        let link = parse_link(&switch).expect("a link").expect("not null");
        assert_eq!(link_json(&link), switch);
        assert!(parse_link(&json!({ "action": "variant" })).is_err());
        assert!(parse_link(&json!({ "action": "variant", "variant": {} })).is_err());
        assert!(parse_link(&json!({ "action": "variant", "variant": { "State": 1 } })).is_err());
        assert!(parse_link(&json!({ "action": "back", "variant": { "State": "On" } })).is_err());
    }
}
