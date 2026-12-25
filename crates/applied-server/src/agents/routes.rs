// The agents' HTTP routes (docs/specs/mcp.md):
//
// - POST /mcp: the MCP server, Streamable HTTP with plain JSON answers (no event stream is
//   opened: GET and DELETE answer 405). It requires its own bearer token, never the window's;
//   while agents are off it answers 403. A request from a web page (an Origin other than the
//   server's own) is refused, as the protocol asks of a local server.
// - GET /v1/agents: the window's File › Agents: the mode, what to paste in an MCP client to
//   connect it, and the journal's last steps.
// - PUT /v1/agents: the mode set (`{ mode: "off" | "read" | "write" }`), the desktop app told so it
//   keeps the choice and tells the relay where the server is.
// - POST /v1/agents/undo: the last agent step undone; 409 with what is in the way.

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use super::journal::{steps, undo_last};
use super::mcp::{AGENTS_OFF, handle};
use super::{AgentMode, ToolError};
use crate::http::{Answer, App, HttpError, blocking, json_response};
use crate::trace::{reading, spawn_working, writing};

/// The path the MCP server answers at.
pub const MCP_PATH: &str = "/mcp";

/// mcp_post
///
/// Args:    app; headers: the request's; body: a JSON-RPC message (or a list of them)
/// Returns: the answer as JSON, 202 with no body for notifications alone; 401 without the
///          token, 403 while agents are off or for a request from a web page
pub async fn mcp_post(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let refusal = |status: StatusCode, message: &str| {
        json_response(
            status,
            serde_json::to_vec(&json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32001, "message": message },
            }))
            .unwrap_or_default(),
        )
    };

    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok())
        && !own_origin(&app, origin)
    {
        return refusal(
            StatusCode::FORBIDDEN,
            "Not from this computer's MCP clients.",
        );
    }

    let given = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));

    if !given.is_some_and(|given| same(given.trim(), app.agents.token())) {
        return refusal(StatusCode::UNAUTHORIZED, "Not applied's agent token.");
    }

    if app.agents.mode() == AgentMode::Off {
        return refusal(StatusCode::FORBIDDEN, AGENTS_OFF);
    }

    let Ok(message) = serde_json::from_slice::<Value>(&body) else {
        return json_response(
            StatusCode::BAD_REQUEST,
            serde_json::to_vec(&json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": "Not JSON." },
            }))
            .unwrap_or_default(),
        );
    };
    let worker = app.clone();
    let answer = spawn_working(move || match &message {
        Value::Array(messages) => {
            let answers: Vec<Value> = messages
                .iter()
                .filter_map(|one| handle(&worker, one))
                .collect();
            (!answers.is_empty()).then(|| json!(answers))
        }
        one => handle(&worker, one),
    })
    .await
    .ok()
    .flatten();
    app.news.changed();

    match answer {
        Some(answer) => json_response(
            StatusCode::OK,
            serde_json::to_vec(&answer).unwrap_or_default(),
        ),
        None => StatusCode::ACCEPTED.into_response(),
    }
}

/// mcp_other
///
/// Returns: 405: the server opens no event stream and keeps no session to end
pub async fn mcp_other() -> Response {
    let mut response = StatusCode::METHOD_NOT_ALLOWED.into_response();
    response
        .headers_mut()
        .insert(header::ALLOW, HeaderValue::from_static("POST"));
    response
}

// Whether an Origin is the server's own address (127.0.0.1 or localhost, its port)
fn own_origin(app: &App, origin: &str) -> bool {
    let Some(link) = app.agents.link() else {
        return false;
    };
    let port = link.address.rsplit(':').next().unwrap_or("");

    origin == format!("http://127.0.0.1:{port}") || origin == format!("http://localhost:{port}")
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

/// agents_get
///
/// Returns: the agents' state for File › Agents
pub async fn agents_get(State(app): State<Arc<App>>) -> Answer {
    agents_state(&app).await
}

/// agents_put
///
/// Args:    body: `{ mode }`
/// Returns: the agents' state after the mode is set; the desktop app told
pub async fn agents_put(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body: Value =
        serde_json::from_slice(&body).map_err(|_| HttpError::new(400, "The body is not JSON."))?;
    let Some(mode) = body
        .get("mode")
        .and_then(Value::as_str)
        .and_then(AgentMode::named)
    else {
        return Err(HttpError::new(400, "mode: not off, read or write"));
    };
    app.agents.set_mode(mode);
    app.agents_changed();

    agents_state(&app).await
}

/// agents_undo
///
/// Returns: the agents' state once the last step is undone, with its summary; 409 with what is
///          in the way
pub async fn agents_undo(State(app): State<Arc<App>>) -> Answer {
    let writer = app.writer.clone();
    let undone = spawn_working(move || -> Result<_, ToolError> { undo_last(&*writing(&writer)?) })
        .await
        .map_err(|error| HttpError::new(500, error.to_string()))?;

    match undone {
        Ok(undone) => {
            app.news.changed();

            if undone.board {
                app.baker.changed();
                // A page's style may be what was undone, which its thumbnail shows
                app.baker.page_painted();
            }

            let state = agents_value(&app).await?;
            let mut state = state;

            if let Some(record) = state.as_object_mut() {
                record.insert("undone".into(), json!(undone.summary));
            }

            Ok(json_response(
                StatusCode::OK,
                serde_json::to_vec(&state).unwrap_or_default(),
            ))
        }
        Err(ToolError(message)) => Err(HttpError::new(409, message)),
    }
}

async fn agents_state(app: &Arc<App>) -> Answer {
    let state = agents_value(app).await?;

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&state).unwrap_or_default(),
    ))
}

// The mode, the setup to paste in a client and the journal's last steps
async fn agents_value(app: &Arc<App>) -> Result<Value, HttpError> {
    let reader = app.clone();
    let steps = blocking(move || steps(&*reading(&reader.reader)?)).await?;

    Ok(json!({
        "mode": app.agents.mode().name(),
        "project": app.agents.project(),
        "setup": setup(app),
        "steps": steps,
    }))
}

/// setup
///
/// Args:    app
/// Returns: what connects an MCP client: in the desktop app, the command that relays a client
///          started by it (`applied.exe mcp`, which survives a restart of the app); without it,
///          the server's URL and token (for development, valid while this server runs). Both as
///          an MCP configuration's JSON and as Claude Code's command
pub fn setup(app: &App) -> Value {
    if let Some(relay) = app.relay() {
        let path = relay.display().to_string();
        let config = json!({ "mcpServers": { "applied": { "command": path, "args": ["mcp"] } } });

        return json!({
            "kind": "command",
            "config": serde_json::to_string_pretty(&config).unwrap_or_default(),
            "claudeCode": format!("claude mcp add --scope user applied -- \"{path}\" mcp"),
        });
    }

    let Some(link) = app.agents.link() else {
        return Value::Null;
    };
    let url = format!("http://{}/mcp", link.address);
    let config = json!({
        "mcpServers": {
            "applied": {
                "type": "http",
                "url": url,
                "headers": { "Authorization": format!("Bearer {}", link.token) },
            },
        },
    });

    json!({
        "kind": "http",
        "config": serde_json::to_string_pretty(&config).unwrap_or_default(),
        "claudeCode": format!(
            "claude mcp add --transport http applied {url} --header \"Authorization: Bearer {}\"",
            link.token
        ),
    })
}

impl IntoResponse for ToolError {
    fn into_response(self) -> Response {
        HttpError::new(409, self.0).into_response()
    }
}
