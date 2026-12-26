// The board's HTTP API (docs/specs/live-layer.md, API; docs/specs/engine-optimisation.md), as
// apps/api's board.controller.ts answered it, byte for byte where the page or the tests read it:
// the description with its ETag, the batches of changes, the title, and the baked assets (chunks,
// arrows' snapshot, preview, portals' thumbnails), immutable once named by their revision. The SQLite work runs on
// tokio's blocking threads, each kind on its own connection: one writer (batches, title), one
// reader for the requests (a read never waits for a write, WAL), and the baker's own.

use crate::agents::journal::change_counter;
use crate::agents::pictures::MAX_MCP_BODY;
use crate::agents::routes::{MCP_PATH, agents_get, agents_put, agents_undo, mcp_other, mcp_post};
use crate::agents::{AgentMode, Agents};
use crate::project::{
    Desktop, action_named, check_project_file, project_json, project_name, search, search_from,
};
use crate::site::new_token;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, Mutex};

use applied_contracts::title::parse_title;
use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path as UrlPath, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post, put};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use crate::baker::Baker;
use crate::changes::BatchError;
use crate::colours::{names_colours, register_colour, resolve_colours};
use crate::db::{DbError, migrate, open};
use crate::layers::{ArrowHolders, Within, hidden_json, layer_path, layers, page_bricks};
use crate::listed::{KNOWN_HEADER, Remembered};
use crate::notebook::{
    Outcome, create_page, create_section, delete_page, delete_section, update_page, update_section,
    write_order,
};
use crate::readers::Readers;
use crate::saving::{Left, SavedOnce, checked, write_leaving, write_once};
use crate::session_routes::{record, session_routes};
use crate::sessions::{LIMITS, Sessions};
use crate::store::{
    Asset, AssetCache, KnownBoard, MAX_GROUP_BLOCK, ensure_board, read_board_with, reserve_groups,
    write_title,
};
use crate::thumbs::paint_sharp;
use crate::trace::{reading, spawn_working, writing};
use crate::variable_routes::CountedColours;
use crate::writes::{Writes, ended};
use applied_contracts::brick::hex_of;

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
    /// The connections the routes read through, several at once.
    pub reader: Readers,
    described: Mutex<Option<KnownBoard>>,
    // The project's lines calculated, and what they were calculated from (`App::engine`)
    lines: Mutex<Option<KeptLines>>,
    /// The lists of variables sent last, by which a page is sent what differs from its own.
    pub(crate) listed: Mutex<Remembered>,
    // Where the arrows are listed in the layers, as of the last change asked about
    holders: Mutex<Option<Arc<ArrowHolders>>>,
    // How many bricks in no frame the pages asked about have, as of the version and change given
    page_bricks: Mutex<PageBricks>,
    // The colours of the pages asked about (docs/specs/variables-and-prefabs.md, item 15)
    pub(crate) page_colours: Mutex<CountedColours>,
    assets: Mutex<AssetCache>,
    // The sharp thumbnails painted last (docs/specs/portal-zoom.md), by inside and revision, the
    // most recent last: SHARP_KEPT at most
    sharp: Mutex<Vec<SharpThumb>>,
    pub baker: Baker,
    // The desktop app around the server, if any (docs/specs/notebook.md, step 4)
    desktop: Option<Arc<dyn Desktop>>,
    /// The agents' state: their mode and token (docs/specs/mcp.md).
    pub agents: Agents,
    /// The project's file, beside which its versions are kept
    /// (docs/specs/variables-and-prefabs.md, step 6).
    pub path: std::path::PathBuf,
    /// The versions open to be looked at.
    pub versions: crate::versions::Opened,
    /// The recordings of what the page and the server do (docs/specs/session-recorder.md).
    pub sessions: Arc<Sessions>,
    /// The page's batches written last, for one sent twice to be written once.
    saved_once: SavedOnce,
    /// The requests that write, being worked on.
    pub writes: Arc<Writes>,
    /// Tells the pages at once of a change of the remarks.
    pub(crate) news: crate::remarks::News,
}

