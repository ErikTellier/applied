// The routes of the session recorder, and the layer that times every other route
// (docs/specs/session-recorder.md, step S1; sessions.rs, trace.rs):
// - POST /v1/sessions: a recording started: `{ id, now }`;
// - GET /v1/sessions: those kept;
// - GET /v1/sessions/clock: the server's time, by which the page writes its own (`{ now }`, ms);
// - POST /v1/sessions/{id}: what its page timed since the last time;
// - POST /v1/sessions/{id}/stop: it ended, `{ id, folder }` once every file is written; the body may say
//   `{ "stopped": "closed" }`, for a page that goes;
// - PATCH /v1/sessions/{id}: `{ pinned }`; DELETE: gone;
// - GET /v1/sessions/{id}/{file}: one of its four files, as it is written, for the Session window.
//
// The layer names a request by its route, never its address: `/v1/search?q=…` is `GET /v1/search`. The route
// is told to a page that asked with a `traceparent`, which names its own span the same.

use std::sync::Arc;

use axum::Router;
use axum::body::{Bytes, HttpBody};
use axum::extract::{MatchedPath, Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde_json::{Value, json};
use tower::ServiceExt;
use tower_http::services::ServeFile;

use crate::http::{Answer, App, HttpError, blocking, json_body, json_response};
use crate::sessions::{Appended, Sent, Stopped};
use crate::trace::{Cause, Fact, Kind, Mark, now, on, random};

/// The paths of the recorder, which it does not record.
const OWN: &str = "/v1/sessions";

/// The header W3C names a cause by: `00-<trace>-<span>-<flags>`.
const TRACEPARENT: &str = "traceparent";

/// The header a page recorded is told the route by.
const ROUTE: &str = "x-applied-route";

/// session_routes
///
/// Returns: the recorder's routes, under /v1/sessions
pub fn session_routes() -> Router<Arc<App>> {
    Router::new()
        .route(OWN, get(list).post(start))
        .route("/v1/sessions/clock", get(clock))
        .route("/v1/sessions/{id}", post(append).patch(pin).delete(delete))
        .route("/v1/sessions/{id}/stop", post(stop))
        .route("/v1/sessions/{id}/{file}", get(file))
}

/// record
///
/// Args:    app: the server; request, next: a request and what answers it
/// Returns: its answer, timed as a span while a recording runs; untouched otherwise
pub async fn record(State(app): State<Arc<App>>, request: Request, next: Next) -> Response {
    if !on() {
        return next.run(request).await;
    }

    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|path| path.as_str().to_owned())
        .filter(|route| !route.starts_with(OWN));
    let (Some(route), Some(sink)) = (route, app.sessions.sink()) else {
        return next.run(request).await;
    };
    let method = method_of(request.method());
    let asked = request
        .headers()
        .get(TRACEPARENT)
        .and_then(|value| value.to_str().ok())
        .and_then(parse_traceparent);
    let (trace, parent) = asked.map_or_else(|| (random(), None), |(trace, id)| (trace, Some(id)));
    let mut step = Mark::open(&sink, format!("{method} {route}"), trace, parent);
    let bytes_in = length_of(request.headers()).unwrap_or(0);
    let id = step.span().map(|span| {
        span.kind = Kind::Server;
        span.facts = vec![
            ("http.request.method", Fact::Word(method.into())),
            ("http.route", Fact::Word(route.clone())),
        ];
        span.id
    });
    let Some(id) = id else {
        return next.run(request).await;
    };
    let mut response = Cause { sink, trace, id }.answering(next.run(request)).await;
    let status = response.status();
    let bytes_out = length_of(response.headers()).or_else(|| response.body().size_hint().exact());

    if let Some(span) = step.span() {
        span.facts.push((
            "http.response.status_code",
            Fact::Count(status.as_u16().into()),
        ));
        span.failed = status.is_server_error();
    }

    step.count("bytes_in", bytes_in);
    step.count("bytes_out", bytes_out.unwrap_or(0));
    drop(step);

    if asked.is_some()
        && let Ok(route) = HeaderValue::from_str(&route)
    {
        response.headers_mut().insert(ROUTE, route);
    }

    response
}

// The method as one of HTTP's own: any other word is the client's
fn method_of(method: &Method) -> &'static str {
    match *method {
        Method::GET => "GET",
        Method::POST => "POST",
        Method::PUT => "PUT",
        Method::PATCH => "PATCH",
        Method::DELETE => "DELETE",
        Method::HEAD => "HEAD",
        Method::OPTIONS => "OPTIONS",
        _ => "_OTHER",
    }
}

