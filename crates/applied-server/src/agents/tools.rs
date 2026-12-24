// The notebook's tools (docs/specs/mcp.md, Key functionality 4 and 5): the project's outline (its
// sections and pages, nested as in the lists, folders in folders as docs/specs/page-tree-nesting.md
// has them), the app's own search, and the sections and pages an
// agent makes, renames and moves, each through notebook.rs as the lists' own changes, each a step
// of the journal. No tool deletes a page or a section: that stays the person's.

use rusqlite::Connection;
use serde_json::{Value, json};

use super::journal::{order_of, record};
use super::{ToolResult, integer_arg, page_of, refuse, required_integer, required_text};
use crate::notebook::{create_page, create_section, notebook_json, update_page, write_order};
use crate::project::search as search_project;

/// outline
///
/// Args:    connection: the reader; project: the project's name
/// Returns: the project's sections of the first level, each with its pages nested as the lists
///          show them (each page's id and title) and its folders, nested the same way
pub fn outline(connection: &Connection, project: &str) -> ToolResult {
    let notebook = notebook_json(connection)?;
    let empty = Vec::new();
    let sections = notebook
        .get("sections")
        .and_then(Value::as_array)
        .unwrap_or(&empty);
    let pages = notebook
        .get("pages")
        .and_then(Value::as_array)
        .unwrap_or(&empty);
    let field = |page: &Value, name: &str| page.get(name).and_then(Value::as_i64).unwrap_or(0);

    // A page and its subpages, as the lists nest them
    fn nested(pages: &[Value], section: i64, parent: i64) -> Vec<Value> {
        pages
            .iter()
            .filter(|page| {
                page.get("section").and_then(Value::as_i64) == Some(section)
                    && page.get("parent").and_then(Value::as_i64).unwrap_or(0) == parent
            })
            .map(|page| {
                let id = page.get("id").and_then(Value::as_i64).unwrap_or(0);
                let mut value = json!({
                    "id": id,
                    "title": page.get("title"),
                });
                let kind = page.get("kind").and_then(Value::as_str);
                let below = nested(pages, section, id);

                // What it is, unless it is a whiteboard, which most are
                if let (Some(kind), Some(record)) = (kind, value.as_object_mut())
                    && kind != "whiteboard"
                {
                    record.insert("kind".into(), json!(kind));
                }

                if !below.is_empty()
                    && let Some(record) = value.as_object_mut()
                {
                    record.insert("pages".into(), json!(below));
                }

                value
            })
            .collect()
    }

    // A folder with its pages and the folders inside it
    fn folder(sections: &[Value], pages: &[Value], section: &Value) -> Value {
        let id = section.get("id").and_then(Value::as_i64).unwrap_or(0);
        let mut value = json!({
            "id": id,
            "name": section.get("name"),
            "pages": nested(pages, id, 0),
        });
        let inner: Vec<Value> = sections
            .iter()
            .filter(|other| {
                other.get("parent").and_then(Value::as_i64) == Some(id)
                    && other.get("id").and_then(Value::as_i64) != Some(id)
            })
            .map(|other| folder(sections, pages, other))
            .collect();

        if !inner.is_empty()
            && let Some(record) = value.as_object_mut()
        {
            record.insert("sections".into(), json!(inner));
        }

        value
    }

    let sections: Vec<Value> = sections
        .iter()
        .filter(|section| field(section, "parent") == 0)
        .map(|section| folder(sections, pages, section))
        .collect();

    Ok(json!({ "project": project, "sections": sections }))
}

