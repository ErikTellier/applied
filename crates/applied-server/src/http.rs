// The board's HTTP API (docs/specs/live-layer.md, API; docs/specs/engine-optimisation.md), as
// apps/api's board.controller.ts answered it, byte for byte where the page or the tests read it:
// the description with its ETag, the batches of changes, the title, and the baked assets (chunks,
// arrows' snapshot, preview, portals' thumbnails), immutable once named by their revision. The SQLite work runs on
// tokio's blocking threads, each kind on its own connection: one writer (batches, title), one
// reader for the requests (a read never waits for a write, WAL), and the baker's own.

use crate::agents::routes::{MCP_PATH, agents_get, agents_put, agents_undo, mcp_other, mcp_post};
use crate::agents::{AgentMode, Agents};
use crate::project::{
    Desktop, action_named, check_project_file, project_json, project_name, search_from,
};
use crate::site::new_token;
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, Mutex};

use applied_contracts::change::parse_changes;
use applied_contracts::title::parse_title;
use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path as UrlPath, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post, put};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::baker::Baker;
use crate::changes::{BatchError, save_changes};
use crate::db::{DbError, migrate, open};
use crate::notebook::{
    Outcome, create_page, create_section, delete_section, update_page, update_section, write_order,
};
use crate::notes::{MAX_NOTE_BYTES, NoteSave, ink_rule, read_note, write_note};
use crate::store::{
    Asset, AssetCache, KnownBoard, MAX_GROUP_BLOCK, ensure_board, read_board_since, reserve_groups,
    write_title,
};
use crate::thumbs::paint_sharp;

/// The largest body a request may carry: a batch of strokes' points, base64, fits
/// (docs/specs/pencil.md; 500 strokes of 1 024 points take about 3.4 MiB).
pub const BODY_LIMIT: usize = 8 * 1024 * 1024;

const IMMUTABLE: &str = "public, max-age=31536000, immutable";

/// App
///
/// Usage:  the server's state, shared by the routes and the baker: the board file's connections
/// and what is kept in memory between requests.
pub struct App {
    pub writer: Arc<Mutex<Connection>>,
    pub(crate) reader: Mutex<Connection>,
    described: Mutex<Option<KnownBoard>>,
    assets: Mutex<AssetCache>,
    // The sharp thumbnails painted last (docs/specs/portal-zoom.md), by inside and revision, the
    // most recent last: SHARP_KEPT at most
    sharp: Mutex<Vec<SharpThumb>>,
    pub baker: Baker,
    // The desktop app around the server, if any (docs/specs/notebook.md, step 4)
    desktop: Option<Arc<dyn Desktop>>,
    /// The agents' state: their mode and token (docs/specs/mcp.md).
    pub agents: Agents,
}

// A sharp thumbnail painted: its inside and revision, its PNG
type SharpThumb = ((i64, i64), Arc<Vec<u8>>);

// The sharp thumbnails kept painted: a few portals zoomed into at once, several pages
const SHARP_KEPT: usize = 8;

impl App {
    /// open
    ///
    /// Args:    path: the board's file (created when missing)
    /// Returns: the app on it, the file migrated and holding a board, its baker started (a bake
    ///          at once, for what the last run left unbaked); must run inside tokio
    pub fn open(path: &Path) -> Result<Arc<App>, DbError> {
        Self::open_with(path, None)
    }

    /// open_with
    ///
    /// Args:    path: the project's file; desktop: the app around the server, if any
    /// Returns: as `open`; refused, untouched, when the file is another program's database
    pub fn open_with(path: &Path, desktop: Option<Arc<dyn Desktop>>) -> Result<Arc<App>, DbError> {
        check_project_file(path)?;
        let mut writer = open(path)?;
        migrate(&mut writer)?;
        ensure_board(&mut writer)?;
        let writer = Arc::new(Mutex::new(writer));
        let baker = Baker::start(open(path)?, writer.clone());
        let agents = Agents::new(
            desktop
                .as_ref()
                .map_or(AgentMode::Off, |desktop| desktop.agent_mode()),
            new_token()?,
            project_name(path),
        );

        Ok(Arc::new(App {
            writer,
            reader: Mutex::new(open(path)?),
            described: Mutex::new(None),
            assets: Mutex::new(AssetCache::default()),
            sharp: Mutex::new(Vec::new()),
            baker,
            desktop,
            agents,
        }))
    }

