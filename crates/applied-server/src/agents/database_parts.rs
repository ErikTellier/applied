// A table's indexes, checks and generated columns for agents (docs/specs/database-indexes.md,
// items 22 and 23): the operations `edit_database` takes for them (add_index, update_index,
// add_check, update_check; remove and rename with `index` or `check`; a column's `generated`),
// and how `read_whiteboard` gives them. Each works on a table's definition in memory, as the
// other operations of database.rs do; the call writes the table once, with its size. An index or
// a check is named by its own name or its automatic one, case aside.

use serde_json::{Map, Value, json};

use super::database::{name_arg, one_word, optional_text};
use super::{ToolError, refuse, text_arg};
use crate::diagram_rules::indexes::{
    CheckDef, GeneratedDef, INDEX_METHODS, IndexDef, IndexPart, check_name, index_name,
};
use crate::diagram_rules::model::{ColumnDef, TableDef};
use crate::diagram_rules::views::full_name;

// The most indexes and checks one table takes from a call, and parts one index
const MAX_PARTS: usize = 64;

// An index of the table by its name or automatic name
fn index_place(table: &TableDef, wanted: &str) -> Result<usize, ToolError> {
    table
        .indexes
        .iter()
        .position(|index| index_name(table, index).eq_ignore_ascii_case(wanted))
        .ok_or_else(|| ToolError(format!("{} has no index named {wanted}.", table.name)))
}

// A check of the table by its name or automatic name
fn check_place(table: &TableDef, wanted: &str) -> Result<usize, ToolError> {
    table
        .checks
        .iter()
        .position(|check| check_name(table, check).eq_ignore_ascii_case(wanted))
        .ok_or_else(|| ToolError(format!("{} has no check named {wanted}.", table.name)))
}

// An index's parts: each a column's name, { column, desc } or { expr, desc }
fn parts_arg(table: &TableDef, args: &Value) -> Result<Vec<IndexPart>, ToolError> {
    let Some(list) = args.get("columns").and_then(Value::as_array) else {
        return refuse(
            "columns: a list, each a column's name, { \"column\": name, \"desc\": true } or { \"expr\": \"lower(email)\" }",
        );
    };

    if list.is_empty() || list.len() > MAX_PARTS {
        return refuse(format!("columns: 1 to {MAX_PARTS} of them"));
    }

    list.iter()
        .map(|item| {
            let desc = item.get("desc") == Some(&Value::Bool(true));
            let column = match item {
                Value::String(name) => Some(name.clone()),
                Value::Object(_) => text_arg(item, "column")?,
                _ => return refuse("columns: each a name, { column, desc } or { expr, desc }"),
            };

            match column {
                Some(name) => {
                    let (_, found) = table.column_named(name.trim()).ok_or_else(|| {
                        ToolError(format!("columns: {} has no column {name}.", table.name))
                    })?;
                    Ok(IndexPart {
                        column: Some(found.id),
                        expr: None,
                        desc,
                    })
                }
                None => match optional_text(item, "expr")? {
                    Some(expr) => Ok(IndexPart {
                        column: None,
                        expr: Some(expr),
                        desc,
                    }),
                    None => refuse("columns: each part names a column or an expression (expr)"),
                },
            }
        })
        .collect()
}

// An index's or a check's name from an operation: `to` (update_*) or `name`, over its name; null
// or empty for the automatic one
fn name_field(args: &Value, name: Option<String>) -> Result<Option<String>, ToolError> {
    let key = if args.get("to").is_some() {
        "to"
    } else {
        "name"
    };

    match args.get(key) {
        None => Ok(name),
        Some(Value::Null) => Ok(None),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(None),
        Some(_) => Ok(Some(name_arg(args, key)?)),
    }
}

// An index's fields from an operation, over an index: each one given replaces its value
fn index_fields(
    table: &TableDef,
    args: &Value,
    mut index: IndexDef,
) -> Result<IndexDef, ToolError> {
    if args.get("columns").is_some() {
        index.parts = parts_arg(table, args)?;
    }

    match args.get("unique") {
        None | Some(Value::Null) => {}
        Some(Value::Bool(unique)) => index.unique = *unique,
        Some(_) => return refuse("unique: true or false"),
    }

    match text_arg(args, "method")? {
        None => {}
        Some(method) if method.trim().is_empty() || method == "default" => index.method = None,
        Some(method) => {
            let method = method.trim().to_lowercase();

            if !INDEX_METHODS.contains(&method.as_str()) {
                return refuse(format!("method: one of {}", INDEX_METHODS.join(", ")));
            }

            index.method = Some(method);
        }
    }

    if args.get("where").is_some() {
        index.condition = optional_text(args, "where")?;
    }

    if args.get("note").is_some() {
        index.note = optional_text(args, "note")?;
    }

    index.name = name_field(args, index.name)?;
    Ok(index)
}

