// The prefabs' routes (docs/specs/variables-and-prefabs.md, steps 3 and 4), apart from http.rs:
// the list Insert shows, a prefab made, renamed, given variants or unmade, the bricks a copy is
// placed from, the picture of its card, the links of a page's copies (for the page to show its own
// copies following a change at once), what the inspector shows of a brick, and the actions of a
// copy (Detach, Give my changes to the original, a variant chosen), each answering what undoes it.
// The work is prefabs.rs's; the writes run in one transaction on the writer.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use applied_contracts::brick::inside_at;
use applied_contracts::change::parse_changes;
use axum::body::{Body, Bytes};
use axum::extract::{Path as UrlPath, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::IntoResponse;
use rusqlite::{Connection, TransactionBehavior};
use serde_json::{Map, Value, json};

use crate::changes::{apply_changes, read_brick};
use crate::db::DbError;
use crate::http::{
    Answer, App, HttpError, batch_error, blocking, integer, json_body, json_response,
};
use crate::play::{EVENTS, parse_link, put_link};
use crate::prefab_links::link_changed;
use crate::prefabs::{
    Made, Parts, add_variant, copy_root_of, detach, list_json, make_prefab, original_for,
    page_json, part_json, push_to_original, relink, rename_prefab, set_marks, set_properties,
    switch_variant, template_json, tree_of, unmake_prefab,
};
use crate::thumbs::paint_bricks;
use crate::trace::{reading, spawn_working, writing};

/// parts_of
///
/// Args:    body: a batch as received
/// Returns: its `parts`, by the reference of a brick it creates, the original's brick each follows,
///          and its `links`, the brick whose links each takes
pub fn parts_of(body: &Value) -> Parts {
    let bricks = |key: &str| -> HashMap<String, i64> {
        body.get(key)
            .and_then(Value::as_object)
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|(reference, brick)| Some((reference.clone(), brick.as_i64()?)))
                    .collect()
            })
            .unwrap_or_default()
    };

    Parts {
        sources: bricks("parts"),
        links: bricks("links"),
        arrows: bricks("arrows"),
    }
}