    /// listening
    ///
    /// Args:    address: the server's, once it listens
    /// Returns: once agents know where it is, and the desktop app is told (docs/specs/mcp.md)
    pub fn listening(&self, address: std::net::SocketAddr) {
        self.agents.set_address(address);
        self.agents_changed();
    }

    /// agents_changed
    ///
    /// Returns: once the desktop app knows the agents' state now, if there is one
    pub fn agents_changed(&self) {
        if let (Some(desktop), Some(link)) = (&self.desktop, self.agents.link()) {
            desktop.agents_changed(&link);
        }
    }

    /// relay
    ///
    /// Returns: the desktop app's own program, which relays an MCP client, None without it
    pub fn relay(&self) -> Option<std::path::PathBuf> {
        self.desktop.as_ref().and_then(|desktop| desktop.relay())
    }
}

/// router
///
/// Args:    app: the server's state
/// Returns: the API's routes, under /v1/board
pub fn router(app: Arc<App>) -> Router {
    api_routes()
        .fallback(not_found)
        // A route's path asked with another method is no route at all, as Express answered it
        // (404 "Cannot DELETE /v1/board"), not axum's 405
        .method_not_allowed_fallback(not_found)
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .with_state(app)
}

/// api_routes
///
/// Returns: the API's routes alone, under /v1 (anything else under /v1 answered 404 as Express
/// did), for `router` and for the site that serves the front too (site.rs)
pub fn api_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/v1/board", get(describe))
        .route("/v1/board/title", put(title))
        .route("/v1/board/groups", post(groups))
        .route("/v1/sections", post(section_create))
        .route(
            "/v1/sections/{id}",
            patch(section_update).delete(section_delete),
        )
        .route("/v1/pages", post(page_create))
        .route("/v1/pages/{id}", patch(page_update).delete(page_delete))
        // A note's text (docs/specs/notes.md)
        .route("/v1/pages/{id}/body", get(note_read).put(note_write))
        .route("/v1/pages/{id}/problems", get(page_problems))
        .route("/v1/models/{id}", get(model_read))
        .route("/v1/models/{id}/remove", post(model_remove))
        .route("/v1/models/{id}/restore", post(model_restore))
        .route("/v1/notebook/order", put(order))
        .route("/v1/project", get(project))
        .route("/v1/project/{action}", post(project_action))
        .route("/v1/search", get(find))
        .route("/v1/board/{version}/changes", post(change))
        .route("/v1/board/{version}/chunks/{cx}/{cy}/{rev}", get(chunk))
        .route("/v1/board/{version}/arrows/{rev}", get(arrows))
        .route("/v1/board/{version}/preview/{file}", get(preview))
        .route("/v1/board/{version}/inside/{id}/{file}", get(inside_thumb))
        // A picture's own body limit, larger than a batch's (docs/specs/images.md)
        .route(
            "/v1/images",
            post(crate::images::upload)
                .layer(DefaultBodyLimit::max(crate::images::MAX_IMAGE_BYTES)),
        )
        .route("/v1/images/{hash}", get(crate::images::picture_info))
        .route(
            "/v1/images/{hash}/{level}",
            get(crate::images::picture_file),
        )
        // The agents' way in (docs/specs/mcp.md)
        .route(MCP_PATH, post(mcp_post).get(mcp_other).delete(mcp_other))
        .route("/v1/agents", get(agents_get).put(agents_put))
        .route("/v1/agents/undo", post(agents_undo))
        .route("/v1", axum::routing::any(not_found))
        .route("/v1/{*rest}", axum::routing::any(not_found))
        .method_not_allowed_fallback(not_found)
}

/// HttpError
///
/// Usage:  an error answered as NestJS answered its exceptions: {statusCode, message, error}.
pub struct HttpError {
    status: StatusCode,
    message: String,
}

impl HttpError {
    pub(crate) fn new(status: u16, message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            message: message.into(),
        }
    }
}

impl From<DbError> for HttpError {
    fn from(error: DbError) -> Self {
        eprintln!("applied-server: {error}");

        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: "Internal server error".into(),
        }
    }
}

impl IntoResponse for HttpError {
    fn into_response(self) -> Response {
        let body = if self.status == StatusCode::INTERNAL_SERVER_ERROR {
            json!({ "statusCode": 500, "message": self.message })
        } else {
            json!({
                "statusCode": self.status.as_u16(),
                "message": self.message,
                "error": self.status.canonical_reason().unwrap_or(""),
            })
        };

        json_response(self.status, serde_json::to_vec(&body).unwrap_or_default())
    }
}

