// The agents' variables (docs/specs/variables-and-prefabs.md, items 47 and 49): `read_variables`,
// `set_variables`, and a variable named as `"$Brand/Main"` wherever edit_whiteboard and draw_diagram
// take a colour or a number.
//
// A colour so named is the variable's own colour (board.rs' `painted`), so the brick follows it with
// nothing more kept. A number or a text style is written on the brick as its value, and the link is
// kept once the brick has its id: a pass before the tool runs replaces each `"$Name"` by its value
// and notes where it was, a pass after links what the tool made or changed there. An agent's
// update that gives a linked field another value cuts the link, as a person's does.

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::visual::{font_given, font_view, line_height_of};
use super::{ToolError, ToolResult, refuse};
use crate::variables::{
    KIND_COLOUR, KIND_NUMBER, KIND_STYLE, KIND_TEST, STYLE_FIELD, Variable, cut_differing,
    link_counts, read_variables, set_links, set_variables, variable_in, variable_named,
};

// The link fields of an argument's path, in an add, an update or a node of a diagram
const LINKED: [(&[&str], &str); 9] = [
    (&["width"], "width"),
    (&["height"], "height"),
    (&["corners"], "corners"),
    (&["textSize"], "textSize"),
    (&["style"], STYLE_FIELD),
    (&["stroke", "width"], "borderWidth"),
    (&["border", "width"], "borderWidth"),
    (&["layout", "gap"], "gap"),
    (&["layout", "padding"], "padding"),
];

// The key given to an add without one, to find its brick once made; taken out of the answer
const MADE_KEY: &str = "__variable_";

/// read_variables_tool
///
/// Args:    connection
/// Returns: the project's variables by group, each with its value (a colour as a hex, its dark value
///          when it has one), and how many bricks follow each number or style
pub fn read_variables_tool(connection: &Connection) -> ToolResult {
    let counts = link_counts(connection)?;
    // What each number and each test gives, or why it gives nothing
    let engine = crate::lines::Engine::load(connection)?;
    let variables: Vec<Value> = read_variables(connection)?
        .iter()
        .map(|variable| {
            let mut value = variable.json();

            if let Some(record) = value.as_object_mut() {
                record.remove("ord");
                record.remove("colour");

                if record.get("dark").is_some_and(Value::is_null) {
                    record.remove("dark");
                }

                if variable.kind == KIND_STYLE {
                    let shown = style_shown(&record["value"]);
                    record.insert("value".into(), shown);
                }

                if matches!(variable.kind, KIND_NUMBER | KIND_TEST) {
                    if let Some(formula) = engine.formula_text(variable.id) {
                        record.insert("formula".into(), json!(formula));
                        record.remove("value");
                    }

                    let result = engine.result(variable.id);
                    let written = result.get("written").is_some();

                    // A list's first values and its count, a function's letters
                    // (docs/specs/plots-and-algebra.md, item 43)
                    for (from, to) in [
                        ("text", "result"),
                        ("error", "error"),
                        ("range", "range"),
                        ("worst", "worst"),
                        ("list", "list"),
                        ("function", "function"),
                        ("surface", "surface"),
                    ] {
                        if !written && let Some(told) = result.get(from) {
                            record.insert(to.into(), told.clone());
                        }
                    }
                }

                if variable.kind != KIND_COLOUR {
                    record.insert(
                        "linked".into(),
                        json!(counts.get(&variable.id).copied().unwrap_or(0)),
                    );
                }
            }

            value
        })
        .collect();

    Ok(json!({
        "variables": variables,
        "note": "Give one as \"$Name\" wherever a colour, a size, a gap, a padding, a radius or a text style is taken: what uses it follows when it changes.",
    }))
}

