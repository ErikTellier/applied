// set_page_style (docs/specs/mcp-visual-settings.md, Key functionality 4): a page's own settings
// (docs/specs/page-settings.md) as agents set and read them: its background, its grid and its step,
// whether bricks snap to it, its colours and its text styles, which a brick then takes by name.
// Written through the page's own checks (notebook.rs), as one step of the agents' journal.

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::color_named;
use super::journal::record;
use super::visual::{choice, font_given, font_view, known_fields, line_height_of, text_px_of};
use super::{ToolError, ToolResult, flag_arg, refuse, required_integer, text_arg, whiteboard_of};
use crate::notebook::{read_page_settings, update_page};
use applied_contracts::brick::{BRICK_COLORS, hex_of, parse_hex};

/// The grids, by value.
pub const GRID_NAMES: [&str; 3] = ["dots", "none", "lines"];

/// set_page_style
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, background?, grid?,
///          gridStep?, snap?, colours?, textStyles? }`, a list given replacing the page's
/// Returns: the page's style as it is now; a refusal naming the field; the step recorded in the
///          journal, its undo the settings it changed as they were
pub fn set_page_style(connection: &Connection, args: &Value) -> ToolResult {
    let page = whiteboard_of(connection, required_integer(args, "page")?)?;
    let mut body = Map::new();

    if let Some(colour) = text_arg(args, "background")? {
        body.insert("background".into(), json!(background_of(&colour)?));
    }

    if let Some(grid) = text_arg(args, "grid")? {
        body.insert("grid".into(), json!(choice(&grid, &GRID_NAMES, "grid")?));
    }

    if let Some(step) = args.get("gridStep").filter(|value| !value.is_null()) {
        let step = match step.as_str() {
            Some("auto") => json!(0),
            _ => step.clone(),
        };
        body.insert("gridStep".into(), step);
    }

    if let Some(snap) = flag_arg(args, "snap")? {
        body.insert("snap".into(), json!(snap));
    }

    if let Some(colours) = list_of(args, "colours")? {
        let colours = colours
            .iter()
            .enumerate()
            .map(|(index, colour)| {
                colour_of(connection, colour)
                    .map_err(|error| ToolError(format!("colours[{index}]: {}", error.0)))
            })
            .collect::<Result<Vec<Value>, ToolError>>()?;
        body.insert("colours".into(), json!(colours));
    }

    if let Some(styles) = list_of(args, "textStyles")? {
        let styles = styles
            .iter()
            .enumerate()
            .map(|(index, style)| {
                style_of(style)
                    .map_err(|error| ToolError(format!("textStyles[{index}]: {}", error.0)))
            })
            .collect::<Result<Vec<Value>, ToolError>>()?;
        body.insert("textStyles".into(), json!(styles));
    }

    if body.is_empty() {
        return refuse(
            "Give one at least of background, grid, gridStep, snap, colours and textStyles.",
        );
    }

    let before = read_page_settings(connection, page.id)?;
    let names: Vec<String> = body.keys().cloned().collect();

    if let Err(refused) = update_page(connection, page.id, &Value::Object(body))? {
        return refuse(refused.message);
    }

    let now = read_page_settings(connection, page.id)?;
    // The settings it changed alone, so that its undo leaves the others as they are then
    let only = |settings: &Value| -> Value {
        names
            .iter()
            .filter(|name| before.get(name.as_str()) != now.get(name.as_str()))
            .map(|name| {
                (
                    name.clone(),
                    settings.get(name.as_str()).cloned().unwrap_or(Value::Null),
                )
            })
            .collect::<Map<String, Value>>()
            .into()
    };

    if before != now {
        record(
            connection,
            "set_page_style",
            Some(page.id),
            &format!("Set the style of “{}”", page.title),
            &json!({ "pages": [{
                "op": "page_style", "id": page.id, "settings": only(&before), "now": only(&now),
            }] }),
        )?;
    }

    Ok(json!({ "page": page.id, "style": page_style(connection, page.id)? }))
}