pub(crate) type Answer = Result<Response, HttpError>;

// The SQLite work on a blocking thread
pub(crate) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, DbError> + Send + 'static,
) -> Result<T, HttpError> {
    match tokio::task::spawn_blocking(work).await {
        Ok(result) => result.map_err(HttpError::from),
        Err(error) => Err(HttpError::from(DbError::from(error.to_string()))),
    }
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> Result<std::sync::MutexGuard<'_, T>, DbError> {
    mutex
        .lock()
        .map_err(|_| DbError::from("A lock is poisoned."))
}

pub(crate) fn json_response(status: StatusCode, body: Vec<u8>) -> Response {
    let mut response = (status, body).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    response
}

// A path's integer, as ParseIntPipe took it: digits after an optional minus only (/^-?\d+$/, so
// "+1" is refused as Rust's parse would not); one too large for an i64 names nothing that exists,
// so it saturates and is answered as an unknown version or asset, as NestJS answered it
fn integer(value: &str) -> Result<i64, HttpError> {
    let digits = value.strip_prefix('-').unwrap_or(value);

    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(HttpError::new(
            400,
            "Validation failed (numeric string is expected)",
        ));
    }

    Ok(value.parse::<i64>().unwrap_or(if value.starts_with('-') {
        i64::MIN
    } else {
        i64::MAX
    }))
}

// The body's JSON; an empty body reads as {} (as Express's parser left it)
fn json_body(body: &Bytes) -> Result<Value, HttpError> {
    if body.is_empty() {
        return Ok(Value::Object(Map::new()));
    }

    serde_json::from_slice(body).map_err(|error| HttpError::new(400, error.to_string()))
}

async fn describe(State(app): State<Arc<App>>, headers: HeaderMap) -> Answer {
    let worker = app.clone();
    let described = blocking(move || {
        let known = lock(&worker.described)?.clone();
        let read = read_board_since(&mut *lock(&worker.reader)?, known.as_ref())?;
        lock(&worker.described)?.clone_from(&read);
        Ok(read)
    })
    .await?;
    let Some(described) = described else {
        let mut response = json_response(StatusCode::OK, br#"{"count":0}"#.to_vec());
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        return Ok(response);
    };
    let etag = format!("\"{}\"", described.state.tag);
    let fresh = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        == Some(etag.as_str());
    let mut response = if fresh {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        json_response(StatusCode::OK, described.body)
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response.headers_mut().insert(
        header::ETAG,
        HeaderValue::from_str(&etag).map_err(|e| DbError::from(e.to_string()))?,
    );

    Ok(response)
}

async fn change(
    State(app): State<Arc<App>>,
    UrlPath(version): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let version = integer(&version)?;
    let changes =
        parse_changes(&json_body(&body)?).map_err(|error| HttpError::new(400, error.0))?;
    let writer = app.writer.clone();
    let saved = tokio::task::spawn_blocking(move || -> Result<_, DbError> {
        save_changes(&mut *lock(&writer)?, version, &changes)
    })
    .await
    .map_err(|error| HttpError::from(DbError::from(error.to_string())))?;
    let saved = match saved {
        Ok(saved) => saved,
        Err(error) => {
            return Err(match error.downcast::<BatchError>() {
                Ok(error) => HttpError::new(error.status, error.message),
                Err(error) => HttpError::from(error),
            });
        }
    };
    app.baker.changed();
    let ids: Map<String, Value> = saved
        .ids
        .into_iter()
        .map(|(reference, id)| (reference, json!(id)))
        .collect();

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "seq": saved.seq, "ids": ids })).unwrap_or_default(),
    ))
}

// The project's commands the window may show (docs/specs/notebook.md, step 4)
async fn project(State(app): State<Arc<App>>) -> Answer {
    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&project_json(app.desktop.as_deref())).unwrap_or_default(),
    ))
}