/// set_variables_tool
///
/// Args:    connection: in the step's transaction; args: `{ variables?: [{ name, value, dark?,
///          kind?, rename? }], delete?: [names] }`: a name the project holds changes that variable,
///          another makes one, its kind read from its value when not given (a hex a colour, a
///          number a number, `{ font?, textSize, lineHeight? }` a text style)
/// Returns: what was made, changed and deleted, by name
pub fn set_variables_tool(connection: &Connection, args: &Value) -> ToolResult {
    let empty = Vec::new();
    let list = match args.get("variables") {
        None | Some(Value::Null) => &empty,
        Some(Value::Array(list)) => list,
        Some(_) => return refuse("variables: not a list"),
    };
    let deleted = match args.get("delete") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(names)) => names
            .iter()
            .map(|name| {
                name.as_str()
                    .map(str::to_owned)
                    .ok_or_else(|| ToolError("delete: not a list of names".into()))
            })
            .collect::<Result<Vec<_>, _>>()?,
        Some(_) => return refuse("delete: not a list of names"),
    };

    let calculations: Vec<&str> = args
        .get("calculations")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();

    if list.is_empty() && deleted.is_empty() && calculations.is_empty() {
        return refuse(
            "Give variables to set, names to delete, or sections that are calculations.",
        );
    }

    // The page the lines are in, named: the pages there are listed otherwise
    // (docs/specs/variables-pages.md, item 17)
    let page = match args.get("page").and_then(Value::as_i64) {
        Some(page) if crate::lines::is_home(connection, page)? => page,
        given => {
            let pages = variables_pages(connection)?;
            let listed = if pages.is_empty() {
                "The project has none: make one with create_page, kind variables.".to_owned()
            } else {
                format!("Its variables pages: {}.", pages.join(", "))
            };
            return refuse(match given {
                Some(page) => format!("page: {page} is not a variables page. {listed}"),
                None => format!("page: name the variables page, by its id. {listed}"),
            });
        }
    };

    // The sections that are calculations first: the marks of their lines are read in one
    let marked: Vec<Value> = calculations
        .iter()
        .map(|title| {
            let id = crate::lines::section_for(connection, page, title)?;
            Ok(json!({ "id": id, "calculation": true }))
        })
        .collect::<Result<_, ToolError>>()?;

    if !marked.is_empty() {
        set_variables(connection, &json!({ "sections": marked }))?;
    }

    let mut changes = Vec::with_capacity(list.len());
    let (mut made, mut changed) = (Vec::new(), Vec::new());

    for (index, entry) in list.iter().enumerate() {
        let at = |message: &str| ToolError(format!("variables[{index}]: {message}"));
        let Some(name) = entry.get("name").and_then(Value::as_str) else {
            return Err(at("name: needed"));
        };
        let name = name.strip_prefix('$').unwrap_or(name);
        let value = entry
            .get("value")
            .map(style_value)
            .transpose()
            .map_err(|error| at(&error.0))?;
        let mut change = Map::new();

        match variable_in(connection, page, name)? {
            Some(known) => {
                change.insert("id".into(), json!(known.id));

                if let Some(rename) = entry.get("rename") {
                    change.insert("name".into(), rename.clone());
                }

                changed.push(name.to_owned());
            }
            None => {
                let kind = match (entry.get("kind").and_then(Value::as_str), &value) {
                    (Some(kind), _) => kind.to_owned(),
                    (None, Some(Value::String(text))) if text.starts_with('#') => "colour".into(),
                    (None, Some(Value::String(_) | Value::Number(_))) => "number".into(),
                    (None, Some(Value::Object(_))) => "textStyle".into(),
                    (None, None) if entry.get("formula").is_some_and(Value::is_string) => {
                        "number".into()
                    }
                    _ => {
                        return Err(at(
                            "value: a hex colour, a number, a text style; or give a formula",
                        ));
                    }
                };
                change.insert("name".into(), json!(name));
                change.insert("kind".into(), json!(kind));
                change.insert("home".into(), json!(page));
                made.push(name.to_owned());
            }
        }

        // A number with its unit is read as a cell of the page reads it
        match value {
            Some(Value::String(text)) if !text.starts_with('#') => {
                change.insert("input".into(), json!(text));
            }
            Some(value) => {
                change.insert("value".into(), value);
            }
            None => {}
        }

        for field in [
            "dark",
            "formula",
            "written",
            "unit",
            "tolerance",
            "note",
            "part",
            "given",
            "perArrow",
        ] {
            if let Some(given) = entry.get(field) {
                change.insert(field.into(), given.clone());
            }
        }

        changes.push(Value::Object(change));
    }

    let mut ids = Vec::with_capacity(deleted.len());

    for name in &deleted {
        match variable_in(connection, page, name)? {
            Some(known) => ids.push(known.id),
            None => return refuse(format!("delete: no variable named {name}")),
        }
    }

    let done = set_variables(connection, &json!({ "variables": changes, "delete": ids }))?;

    // The errors made, told at once so that they are corrected
    let engine = crate::lines::Engine::load(connection)?;
    let mut errors = Vec::new();
    // Each formula as it was read, so that a mistake is seen
    let mut formulas = serde_json::Map::new();

    for name in made.iter().chain(&changed) {
        let Some(variable) = variable_in(connection, page, name)? else {
            continue;
        };

        if let Some(error) = engine.result(variable.id).get("error") {
            errors.push(json!({ "name": name, "error": error }));
        }

        if let Some(formula) = engine.formula_text(variable.id) {
            formulas.insert(name.clone(), json!(formula));
        }
    }

    Ok(json!({
        "made": made,
        "changed": changed,
        "deleted": deleted,
        "followed": done.seq > 0,
        "formulas": formulas,
        "errors": errors,
    }))
}

