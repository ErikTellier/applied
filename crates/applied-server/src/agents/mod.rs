// The agents' way in (docs/specs/mcp.md): an agent (Claude Code, Claude Desktop, any MCP client)
// reads and writes the open project through a local MCP server, as a person would, so applied
// stays sufficient on its own and everything an AI writes lands in it as whiteboards the
// person can edit by hand. The server answers MCP at /mcp (Streamable HTTP, a bearer token of its
// own), and `applied.exe mcp` relays a client that starts a command (stdio) to it.
//
// Agents are off until the person turns them on (File › Agents), in read-only or read-and-write
// mode, a choice kept per computer by the desktop app. Every write goes through the same checks as
// the page's own changes (changes.rs, notebook.rs), lays the frames it touches out again
// as the front would (layout.rs), and is one step of the agent journal (journal.rs), which the
// person may undo.
//
// - mcp.rs:     the protocol (JSON-RPC), the tools' list and schemas, the guidance sent at start
// - tools.rs:   the notebook's tools (outline, search, sections and pages)
// - board.rs:   the whiteboards' tools (read, edit, page cards), bricks and arrows as agents see them
// - visual.rs:  the inspector's values (corners, stroke, font, shadow, sizing...) set and read
// - text_looks.rs: a text's spacing, case, place and lines, and a brick's pins, set and read
// - effects.rs: the shadows and the blurs, as the inspector's list, set and read
// - page_style.rs: set_page_style, a page's background, grid, colours and text styles
// - database.rs: read_database and edit_database, a database page's tables and relations
// - pictures.rs: upload_image, a picture of the computer kept in the project
// - diagram.rs: draw_diagram, a diagram from nodes and edges laid out by applied's own modes
// - layout.rs:  the layout frames placed again after an agent's change
// - pins.rs:    the pinned bricks placed again when their frame's size changes
// - journal.rs: the agent journal and its undo
// - remarks.rs: the remarks listed, pinned, answered and settled
// - routes.rs:  the HTTP routes (/mcp, /v1/agents)
// - relay.rs:   the stdio relay `applied.exe mcp` runs

pub mod board;
pub mod database;
pub mod diagram;
pub mod effects;
pub mod formulas;
pub mod grids;
pub mod journal;
pub mod layout;
pub mod layout_args;
pub mod looks;
pub mod mcp;
pub mod page_style;
pub mod pictures;
mod pins;
pub mod play_args;
pub mod prefab_tools;
pub mod relay;
pub mod remarks;
pub mod routes;
pub mod text_looks;
pub mod tools;
pub mod tree;
pub mod variables;
pub mod visual;

use std::net::SocketAddr;
use std::sync::{Mutex, OnceLock};

use applied_contracts::brick::{INSIDE_PAD, INSIDE_SIDE, inside_origin};
use applied_contracts::change::BOARD_EXTENT;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;

/// AgentMode
///
/// Usage:  what agents may do in the open project: nothing (the default), read, or read and write.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AgentMode {
    Off,
    Read,
    Write,
}

impl AgentMode {
    /// name
    ///
    /// Returns: the mode as the API and the settings name it: "off", "read" or "write"
    pub fn name(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Read => "read",
            Self::Write => "write",
        }
    }

    /// named
    ///
    /// Args:    name: "off", "read" or "write"
    /// Returns: the mode, None for another name
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "off" => Some(Self::Off),
            "read" => Some(Self::Read),
            "write" => Some(Self::Write),
            _ => None,
        }
    }
}

/// AgentLink
///
/// Usage:  where agents reach the running app: its server's address and token, the project open
/// and the mode. The desktop app writes it to %APPDATA%\applied\agents.json while agents are in,
/// where `applied.exe mcp` finds it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentLink {
    pub mode: AgentMode,
    pub address: String,
    pub token: String,
    pub project: String,
}

impl AgentLink {
    /// to_json
    ///
    /// Returns: the link as agents.json holds it
    pub fn to_json(&self) -> Value {
        json!({
            "mode": self.mode.name(),
            "address": self.address,
            "token": self.token,
            "project": self.project,
        })
    }