// A project's command handed to the desktop app, answered at once (202): what it does next (a
// dialog, another server) is its own. 404 without the app or for an action it does not know
async fn project_action(
    State(app): State<Arc<App>>,
    axum::extract::Path(name): axum::extract::Path<String>,
    body: Bytes,
) -> Answer {
    let Some(desktop) = app.desktop.clone() else {
        return Err(HttpError::new(
            404,
            "Projects are opened in the desktop app.",
        ));
    };
    let body = if body.is_empty() {
        Value::Null
    } else {
        json_body(&body)?
    };
    let Some(action) = action_named(&name, &body) else {
        return Err(HttpError::new(404, "No such project command."));
    };
    desktop.act(action);

    Ok(json_response(StatusCode::ACCEPTED, b"{}".to_vec()))
}

// The search (docs/specs/notebook.md, use case 8): `?q=`
async fn find(
    State(app): State<Arc<App>>,
    axum::extract::Query(query): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Answer {
    let words = query.get("q").cloned().unwrap_or_default();
    let open = query.get("page").and_then(|page| page.parse::<i64>().ok());
    let found = blocking(move || search_from(&*lock(&app.reader)?, &words, open)).await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

async fn title(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let title = parse_title(&json_body(&body)?).map_err(|message| HttpError::new(400, message))?;
    let writer = app.writer.clone();
    let saved = blocking(move || write_title(&*lock(&writer)?, &title)).await?;
    let Some(saved) = saved else {
        return Err(HttpError::new(404, "No board."));
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "title": saved })).unwrap_or_default(),
    ))
}

// A change of the notebook (docs/specs/notebook.md), written by the writer: its answer, or its
// refusal with its status
async fn notebook_change(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Outcome + Send + 'static,
) -> Answer {
    let writer = app.writer.clone();
    let outcome = blocking(move || work(&*lock(&writer)?)).await?;

    match outcome {
        Ok(value) => Ok(json_response(
            StatusCode::OK,
            serde_json::to_vec(&value).unwrap_or_default(),
        )),
        Err(refused) => Err(HttpError::new(refused.status, refused.message)),
    }
}

async fn section_create(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    notebook_change(&app, move |connection| create_section(connection, &body)).await
}

async fn section_update(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let (id, body) = (integer(&id)?, json_body(&body)?);
    notebook_change(&app, move |connection| {
        update_section(connection, id, &body)
    })
    .await
}

async fn section_delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    notebook_change(&app, move |connection| delete_section(connection, id)).await
}

async fn page_create(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let answer = notebook_change(&app, move |connection| create_page(connection, &body)).await;
    // A view made or given back may have written its model's copies
    app.baker.changed();
    answer
}

async fn page_update(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let (id, body) = (integer(&id)?, json_body(&body)?);
    notebook_change(&app, move |connection| update_page(connection, id, &body)).await
}

async fn page_delete(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    axum::extract::Query(query): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Answer {
    let id = integer(&id)?;
    // A main page's views go with it when asked (docs/specs/database-model-pages.md, item 21)
    let with_views = query.get("with_views").is_some_and(|value| value == "true");
    notebook_change(&app, move |connection| {
        crate::notebook::delete_page_with(connection, id, with_views)
    })
    .await
}

// A Database page's model (docs/specs/database-model-pages.md, API): its pages, objects and
// relations with their copies; 404 for a page that is not a Database page
async fn model_read(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    let model = blocking(move || -> Result<Option<Value>, DbError> {
        let connection = lock(&app.reader)?;

        match crate::models::model_of_page(&connection, id)? {
            Some(model) => Ok(Some(crate::models::model_json(&connection, &model)?)),
            None => Ok(None),
        }
    })
    .await?;
    let Some(model) = model else {
        return Err(HttpError::new(404, "No such Database page."));
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&model).unwrap_or_default(),
    ))
}

// Objects deleted from a model (item 11): every copy of the keys given, but those on `except`
// (the page that deletes its own in its step), with the arrows on them; answers `{ restore }`, the
// changes that make them again, for the undo
async fn model_remove(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let id = integer(&id)?;
    let body = json_body(&body)?;
    let mut keys: Vec<u64> = body
        .get("keys")
        .and_then(Value::as_array)
        .map(|keys| keys.iter().filter_map(Value::as_u64).collect())
        .unwrap_or_default();
    // Or the objects of bricks, by id
    let bricks: Vec<i64> = body
        .get("bricks")
        .and_then(Value::as_array)
        .map(|bricks| bricks.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    let except = body.get("except").and_then(Value::as_i64);
    let writer = app.writer.clone();
    let answer = blocking(move || -> Result<Option<Value>, DbError> {
        let mut connection = lock(&writer)?;
        let transaction = connection.transaction()?;
        let Some(model) = crate::models::model_of_page(&transaction, id)? else {
            return Ok(None);
        };
        keys.extend(crate::models::keys_of_bricks(&transaction, &bricks)?);
        let changes = crate::models::removed_from_model(&transaction, &model, &keys, except)?;
        let restore = crate::models::restore_of(&transaction, &changes)?;

        if !changes.is_empty() {
            crate::changes::apply_changes(&transaction, &changes)?;
        }

        transaction.commit()?;

        Ok(Some(json!({ "restore": restore })))
    })
    .await?;
    let Some(answer) = answer else {
        return Err(HttpError::new(404, "No such Database page."));
    };
    app.baker.changed();

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&answer).unwrap_or_default(),
    ))
}