// The variables pages, as "Title (id)"
fn variables_pages(connection: &Connection) -> Result<Vec<String>, ToolError> {
    let mut read = connection
        .prepare("SELECT id, title FROM page WHERE kind = 1 ORDER BY id")
        .map_err(ToolError::from)?;
    let pages = read
        .query_map([], |row| {
            Ok(format!(
                "{} ({})",
                row.get::<_, String>(1)?,
                row.get::<_, i64>(0)?
            ))
        })
        .map_err(ToolError::from)?
        .collect::<Result<_, _>>()
        .map_err(ToolError::from)?;

    Ok(pages)
}

// A text style given as the agents give one (`textSize`, `{ family, weight }`, "auto"), as the
// variables keep it (`size` and the font's and the line height's numbers)
fn style_value(value: &Value) -> ToolResult {
    let Some(record) = value.as_object() else {
        return Ok(value.clone());
    };
    let mut style = record.clone();

    if let Some(size) = style.remove("textSize") {
        style.insert("size".into(), size);
    }

    if !record.get("font").is_some_and(Value::is_number)
        && let Some(font) = font_given(value, 0)?
    {
        style.insert("font".into(), json!(font));
    }

    if let Some(line_height) = line_height_of(value)? {
        style.insert("lineHeight".into(), json!(line_height));
    }

    Ok(Value::Object(style))
}

// A text style as it is kept, as the agents give one
fn style_shown(value: &Value) -> Value {
    let whole = |name: &str| value.get(name).and_then(Value::as_u64).unwrap_or(0);
    let line_height = whole("lineHeight");

    json!({
        "font": font_view(u8::try_from(whole("font")).unwrap_or(0)),
        "textSize": value.get("size"),
        "lineHeight": if line_height == 0 { json!("auto") } else { json!(line_height) },
    })
}

/// Named
///
/// Usage:  what a pass before a tool found: for each change (by its key or its id) the fields
/// given a number or a style variable.
#[derive(Debug, Default)]
pub struct Named {
    by_key: Vec<(String, String, i64)>,
    by_id: Vec<(i64, String, i64)>,
    updated: Vec<i64>,
}