/// search
///
/// Args:    connection: the reader; args: `{ query }`
/// Returns: the pages whose title holds the words and the whiteboards' bricks that hold them (case and accents ignored), as the app's search finds them
pub fn search(connection: &Connection, args: &Value) -> ToolResult {
    let query = required_text(args, "query")?;

    if query.trim().is_empty() {
        return refuse("query: empty");
    }

    let mut found = search_project(connection, &query)?;

    // A brick's place is the board's: agents read pages' coordinates, so it is left out
    if let Some(bricks) = found.get_mut("bricks").and_then(Value::as_array_mut) {
        for brick in bricks {
            if let Some(record) = brick.as_object_mut() {
                for name in ["x", "y", "width", "height"] {
                    record.remove(name);
                }

                // A role or a function is no brick: its number would be taken for one's
                if record.contains_key("kind") {
                    record.remove("id");
                }
            }
        }
    }

    Ok(found)
}

/// create_section_tool
///
/// Args:    connection: the writer, in the step's transaction; args: `{ name, parent? }`
/// Returns: the section made, at the end of the notebook or inside the folder `parent`; the step
///          recorded
pub fn create_section_tool(connection: &Connection, args: &Value) -> ToolResult {
    let name = required_text(args, "name")?;
    let parent = integer_arg(args, "parent")?.unwrap_or(0);
    let made = match create_section(connection, &json!({ "name": name, "parent": parent }))? {
        Ok(made) => made,
        Err(refused) => return refuse(refused.message),
    };
    let id = made.get("id").and_then(Value::as_i64).unwrap_or(0);
    record(
        connection,
        "create_section",
        None,
        &format!("Made the section “{name}”"),
        &json!({ "pages": [{ "op": "delete_section", "id": id }] }),
    )?;

    Ok(json!({ "section": id, "name": name }))
}

/// create_page_tool
///
/// Args:    connection: the writer, in the step's transaction; args: `{ title, section?, parent? }`
/// Returns: the page made, at the end of its section or after its parent's subpages; the step
///          recorded
pub fn create_page_tool(connection: &Connection, args: &Value) -> ToolResult {
    let title = required_text(args, "title")?;
    let parent = integer_arg(args, "parent")?.unwrap_or(0);
    let section = match integer_arg(args, "section")? {
        Some(section) => section,
        None if parent != 0 => page_of(connection, parent)?.section,
        None => connection
            .query_row(
                "SELECT id FROM section ORDER BY ord, id LIMIT 1",
                [],
                |row| row.get(0),
            )
            .map_err(super::ToolError::from)?,
    };
    let kind = args
        .get("kind")
        .and_then(Value::as_str)
        .unwrap_or("whiteboard");
    let body = json!({ "section": section, "title": title, "parent": parent, "kind": kind });
    let made = match create_page(connection, &body)? {
        Ok(made) => made,
        Err(refused) => return refuse(refused.message),
    };
    let id = made.get("id").and_then(Value::as_i64).unwrap_or(0);
    record(
        connection,
        "create_page",
        Some(id),
        &match kind {
            "variables" => format!("Made the variables page “{title}”"),
            "database" => format!("Made the database page “{title}”"),
            _ => format!("Made the whiteboard “{title}”"),
        },
        &json!({ "pages": [{ "op": "delete_page", "id": id }] }),
    )?;

    Ok(json!({
        "page": id, "title": title, "section": section, "parent": parent, "kind": kind,
    }))
}