// Objects given back to a model (the undo of model_remove): its `restore` changes applied
async fn model_restore(
    State(app): State<Arc<App>>,
    UrlPath(_id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let body = json_body(&body)?;

    if body
        .get("changes")
        .and_then(Value::as_array)
        .is_some_and(Vec::is_empty)
    {
        return Ok(json_response(StatusCode::OK, b"{}".to_vec()));
    }

    let changes = parse_changes(&body).map_err(|error| HttpError::new(400, error.0))?;
    let writer = app.writer.clone();
    let saved = blocking(move || -> Result<i64, DbError> {
        let mut connection = lock(&writer)?;
        let transaction = connection.transaction()?;
        let saved = crate::changes::apply_changes(&transaction, &changes)?;
        transaction.commit()?;
        Ok(saved.seq)
    })
    .await?;
    app.baker.changed();

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "seq": saved })).unwrap_or_default(),
    ))
}

// A diagram page's problems (docs/specs/diagram-pages.md, item 6): its type's rules run on what
// is saved, on the reader, so they never hold a write; none for a whiteboard or a note
async fn page_problems(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    let problems =
        blocking(move || crate::diagram_rules::problems_with_pages(&*lock(&app.reader)?, id))
            .await?;
    let Some(problems) = problems else {
        return Err(HttpError::new(404, "No such page."));
    };
    // One about objects on another page of the model names that page, whose ids it gives
    // (docs/specs/database-model-pages.md, item 18)
    let list: Vec<Value> = problems
        .iter()
        .map(|(problem, page)| {
            let mut value = problem.json();

            if let Some(fields) = value.as_object_mut()
                && *page != id
            {
                fields.insert("page".into(), json!(page));
            }

            value
        })
        .collect();

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&serde_json::json!({ "problems": list })).unwrap_or_default(),
    ))
}

// A note's text and its revision (docs/specs/notes.md); 404 for a page that is not a note
async fn note_read(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    let note = blocking(move || read_note(&*lock(&app.reader)?, id)).await?;
    let Some(note) = note else {
        return Err(HttpError::new(404, "No such note."));
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&note).unwrap_or_default(),
    ))
}

// A note's text saved: `{ text, revision, ink? }`, the revision it was made from, and its ink
// when it changed (docs/specs/ribbon-unified.md). Answers the new revision; 409 with the text,
// ink and revision as they are now when it was made from an older one
async fn note_write(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let (id, body) = (integer(&id)?, json_body(&body)?);
    let Some(text) = body.get("text").and_then(Value::as_str).map(str::to_owned) else {
        return Err(HttpError::new(400, "text: not a string"));
    };
    let Some(revision) = body.get("revision").and_then(Value::as_i64) else {
        return Err(HttpError::new(400, "revision: not an integer"));
    };

    if text.len() > MAX_NOTE_BYTES {
        return Err(HttpError::new(413, "The note is too long."));
    }

    let ink = match body.get("ink") {
        None => None,
        Some(ink) => Some(ink_rule(ink).map_err(|message| HttpError::new(400, message))?),
    };
    let writer = app.writer.clone();
    let saved =
        blocking(move || write_note(&*lock(&writer)?, id, &text, ink.as_deref(), revision)).await?;

    match saved {
        NoteSave::Saved(revision) => Ok(json_response(
            StatusCode::OK,
            serde_json::to_vec(&json!({ "revision": revision })).unwrap_or_default(),
        )),
        NoteSave::Stale(text, ink, revision) => Ok(json_response(
            StatusCode::CONFLICT,
            serde_json::to_vec(&json!({ "text": text, "revision": revision, "ink": ink }))
                .unwrap_or_default(),
        )),
        NoteSave::Missing => Err(HttpError::new(404, "No such note.")),
    }
}

