// The agents' side of one database model on several pages (docs/specs/database-model-pages.md,
// item 23): `edit_database`'s `place` and `unplace` put the model's tables and enums on a view and
// take them off it, by name; `remove` of a whole table on a page of a model deletes it from the
// model (every copy); `read_whiteboard` names the model's pages and the relations whose other end
// is elsewhere. A copy is the main page's object as it is, its definition and key whole, so the
// server keeps it equal to the others (models.rs).

use std::collections::HashSet;

use applied_contracts::change::BrickFields;
use rusqlite::Connection;
use serde_json::{Value, json};

use super::board::{Placer, Plan};
use super::{Page, ToolError, refuse, text_arg};
use crate::changes::apply_changes;
use crate::diagram_rules::database::{ROLE_GROUP, ROLE_RELATION};
use crate::diagram_rules::page_contents;
use crate::models::{Model, key_of, model_of_page, removed_from_model};

/// Whether an operation is one of the views' (`place`, `unplace`).
pub fn is_view_operation(operation: &Value) -> bool {
    matches!(
        operation.get("op").and_then(Value::as_str),
        Some("place" | "unplace")
    )
}

// An object's name, as its definition writes it
fn name_of(brick: &BrickFields) -> Option<String> {
    serde_json::from_str::<Value>(&brick.text)
        .ok()?
        .get("name")?
        .as_str()
        .map(str::to_owned)
}

// The names an operation lists in `tables`
fn names_arg(operation: &Value) -> Result<Vec<String>, ToolError> {
    let Some(list) = operation.get("tables").and_then(Value::as_array) else {
        return refuse("tables: not a list of names");
    };

    Ok(list
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect())
}

/// plan_views
///
/// Args:    connection; page: the page edited; placer: where the page's new objects go; plan: the
///          call's; operations: its `place` and `unplace`, in order
/// Returns: the plan holding them: a table placed is the main page's copy put on the page beside
///          the others (with, for `related`, the tables it refers to and those referring to it);
///          one unplaced leaves the page with its arrows there. Refused on a page of no model with
///          views, for a name the model does not have or the page does not hold
pub fn plan_views(
    connection: &Connection,
    page: &Page,
    placer: &mut Placer,
    plan: &mut Plan,
    operations: &[Value],
) -> Result<(), ToolError> {
    if operations.is_empty() {
        return Ok(());
    }

    let Some(model) = model_of_page(connection, page.id)?.filter(Model::has_views) else {
        return refuse(format!(
            "Page {} is no view: make one with create_page and view_of, then place tables on it.",
            page.id
        ));
    };
    let (main_bricks, main_arrows) = page_contents(connection, model.pages[0].region)?;
    let (bricks, _) = page_contents(connection, page.region)?;
    let mut here: HashSet<u64> = bricks
        .iter()
        .filter_map(|(_, brick)| object_key(brick))
        .collect();
    let mut deleted: HashSet<i64> = HashSet::new();

    for operation in operations {
        let op = text_arg(operation, "op")?.unwrap_or_default();
        let names = names_arg(operation)?;

        if op == "unplace" {
            if page.id == model.id {
                return refuse(
                    "unplace: the main page holds the whole model; remove deletes from it",
                );
            }

            for name in names {
                let Some((id, _)) = bricks.iter().find(|(_, brick)| {
                    object_key(brick).is_some()
                        && name_of(brick).is_some_and(|known| known.eq_ignore_ascii_case(&name))
                }) else {
                    return refuse(format!("unplace: page {} holds no {name}", page.id));
                };

                if !deleted.insert(*id) {
                    continue;
                }

                let arrows: Vec<i64> = connection
                    .prepare_cached(
                        "SELECT id FROM arrow WHERE start_brick = ?1 OR end_brick = ?1",
                    )?
                    .query_map([id], |row| row.get(0))?
                    .collect::<Result<_, _>>()?;

                for arrow in arrows {
                    plan.changes
                        .push(json!({ "kind": "arrow", "op": "delete", "id": arrow }));
                }

                plan.changes.push(json!({ "op": "delete", "id": id }));
                plan.deleted += 1;
            }

            continue;
        }

        // place: the named, then with `related` the tables one relation away
        let mut keys: Vec<u64> = Vec::new();

        for name in &names {
            let Some(key) = main_bricks.iter().find_map(|(_, brick)| {
                let key = object_key(brick)?;
                name_of(brick)
                    .is_some_and(|known| known.eq_ignore_ascii_case(name))
                    .then_some(key)
            }) else {
                return refuse(format!(
                    "place: the model has no table or enum named {name}"
                ));
            };
            keys.push(key);
        }

        if operation.get("related").and_then(Value::as_bool) == Some(true) {
            let key_of_brick = |id: Option<u64>| {
                let id = id? as i64;
                main_bricks
                    .iter()
                    .find(|(brick, _)| *brick == id)
                    .and_then(|(_, brick)| object_key(brick))
            };

            for (_, arrow) in main_arrows.iter().filter(|(_, a)| a.role == ROLE_RELATION) {
                let (from, to) = (
                    key_of_brick(arrow.start.brick),
                    key_of_brick(arrow.end.brick),
                );

                if let (Some(from), Some(to)) = (from, to) {
                    if keys.contains(&from) && !keys.contains(&to) {
                        keys.push(to);
                    } else if keys.contains(&to) && !keys.contains(&from) {
                        keys.push(from);
                    }
                }
            }
        }

        for key in keys {
            if !here.insert(key) {
                continue;
            }

            let Some((_, source)) = main_bricks
                .iter()
                .find(|(_, brick)| object_key(brick) == Some(key))
            else {
                continue;
            };
            let mut copy = source.clone();
            let (x, y) = placer.next(copy.width);
            copy.x = x;
            copy.y = y;
            copy.groups = Vec::new();
            copy.order = None;
            let name = name_of(source);
            plan.add_brick(name.as_deref(), copy, None)?;
        }
    }

    Ok(())
}