// The project's lines calculated
struct KeptLines {
    // The file's versions they are known to be right at, each as one of the readers counts them (its address:
    // two connections count apart); none for lines a write just calculated
    versions: Vec<(usize, i64)>,
    digest: u64,
    engine: Arc<crate::lines::Engine>,
}

// A board's version and last change, and counts by region as they were then
type PageBricks = ((i64, i64), HashMap<i64, usize>);

// A sharp thumbnail painted: its inside and revision, its PNG
type SharpThumb = ((i64, i64), Arc<Vec<u8>>);

// The sharp thumbnails kept painted: a few portals zoomed into at once, several pages
const SHARP_KEPT: usize = 8;

impl Drop for App {
    fn drop(&mut self) {
        self.sessions.close();
    }
}

impl App {
    /// engine
    ///
    /// Args:    connection: one of the readers, which write nothing
    /// Returns: the project's lines calculated, calculated again only when what they are read from changed
    /// Purpose: a slider dragged asks for a trial at each frame; a trial just after a save, or while the
    ///          board is written by others, waits for no calculation either
    pub(crate) fn engine(
        &self,
        connection: &Connection,
    ) -> Result<Arc<crate::lines::Engine>, DbError> {
        // Changed by every write of another connection; read first, so that a write while the lines
        // are read makes them read again
        let version: i64 = connection.query_row("PRAGMA data_version", [], |row| row.get(0))?;
        let at = (std::ptr::from_ref(connection) as usize, version);
        let mut known = lock(&self.lines)?;

        if let Some(kept) = known.as_ref()
            && kept.versions.contains(&at)
        {
            return Ok(kept.engine.clone());
        }

        // One state of the file for both, the digest and the lines: the transaction it is in, or its own
        let reading = crate::db::nested(connection)?;
        let digest = crate::lines::digest(&reading)?;

        if let Some(kept) = known.as_mut()
            && kept.digest == digest
        {
            kept.versions.retain(|(reader, _)| *reader != at.0);
            kept.versions.push(at);
            return Ok(kept.engine.clone());
        }

        let engine = Arc::new(crate::lines::Engine::load(&reading)?);
        *known = Some(KeptLines {
            versions: vec![at],
            digest,
            engine: engine.clone(),
        });

        Ok(engine)
    }

    /// keep_lines
    ///
    /// Args:    digest: crate::lines::digest at the end of a write; engine: the lines calculated there, with what was
    ///          said of them, their plots among it (`Engine::result`)
    /// Returns: once they are kept, for the next trial; right or not, its digest says it
    pub(crate) fn keep_lines(
        &self,
        digest: u64,
        engine: crate::lines::Engine,
    ) -> Result<(), DbError> {
        *lock(&self.lines)? = Some(KeptLines {
            versions: Vec::new(),
            digest,
            engine: Arc::new(engine),
        });
        Ok(())
    }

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
        // A person's project is kept as it was before an update, among its versions
        // (docs/specs/releases.md); another board, of before the containers, beside it
        // (docs/specs/layouts-without-limits.md)
        let kept = if desktop.is_some() {
            crate::versions::keep_before_update(path, &writer)?
        } else {
            crate::containers::keep_before(path, &writer)?;
            None
        };
        migrate(&mut writer)?;

        // Listed as soon as the list is there: whatever fails next, the copy can be found
        if let Some(kept) = &kept {
            crate::versions::list_update(&writer, kept)?;
        }

        ensure_board(&mut writer)?;
        // The cards of before made cards of their own (docs/specs/page-cards-tile.md)
        {
            let transaction = writer.transaction()?;
            crate::changes::cards_from_frames(&transaction)?;
            // Then the frames that stayed frames given what they hold
            crate::containers::settle_board(&transaction)?;
            // The pages' colours and text styles of before made variables
            // (docs/specs/variables-and-prefabs.md, item 13)
            crate::variables::from_page_lists(&transaction)?;
            // The variables of before given a page and sections (docs/specs/variables-pages.md, item 19)
            crate::lines::home_all(&transaction)?;

            // The blocks of before written as they are now (docs/specs/formulas-for-people.md)
            if crate::blocks::any(&transaction)? {
                let engine = crate::lines::Engine::load(&transaction)?;
                crate::blocks::write_blocks(&transaction, &engine)?;
            }

            transaction.commit()?;
        }
        crate::db::leave_log(&writer)?;
        let writer = Arc::new(Mutex::new(writer));
        let sessions = Sessions::new(
            desktop
                .as_ref()
                .and_then(|desktop| desktop.sessions())
                .unwrap_or_else(|| path.with_file_name("sessions")),
            desktop.is_some(),
            LIMITS,
        );
        let baker = Baker::start(open(path)?, writer.clone(), sessions.clone());
        let agents = Agents::new(
            desktop
                .as_ref()
                .map_or(AgentMode::Off, |desktop| desktop.agent_mode()),
            new_token()?,
            project_name(path),
        );