// A check's fields from an operation, over a check
fn check_fields(args: &Value, mut check: CheckDef) -> Result<CheckDef, ToolError> {
    if args.get("expr").is_some() {
        check.expr = optional_text(args, "expr")?.unwrap_or_default();
    }

    if args.get("note").is_some() {
        check.note = optional_text(args, "note")?;
    }

    check.name = name_field(args, check.name)?;
    Ok(check)
}

/// add_index
///
/// Args:    table: the table's definition; args: the operation (columns, unique?, method?,
///          where?, name?, note?)
/// Returns: the new index's id, the index added at the end of the table's
pub fn add_index(table: &mut TableDef, args: &Value) -> Result<u32, ToolError> {
    if table.indexes.len() >= MAX_PARTS {
        return refuse(format!("{} has {MAX_PARTS} indexes already.", table.name));
    }

    if args.get("columns").is_none() {
        return refuse("columns: missing");
    }

    let blank = IndexDef {
        id: table.next,
        name: None,
        unique: false,
        method: None,
        parts: Vec::new(),
        condition: None,
        note: None,
    };
    let index = index_fields(table, args, blank)?;
    table.next += 1;
    table.indexes.push(index);

    Ok(table.next - 1)
}

/// update_index
///
/// Args:    table; args: the operation (index: its name, and the fields of add_index; `to` or
///          `name` renames it)
/// Purpose: changes the index
pub fn update_index(table: &mut TableDef, args: &Value) -> Result<(), ToolError> {
    let place = index_place(table, &required(args, "index")?)?;
    let index = index_fields(table, args, table.indexes[place].clone())?;
    table.indexes[place] = index;
    Ok(())
}

/// add_check
///
/// Args:    table; args: the operation (expr, name?, note?)
/// Returns: the new check's id
pub fn add_check(table: &mut TableDef, args: &Value) -> Result<u32, ToolError> {
    if table.checks.len() >= MAX_PARTS {
        return refuse(format!("{} has {MAX_PARTS} checks already.", table.name));
    }

    if optional_text(args, "expr")?.is_none() {
        return refuse("expr: the check's condition, as ends_at > starts_at");
    }

    let blank = CheckDef {
        id: table.next,
        name: None,
        expr: String::new(),
        note: None,
    };
    let check = check_fields(args, blank)?;
    table.next += 1;
    table.checks.push(check);

    Ok(table.next - 1)
}

/// update_check
///
/// Args:    table; args: the operation (check: its name, expr?, name? or to?, note?)
/// Purpose: changes the check
pub fn update_check(table: &mut TableDef, args: &Value) -> Result<(), ToolError> {
    let place = check_place(table, &required(args, "check")?)?;
    let check = check_fields(args, table.checks[place].clone())?;
    table.checks[place] = check;
    Ok(())
}

/// remove_part
///
/// Args:    table; args: a `remove` with `index` or `check`
/// Returns: whether it named one (and removed it); false when it names neither, for the other
///          `remove`s
pub fn remove_part(table: &mut TableDef, args: &Value) -> Result<bool, ToolError> {
    if let Some(wanted) = text_arg(args, "index")? {
        let place = index_place(table, wanted.trim())?;
        table.indexes.remove(place);
        return Ok(true);
    }

    if let Some(wanted) = text_arg(args, "check")? {
        let place = check_place(table, wanted.trim())?;
        table.checks.remove(place);
        return Ok(true);
    }

    Ok(false)
}

/// rename_part
///
/// Args:    table; args: a `rename` with `index` or `check`, and `to`
/// Returns: whether it named one (and renamed it)
pub fn rename_part(table: &mut TableDef, args: &Value) -> Result<bool, ToolError> {
    if let Some(wanted) = text_arg(args, "index")? {
        let place = index_place(table, wanted.trim())?;
        table.indexes[place].name = Some(name_arg(args, "to")?);
        return Ok(true);
    }

    if let Some(wanted) = text_arg(args, "check")? {
        let place = check_place(table, wanted.trim())?;
        table.checks[place].name = Some(name_arg(args, "to")?);
        return Ok(true);
    }

    Ok(false)
}

