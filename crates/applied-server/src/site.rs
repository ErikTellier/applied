// The whole site a server answers (docs/specs/tauri-rust-sqlite.md, Key functionality 1 and 3):
// the API under /v1 and, when given its folder, the built front at every other path (one origin,
// as `vite preview` and its proxy gave it). In the desktop app, a guard too: the server listens
// on 127.0.0.1, so any program of the machine could reach it, and any web page could make the
// browser try. It answers only the window, which opens /open?token=… once and gets the token as
// a cookie the browser sends with every request and never sends from another site
// (SameSite=Strict); and only requests named for 127.0.0.1 and its port (a page of another site
// reaching it under a name of its own, by DNS rebinding, is refused). With the front, every answer
// carries its content policy (`content_policy`), one more wall should a page ever run what it
// should not: the desktop window loads this server's address, where Tauri's own `csp` setting,
// which it adds to the files it serves itself, never applies.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{HeaderValue, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use sha2::{Digest, Sha256};
use tower_http::services::{ServeDir, ServeFile};

use crate::agents::routes::MCP_PATH;
use crate::db::DbError;
use crate::http::{App, BODY_LIMIT, HttpError, not_found, timed_routes};
use crate::project::Desktop;
use crate::writes::Writes;

/// The cookie that carries the app's token.
pub const TOKEN_COOKIE: &str = "applied_token";

/// The header that may carry it instead (a client other than the window).
pub const TOKEN_HEADER: &str = "x-applied-token";

/// The path the window opens first, its token in the query.
pub const OPEN_PATH: &str = "/open";

/// ServerOptions
///
/// Usage:  how a server runs: its board's file, its port (0 for a free one), the built front's
/// folder to serve (None for the API alone), the token it requires (None: no guard), and the
/// desktop app around it (None: the project's commands answer 404; docs/specs/notebook.md).
pub struct ServerOptions {
    pub db: PathBuf,
    pub port: u16,
    pub front: Option<PathBuf>,
    pub token: Option<String>,
    pub desktop: Option<Arc<dyn Desktop>>,
}