    /// from_json
    ///
    /// Args:    value: agents.json's content
    /// Returns: the link it holds, None when it is not one
    pub fn from_json(value: &Value) -> Option<Self> {
        Some(Self {
            mode: AgentMode::named(value.get("mode")?.as_str()?)?,
            address: value.get("address")?.as_str()?.to_owned(),
            token: value.get("token")?.as_str()?.to_owned(),
            project: value.get("project")?.as_str()?.to_owned(),
        })
    }
}

/// Agents
///
/// Usage:  the agents' state of one server: the mode, the bearer token /mcp requires (new at each
/// start, never the window's), the server's address once it listens, and the project's name.
pub struct Agents {
    mode: Mutex<AgentMode>,
    token: String,
    address: OnceLock<SocketAddr>,
    project: String,
}

impl Agents {
    /// new
    ///
    /// Args:    mode: the mode at start; token: /mcp's; project: the project's name
    /// Returns: the agents' state
    pub fn new(mode: AgentMode, token: String, project: String) -> Self {
        Self {
            mode: Mutex::new(mode),
            token,
            address: OnceLock::new(),
            project,
        }
    }

    /// mode
    ///
    /// Returns: the mode now
    pub fn mode(&self) -> AgentMode {
        self.mode.lock().map_or(AgentMode::Off, |mode| *mode)
    }

    /// set_mode
    ///
    /// Args:    mode: the new one
    /// Returns: once it is set
    pub fn set_mode(&self, mode: AgentMode) {
        if let Ok(mut now) = self.mode.lock() {
            *now = mode;
        }
    }

    /// token
    ///
    /// Returns: the bearer token /mcp requires
    pub fn token(&self) -> &str {
        &self.token
    }

    /// project
    ///
    /// Returns: the project's name, as the answers name it
    pub fn project(&self) -> &str {
        &self.project
    }

    /// set_address
    ///
    /// Args:    address: the server's, once it listens
    /// Returns: once it is kept (the first one given)
    pub fn set_address(&self, address: SocketAddr) {
        let _ = self.address.set(address);
    }

    /// link
    ///
    /// Returns: where agents reach this server, None before it listens
    pub fn link(&self) -> Option<AgentLink> {
        let address = self.address.get()?;

        Some(AgentLink {
            mode: self.mode(),
            address: address.to_string(),
            token: self.token.clone(),
            project: self.project.clone(),
        })
    }
}

/// ToolError
///
/// Usage:  why a tool did nothing, told to the agent (the tool's result is an error, the protocol
/// is not): a refusal it can act on, or applied's own failure.
#[derive(Debug)]
pub struct ToolError(pub String);

impl From<DbError> for ToolError {
    fn from(error: DbError) -> Self {
        match error.downcast::<BatchError>() {
            Ok(refused) => Self(refused.message),
            Err(error) => {
                eprintln!("applied-server: an agent's call failed: {error}");
                Self(format!("applied could not do it: {error}"))
            }
        }
    }
}

impl From<rusqlite::Error> for ToolError {
    fn from(error: rusqlite::Error) -> Self {
        Self::from(DbError::from(error))
    }
}

/// A tool's answer: what it read or did, or why it did nothing.
pub type ToolResult = Result<Value, ToolError>;

/// refuse
///
/// Args:    message: what is wrong, said so the agent can do better
/// Returns: the refusal
pub fn refuse<T>(message: impl Into<String>) -> Result<T, ToolError> {
    Err(ToolError(message.into()))
}

/// Page
///
/// Usage:  a page as the tools need it: its id, title, region, section and parent (0 for none).
#[derive(Clone, Debug)]
pub struct Page {
    pub id: i64,
    pub title: String,
    pub region: u32,
    pub section: i64,
    pub parent: i64,
}

/// page_of
///
/// Args:    connection; id: a page's
/// Returns: the page, or a refusal that says how to find the pages' ids
pub fn page_of(connection: &Connection, id: i64) -> Result<Page, ToolError> {
    let page = connection
        .query_row(
            "SELECT id, title, region, section, parent FROM page WHERE id = ?1",
            [id],
            |row| {
                Ok(Page {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    region: row.get::<_, i64>(2)?.clamp(0, i64::from(u32::MAX)) as u32,
                    section: row.get(3)?,
                    parent: row.get(4)?,
                })
            },
        )
        .optional()?;

    match page {
        Some(page) => Ok(page),
        None => refuse(format!(
            "There is no page {id}: call outline for the pages' ids."
        )),
    }
}