/// table_parts
///
/// Args:    table: a table being added, its columns made; args: the add_table operation
/// Purpose: adds the `indexes` (each as add_index takes it) and `checks` (each as add_check, or
///          an expression alone) it lists
pub fn table_parts(table: &mut TableDef, args: &Value) -> Result<(), ToolError> {
    for (list, what) in [("indexes", "an index"), ("checks", "a check")] {
        let Some(items) = args.get(list) else {
            continue;
        };
        let Some(items) = items.as_array() else {
            return refuse(format!("{list}: a list"));
        };

        for (place, item) in items.iter().enumerate() {
            let at = |error: ToolError| ToolError(format!("{list}[{place}]: {}", error.0));

            match (list, item) {
                ("checks", Value::String(expr)) => {
                    add_check(table, &json!({ "expr": expr })).map_err(at)?;
                }
                (_, Value::Object(_)) if list == "checks" => {
                    add_check(table, item).map_err(at)?;
                }
                (_, Value::Object(_)) => {
                    add_index(table, item).map_err(at)?;
                }
                _ => return Err(at(ToolError(format!("{what} is an object")))),
            }
        }
    }

    Ok(())
}

/// generated_arg
///
/// Args:    args: a column's fields; column: the column
/// Purpose: sets its `generated` when given: `{ expr, stored? }` or an expression (stored); null
///          or false makes it plain again. A generated column takes no default nor auto-increment
pub fn generated_arg(args: &Value, column: &mut ColumnDef) -> Result<(), ToolError> {
    match args.get("generated") {
        None => return Ok(()),
        Some(Value::Null | Value::Bool(false)) => column.generated = None,
        Some(Value::String(expr)) => {
            column.generated = Some(GeneratedDef {
                expr: expr.trim().to_owned(),
                stored: true,
            });
        }
        Some(item @ Value::Object(_)) => {
            let stored = match item.get("stored") {
                None | Some(Value::Null) => true,
                Some(Value::Bool(stored)) => *stored,
                Some(_) => return refuse("generated.stored: true or false"),
            };
            column.generated = Some(GeneratedDef {
                expr: optional_text(item, "expr")?.unwrap_or_default(),
                stored,
            });
        }
        Some(_) => {
            return refuse("generated: { \"expr\": \"price * quantity\", \"stored\": true }");
        }
    }

    if column.generated.is_some() {
        column.default = None;
        column.increment = None;
    }

    Ok(())
}

// A required name, trimmed
fn required(args: &Value, name: &str) -> Result<String, ToolError> {
    let value = text_arg(args, name)?.unwrap_or_default();
    let value = value.trim();

    if value.is_empty() {
        return refuse(format!("{name}: missing"));
    }

    one_word(value, name)
}

/// parts_view
///
/// Args:    table: a definition
/// Returns: its indexes and checks as read_whiteboard gives them, columns by name
pub fn parts_view(table: &TableDef) -> (Value, Value) {
    let indexes: Vec<Value> = table
        .indexes
        .iter()
        .map(|index| {
            let columns: Vec<Value> = index
                .parts
                .iter()
                .map(|part| match part.column {
                    Some(id) => json!({
                        "column": table.column(id).map(|(_, column)| column.name.clone()),
                        "desc": part.desc,
                    }),
                    None => json!({ "expr": part.expr, "desc": part.desc }),
                })
                .collect();

            json!({
                "id": index.id,
                "name": index.name,
                "auto_name": index_name(table, index),
                "unique": index.unique,
                "method": index.method,
                "columns": columns,
                "where": index.condition,
                "note": index.note,
            })
        })
        .collect();
    let checks: Vec<Value> = table
        .checks
        .iter()
        .map(|check| {
            json!({
                "id": check.id,
                "name": check.name,
                "auto_name": check_name(table, check),
                "expr": check.expr,
                "note": check.note,
            })
        })
        .collect();

    (Value::Array(indexes), Value::Array(checks))
}

/// generated_view
///
/// Args:    column: a column
/// Returns: its generation as read_whiteboard gives it, null for a plain column
pub fn generated_view(column: &ColumnDef) -> Value {
    column.generated.as_ref().map_or(
        Value::Null,
        |generated| json!({ "expr": generated.expr, "stored": generated.stored }),
    )
}

/// part_ids
///
/// Args:    table: a definition; ids: the answer's map
/// Purpose: adds its indexes' and checks' ids by "table.name" (their names or automatic names)
pub fn part_ids(table: &TableDef, ids: &mut Map<String, Value>) {
    // Named as the columns are: the table's name qualified by its schema
    let full = full_name(table.schema.as_deref(), &table.name);

    for index in &table.indexes {
        ids.insert(
            format!("{full}.{}", index_name(table, index)),
            json!(index.id),
        );
    }

    for check in &table.checks {
        ids.insert(
            format!("{full}.{}", check_name(table, check)),
            json!(check.id),
        );
    }
}