/// rename_page
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, title }`
/// Returns: the page renamed (its cards on the whiteboards take the title); the step recorded
pub fn rename_page(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let title = required_text(args, "title")?;
    let page = page_of(connection, id)?;

    if page.title == title {
        return Ok(json!({ "page": id, "title": title }));
    }

    if let Err(refused) = update_page(connection, id, &json!({ "title": title }))? {
        return refuse(refused.message);
    }

    record(
        connection,
        "rename_page",
        Some(id),
        &format!("Renamed “{}” to “{title}”", page.title),
        &json!({ "pages": [{ "op": "rename_page", "id": id, "title": page.title, "now": title }] }),
    )?;

    Ok(json!({ "page": id, "title": title }))
}

/// move_page
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, section?, parent?,
///          after? }`: into another section, under another page (0: at the top level), after
///          another page; with none of them, to the end of its section
/// Returns: where the page is now; its subpages move with it; the step recorded
pub fn move_page(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let page = page_of(connection, id)?;
    let after = integer_arg(args, "after")?;
    let parent = integer_arg(args, "parent")?;
    let after_page = after.map(|after| page_of(connection, after)).transpose()?;
    let parent_page = parent
        .filter(|&parent| parent != 0)
        .map(|parent| page_of(connection, parent))
        .transpose()?;
    let section = match integer_arg(args, "section")? {
        Some(section) => section,
        None => match (&parent_page, &after_page) {
            (Some(parent), _) => parent.section,
            (None, Some(after)) => after.section,
            _ => page.section,
        },
    };
    // Under the page it follows when it follows one, at the top level otherwise
    let parent = match (parent, &after_page) {
        (Some(parent), _) => parent,
        (None, Some(after)) => after.parent,
        (None, None) => 0,
    };
    let before = order_of(connection)?;
    let sections = before.get("sections").cloned().unwrap_or_else(|| json!([]));
    let mut pages: Vec<(i64, i64, i64)> = before
        .get("pages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|page| {
            let get = |name: &str| page.get(name).and_then(Value::as_i64).unwrap_or(0);
            (get("id"), get("section"), get("parent"))
        })
        .collect();

    // The page and its subpages, taken out
    let mut moving: Vec<i64> = vec![id];
    let mut grew = true;

    while grew {
        grew = false;

        for (page, _, of) in &pages {
            if moving.contains(of) && !moving.contains(page) {
                moving.push(*page);
                grew = true;
            }
        }
    }

    if moving.contains(&parent) || after.is_some_and(|after| moving.contains(&after)) {
        return refuse("A page cannot go under or after itself or one of its subpages.");
    }

    let mut taken: Vec<(i64, i64, i64)> = Vec::new();
    pages.retain(|entry| {
        if moving.contains(&entry.0) {
            taken.push(*entry);
            false
        } else {
            true
        }
    });

    for entry in &mut taken {
        entry.1 = section;

        if entry.0 == id {
            entry.2 = parent;
        }
    }

    // Where it goes: after a page and its subpages, after its new parent's subpages, or at its
    // section's end
    let below = |pages: &[(i64, i64, i64)], top: i64| -> usize {
        let start = pages.iter().position(|entry| entry.0 == top).unwrap_or(0);
        let mut end = start + 1;
        let mut held = vec![top];

        while end < pages.len() && held.contains(&pages[end].2) {
            held.push(pages[end].0);
            end += 1;
        }

        end
    };
    let at = match (after, parent) {
        (Some(after), _) => below(&pages, after),
        (None, parent) if parent != 0 => below(&pages, parent),
        _ => pages
            .iter()
            .rposition(|entry| entry.1 == section)
            .map_or_else(
                || {
                    // An empty section: after the sections before it
                    let order: Vec<i64> = sections
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|one| one.get("id").and_then(Value::as_i64).or(one.as_i64()))
                        .collect();
                    let rank = order.iter().position(|one| *one == section).unwrap_or(0);
                    pages
                        .iter()
                        .rposition(|entry| {
                            order
                                .iter()
                                .position(|one| *one == entry.1)
                                .is_some_and(|other| other < rank)
                        })
                        .map_or(0, |found| found + 1)
                },
                |found| found + 1,
            ),
    };

    for (offset, entry) in taken.into_iter().enumerate() {
        pages.insert(at + offset, entry);
    }

    let order = json!({
        "sections": sections,
        "pages": pages
            .iter()
            .map(|(id, section, parent)| json!({ "id": id, "section": section, "parent": parent }))
            .collect::<Vec<_>>(),
    });

    if let Err(refused) = write_order(connection, &order)? {
        return refuse(refused.message);
    }

    let now = order_of(connection)?;
    record(
        connection,
        "move_page",
        Some(id),
        &format!("Moved “{}”", page.title),
        &json!({ "pages": [{ "op": "order", "order": before, "now": now }] }),
    )?;

    Ok(json!({ "page": id, "section": section, "parent": parent }))
}