/// whiteboard_of
///
/// Args:    connection; id: a page's
/// Returns: the whiteboard, every page being one, or a refusal that says how to find the pages'
///          ids
pub fn whiteboard_of(connection: &Connection, id: i64) -> Result<Page, ToolError> {
    page_of(connection, id)
}

/// Region
///
/// Usage:  where a page's bricks lie on the board: the origin its coordinates are counted from
/// (the agents see a page's coordinates, not the board's), and the box of its region.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Region {
    pub origin: (f64, f64),
    pub min: (f64, f64),
    pub max: (f64, f64),
}

impl Region {
    /// of
    ///
    /// Args:    region: a page's (0 for the board itself)
    /// Returns: its origin and box
    pub fn of(region: u32) -> Self {
        if region == 0 {
            return Self {
                origin: (0.0, 0.0),
                min: (-BOARD_EXTENT, -BOARD_EXTENT),
                max: (BOARD_EXTENT, BOARD_EXTENT),
            };
        }

        let origin = inside_origin(region);
        let min = (origin.0 - INSIDE_PAD, origin.1 - INSIDE_PAD);

        Self {
            origin,
            min,
            max: (min.0 + INSIDE_SIDE, min.1 + INSIDE_SIDE),
        }
    }

    /// holds
    ///
    /// Args:    x, y: a board point
    /// Returns: whether it lies in the region
    pub fn holds(&self, x: f64, y: f64) -> bool {
        x >= self.min.0 && x < self.max.0 && y >= self.min.1 && y < self.max.1
    }
}

/// integer_arg
///
/// Args:    args: a tool's arguments; name: one of them
/// Returns: the whole number given, None when it is left out; a refusal when it is not one
pub fn integer_arg(args: &Value, name: &str) -> Result<Option<i64>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => match value.as_i64() {
            Some(number) => Ok(Some(number)),
            None => match value.as_f64() {
                Some(number) if number.fract() == 0.0 && number.abs() < 9.0e15 => {
                    Ok(Some(number as i64))
                }
                _ => refuse(format!("{name}: not a whole number")),
            },
        },
    }
}

/// required_integer
///
/// Args:    args; name
/// Returns: the whole number given, a refusal when it is left out or not one
pub fn required_integer(args: &Value, name: &str) -> Result<i64, ToolError> {
    match integer_arg(args, name)? {
        Some(number) => Ok(number),
        None => refuse(format!("{name}: missing")),
    }
}

/// number_arg
///
/// Args:    args; name
/// Returns: the finite number given, None when it is left out; a refusal when it is not one
pub fn number_arg(args: &Value, name: &str) -> Result<Option<f64>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => match value.as_f64() {
            Some(number) if number.is_finite() => Ok(Some(number)),
            _ => refuse(format!("{name}: not a number")),
        },
    }
}

/// text_arg
///
/// Args:    args; name
/// Returns: the text given, None when it is left out; a refusal when it is not a text
pub fn text_arg(args: &Value, name: &str) -> Result<Option<String>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.clone())),
        Some(_) => refuse(format!("{name}: not a text")),
    }
}

/// required_text
///
/// Args:    args; name
/// Returns: the text given, a refusal when it is left out or not a text
pub fn required_text(args: &Value, name: &str) -> Result<String, ToolError> {
    match text_arg(args, name)? {
        Some(text) => Ok(text),
        None => refuse(format!("{name}: missing")),
    }
}

/// flag_arg
///
/// Args:    args; name
/// Returns: the flag given, None when it is left out; a refusal when it is not true or false
pub fn flag_arg(args: &Value, name: &str) -> Result<Option<bool>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(flag)) => Ok(Some(*flag)),
        Some(_) => refuse(format!("{name}: not true or false")),
    }
}