        Ok(Arc::new(App {
            writer,
            reader: Readers::open(path)?,
            described: Mutex::new(None),
            lines: Mutex::new(None),
            listed: Mutex::default(),
            holders: Mutex::new(None),
            page_bricks: Mutex::default(),
            page_colours: Mutex::default(),
            assets: Mutex::new(AssetCache::default()),
            sharp: Mutex::new(Vec::new()),
            baker,
            desktop,
            agents,
            path: path.to_path_buf(),
            versions: crate::versions::Opened::default(),
            sessions,
            saved_once: SavedOnce::default(),
            writes: Arc::default(),
            news: crate::remarks::News::default(),
        }))
    }

    /// forget_board
    ///
    /// Returns: once what is kept in memory of the board is dropped, to be read again: after the
    ///          project went back to a version (docs/specs/variables-and-prefabs.md, step 6)
    pub fn forget_board(&self) {
        let forget = || -> Result<(), DbError> {
            *lock(&self.described)? = None;
            *lock(&self.holders)? = None;
            *lock(&self.page_bricks)? = PageBricks::default();
            lock(&self.page_colours)?.clear();
            *lock(&self.assets)? = AssetCache::default();
            lock(&self.sharp)?.clear();
            Ok(())
        };
        let _ = forget();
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
    timed_routes(&app)
        .fallback(not_found)
        // A route's path asked with another method is no route at all, as Express answered it
        // (404 "Cannot DELETE /v1/board"), not axum's 405
        .method_not_allowed_fallback(not_found)
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .with_state(app)
}

/// timed_routes
///
/// Args:    app: the server's state
/// Returns: `api_routes`, each request timed while a session is recorded
///          (docs/specs/session-recorder.md), and ended when it writes, its page gone or not (writes.rs)
pub fn timed_routes(app: &Arc<App>) -> Router<Arc<App>> {
    api_routes()
        .layer(axum::middleware::from_fn_with_state(app.clone(), record))
        .layer(axum::middleware::from_fn_with_state(app.clone(), ended))
}