// An object's key: a brick with a role but a group's whose text is a keyed definition
fn object_key(brick: &BrickFields) -> Option<u64> {
    (brick.role > 0 && brick.role != ROLE_GROUP)
        .then(|| key_of(&brick.text))
        .flatten()
}

/// check_names
///
/// Args:    connection; page: the page edited; operations: the call's
/// Returns: a refusal for an `add_table` or `add_enum` on a view naming an object of the model
///          that the view does not hold (names are unique in the model, item 15): it is placed,
///          not made again
pub fn check_names(
    connection: &Connection,
    page: &Page,
    operations: &[Value],
) -> Result<(), ToolError> {
    let Some(model) = model_of_page(connection, page.id)?.filter(Model::has_views) else {
        return Ok(());
    };

    if page.id == model.id {
        return Ok(());
    }

    let (main_bricks, _) = page_contents(connection, model.pages[0].region)?;

    for operation in operations {
        if !matches!(
            operation.get("op").and_then(Value::as_str),
            Some("add_table" | "add_enum")
        ) {
            continue;
        }

        let Some(name) = operation.get("name").and_then(Value::as_str) else {
            continue;
        };

        if main_bricks.iter().any(|(_, brick)| {
            object_key(brick).is_some()
                && name_of(brick).is_some_and(|known| known.eq_ignore_ascii_case(name))
        }) {
            return refuse(format!(
                "The model already has {name}: put it on this view with place."
            ));
        }
    }

    Ok(())
}

/// keys_of_ids
///
/// Args:    connection; ids: bricks' ids
/// Returns: the keys of the objects they are, read before they are deleted
pub fn keys_of_ids(connection: &Connection, ids: &[i64]) -> Result<Vec<u64>, ToolError> {
    Ok(crate::models::keys_of_bricks(connection, ids)?)
}

/// remove_elsewhere
///
/// Args:    connection: the writer, in the step's transaction; page: the page the call removed
///          tables from; keys: theirs
/// Purpose: a table removed by `remove` leaves the model: its copies on the model's other pages
///          are deleted, with their arrows
pub fn remove_elsewhere(
    connection: &Connection,
    page: &Page,
    keys: &[u64],
) -> Result<(), ToolError> {
    if keys.is_empty() {
        return Ok(());
    }

    let Some(model) = model_of_page(connection, page.id)?.filter(Model::has_views) else {
        return Ok(());
    };
    let changes = removed_from_model(connection, &model, keys, Some(page.id))?;

    if !changes.is_empty() {
        apply_changes(connection, &changes)?;
    }

    Ok(())
}

/// model_view
///
/// Args:    connection; page: a Database page
/// Returns: for a page of a model with views, `{ main, views: [{ id, title }], elsewhere }`, the
///          relations of its tables whose other table is not on it (`{ from, to }` as
///          "table.column"); None otherwise
pub fn model_view(connection: &Connection, page: &Page) -> Result<Option<Value>, ToolError> {
    let Some(model) = model_of_page(connection, page.id)?.filter(Model::has_views) else {
        return Ok(None);
    };
    let (main_bricks, main_arrows) = page_contents(connection, model.pages[0].region)?;
    let (bricks, _) = page_contents(connection, page.region)?;
    let here: HashSet<u64> = bricks
        .iter()
        .filter_map(|(_, brick)| object_key(brick))
        .collect();
    let mut elsewhere = Vec::new();

    for (_, arrow) in main_arrows.iter().filter(|(_, a)| a.role == ROLE_RELATION) {
        let end = |id: Option<u64>| {
            let id = id? as i64;
            main_bricks
                .iter()
                .find(|(brick, _)| *brick == id)
                .map(|(_, brick)| brick)
        };
        let (Some(from), Some(to)) = (end(arrow.start.brick), end(arrow.end.brick)) else {
            continue;
        };
        let (Some(from_key), Some(to_key)) = (object_key(from), object_key(to)) else {
            continue;
        };

        if here.contains(&from_key) == here.contains(&to_key) {
            continue;
        }

        let def = crate::diagram_rules::model::read_relation(&arrow.text);
        let column = |brick: &BrickFields, id: u32| {
            let table = crate::diagram_rules::model::read_table(&brick.text);
            let column = table
                .as_ref()
                .and_then(|table| table.column(id))
                .map_or("?".to_owned(), |(_, column)| column.name.clone());
            format!("{}.{column}", name_of(brick).unwrap_or_default())
        };
        elsewhere.push(json!({ "from": column(from, def.from), "to": column(to, def.to) }));
    }

    Ok(Some(json!({
        "main": model.id,
        "views": model.pages.iter().skip(1).map(|view| json!({ "id": view.id, "title": view.title })).collect::<Vec<_>>(),
        "elsewhere": elsewhere,
    })))
}