async fn order(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    notebook_change(&app, move |connection| write_order(connection, &body)).await
}

// Group ids handed out (docs/specs/groups.md): `{ "count": n }`, 1 to MAX_GROUP_BLOCK, gives
// `{ "first": f, "count": n }`, the ids f to f + n - 1, never handed out before
async fn groups(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let count = json_body(&body)?
        .get("count")
        .and_then(Value::as_u64)
        .filter(|count| (1..=MAX_GROUP_BLOCK).contains(count))
        .ok_or_else(|| {
            HttpError::new(
                400,
                format!("count: not an integer from 1 to {MAX_GROUP_BLOCK}"),
            )
        })?;
    let writer = app.writer.clone();
    let first = blocking(move || reserve_groups(&*lock(&writer)?, count)).await?;
    let Some(first) = first else {
        return Err(HttpError::new(409, "No group id left."));
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "first": first, "count": count })).unwrap_or_default(),
    ))
}

// An asset of the current version, read through the cache
async fn asset(
    app: &Arc<App>,
    version: i64,
    key: String,
    rev: i64,
    sql: &'static str,
    more: Vec<i64>,
) -> Result<Asset, HttpError> {
    let worker = app.clone();

    blocking(move || {
        let reader = lock(&worker.reader)?;
        lock(&worker.assets)?.read(&reader, version, &key, rev, sql, &more)
    })
    .await
}

async fn chunk(
    State(app): State<Arc<App>>,
    UrlPath(parts): UrlPath<(String, String, String, String)>,
    headers: HeaderMap,
) -> Answer {
    let (version, cx, cy, rev) = (
        integer(&parts.0)?,
        integer(&parts.1)?,
        integer(&parts.2)?,
        integer(&parts.3)?,
    );
    let found = asset(
        &app,
        version,
        format!("chunk {cx},{cy}"),
        rev,
        "SELECT bytes FROM board_chunk WHERE rev = ?1 AND cx = ?2 AND cy = ?3",
        vec![cx, cy],
    )
    .await?;

    gzipped(found, "No such chunk.", &headers)
}

async fn arrows(
    State(app): State<Arc<App>>,
    UrlPath(parts): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Answer {
    let (version, rev) = (integer(&parts.0)?, integer(&parts.1)?);
    let found = asset(
        &app,
        version,
        "arrows".into(),
        rev,
        "SELECT bytes FROM board_arrows WHERE rev = ?1",
        vec![],
    )
    .await?;

    gzipped(found, "No such arrows snapshot.", &headers)
}

async fn preview(State(app): State<Arc<App>>, UrlPath(parts): UrlPath<(String, String)>) -> Answer {
    let version = integer(&parts.0)?;
    let Some(rev) = parts.1.strip_suffix(".png") else {
        return Err(HttpError::new(
            404,
            format!("Cannot GET /v1/board/{}/preview/{}", parts.0, parts.1),
        ));
    };
    let rev = integer(rev)?;
    let found = asset(
        &app,
        version,
        "preview".into(),
        rev,
        "SELECT png FROM board_preview WHERE rev = ?1",
        vec![],
    )
    .await?;

    png_response(found, "Not the board’s current preview.")
}

// A portal's thumbnail (docs/specs/portals.md): `{rev}.png`, immutable as the preview is, found
// only while it is its inside's current thumbnail
async fn inside_thumb(
    State(app): State<Arc<App>>,
    UrlPath(parts): UrlPath<(String, String, String)>,
) -> Answer {
    let (version, inside) = (integer(&parts.0)?, integer(&parts.1)?);
    let Some(rev) = parts.2.strip_suffix(".png") else {
        return Err(HttpError::new(
            404,
            format!(
                "Cannot GET /v1/board/{}/inside/{}/{}",
                parts.0, parts.1, parts.2
            ),
        ));
    };
    if let Some(rev) = rev.strip_suffix("-sharp") {
        return sharp_thumb(&app, inside, integer(rev)?).await;
    }

    let rev = integer(rev)?;
    let found = asset(
        &app,
        version,
        format!("inside {inside}"),
        rev,
        "SELECT png FROM inside_thumb WHERE rev = ?1 AND inside = ?2 AND png IS NOT NULL",
        vec![inside],
    )
    .await?;

    png_response(found, "Not the inside’s current thumbnail.")
}

// A portal's sharp thumbnail, `{rev}-sharp.png` (docs/specs/portal-zoom.md): painted on demand
// while `rev` is its inside's current thumbnail, the last few kept; immutable as the thumbnail is
async fn sharp_thumb(app: &Arc<App>, inside: i64, rev: i64) -> Answer {
    let worker = app.clone();
    let found = blocking(move || {
        if let Some((_, png)) = lock(&worker.sharp)?
            .iter()
            .find(|(key, _)| *key == (inside, rev))
        {
            return Ok(Asset::Found(png.clone()));
        }

        let Ok(region) = u32::try_from(inside) else {
            return Ok(Asset::Missing);
        };
        let painted = {
            let reader = lock(&worker.reader)?;
            paint_sharp(&reader, region, rev)?
        };
        let Some(png) = painted else {
            return Ok(Asset::Missing);
        };
        let png = Arc::new(png);
        let mut kept = lock(&worker.sharp)?;
        kept.push(((inside, rev), png.clone()));

        if kept.len() > SHARP_KEPT {
            kept.remove(0);
        }

        Ok(Asset::Found(png))
    })
    .await?;

    png_response(found, "Not the inside’s current thumbnail.")
}

// A PNG asset, immutable; 404 with the message given when it is not the current one
fn png_response(found: Asset, missing: &str) -> Answer {
    let Asset::Found(png) = found else {
        return Err(HttpError::new(404, missing));
    };
    let mut response = (StatusCode::OK, Body::from(png.as_ref().clone())).into_response();
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(IMMUTABLE));

    Ok(response)
}