// The API's routes alone, under /v1 (anything else under /v1 answered 404 as Express did), for `router` and
// for the site that serves the front too (site.rs)
fn api_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/v1/board", get(describe))
        .route("/v1/board/title", put(title))
        .route("/v1/board/groups", post(groups))
        .route("/v1/board/colours", post(colour))
        .route("/v1/sections", post(section_create))
        .route(
            "/v1/sections/{id}",
            patch(section_update).delete(section_delete),
        )
        .route("/v1/pages", post(page_create))
        .route("/v1/pages/{id}", patch(page_update).delete(page_delete))
        .route("/v1/pages/{id}/layers", get(layer_rows))
        .route("/v1/pages/{id}/layers/{what}", get(layer_facts))
        .route("/v1/pages/{id}/database", get(database_get))
        .route("/v1/pages/{id}/arrangement", get(arrangement_get))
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
        // A picture's bytes in a call of upload_image: its own body limit, as /v1/images has
        .route(
            MCP_PATH,
            post(mcp_post)
                .layer(DefaultBodyLimit::max(MAX_MCP_BODY))
                .get(mcp_other)
                .delete(mcp_other),
        )
        .route("/v1/agents", get(agents_get).put(agents_put))
        // The prefabs (docs/specs/variables-and-prefabs.md, steps 3 and 4: prefab_routes.rs)
        .route(
            "/v1/prefabs",
            get(crate::prefab_routes::list).post(crate::prefab_routes::make),
        )
        .route("/v1/prefabs/restore", post(crate::prefab_routes::restore))
        .route(
            "/v1/prefabs/{id}",
            patch(crate::prefab_routes::change).delete(crate::prefab_routes::unmake),
        )
        .route(
            "/v1/prefabs/{id}/template",
            get(crate::prefab_routes::template),
        )
        .route(
            "/v1/prefabs/{id}/picture/{rev}",
            get(crate::prefab_routes::picture),
        )
        .route(
            "/v1/prefabs/{id}/variants",
            post(crate::prefab_routes::variant_add),
        )
        .route("/v1/pages/{id}/prefabs", get(crate::prefab_routes::page))
        .route("/v1/bricks/{id}/prefab", get(crate::prefab_routes::part))
        .route(
            "/v1/bricks/{id}/prefab/{action}",
            post(crate::prefab_routes::act),
        )
        .route("/v1/agents/undo", post(agents_undo))
        // The variables (docs/specs/variables-and-prefabs.md, step 2)
        .merge(crate::variable_routes::routes())
        .merge(crate::replace::routes())
        // Play's links and starts (docs/specs/variables-and-prefabs.md, step 5)
        .merge(crate::play::play_routes())
        // The remarks (docs/specs/one-simple-app.md, items 27 to 29)
        .merge(crate::remarks::routes())
        // The recordings of a session (docs/specs/session-recorder.md)
        .merge(session_routes())
        // The project's versions (docs/specs/variables-and-prefabs.md, step 6), and one of them
        // read on an address of its own
        .route("/v1/versions", get(versions_list).post(version_save))
        .route("/v1/versions/{id}", axum::routing::delete(version_delete))
        .route("/v1/versions/{id}/back", post(version_back))
        .route(
            "/v1/versions/{id}/view/{*rest}",
            axum::routing::any(version_view),
        )
        .route("/v1", axum::routing::any(not_found))
        .route("/v1/{*rest}", axum::routing::any(not_found))
        .method_not_allowed_fallback(not_found)
}

/// version_router
///
/// Args:    app: a version's, open on its file
/// Returns: the routes that read a board, and those alone: any other request is refused (403),
///          so a version is looked at and copied from without changing anything
///          (docs/specs/variables-and-prefabs.md, item 40)
pub fn version_router(app: Arc<App>) -> Router {
    Router::new()
        .route("/v1/board", get(describe))
        .route("/v1/pages/{id}/layers", get(layer_rows))
        .route("/v1/pages/{id}/layers/{what}", get(layer_facts))
        .route("/v1/pages/{id}/database", get(database_get))
        .route("/v1/project", get(project))
        .route("/v1/search", get(find))
        .route("/v1/board/{version}/chunks/{cx}/{cy}/{rev}", get(chunk))
        .route("/v1/board/{version}/arrows/{rev}", get(arrows))
        .route("/v1/board/{version}/preview/{file}", get(preview))
        .route("/v1/board/{version}/inside/{id}/{file}", get(inside_thumb))
        .route("/v1/images/{hash}", get(crate::images::picture_info))
        .route(
            "/v1/images/{hash}/{level}",
            get(crate::images::picture_file),
        )
        .fallback(read_only)
        .method_not_allowed_fallback(read_only)
        .with_state(app)
}

// A request a version does not answer: a write refused, a read it has not 404
async fn read_only(method: Method, uri: Uri) -> HttpError {
    if method == Method::GET || method == Method::HEAD {
        HttpError::new(404, format!("Cannot {method} {}", uri.path()))
    } else {
        HttpError::new(
            403,
            "A version is read only: copy what you need and paste it in today’s project.",
        )
    }
}

// A refusal of versions.rs with its status, or the store's error
fn versions_error(error: DbError) -> HttpError {
    match error.downcast::<crate::versions::Refused>() {
        Ok(refused) => HttpError::new(refused.status, refused.message),
        Err(error) => HttpError::from(error),
    }
}

// Versions' work on a blocking thread, its answer as JSON
async fn versions_work(work: impl FnOnce() -> Result<Value, DbError> + Send + 'static) -> Answer {
    let value = spawn_working(work)
        .await
        .map_err(|error| HttpError::from(DbError::from(error.to_string())))?
        .map_err(versions_error)?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&value).unwrap_or_default(),
    ))
}