/// with_variables
///
/// Args:    connection: in the step's transaction; tool: "edit_whiteboard" or "draw_diagram";
///          args: its arguments; run: the tool
/// Returns: the tool's answer, each `"$Name"` of a number or a style given its value first and the
///          bricks made or changed with one linked to it after; the links an update cuts cut
pub fn with_variables(
    connection: &Connection,
    tool: &str,
    args: &Value,
    run: impl FnOnce(&Connection, &Value) -> ToolResult,
) -> ToolResult {
    let mut args = args.clone();
    let named = resolve(connection, tool, &mut args)?;
    let mut answer = run(connection, &args)?;
    let ids = match tool {
        "draw_diagram" => answer.get("nodes").cloned(),
        _ => answer.get("ids").cloned(),
    }
    .unwrap_or(Value::Null);
    let mut links: Vec<(i64, String, Option<i64>)> = Vec::new();

    for (key, field, variable) in &named.by_key {
        if let Some(id) = ids.get(key).and_then(Value::as_i64) {
            links.push((id, field.clone(), Some(*variable)));
        }
    }

    for (id, field, variable) in &named.by_id {
        links.push((*id, field.clone(), Some(*variable)));
    }

    cut_differing(connection, &named.updated)?;

    if !links.is_empty() {
        set_links(connection, &links)?;
    }

    // The keys given here are not the agent's
    if let Some(Value::Object(ids)) = answer.get_mut("ids") {
        ids.retain(|key, _| !key.starts_with(MADE_KEY));
    }

    Ok(answer)
}

// Each "$Name" of a number or a style replaced by its value, where it was noted; a colour's left to
// the colours' own reading (board.rs' painted); an unknown name refused
fn resolve(connection: &Connection, tool: &str, args: &mut Value) -> Result<Named, ToolError> {
    let mut named = Named::default();
    let list = match tool {
        "draw_diagram" => "nodes",
        _ => "changes",
    };
    let Some(changes) = args.get_mut(list).and_then(Value::as_array_mut) else {
        return Ok(named);
    };

    for (index, change) in changes.iter_mut().enumerate() {
        let op = change
            .get("op")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let id = change.get("id").and_then(Value::as_i64);

        if tool == "edit_whiteboard" && op == "update" {
            named.updated.extend(id);
        }

        let mut found: Vec<(Vec<String>, i64)> = Vec::new();
        replace(connection, change, &mut Vec::new(), &mut found)
            .map_err(|error| ToolError(format!("{list}[{index}]: {}", error.0)))?;

        for (path, variable) in found {
            let Some(field) = LINKED
                .iter()
                .find(|(at, _)| at.iter().eq(path.iter()))
                .map(|(_, field)| (*field).to_owned())
            else {
                continue;
            };

            match (tool, op.as_str(), id) {
                ("edit_whiteboard", "update", Some(id)) => named.by_id.push((id, field, variable)),
                ("edit_whiteboard", "add", _) | ("draw_diagram", _, _) => {
                    let key = match change.get("key") {
                        Some(Value::String(key)) => key.clone(),
                        Some(Value::Number(key)) => key.to_string(),
                        _ => {
                            let key = format!("{MADE_KEY}{index}");
                            change["key"] = json!(key);
                            key
                        }
                    };
                    named.by_key.push((key, field, variable));
                }
                _ => {}
            }
        }
    }

    Ok(named)
}

// The "$Name" strings within a value replaced, their paths and variables noted
fn replace(
    connection: &Connection,
    value: &mut Value,
    path: &mut Vec<String>,
    found: &mut Vec<(Vec<String>, i64)>,
) -> Result<(), ToolError> {
    match value {
        Value::Object(record) => {
            for (key, inner) in record.iter_mut() {
                path.push(key.clone());
                replace(connection, inner, path, found)?;
                path.pop();
            }
        }
        Value::Array(list) => {
            for (index, inner) in list.iter_mut().enumerate() {
                path.push(index.to_string());
                replace(connection, inner, path, found)?;
                path.pop();
            }
        }
        Value::String(text) if text.starts_with('$') && text.len() > 1 => {
            let Some(variable) = variable_named(connection, text)? else {
                return refuse(format!(
                    "{}: no variable named {} (read_variables lists them)",
                    path.join("."),
                    &text[1..]
                ));
            };

            match variable {
                Variable {
                    kind: KIND_NUMBER,
                    number: Some(number),
                    id,
                    ..
                } => {
                    found.push((path.clone(), id));
                    *value = json!(number);
                }
                Variable {
                    style: Some(_),
                    id,
                    name,
                    ..
                } => {
                    // A text style is named in full: text_styles (visual.rs) holds every one
                    found.push((path.clone(), id));
                    *value = json!(name);
                }
                // A colour is read where colours are (board.rs' painted)
                _ => {}
            }
        }
        _ => {}
    }

    Ok(())
}