// A gzipped asset, sent as it is to a client that takes gzip, gunzipped for one that does not
fn gzipped(found: Asset, missing: &str, headers: &HeaderMap) -> Answer {
    let bytes = match found {
        Asset::Found(bytes) => bytes,
        Asset::Stale => return Err(HttpError::new(404, "Not the board’s current version.")),
        Asset::Missing => return Err(HttpError::new(404, missing)),
    };
    let gzip = accepts_gzip(
        headers
            .get(header::ACCEPT_ENCODING)
            .and_then(|v| v.to_str().ok()),
    );
    let body = if gzip {
        bytes.as_ref().clone()
    } else {
        let mut plain = Vec::new();
        flate2::read::GzDecoder::new(&bytes[..])
            .read_to_end(&mut plain)
            .map_err(DbError::from)?;
        plain
    };
    let mut response = (StatusCode::OK, body).into_response();
    let set = response.headers_mut();
    set.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    set.insert(header::CACHE_CONTROL, HeaderValue::from_static(IMMUTABLE));
    set.insert(header::VARY, HeaderValue::from_static("Accept-Encoding"));

    if gzip {
        set.insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }

    Ok(response)
}

/// accepts_gzip
///
/// Args:    header: the request's Accept-Encoding
/// Returns: whether it takes gzip (or any coding), not refused by q=0
pub fn accepts_gzip(header: Option<&str>) -> bool {
    header.unwrap_or("").split(',').any(|part| {
        let lower = part.trim().to_lowercase();
        let mut pieces = lower.split(';');
        let coding = pieces.next().unwrap_or("");

        (coding == "gzip" || coding == "*")
            && !pieces.any(|parameter| {
                let parameter = parameter.trim();
                parameter.strip_prefix("q=0").is_some_and(|rest| {
                    rest.is_empty()
                        || (rest.starts_with('.')
                            && rest.len() <= 4
                            && rest[1..].bytes().all(|b| b == b'0'))
                })
            })
    })
}

pub(crate) async fn not_found(method: Method, uri: Uri) -> HttpError {
    HttpError::new(404, format!("Cannot {method} {}", uri.path()))
}

#[cfg(test)]
mod tests {
    use super::accepts_gzip;

    #[test]
    fn reads_accept_encoding_as_the_nestjs_api_did() {
        assert!(accepts_gzip(Some("gzip, deflate, br")));
        assert!(accepts_gzip(Some("*")));
        assert!(!accepts_gzip(Some("gzip;q=0")));
        assert!(!accepts_gzip(Some("gzip; q=0.000")));
        assert!(accepts_gzip(Some("gzip;q=0.5")));
        assert!(!accepts_gzip(Some("identity")));
        assert!(!accepts_gzip(None));
    }
}
