// The gallery's "Features" folder (gallery.rs): what no diagram nor product of it would show by itself,
// so that the development board holds every feature once. Five whiteboards: every setting of the
// inspector (shapes, strokes, effects, texts, layouts, guides, remarks, a hidden object), every action
// of Play, a card whose sizes follow numbers, a factory whose blocks and arrows calculate
// (docs/specs/formulas.md), and formulas set as on paper, in boxes and among the words of a text
// (docs/specs/formulas-for-people.md). Under them, the folder "Calculations": variables pages with the use cases of
// docs/specs/variables-pages.md, and the faults in words. Read from gallery-features.json and drawn, as
// the rest, by the MCP's own tools.

use std::collections::HashMap;

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::agents::page_style::set_page_style;
use crate::agents::variables::set_variables_tool;
use crate::db::DbError;
use crate::gallery_steps::Drawing;
use crate::notebook::{create_page, create_section, update_page};
use crate::remarks::{Anchor, NewRemark, add_remark, finish_remark};
use crate::variables::{set_variables, variable_in};

/// The name of the folder holding them.
pub const FEATURES_FOLDER: &str = "Features";

/// The name of the folder in it, holding the variables pages.
pub const CALCULATIONS_FOLDER: &str = "Calculations";

// The folders' colours, by their index in the tree's
const FEATURES_COLOUR: i64 = 2;
const CALCULATIONS_COLOUR: i64 = 3;

/// features_folder
///
/// Args:    connection: in a transaction, the gallery's other pages made; features: what
///          gallery-features.json holds, its photos named by their hashes
/// Returns: once the folder and its pages are made and drawn
pub fn features_folder(connection: &Connection, features: &Value) -> Result<(), DbError> {
    let features_id = folder(connection, FEATURES_FOLDER, FEATURES_COLOUR, 0)?;
    let inner = folder(
        connection,
        CALCULATIONS_FOLDER,
        CALCULATIONS_COLOUR,
        features_id,
    )?;

    // The calculations first: the card reads its sizes there
    for page in list(&features["calculations"]) {
        let title = text(&page["title"]);
        let id = new_page(connection, inner, title, "variables")?;
        set_variables_tool(
            connection,
            &json!({ "page": id, "calculations": page["calculations"], "variables": page["variables"] }),
        )
        .map_err(|error| format!("the gallery's {title}: {}", error.0))?;
        cases(connection, id, &page["cases"])?;
    }

    for page in list(&features["pages"]) {
        whiteboard(connection, features_id, page)?;
    }

    Ok(())
}

// A page's cases side by side, their values given by the lines' names: no tool of the agents sets them
fn cases(connection: &Connection, page: i64, given: &Value) -> Result<(), DbError> {
    let mut cases = given.clone();

    for case in cases.as_array_mut().into_iter().flatten() {
        let mut values = Map::new();

        for (name, value) in case["values"].as_object().into_iter().flatten() {
            let line = variable_in(connection, page, name)?
                .ok_or_else(|| format!("the gallery's cases: no line {name}"))?;
            values.insert(line.id.to_string(), value.clone());
        }

        case["values"] = Value::Object(values);
    }

    if cases.is_array() {
        let whole = json!({ "page": page, "cases": cases });
        set_variables(connection, &json!({ "cases": [whole] }))?;
    }

    Ok(())
}

fn folder(connection: &Connection, name: &str, colour: i64, parent: i64) -> Result<i64, DbError> {
    let body = json!({ "name": name, "colour": colour, "parent": parent });
    let made = create_section(connection, &body)?
        .map_err(|refused| format!("the gallery's {name}: {}", refused.message))?;

    made["id"]
        .as_i64()
        .ok_or_else(|| DbError::from(format!("the gallery's {name}: no folder made")))
}

fn new_page(
    connection: &Connection,
    section: i64,
    title: &str,
    kind: &str,
) -> Result<i64, DbError> {
    let body = json!({ "section": section, "title": title, "kind": kind });
    let made = create_page(connection, &body)?
        .map_err(|refused| format!("the gallery's {title}: {}", refused.message))?;

    made["id"]
        .as_i64()
        .ok_or_else(|| DbError::from(format!("the gallery's {title}: no page made")))
}

// A whiteboard: its style and its guides, what is drawn on it, the screen its Play starts from when it
// has one, then its remarks
fn whiteboard(connection: &Connection, folder: i64, page: &Value) -> Result<(), DbError> {
    let title = text(&page["title"]);
    let at = |message: String| DbError::from(format!("the gallery's {title}: {message}"));
    let id = new_page(connection, folder, title, "whiteboard")?;
    let mut style = page["style"].clone();
    style["page"] = json!(id);
    set_page_style(connection, &style).map_err(|error| at(error.0))?;

    if page["guides"].is_array() {
        update_page(connection, id, &json!({ "guides": page["guides"] }))?
            .map_err(|refused| at(refused.message))?;
    }

    let pages = pages_by_title(connection)?;
    let mut drawing = Drawing::new(connection, id);

    for step in list(&page["steps"]) {
        let name = step["name"].as_str().unwrap_or("");
        drawing
            .draw(&with_pages(step, &pages))
            .map_err(|error| at(format!("{name}: {}", error.0)))?;
    }

    if let Some(start) = page["start"].as_str() {
        drawing.start(start)?;
    }

    for remark in list(&page["remarks"]) {
        let on = match remark["on"].as_str() {
            Some(key) => Anchor::Brick(drawing.id(key).map_err(|error| at(error.0))?),
            None => Anchor::Place(
                remark["at"][0].as_f64().unwrap_or(0.0),
                remark["at"][1].as_f64().unwrap_or(0.0),
            ),
        };
        let first = said(connection, id, Some(on), remark, None)?;

        for answer in list(&remark["answers"]) {
            said(connection, id, None, answer, Some(first))?;
        }

        if remark["done"] == json!(true) {
            finish_remark(connection, first, true)?.map_err(|refused| at(refused.message))?;
        }
    }

    Ok(())
}

// A remark written, or an answer to one
fn said(
    connection: &Connection,
    page: i64,
    on: Option<Anchor>,
    remark: &Value,
    answers: Option<i64>,
) -> Result<i64, DbError> {
    let written = add_remark(
        connection,
        NewRemark {
            page,
            on,
            text: text(&remark["text"]).to_owned(),
            author: text(&remark["author"]).to_owned(),
            agent: remark["agent"] == json!(true),
            answers,
        },
    )?
    .map_err(|refused| format!("the gallery's remarks: {}", refused.message))?;

    Ok(written.id)
}

fn pages_by_title(connection: &Connection) -> Result<HashMap<String, i64>, DbError> {
    let pages = connection
        .prepare("SELECT title, id FROM page")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    Ok(pages)
}

// A step whose links to a page, written "{page:Its title}", name it by its id, known once it is made
fn with_pages(value: &Value, pages: &HashMap<String, i64>) -> Value {
    match value {
        Value::Object(fields) => fields
            .iter()
            .map(|(name, inner)| (name.clone(), with_pages(inner, pages)))
            .collect::<serde_json::Map<_, _>>()
            .into(),
        Value::Array(inner) => inner.iter().map(|one| with_pages(one, pages)).collect(),
        Value::String(given) => given
            .strip_prefix("{page:")
            .and_then(|rest| rest.strip_suffix('}'))
            .and_then(|title| pages.get(title))
            .map_or_else(|| value.clone(), |id| json!(id)),
        _ => value.clone(),
    }
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}