// The project's versions, the latest first
async fn versions_list(State(app): State<Arc<App>>) -> Answer {
    versions_work(move || crate::versions::list(&*reading(&app.reader)?)).await
}

// A version saved, `{ "name": … }`: the copy made in the background, answered once it is listed
async fn version_save(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    versions_work(move || crate::versions::save(&app, &name, crate::versions::SavedBy::Person))
        .await
}

async fn version_delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    versions_work(move || crate::versions::delete(&app, id)).await
}

// Going back to a version, today's state saved as one first
async fn version_back(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    versions_work(move || crate::versions::go_back(&app, id)).await
}

// A request to a version, read only: `/v1/versions/{id}/view/{rest}` answered as the version's own
// server answers `/v1/{rest}`, its query kept
async fn version_view(
    State(app): State<Arc<App>>,
    UrlPath((id, rest)): UrlPath<(String, String)>,
    request: axum::extract::Request,
) -> Answer {
    use tower::ServiceExt;

    let id = integer(&id)?;
    let worker = app.clone();
    let router = spawn_working(move || worker.versions.view(&worker, id))
        .await
        .map_err(|error| HttpError::from(DbError::from(error.to_string())))?
        .map_err(versions_error)?;
    let (mut parts, body) = request.into_parts();
    let query = parts
        .uri
        .query()
        .map_or(String::new(), |query| format!("?{query}"));
    // Asked afresh: this route's own path parameters would be read as the version's route's
    parts.extensions = axum::http::Extensions::new();
    parts.uri = format!("/v1/{rest}{query}")
        .parse()
        .map_err(|_| HttpError::new(400, "Not a path."))?;
    let Ok(response) = router
        .oneshot(axum::extract::Request::from_parts(parts, body))
        .await;

    Ok(response)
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
    match spawn_working(work).await {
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
pub(crate) fn integer(value: &str) -> Result<i64, HttpError> {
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
pub(crate) fn json_body(body: &Bytes) -> Result<Value, HttpError> {
    if body.is_empty() {
        return Ok(Value::Object(Map::new()));
    }

    serde_json::from_slice(body).map_err(|error| HttpError::new(400, error.to_string()))
}

async fn describe(State(app): State<Arc<App>>, headers: HeaderMap) -> Answer {
    let worker = app.clone();
    let described = blocking(move || {
        let known = lock(&worker.described)?.clone();
        let mut reader = reading(&worker.reader)?;
        let read = read_board_with(&mut reader, known.as_ref(), |snapshot| {
            crate::variables::lines_json_with(snapshot, &*worker.engine(snapshot)?)
        })?;
        drop(reader);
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
    let mut keep = "no-cache";
    let mut response = if fresh {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        let stamp = headers
            .get(KNOWN_HEADER)
            .and_then(|value| value.to_str().ok());
        let known = {
            let mut listed = lock(&app.listed)?;
            let known = listed.find(stamp);
            listed.keep(&described.lines.listed);
            known
        };

        // What differs from one page's list is for that page alone: under the same ETag, the
        // browser would give it to the next page loaded, which would show none of its lines
        if known.is_some() {
            keep = "no-store";
        }

        json_response(StatusCode::OK, described.body(known.as_deref()))
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(keep));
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
    let mut body = json_body(&body)?;
    let (before, blocks) = match body.as_object_mut() {
        Some(body) => (body.remove("before"), body.remove("blocks")),
        None => (None, None),
    };
    let state = app.clone();

    // A page that goes: the batch it had no answer to, then what waited behind it and its formulas, in one task that ends
    // even though nobody waits for its answer any more
    let left = if before.is_some() || blocks.is_some() {
        spawn_working(move || {
            write_leaving(
                &mut *writing(&state.writer)?,
                &state.saved_once,
                version,
                before,
                body,
                blocks,
            )
        })
        .await
    } else {
        // The colours named by their hex numbered first (docs/specs/free-values.md): the contracts
        // check ids. A batch in the theme's colours does not take the writer for it
        if names_colours(&body) {
            let writer = app.writer.clone();
            let resolved = spawn_working(move || -> Result<_, DbError> {
                resolve_colours(&mut *writing(&writer)?, &mut body)?;
                Ok(body)
            })
            .await
            .map_err(|error| HttpError::from(DbError::from(error.to_string())))?;
            body = resolved.map_err(batch_error)?;
        }

        // Checked before the writer is taken: the others do not wait for it
        let batch = checked(&body).map_err(batch_error)?;
        spawn_working(move || {
            write_once(
                &mut *writing(&state.writer)?,
                &state.saved_once,
                version,
                batch,
            )
            .map(|saved| Left {
                saved,
                blocks: Vec::new(),
            })
        })
        .await
    }
    .map_err(|error| HttpError::from(DbError::from(error.to_string())))?
    .map_err(batch_error)?;
    app.baker.changed();
    // A formula written may show in a page's picture, as after POST /v1/blocks
    if !left.blocks.is_empty() {
        app.baker.page_painted();
    }

    let ids: Map<String, Value> = left
        .saved
        .ids
        .into_iter()
        .map(|(reference, id)| (reference, json!(id)))
        .collect();

    let mut answer = json!({ "seq": left.saved.seq, "ids": ids });

    if !left.blocks.is_empty() {
        answer["blocks"] = json!(left.blocks);
    }

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&answer).unwrap_or_default(),
    ))
}

// A batch's refusal with its status, or the store's error
pub(crate) fn batch_error(error: DbError) -> HttpError {
    match error.downcast::<BatchError>() {
        Ok(error) => HttpError::new(error.status, error.message),
        Err(error) => HttpError::from(error),
    }
}

// A colour numbered on the board before the page paints with it (docs/specs/free-values.md):
// `{ "rgba": "#RRGGBB[AA]" }` answered with its id and the colour as stored
async fn colour(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let Some(hex) = body.get("rgba").and_then(Value::as_str).map(str::to_owned) else {
        return Err(HttpError::new(400, "rgba: not a colour"));
    };
    let writer = app.writer.clone();
    let registered = spawn_working(move || register_colour(&mut *writing(&writer)?, &hex))
        .await
        .map_err(|error| HttpError::from(DbError::from(error.to_string())))?;
    let (id, rgba) = registered.map_err(batch_error)?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "id": id, "rgba": hex_of(rgba) })).unwrap_or_default(),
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