/// Server
///
/// Usage:  a server started: the address it listens on; dropped or `stop`ped, it stops.
pub struct Server {
    pub address: SocketAddr,
    /// The requests that write it is working on.
    pub writes: Arc<Writes>,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl Server {
    /// stop
    ///
    /// Returns: once the server has stopped listening and its requests in flight are answered
    pub async fn stop(mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }

        if let Some(task) = self.task.take() {
            let _ = task.await;
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

/// start
///
/// Args:    options: as ServerOptions says
/// Returns: the server, listening on 127.0.0.1; must run inside tokio
pub async fn start(options: ServerOptions) -> Result<Server, DbError> {
    let app = App::open_with(&options.db, options.desktop)?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", options.port)).await?;
    let address = listener.local_addr()?;
    app.listening(address);
    let news = app.news.clone();
    let writes = app.writes.clone();
    let site = site(
        app,
        options.front.as_deref(),
        options.token.map(|token| Guard::new(token, address)),
    );
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        let served = axum::serve(listener, site)
            .with_graceful_shutdown(async move {
                let _ = stopped.await;
                news.end();
            })
            .await;

        if let Err(error) = served {
            eprintln!("applied-server: {error}");
        }
    });

    Ok(Server {
        address,
        writes,
        stop: Some(stop),
        task: Some(task),
    })
}

/// new_token
///
/// Returns: a random token, 32 bytes as hex, from the system's generator
pub fn new_token() -> Result<String, DbError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;

    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// site
///
/// Args:    app; front: the built front's folder, if served; guard: the app's, if any
/// Returns: the API, the front at every other path (its index for a path it lacks, the page
/// routing in the browser), the guard before both
pub fn site(app: Arc<App>, front: Option<&Path>, guard: Option<Guard>) -> Router {
    let routes = timed_routes(&app);
    // The page's inline scripts are hashed as built: a front built again is served by a server
    // started again
    let policy = front.and_then(|folder| {
        let page = std::fs::read_to_string(folder.join("index.html")).unwrap_or_default();

        HeaderValue::from_str(&content_policy(&page)).ok()
    });
    let routes = match front {
        Some(folder) => {
            // A file of assets/ missing is a 404, never the page in its place
            let files = Router::new()
                .nest_service("/assets", ServeDir::new(folder.join("assets")))
                // The Session window, a page of its own (docs/specs/session-recorder.md)
                .route_service("/session", ServeFile::new(folder.join("session.html")))
                .fallback_service(
                    ServeDir::new(folder).fallback(ServeFile::new(folder.join("index.html"))),
                )
                .layer(middleware::map_response(cache_front));
            routes.fallback_service(files)
        }
        None => routes.fallback(not_found),
    };
    let routes = routes
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .with_state(app);
    // On the API's answers too: a picture opened as a page (an SVG) runs no script of its own
    let routes = match policy {
        Some(policy) => routes.layer(middleware::map_response(move |mut response: Response| {
            let policy = policy.clone();

            async move {
                response
                    .headers_mut()
                    .insert(header::CONTENT_SECURITY_POLICY, policy);

                response
            }
        })),
        None => routes,
    };

    match guard {
        Some(guard) => routes.layer(middleware::from_fn_with_state(Arc::new(guard), guarded)),
        None => routes,
    }
}

/// content_policy
///
/// Args:    page: the built front's index.html
/// Returns: the Content-Security-Policy its pages are served with: everything from this server
///          alone, its inline scripts by their hash; pictures also from `data:` and `blob:` (a
///          picture pasted, an SVG icon drawn, the thumbnails) and media from `data:` (PixiJS's
///          check of the video formats); no plugin, frame, base or foreign form.
/// Purpose: the strictest policy the front works with. No `'unsafe-eval'`: PixiJS would compile
///          its uniforms' upload with `new Function`, but the front loads `pixi.js/unsafe-eval`,
///          its precompiled paths, so no code is ever evaluated from a string.
pub fn content_policy(page: &str) -> String {
    let hashes: String = inline_scripts(page)
        .map(|script| format!(" 'sha256-{}'", STANDARD.encode(Sha256::digest(script))))
        .collect();

    format!(
        "default-src 'self'; script-src 'self'{hashes}; style-src 'self'; \
         img-src 'self' data: blob:; font-src 'self'; media-src 'self' data:; \
         connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; \
         form-action 'self'; frame-ancestors 'none'"
    )
}

// The text of each <script> of a page that has no `src`, as the browser hashes it
fn inline_scripts(page: &str) -> impl Iterator<Item = &str> {
    page.split("<script").skip(1).filter_map(|rest| {
        let (attributes, rest) = rest.split_once('>')?;
        let (text, _) = rest.split_once("</script>")?;

        (!attributes.contains("src=")).then_some(text)
    })
}

// The front's files: those named by their content's hash (Vite's assets/) kept for good, the rest
// (the page) asked again each time
async fn cache_front(request_path: axum::extract::OriginalUri, mut response: Response) -> Response {
    let immutable = request_path.path().starts_with("/assets/");
    let value = if immutable {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(value));

    response
}

/// Guard
///
/// Usage:  the token the app's server requires, and the Host its requests must name.
pub struct Guard {
    token: String,
    host: String,
}

impl Guard {
    /// new
    ///
    /// Args:    token: the window's; address: the server's
    /// Returns: the guard of that server
    pub fn new(token: String, address: SocketAddr) -> Self {
        Self {
            token,
            host: format!("127.0.0.1:{}", address.port()),
        }
    }

    fn holds(&self, request: &Request) -> bool {
        let header = request
            .headers()
            .get(TOKEN_HEADER)
            .and_then(|v| v.to_str().ok());
        let cookie = request
            .headers()
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .find_map(|pair| pair.trim().strip_prefix(TOKEN_COOKIE)?.strip_prefix('='));

        [header, cookie]
            .into_iter()
            .flatten()
            .any(|given| same(given, &self.token))
    }
}

async fn guarded(State(guard): State<Arc<Guard>>, request: Request, next: Next) -> Response {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok());

    if host != Some(guard.host.as_str()) {
        return HttpError::new(403, "Not this server’s address.").into_response();
    }

    if request.uri().path() == OPEN_PATH {
        let given = request
            .uri()
            .query()
            .unwrap_or("")
            .split('&')
            .find_map(|pair| pair.strip_prefix("token="));

        if !given.is_some_and(|given| same(given, &guard.token)) {
            return HttpError::new(403, "Not the app’s token.").into_response();
        }

        let mut response = Redirect::to("/").into_response();
        let cookie = format!(
            "{TOKEN_COOKIE}={}; Path=/; HttpOnly; SameSite=Strict",
            guard.token
        );

        if let Ok(cookie) = HeaderValue::from_str(&cookie) {
            response.headers_mut().insert(header::SET_COOKIE, cookie);
        }

        return response;
    }

    // The agents' server requires its own token, never the window's (docs/specs/mcp.md)
    if request.uri().path() == MCP_PATH {
        return next.run(request).await;
    }

    if !guard.holds(&request) {
        return HttpError::new(403, "Not the app’s token.").into_response();
    }

    next.run(request).await
}

// Two tokens compared in a time that does not tell how much of them agrees
fn same(given: &str, token: &str) -> bool {
    given.len() == token.len()
        && given
            .bytes()
            .zip(token.bytes())
            .fold(0u8, |diff, (a, b)| diff | (a ^ b))
            == 0
}