/// page_style
///
/// Args:    connection; page: a page's id
/// Returns: its style as agents read it, named as set_page_style takes it: what is not set left out
pub fn page_style(connection: &Connection, page: i64) -> ToolResult {
    let settings = read_page_settings(connection, page)?;
    let whole = |value: &Value, name: &str| value.get(name).and_then(Value::as_i64).unwrap_or(0);
    let hex = |rgba: i64| hex_of(rgba.clamp(0, i64::from(u32::MAX)) as u32);
    let byte = |value: i64| value.clamp(0, 255) as u8;
    let list = |name: &str| -> Vec<Value> {
        settings
            .get(name)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let mut style = Map::new();

    if whole(&settings, "background") != 0 {
        style.insert(
            "background".into(),
            json!(hex(whole(&settings, "background"))),
        );
    }

    let grid = usize::from(byte(whole(&settings, "grid")));
    style.insert(
        "grid".into(),
        json!(GRID_NAMES.get(grid).copied().unwrap_or(GRID_NAMES[0])),
    );

    if whole(&settings, "gridStep") != 0 {
        style.insert("gridStep".into(), json!(whole(&settings, "gridStep")));
    }

    if settings.get("snap") == Some(&json!(true)) {
        style.insert("snap".into(), json!(true));
    }

    let colours: Vec<Value> = list("colours")
        .iter()
        .map(|colour| json!({ "name": colour.get("name"), "color": hex(whole(colour, "rgba")) }))
        .collect();
    let styles: Vec<Value> = list("textStyles")
        .iter()
        .map(|one| {
            let line_height = whole(one, "lineHeight");
            json!({
                "name": one.get("name"),
                "font": font_view(byte(whole(one, "font"))),
                "textSize": whole(one, "size"),
                "lineHeight": if line_height == 0 { json!("auto") } else { json!(line_height) },
            })
        })
        .collect();

    for (name, values) in [("colours", colours), ("textStyles", styles)] {
        if !values.is_empty() {
            style.insert(name.into(), json!(values));
        }
    }

    Ok(Value::Object(style))
}

// A list an agent gives, None when it is left out
fn list_of<'a>(args: &'a Value, name: &str) -> Result<Option<&'a Vec<Value>>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(list)) => Ok(Some(list)),
        _ => refuse(format!("{name}: not a list")),
    }
}

// A page's background: any colour, or the board's own
fn background_of(given: &str) -> Result<u32, ToolError> {
    if matches!(given.trim(), "none" | "default") {
        return Ok(0);
    }

    match parse_hex(given.trim()) {
        Some(rgba) => Ok(rgba),
        None => refuse(format!(
            "background: \"{given}\" is not a colour: give #RRGGBB, or \"default\""
        )),
    }
}

// One of the page's colours, `{ name, color }`, as it is kept
fn colour_of(connection: &Connection, given: &Value) -> ToolResult {
    known_fields(given, "colour", &["name", "color"])?;
    let Some(color) = text_arg(given, "color")? else {
        return refuse("color: missing (#RRGGBB)");
    };
    let rgba = match parse_hex(color.trim()) {
        Some(rgba) => rgba,
        // A name of the theme stands for its colour
        None => BRICK_COLORS
            .get(usize::from(color_named(connection, &color)?))
            .copied()
            .unwrap_or(BRICK_COLORS[0]),
    };

    Ok(json!({ "name": name_of(given)?, "rgba": rgba }))
}

// One of the page's text styles, `{ name, font?, textSize, lineHeight? }`, as it is kept
fn style_of(given: &Value) -> ToolResult {
    known_fields(given, "style", &["name", "font", "textSize", "lineHeight"])?;
    let Some(size) = text_px_of(given)? else {
        return refuse("textSize: missing");
    };

    Ok(json!({
        "name": name_of(given)?,
        "font": font_given(given, 0)?.unwrap_or(0),
        "size": size as u16,
        "lineHeight": line_height_of(given)?.unwrap_or(0),
    }))
}

fn name_of(given: &Value) -> Result<String, ToolError> {
    match text_arg(given, "name")? {
        Some(name) => Ok(name),
        None => refuse("name: missing"),
    }
}