fn length_of(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(header::CONTENT_LENGTH)?
        .to_str()
        .ok()?
        .parse()
        .ok()
}

/// parse_traceparent
///
/// Args:    value: the header's
/// Returns: the thread and the span it names; None for anything else, or for ids of zeros
pub fn parse_traceparent(value: &str) -> Option<([u8; 16], [u8; 8])> {
    let mut parts = value.split('-');
    let (version, trace, id, flags) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);

    if version != "00" || flags.len() != 2 || parts.next().is_some() {
        return None;
    }

    let (trace, id) = (unhex::<16>(trace)?, unhex::<8>(id)?);

    (trace != [0; 16] && id != [0; 8]).then_some((trace, id))
}

fn unhex<const N: usize>(text: &str) -> Option<[u8; N]> {
    if text.len() != N * 2 || !text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }

    let mut bytes = [0; N];

    for (i, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(text.get(i * 2..i * 2 + 2)?, 16).ok()?;
    }

    Some(bytes)
}

// The server's time in ms, with its decimals
fn time() -> f64 {
    now() as f64 / 1_000_000.0
}

fn ok(value: &Value) -> Answer {
    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(value).unwrap_or_default(),
    ))
}

fn missing() -> HttpError {
    HttpError::new(404, "No such recording.")
}

async fn start(State(app): State<Arc<App>>) -> Answer {
    let sessions = app.sessions.clone();
    let id = blocking(move || sessions.start()).await?;
    app.sessions.watch(id.clone());

    ok(&json!({ "id": id, "now": time() }))
}

async fn list(State(app): State<Arc<App>>) -> Answer {
    let sessions = blocking(move || app.sessions.list()).await?;

    ok(&json!({ "sessions": sessions }))
}

async fn clock() -> Answer {
    ok(&json!({ "now": time() }))
}

// Sent as it is read: an hour's files are a hundred megabytes, never held whole here
async fn file(
    State(app): State<Arc<App>>,
    UrlPath((id, name)): UrlPath<(String, String)>,
    request: Request,
) -> Answer {
    let path = blocking(move || Ok(app.sessions.file(&id, &name)))
        .await?
        .ok_or_else(missing)?;
    let mut response = match ServeFile::new(path).oneshot(request).await {
        Ok(served) => served.into_response(),
        Err(never) => match never {},
    };
    // One under way grows, and one deleted is gone
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));

    Ok(response)
}

async fn append(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>, body: Bytes) -> Answer {
    let sent = Sent::parse(json_body(&body)?).map_err(|message| HttpError::new(400, message))?;

    match blocking(move || app.sessions.append(&id, &sent)).await? {
        Appended::Written => ok(&json!({})),
        Appended::Over(why) => ok(&json!({ "stopped": why })),
        Appended::Unknown => Err(missing()),
    }
}

async fn stop(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>, body: Bytes) -> Answer {
    let closed = json_body(&body)?.get("stopped") == Some(&json!(Stopped::Closed.word()));
    let why = if closed {
        Stopped::Closed
    } else {
        Stopped::Person
    };
    let named = id.clone();
    let folder = blocking(move || app.sessions.stop(&named, why))
        .await?
        .ok_or_else(missing)?;

    ok(&json!({ "id": id, "folder": folder.to_string_lossy() }))
}

async fn pin(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>, body: Bytes) -> Answer {
    let pinned = json_body(&body)?
        .get("pinned")
        .and_then(Value::as_bool)
        .ok_or_else(|| HttpError::new(400, "pinned: not true or false"))?;

    if !blocking(move || app.sessions.pin(&id, pinned)).await? {
        return Err(missing());
    }

    ok(&json!({ "pinned": pinned }))
}

async fn delete(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    if !blocking(move || app.sessions.delete(&id)).await? {
        return Err(HttpError::new(
            404,
            "No such recording, or it is under way.",
        ));
    }

    ok(&json!({}))
}

#[cfg(test)]
mod tests {
    use super::parse_traceparent;

    #[test]
    fn reads_a_traceparent_as_w3c_writes_it() {
        let (trace, id) =
            parse_traceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01").unwrap();
        assert_eq!((trace[0], id[7]), (0x4b, 0xb7));

        for wrong in [
            "",
            "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7",
            "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
            "00-4bf92f3577b34da6a3ce929d0e0e473é-00f067aa0ba902b7-01",
            "ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
        ] {
            assert!(parse_traceparent(wrong).is_none(), "{wrong}");
        }
    }
}