// The search (docs/specs/notebook.md, use case 8): `?q=`; with the page shown, `&page=`, the tree's
// search, in three groups (docs/specs/layers-and-modes.md, item 17)
async fn find(
    State(app): State<Arc<App>>,
    axum::extract::Query(query): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Answer {
    let words = query.get("q").cloned().unwrap_or_default();
    let page = query.get("page").and_then(|page| page.parse().ok());
    let found = blocking(move || {
        let connection = reading(&app.reader)?;

        match page {
            Some(page) => search_from(&connection, &words, page),
            None => search(&connection, &words),
        }
    })
    .await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

// A page's region, 404 for no page
pub(crate) fn region_of(connection: &Connection, page: i64) -> Result<Option<i64>, DbError> {
    Ok(connection
        .prepare_cached("SELECT region FROM page WHERE id = ?1")?
        .query_row([page], |row| row.get(0))
        .optional()?)
}

// The board's version and last change: what is worked out from it holds until either moves
fn board_at(connection: &Connection) -> Result<(i64, i64), DbError> {
    let version = connection.query_row("SELECT version FROM board", [], |row| row.get(0))?;

    Ok((version, change_counter(connection)?))
}

// How many bricks in no frame a page has, counted again after a change only
fn counted_bricks(app: &App, connection: &Connection, region: i64) -> Result<usize, DbError> {
    let at = board_at(connection)?;
    let mut kept = lock(&app.page_bricks)?;

    if kept.0 != at {
        *kept = (at, HashMap::new());
    }

    if let Some(&count) = kept.1.get(&region) {
        return Ok(count);
    }

    let count = page_bricks(connection, region)?;
    kept.1.insert(region, count);

    Ok(count)
}

// Where the arrows are listed, worked out again after a change only
fn arrow_holders(app: &App, connection: &Connection) -> Result<Arc<ArrowHolders>, DbError> {
    let at = board_at(connection)?;
    let mut kept = lock(&app.holders)?;

    if let Some(holders) = kept.as_ref().filter(|holders| holders.at == at) {
        return Ok(holders.clone());
    }

    let holders = Arc::new(ArrowHolders::read(connection, at)?);
    *kept = Some(holders.clone());

    Ok(holders)
}

// What a page's layers ask (docs/specs/layers-and-modes.md), read in one snapshot: 404 for a page or
// a question there is not
async fn layers_answer(
    app: Arc<App>,
    page: String,
    read: impl FnOnce(&App, &Connection, i64) -> Result<Option<Value>, DbError> + Send + 'static,
) -> Answer {
    let page = integer(&page)?;
    let found = blocking(move || {
        let mut connection = reading(&app.reader)?;
        let snapshot = connection.transaction()?;

        match region_of(&snapshot, page)? {
            Some(region) => read(&app, &snapshot, region),
            None => Ok(None),
        }
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No such layers."))?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

type Asked = axum::extract::Query<HashMap<String, String>>;

// A block of a list of the layers: `?in=` a frame or a group, the page itself when not given,
// `&from=` the rows before it; `&list=arrows` for the arrows listed there
async fn layer_rows(
    State(app): State<Arc<App>>,
    UrlPath(page): UrlPath<String>,
    axum::extract::Query(query): Asked,
) -> Answer {
    layers_answer(app, page, move |app, connection, region| {
        let within = query.get("in").map_or("", String::as_str);
        let from = query.get("from").and_then(|from| from.parse().ok());
        let Some(within) = Within::parse(region, within) else {
            return Ok(None);
        };

        if query.get("list").is_some_and(|list| list == "arrows") {
            return arrow_holders(app, connection)?
                .rows(connection, region, within.frame, from.unwrap_or(0))
                .map(Some);
        }

        let bricks = counted_bricks(app, connection, region)?;

        layers(connection, &within, from.unwrap_or(0), bricks).map(Some)
    })
    .await
}

// `arrows`: how many each list has, by its frame's id; `path?brick=` or `path?arrow=`: where a row
// is; `hidden`: what is hidden on the page
async fn layer_facts(
    State(app): State<Arc<App>>,
    UrlPath((page, what)): UrlPath<(String, String)>,
    axum::extract::Query(query): Asked,
) -> Answer {
    layers_answer(app, page, move |app, connection, region| {
        let id = |key: &str| query.get(key).and_then(|id| id.parse::<i64>().ok());

        Ok(match what.as_str() {
            "arrows" => Some(arrow_holders(app, connection)?.counts(region)),
            "hidden" => Some(hidden_json(connection, region)?),
            "path" => match (id("brick"), id("arrow")) {
                (Some(brick), _) => Some(layer_path(connection, region, brick)?),
                (None, Some(arrow)) => {
                    Some(arrow_holders(app, connection)?.path(connection, region, arrow)?)
                }
                (None, None) => None,
            },
            _ => None,
        })
    })
    .await
}

// What a page holds of a database, with its marks (docs/specs/database-diagram.md)
async fn database_get(State(app): State<Arc<App>>, UrlPath(page): UrlPath<String>) -> Answer {
    let page = integer(&page)?;
    let found = blocking(move || {
        let mut connection = reading(&app.reader)?;
        let snapshot = connection.transaction()?;
        crate::database::database_json(&snapshot, page)
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No such page."))?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

// Where Arrange would put a database page's blocks (docs/specs/database-diagram.md, item 15): the window
// moves them itself, as one step of its history
async fn arrangement_get(State(app): State<Arc<App>>, UrlPath(page): UrlPath<String>) -> Answer {
    let page = integer(&page)?;
    let found = blocking(move || {
        let mut connection = reading(&app.reader)?;
        let snapshot = connection.transaction()?;
        crate::agents::database::arranged_json(&snapshot, page).map_err(|error| error.0.into())
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No such database page."))?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&found).unwrap_or_default(),
    ))
}

async fn title(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let title = parse_title(&json_body(&body)?).map_err(|message| HttpError::new(400, message))?;
    let writer = app.writer.clone();
    let saved = blocking(move || write_title(&*writing(&writer)?, &title)).await?;
    let Some(saved) = saved else {
        return Err(HttpError::new(404, "No board."));
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({ "title": saved })).unwrap_or_default(),
    ))
}

// A change of the notebook (docs/specs/notebook.md), written by the writer: its answer, or its
// refusal with its status. One that wrote bricks (the boxes that read a deleted page's lines, the
// cards of a page renamed) tells the baker, as a batch does; a page's view moved wakes nothing
async fn notebook_change(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Outcome + Send + 'static,
) -> Answer {
    let writer = app.writer.clone();
    let (outcome, wrote) = blocking(move || {
        let connection = writing(&writer)?;
        let before = change_counter(&connection)?;
        let outcome = work(&connection)?;
        Ok((outcome, change_counter(&connection)? != before))
    })
    .await?;

    if wrote {
        app.baker.changed();
    }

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
    notebook_change(&app, move |connection| create_page(connection, &body)).await
}

async fn page_update(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let (id, body) = (integer(&id)?, json_body(&body)?);
    let painted = body.get("background").is_some();
    let answer = notebook_change(&app, move |connection| update_page(connection, id, &body)).await;

    // Its thumbnail is painted on its background (docs/specs/page-settings.md)
    if painted && answer.is_ok() {
        app.baker.page_painted();
    }

    answer
}

async fn page_delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    notebook_change(&app, move |connection| delete_page(connection, id)).await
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
    let first = blocking(move || reserve_groups(&*writing(&writer)?, count)).await?;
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
        let reader = reading(&worker.reader)?;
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
            let reader = reading(&worker.reader)?;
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
    use super::{App, accepts_gzip};
    use rusqlite::Connection;
    use serde_json::json;
    use std::sync::Arc;

    #[test]
    fn keeps_the_lines_and_their_plots_from_one_reader_to_another() {
        let path = std::env::temp_dir().join(format!("applied-lines-{}", std::process::id()));
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_time()
            .build()
            .unwrap();
        runtime.block_on(async {
            let app = App::open(&path).unwrap();
            let write = |work: &dyn Fn(&Connection)| {
                let mut writer = app.writer.lock().unwrap();
                let transaction = writer.transaction().unwrap();
                work(&transaction);
                transaction.commit().unwrap();
            };
            let set = |lines: serde_json::Value| {
                write(&|connection| {
                    crate::variables::set_variables(connection, &json!({ "variables": lines }))
                        .unwrap();
                });
            };
            set(json!([
                { "name": "a", "kind": "number", "value": 2 },
                { "name": "curve", "kind": "number", "formula": "plot(a * x, x = 0..1)" },
            ]));
            let described = |connection: &Connection| {
                let engine = app.engine(connection).unwrap();
                let told = crate::variables::lines_json_with(connection, &engine).unwrap();
                assert_eq!(told, crate::variables::lines_json(connection).unwrap());
                assert_eq!(
                    engine.results_kept(),
                    2,
                    "what was said of both lines is kept"
                );
                (engine, told)
            };
            // Two connections at once, so two of them
            let (one, other) = (app.reader.take(), app.reader.take());
            let first = described(&one);

            // A write that leaves the lines alone: nothing is calculated nor drawn again, in a transaction or not
            write(&|connection| {
                connection
                    .execute("UPDATE board SET title = 'Renamed'", [])
                    .unwrap();
            });
            let snapshot = other.unchecked_transaction().unwrap();

            for again in [described(&one), described(&snapshot)] {
                assert!(Arc::ptr_eq(&again.0, &first.0));
            }

            // One that changes them: a connection still on the state of before is told that state
            set(json!([{ "id": first.1["variables"][0]["id"], "value": 3 }]));
            let now = described(&one);
            assert_ne!(now.1["variables"], first.1["variables"]);
            assert_eq!(described(&snapshot).1, first.1);
            assert_eq!(described(&one).1, now.1);
        });
        drop(runtime);

        for end in ["", "-wal", "-shm"] {
            let mut file = path.clone().into_os_string();
            file.push(end);
            let _ = std::fs::remove_file(file);
        }
    }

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