// A write in one transaction on the writer, the baker told; a refusal answered with its status
async fn write(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Result<Value, DbError> + Send + 'static,
) -> Answer {
    let writer = app.writer.clone();
    let done = spawn_working(move || -> Result<Value, DbError> {
        let mut connection = writing(&writer)?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let value = work(&transaction)?;
        transaction.commit()?;
        Ok(value)
    })
    .await
    .map_err(|error| HttpError::from(DbError::from(error.to_string())))?;
    let value = done.map_err(batch_error)?;
    app.baker.changed();

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

// A read on the reader; 404 when it finds nothing
async fn read(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Result<Option<Value>, DbError> + Send + 'static,
) -> Answer {
    let app = app.clone();
    let found = blocking(move || work(&*reading(&app.reader)?))
        .await?
        .ok_or_else(|| HttpError::new(404, "No such prefab."))?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

/// list
///
/// Returns: GET /v1/prefabs: `{ rev, prefabs }`
pub async fn list(State(app): State<Arc<App>>) -> Answer {
    read(&app, |connection| list_json(connection).map(Some)).await
}

/// make
///
/// Returns: POST /v1/prefabs `{ bricks: [ids], name?, group? }`: `{ prefab, original }`
pub async fn make(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let bricks: Vec<i64> = body
        .get("bricks")
        .and_then(Value::as_array)
        .map(|ids| ids.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    let name = body.get("name").and_then(Value::as_str).map(str::to_owned);
    let group = body
        .get("group")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();

    write(&app, move |connection| {
        let Made { prefab, original } = make_prefab(connection, &bricks, name.as_deref(), &group)?;
        Ok(json!({ "prefab": prefab, "original": original }))
    })
    .await
}

/// change
///
/// Returns: PATCH /v1/prefabs/{id} `{ name?, group?, properties?, values?: { brick: [values] } }`:
///          the prefab as it now is
pub async fn change(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let body = json_body(&body)?;

    write(&app, move |connection| {
        let text = |key: &str| body.get(key).and_then(Value::as_str).map(str::to_owned);
        let name = text("name");
        let group = text("group");

        if name.is_some() || group.is_some() {
            rename_prefab(connection, id, name.as_deref(), group.as_deref())?;
        }

        if let Some(properties) = body.get("properties").and_then(Value::as_array) {
            let properties: Vec<String> = properties
                .iter()
                .filter_map(Value::as_str)
                .map(|name| name.trim().chars().take(40).collect())
                .collect();
            let values: BTreeMap<i64, Vec<String>> = body
                .get("values")
                .and_then(Value::as_object)
                .map(|values| {
                    values
                        .iter()
                        .filter_map(|(brick, list)| {
                            Some((
                                brick.parse().ok()?,
                                list.as_array()?
                                    .iter()
                                    .filter_map(Value::as_str)
                                    .map(|value| value.trim().chars().take(40).collect())
                                    .collect(),
                            ))
                        })
                        .collect()
                })
                .unwrap_or_default();
            set_properties(connection, id, &properties, &values)?;
        }

        Ok(crate::prefabs::prefab_json(connection, id)?.unwrap_or(Value::Null))
    })
    .await
}

/// unmake
///
/// Returns: DELETE /v1/prefabs/{id}: `{}`, its originals and copies ordinary objects
pub async fn unmake(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;

    write(&app, move |connection| {
        unmake_prefab(connection, id)?;
        Ok(json!({}))
    })
    .await
}

/// template
///
/// Returns: GET /v1/prefabs/{id}/template[?variant=brick]: the bricks a copy is placed from
pub async fn template(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    axum::extract::Query(query): axum::extract::Query<HashMap<String, String>>,
) -> Answer {
    let id = integer(&id)?;
    let variant = query.get("variant").and_then(|brick| brick.parse().ok());

    read(&app, move |connection| {
        let original = match variant {
            Some(brick) => Some(brick),
            None => original_for(connection, id, None)?,
        };

        match original {
            Some(original) => template_json(connection, original),
            None => Ok(None),
        }
    })
    .await
}

/// picture
///
/// Returns: GET /v1/prefabs/{id}/picture/{rev}: its first original painted, a PNG, immutable for
///          the revision named (the page asks again with the prefabs' revision)
pub async fn picture(
    State(app): State<Arc<App>>,
    UrlPath((id, _rev)): UrlPath<(String, String)>,
) -> Answer {
    let id = integer(&id)?;
    let app = app.clone();
    let png = blocking(move || -> Result<Option<Vec<u8>>, DbError> {
        let connection = reading(&app.reader)?;
        let Some(original) = original_for(&connection, id, None)? else {
            return Ok(None);
        };
        let Some(frame) = read_brick(&connection, original)? else {
            return Ok(None);
        };
        let keep: HashSet<i64> = tree_of(&connection, original)?
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        let bounds = [
            frame.x,
            frame.y,
            frame.x + frame.width,
            frame.y + frame.height,
        ];

        paint_bricks(
            &connection,
            inside_at(frame.x, frame.y),
            &keep,
            bounds,
            frame.fill,
        )
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No picture."))?;
    let mut response = (StatusCode::OK, Body::from(png)).into_response();
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable"),
    );

    Ok(response)
}

/// variant_add
///
/// Returns: POST /v1/prefabs/{id}/variants `{ from: brick }`: `{ original }`, the new variant
pub async fn variant_add(
    State(app): State<Arc<App>>,
    UrlPath(_id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let body = json_body(&body)?;
    let Some(from) = body.get("from").and_then(Value::as_i64) else {
        return Err(HttpError::new(400, "from: not a brick"));
    };

    write(&app, move |connection| {
        Ok(json!({ "original": add_variant(connection, from)? }))
    })
    .await
}

/// page
///
/// Returns: GET /v1/pages/{id}/prefabs: the page's copies' links and its originals
pub async fn page(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;

    read(&app, move |connection| {
        let region: Option<i64> = rusqlite::OptionalExtension::optional(connection.query_row(
            "SELECT region FROM page WHERE id = ?1",
            [id],
            |row| row.get(0),
        ))?;

        match region {
            Some(region) => {
                page_json(connection, region.clamp(0, i64::from(u32::MAX)) as u32).map(Some)
            }
            None => Ok(None),
        }
    })
    .await
}

/// part
///
/// Returns: GET /v1/bricks/{id}/prefab: what the inspector shows of the brick (prefabs::part_json)
pub async fn part(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;

    read(&app, move |connection| part_json(connection, id).map(Some)).await
}

/// act
///
/// Returns: POST /v1/bricks/{id}/prefab/{action}, on the copy holding the brick:
///          - detach: `{ parts }`, its links as they were;
///          - push: `{ changes, links, marks }`, the original's bricks, their links and the copy's
///            marks as they were;
///          - variant `{ original }`: `{ original }`, the variant it showed
pub async fn act(
    State(app): State<Arc<App>>,
    UrlPath((id, action)): UrlPath<(String, String)>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let body = json_body(&body)?;

    write(&app, move |connection| {
        let Some(root) = copy_root_of(connection, id)? else {
            return Err(crate::changes::refused(format!(
                "Brick {id} is no copy of a prefab."
            )));
        };

        match action.as_str() {
            "detach" => Ok(json!({ "parts": detach(connection, root)? })),
            "push" => {
                let pushed = push_to_original(connection, root)?;
                Ok(json!({
                    "changes": pushed.undo,
                    "links": pushed.links,
                    "marks": pushed.marks,
                }))
            }
            "variant" => {
                let Some(original) = body.get("original").and_then(Value::as_i64) else {
                    return Err(crate::changes::refused("original: not a brick".into()));
                };
                let was: Option<i64> =
                    rusqlite::OptionalExtension::optional(connection.query_row(
                        "SELECT source FROM prefab_part WHERE brick = ?1",
                        [root],
                        |row| row.get(0),
                    ))?;
                switch_variant(connection, root, original)?;
                Ok(json!({ "original": was }))
            }
            _ => Err(crate::changes::refused(format!(
                "No action {action}: detach, push or variant."
            ))),
        }
    })
    .await
}

/// restore
///
/// Returns: POST /v1/prefabs/restore `{ parts?, marks?, changes?, links? }`: `{}`, what an action
///          answered put back: the bricks' links to the original, then the marks, then the changes
///          (the original's bricks) and their links in Play, carried
pub async fn restore(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let rows = |key: &str, width: usize| -> Vec<Vec<i64>> {
        body.get(key)
            .and_then(Value::as_array)
            .map(|rows| {
                rows.iter()
                    .filter_map(|row| {
                        let values: Vec<i64> =
                            row.as_array()?.iter().filter_map(Value::as_i64).collect();
                        (values.len() == width).then_some(values)
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    let parts: Vec<[i64; 4]> = rows("parts", 4)
        .into_iter()
        .map(|row| [row[0], row[1], row[2], row[3]])
        .collect();
    let marks: Vec<[i64; 2]> = rows("marks", 2)
        .into_iter()
        .map(|row| [row[0], row[1]])
        .collect();
    let mut links = Vec::new();

    for one in body
        .get("links")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let event = EVENTS
            .iter()
            .position(|event| one.get("event").and_then(Value::as_str) == Some(event));
        let (Some(brick), Some(event)) = (one.get("brick").and_then(Value::as_i64), event) else {
            return Err(HttpError::new(400, "links: a brick, its event, its link"));
        };
        let link = parse_link(one.get("link").unwrap_or(&Value::Null))
            .map_err(|reason| HttpError::new(400, reason))?;
        links.push((brick, event as i64, link));
    }

    let changes = match body.get("changes").and_then(Value::as_array) {
        Some(list) if !list.is_empty() => Some(
            parse_changes(&json!({ "changes": list }))
                .map_err(|error| HttpError::new(400, error.0))?,
        ),
        _ => None,
    };

    write(&app, move |connection| {
        if !parts.is_empty() {
            relink(connection, &parts)?;
        }

        set_marks(connection, &marks)?;

        if let Some(changes) = changes {
            apply_changes(connection, &changes)?;
        }

        for (brick, event, link) in &links {
            if read_brick(connection, *brick)?.is_some() {
                put_link(connection, *brick, *event, link.as_ref())?;
                link_changed(connection, *brick, *event)?;
            }
        }

        Ok(Value::Object(Map::new()))
    })
    .await
}
