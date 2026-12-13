// The Database pages' tools (docs/specs/database-editor.md, item 21): `edit_database` changes a
// Database page at its own level, tables and columns named rather than numbered, so an agent never
// computes geometry. A table and an enum are each one brick whose text is its definition
// (diagram_rules/model.rs) and whose size follows it (diagram_rules/layout.rs), as the front makes
// them; a relation is an arrow from table to table whose text names its two columns, its ends set
// at the columns' rows; a group is a frame under its tables. `check_page` gives a diagram page's
// problems, and `database_view` the page's objects for `read_whiteboard`.
//
// A call reads the page's tables, enums and relations once, applies its operations to their
// definitions in memory, then writes each brick changed once, with its final text and size, and
// sets every relation of a table changed on its columns' rows again. Each call is one step of the
// journal, as a person's edit is one step of the history, and answers the page's problems so the
// agent can fix what it broke. Nothing a rule finds is refused: an edit is refused only when it
// cannot be made (a name that is not there, a name taken).

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::{
    ArrowFields, HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE, SIDE_E, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_LEFT, ORDER_STEP, SHAPE_FRAME, SHAPE_RECTANGLE, is_icon_name,
};
use applied_contracts::change::BrickFields;
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::{COLOR_NAMES, Placer, Plan, Target, box_of, color_named, run_plan, within};
use super::{Page, Region, ToolError, ToolResult, page_of, refuse, required_integer, text_arg};
use crate::changes::read_brick;
use crate::diagram_rules::database::{
    ROLE_ENUM, ROLE_GROUP, ROLE_RELATION, ROLE_TABLE, enums_of, relations_of, tables_of,
};
use crate::diagram_rules::database_design::Checks;
use crate::diagram_rules::layout::{enum_size, row_middle, table_size};
use crate::diagram_rules::model::{
    ACTIONS, ColumnDef, EnumDef, EnumValue, RelationDef, TableDef, new_table_def, read_ignore,
    write_enum, write_relation, write_table,
};
use crate::diagram_rules::{checked_page, page_contents};

// A brick's borders: none, thin (as board.rs names them)
const BORDER_NONE: u8 = 0;
const BORDER_THIN: u8 = 1;

// A group's margin around its tables, and the room above them for its tab
// (docs/specs/database-tables.md, item 8)
const GROUP_MARGIN: f64 = 24.0;
const GROUP_TITLE_ROOM: f64 = 28.0;

// A table's, an enum's and a group's colours when none is given: Blue, Green, Violet
const TABLE_COLOR: u8 = 2;
const ENUM_COLOR: u8 = 3;
const GROUP_COLOR: u8 = 7;

// The most columns of a table and values of an enum one operation gives
const MAX_ROWS: usize = 200;

/// The most operations one call holds.
pub const MAX_OPERATIONS: usize = 200;

/// database_of
///
/// Args:    connection; id: a page's
/// Returns: the page, when it is a Database page; a refusal naming what it is otherwise
pub fn database_of(connection: &Connection, id: i64) -> Result<Page, ToolError> {
    let page = page_of(connection, id)?;

    if page.kind != "diagram" || page.diagram.as_deref() != Some("database") {
        return refuse(format!(
            "Page {id} (\"{}\") is not a Database page: make one with create_page, kind \"diagram\", type \"database\".",
            page.title
        ));
    }

    Ok(page)
}

/// check_page
///
/// Args:    connection: the reader; args: `{ page }`
/// Returns: the page's problems (a diagram page's; none for a whiteboard or a note), errors first
pub fn check_page(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let checked = checked_page(connection, id)?
        .ok_or_else(|| ToolError(format!("There is no page {id}.")))?;
    let mut answer = checked.json();

    if let Value::Object(map) = &mut answer {
        map.insert("page".into(), json!(id));
    }

    Ok(answer)
}

// The fields a table's or an enum's brick starts from: a plain brick (not a frame: it holds
// nothing, its rows are its definition's), its colour the object's
fn block(
    role: u8,
    (x, y, width, height): (f64, f64, f64, f64),
    text: &str,
    color: u8,
) -> BrickFields {
    BrickFields {
        x,
        y,
        width,
        height,
        fill: 0,
        color,
        border: BORDER_NONE,
        dashed: false,
        text: text.to_owned(),
        text_size: 0,
        align: ALIGN_LEFT,
        shape: SHAPE_RECTANGLE,
        hand_sized: true,
        points: Vec::new(),
        order: None,
        groups: Vec::new(),
        angle: 0.0,
        locked: false,
        image: String::new(),
        inside: None,
        inside_scale: None,
        layout: None,
        look: None,
        rich: None,
        role,
    }
}

// A table or an enum as the call knows it: its definition, its brick (saved, or added in this
// call), its box and colour, and whether the call changed it
#[derive(Clone)]
enum Def {
    Table(TableDef),
    Enum(EnumDef),
}

#[derive(Clone)]
struct Object {
    def: Def,
    // Its brick's id once saved; None when it is added in this call
    id: Option<i64>,
    // Its reference in the plan, once added (made when the call writes it)
    reference: Option<String>,
    bounds: (f64, f64, f64, f64),
    color: u8,
    changed: bool,
    removed: bool,
}

impl Object {
    fn name(&self) -> &str {
        match &self.def {
            Def::Table(table) => &table.name,
            Def::Enum(enumeration) => &enumeration.name,
        }
    }

    fn table(&self) -> Option<&TableDef> {
        match &self.def {
            Def::Table(table) => Some(table),
            Def::Enum(_) => None,
        }
    }

    fn is_table(&self) -> bool {
        matches!(self.def, Def::Table(_))
    }

    // Its brick as the plan names it: its id, or its reference once added
    fn target(&self) -> Value {
        match (self.id, &self.reference) {
            (Some(id), _) => json!(id),
            (None, Some(reference)) => json!(reference),
            (None, None) => Value::Null,
        }
    }

    // Its size from its definition, its corner kept
    fn fit(&mut self) {
        let (width, height) = match &self.def {
            Def::Table(table) => table_size(table),
            Def::Enum(enumeration) => enum_size(enumeration),
        };
        self.bounds.2 = width;
        self.bounds.3 = height;
    }
}

// A relation as the call knows it: its arrow (saved, or None for one added), its two objects
// (indexes in the call's list), its definition and heads
#[derive(Clone)]
struct Link {
    id: Option<i64>,
    from: usize,
    to: usize,
    def: RelationDef,
    start_head: u8,
    end_head: u8,
    key: Option<String>,
    // A saved arrow's fields, to write its ends again when its tables change
    saved: Option<ArrowFields>,
    removed: bool,
    // Its definition or its heads changed by the call (set_relation, ignore)
    changed: bool,
}

// A page's tables and enums, its relations between them, and its groups' bricks
type Saved = (Vec<Object>, Vec<Link>, Vec<(i64, BrickFields)>);

// The page's tables, enums and relations as saved
fn objects_of(connection: &Connection, page: &Page) -> Result<Saved, ToolError> {
    let (bricks, arrows) = page_contents(connection, page.region)?;
    let by_id: HashMap<i64, &BrickFields> = bricks.iter().map(|(id, b)| (*id, b)).collect();
    let mut objects = Vec::new();

    for table in tables_of(&bricks) {
        if let Some(brick) = by_id.get(&table.id) {
            objects.push(Object {
                def: Def::Table(table.def),
                id: Some(table.id),
                reference: None,
                bounds: box_of(brick),
                color: brick.color,
                changed: false,
                removed: false,
            });
        }
    }

    for item in enums_of(&bricks) {
        if let Some(brick) = by_id.get(&item.id) {
            objects.push(Object {
                def: Def::Enum(item.def),
                id: Some(item.id),
                reference: None,
                bounds: box_of(brick),
                color: brick.color,
                changed: false,
                removed: false,
            });
        }
    }

    let index_of = |brick: Option<i64>| {
        brick.and_then(|brick| objects.iter().position(|object| object.id == Some(brick)))
    };
    let fields: HashMap<i64, &ArrowFields> = arrows.iter().map(|(id, a)| (*id, a)).collect();
    let mut links = Vec::new();

    for relation in relations_of(&arrows) {
        // A relation not between two tables is left as it is: the rules mark it
        if let (Some(from), Some(to)) = (index_of(relation.from), index_of(relation.to)) {
            let saved = fields.get(&relation.id).map(|fields| (*fields).clone());
            links.push(Link {
                id: Some(relation.id),
                from,
                to,
                def: relation.def,
                start_head: saved.as_ref().map_or(HEAD_ONE_OR_MANY, |f| f.start_head),
                end_head: saved.as_ref().map_or(HEAD_ONE, |f| f.end_head),
                key: None,
                saved,
                removed: false,
                changed: false,
            });
        }
    }

    let groups = bricks
        .into_iter()
        .filter(|(_, brick)| brick.role == ROLE_GROUP)
        .collect();

    Ok((objects, links, groups))
}

// A group being made: its name, colour and tables (indexes in the call's list)
struct NewGroup {
    name: String,
    color: u8,
    tables: Vec<usize>,
}

/// edit_database
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, operations: [...] }`,
///          each operation one of `add_table` (name, columns: objects, color?, icon?, note?, x?,
///          y?), `add_column` (table, name, type?, the modifiers, after?), `update_column` (table,
///          column, the fields changed), `rename` (table, column?, to), `remove` (table, column?),
///          `relate` (from, to: "table.column", cardinality?, on_delete?, on_update?, name?),
///          `add_enum` (name, values, color?, x?, y?), `group` (name, tables, color?)
/// Returns: the ids made by name, the columns' ids by "table.column", the counts, and the page's
///          problems once it is saved; the step recorded in the journal
pub fn edit_database(connection: &Connection, args: &Value) -> ToolResult {
    let page = database_of(connection, required_integer(args, "page")?)?;
    let region = Region::of(page.region);
    let Some(operations) = args.get("operations").and_then(Value::as_array) else {
        return refuse("operations: not a list");
    };

    if operations.is_empty() || operations.len() > MAX_OPERATIONS {
        return refuse(format!("operations: 1 to {MAX_OPERATIONS} of them"));
    }

    let (mut objects, mut links, _) = objects_of(connection, &page)?;
    let mut placer = Placer::new(connection, &region)?;
    let mut groups: Vec<NewGroup> = Vec::new();
    // The page's design checks, when an operation sets them (docs/specs/database-design-checks.md,
    // item 27)
    let mut checks: Option<Checks> = None;

    for (index, operation) in operations.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("operations[{index}]: {}", error.0));

        if operation.get("op").and_then(Value::as_str) == Some("checks") {
            checks = Some(checks_arg(connection, &page, operation, checks.take()).map_err(at)?);
            continue;
        }

        apply(
            operation,
            &region,
            &mut placer,
            &mut objects,
            &mut links,
            &mut groups,
        )
        .map_err(at)?;
    }

    let summary = format!(
        "Changed the database “{}” ({} operation{})",
        page.title,
        operations.len(),
        if operations.len() == 1 { "" } else { "s" }
    );
    let (plan, columns) = plan_of(connection, &region, &mut objects, &links, &groups)?;
    let answer = if plan.changes.is_empty() {
        json!({ "added": 0, "changed": 0, "deleted": 0 })
    } else {
        run_plan(connection, &page, &region, plan, "edit_database", &summary)?
    };

    if let Some(checks) = &checks {
        connection.execute(
            "UPDATE page SET settings = json_set(settings, '$.checks', json(?2)) WHERE id = ?1",
            rusqlite::params![page.id, checks.json().to_string()],
        )?;
    }

    let checked = checked_page(connection, page.id)?.unwrap_or_default();
    let found = checked.json();

    Ok(json!({
        "page": page.id,
        "ids": answer.get("ids"),
        "columns": columns,
        "added": answer.get("added"),
        "changed": answer.get("changed"),
        "deleted": answer.get("deleted"),
        "problems": found["problems"],
        "ignored": found["ignored"],
        "counts": found["counts"],
    }))
}

// A `checks` operation: the page's design checks, the keys it gives replacing the saved ones (or
// those an earlier operation of the call set)
fn checks_arg(
    connection: &Connection,
    page: &Page,
    operation: &Value,
    before: Option<Checks>,
) -> Result<Checks, ToolError> {
    let saved = match before {
        Some(checks) => checks.json(),
        None => {
            let settings = crate::notebook::diagram_of(connection, page.id)?
                .map(|(_, settings, _)| settings)
                .unwrap_or_default();
            Checks::of(&settings).json()
        }
    };
    let Some(Value::Object(given)) = operation.get("checks") else {
        return refuse(
            "checks: an object, as { \"off\": [\"lone-table\"], \"naming\": { \"tables\": \"snake_case\" } }",
        );
    };
    let mut merged = saved;

    if let Some(off) = given.get("off") {
        merged["off"] = off.clone();
    }
    if let Some(Value::Object(naming)) = given.get("naming") {
        for (key, value) in naming {
            merged["naming"][key] = value.clone();
        }
    } else if given.contains_key("naming") {
        return refuse("checks.naming: an object");
    }
    if let Some(other) = given.keys().find(|key| *key != "off" && *key != "naming") {
        return refuse(format!("checks.{other}: not a setting (off, naming)"));
    }

    Checks::checked(&merged).map_err(ToolError)
}

// The link a "from" and "to" pair names, either way round: the first, or the last when asked
fn link_arg(
    objects: &[Object],
    links: &[Link],
    operation: &Value,
    last: bool,
) -> Result<usize, ToolError> {
    let (from_table, from_column) = dotted(operation, "from")?;
    let (to_table, to_column) = dotted(operation, "to")?;
    let end = |table: &str, column: &str| -> Option<(usize, u32)> {
        let at = find_table(objects, table)?;
        let (_, found) = objects[at].table()?.column_named(column)?;
        Some((at, found.id))
    };
    let missing = || {
        ToolError(format!(
            "There is no relation from {from_table}.{from_column} to {to_table}.{to_column}."
        ))
    };
    let from = end(&from_table, &from_column).ok_or_else(missing)?;
    let to = end(&to_table, &to_column).ok_or_else(missing)?;
    let matches = |link: &&Link| {
        !link.removed
            && (((link.from, link.def.from) == from && (link.to, link.def.to) == to)
                || ((link.from, link.def.from) == to && (link.to, link.def.to) == from))
    };
    let mut found = links
        .iter()
        .enumerate()
        .filter(|(_, link)| matches(link))
        .map(|(index, _)| index);
    let index = if last {
        found.next_back()
    } else {
        found.next()
    };

    index.ok_or_else(missing)
}

// The object an `ignore` operation names: a table, an enum, "table.column", or a relation
// "table.column->table.column", and its list of rules ignored
fn ignore_target<'a>(
    objects: &'a mut [Object],
    links: &'a mut [Link],
    on: &str,
) -> Result<&'a mut Vec<String>, ToolError> {
    if let Some((from, to)) = on.split_once("->") {
        let index = link_arg(
            objects,
            links,
            &json!({ "from": from.trim(), "to": to.trim() }),
            false,
        )?;
        links[index].changed = true;
        return Ok(&mut links[index].def.ignore);
    }

    let (name, column) = match on.split_once('.') {
        Some((name, column)) => (name, Some(column)),
        None => (on, None),
    };
    let at = find_any(objects, name)
        .ok_or_else(|| ToolError(format!("on: there is no table nor enum named {name}.")))?;
    objects[at].changed = true;

    match (&mut objects[at].def, column) {
        (Def::Table(table), None) => Ok(&mut table.ignore),
        (Def::Enum(enumeration), None) => Ok(&mut enumeration.ignore),
        (Def::Table(table), Some(column)) => {
            let wanted = column.to_lowercase();
            let table_name = table.name.clone();
            table
                .columns
                .iter_mut()
                .find(|item| item.name.to_lowercase() == wanted)
                .map(|item| &mut item.ignore)
                .ok_or_else(|| ToolError(format!("on: {table_name} has no column {column}.")))
        }
        (Def::Enum(_), Some(_)) => refuse(format!("on: {name} is an enum: it has no columns.")),
    }
}

// One operation, applied to the call's objects
fn apply(
    operation: &Value,
    region: &Region,
    placer: &mut Placer,
    objects: &mut Vec<Object>,
    links: &mut Vec<Link>,
    groups: &mut Vec<NewGroup>,
) -> Result<(), ToolError> {
    let op = text_arg(operation, "op")?.unwrap_or_default();

    match op.as_str() {
        "add_table" | "add_enum" => {
            let enumeration = op == "add_enum";
            let name = name_arg(operation, "name")?;

            if let Some(taken) = find_any(objects, &name) {
                return refuse(format!(
                    "There is already a{} named {}.",
                    if objects[taken].is_table() {
                        " table"
                    } else {
                        "n enum"
                    },
                    objects[taken].name()
                ));
            }

            let color = match text_arg(operation, "color")? {
                Some(color) => color_named(&color)?,
                None if enumeration => ENUM_COLOR,
                None => TABLE_COLOR,
            };
            let def = if enumeration {
                if operation.get("icon").is_some() {
                    return refuse("icon: an enum's icon is a list, it takes none");
                }

                Def::Enum(EnumDef {
                    name,
                    values: values_arg(operation)?,
                    ignore: ignore_arg(operation)?,
                })
            } else {
                let mut table = match operation.get("columns") {
                    None | Some(Value::Null) => new_table_def(&name),
                    Some(list) => TableDef {
                        name,
                        icon: None,
                        note: None,
                        next: 1,
                        columns: Vec::new(),
                        ignore: Vec::new(),
                    }
                    .with_columns(list)?,
                };
                table.icon = icon_arg(operation)?;
                table.ignore = ignore_arg(operation)?;
                table.note = optional_text(operation, "note")?;
                Def::Table(table)
            };
            let mut object = Object {
                def,
                id: None,
                reference: None,
                bounds: (0.0, 0.0, 0.0, 0.0),
                color,
                changed: true,
                removed: false,
            };
            object.fit();
            let (x, y) = match (
                operation.get("x").and_then(Value::as_f64),
                operation.get("y").and_then(Value::as_f64),
            ) {
                (Some(x), Some(y)) => (region.origin.0 + x, region.origin.1 + y),
                _ => placer.next(object.bounds.2),
            };
            object.bounds.0 = x;
            object.bounds.1 = y;
            objects.push(object);
        }
        "add_column" => {
            let at_table = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("table_arg gives a table");
            };
            let name = name_arg(operation, "name")?;

            if table.column_named(&name).is_some() {
                return refuse(format!("{} has a column {name} already.", table.name));
            }

            let mut column = column_fields(operation, ColumnDef::blank(table.next, &name, ""))?;
            column.id = table.next;
            table.next += 1;
            let place = match text_arg(operation, "after")? {
                Some(after) => {
                    let (place, _) = table.column_named(&after).ok_or_else(|| {
                        ToolError(format!("after: {} has no column {after}.", table.name))
                    })?;
                    place + 1
                }
                None => table.columns.len(),
            };
            table.columns.insert(place, column);
            objects[at_table].changed = true;
        }
        "update_column" => {
            let at_table = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("table_arg gives a table");
            };
            let wanted = name_arg(operation, "column")?;
            let (place, column) = table
                .column_named(&wanted)
                .map(|(place, column)| (place, column.clone()))
                .ok_or_else(|| ToolError(format!("{} has no column {wanted}.", table.name)))?;
            let column = column_fields(operation, column)?;

            if table
                .columns
                .iter()
                .any(|other| other.id != column.id && other.name.eq_ignore_ascii_case(&column.name))
            {
                return refuse(format!(
                    "{} has a column {} already.",
                    table.name, column.name
                ));
            }

            table.columns[place] = column;
            objects[at_table].changed = true;
        }
        "rename" => {
            let wanted = name_arg(operation, "table")?;
            let to = name_arg(operation, "to")?;
            let at_object = find_any(objects, &wanted)
                .ok_or_else(|| ToolError(format!("There is no table nor enum named {wanted}.")))?;

            match text_arg(operation, "column")? {
                None => {
                    if find_any(objects, &to).is_some_and(|other| other != at_object) {
                        return refuse(format!("There is already a table or an enum named {to}."));
                    }

                    match &mut objects[at_object].def {
                        Def::Table(table) => table.name = to,
                        Def::Enum(enumeration) => enumeration.name = to,
                    }
                }
                Some(column) => {
                    let Def::Table(table) = &mut objects[at_object].def else {
                        return refuse(format!("{wanted} is an enum: it has no columns."));
                    };

                    if table.column_named(&to).is_some() {
                        return refuse(format!("{} has a column {to} already.", table.name));
                    }

                    let (place, _) = table.column_named(&column).ok_or_else(|| {
                        ToolError(format!("{} has no column {column}.", table.name))
                    })?;
                    table.columns[place].name = to;
                }
            }

            objects[at_object].changed = true;
        }
        "remove" => {
            let wanted = name_arg(operation, "table")?;
            let at_object = find_any(objects, &wanted)
                .ok_or_else(|| ToolError(format!("There is no table nor enum named {wanted}.")))?;

            match text_arg(operation, "column")? {
                None => {
                    objects[at_object].removed = true;

                    // Its relations go with it: a relation is about two tables' columns
                    for link in links
                        .iter_mut()
                        .filter(|link| link.from == at_object || link.to == at_object)
                    {
                        link.removed = true;
                    }
                }
                Some(column) => {
                    let Def::Table(table) = &mut objects[at_object].def else {
                        return refuse(format!("{wanted} is an enum: it has no columns."));
                    };
                    let (place, found) = table.column_named(&column).ok_or_else(|| {
                        ToolError(format!("{} has no column {column}.", table.name))
                    })?;
                    let id = found.id;
                    table.columns.remove(place);
                    objects[at_object].changed = true;

                    for link in links.iter_mut().filter(|link| {
                        (link.from == at_object && link.def.from == id)
                            || (link.to == at_object && link.def.to == id)
                    }) {
                        link.removed = true;
                    }
                }
            }
        }
        "relate" => {
            let (from_table, from_column) = dotted(operation, "from")?;
            let (to_table, to_column) = dotted(operation, "to")?;
            let end = |table: &str, column: &str| -> Result<(usize, u32), ToolError> {
                let at_table = find_table(objects, table)
                    .ok_or_else(|| ToolError(format!("There is no table named {table}.")))?;
                let def = objects[at_table].table().expect("find_table gives a table");
                let (_, found) = def
                    .column_named(column)
                    .ok_or_else(|| ToolError(format!("{} has no column {column}.", def.name)))?;

                Ok((at_table, found.id))
            };
            let (from, from_id) = end(&from_table, &from_column)?;
            let (to, to_id) = end(&to_table, &to_column)?;

            if from == to && from_id == to_id {
                return refuse("A relation joins two columns: from and to are the same.");
            }

            let (from_many, to_many) = cardinality_arg(operation)?;
            // The foreign key with no type yet takes its key's (item 17)
            let key_kind = objects[to]
                .table()
                .and_then(|table| table.column(to_id))
                .map(|(_, column)| column.kind.clone())
                .unwrap_or_default();
            let Def::Table(table) = &mut objects[from].def else {
                unreachable!("find_table gives a table");
            };
            let (place, foreign) = table.column(from_id).expect("found above");
            let nullable = !foreign.not_null;

            if foreign.kind.is_empty() && !key_kind.is_empty() {
                table.columns[place].kind = key_kind;
                objects[from].changed = true;
            }

            // The heads say the cardinality, the foreign key's side optional when it may be null
            let start_head = match (from_many, nullable) {
                (true, true) => HEAD_ZERO_OR_MANY,
                (true, false) => HEAD_ONE_OR_MANY,
                (false, true) => HEAD_ZERO_OR_ONE,
                (false, false) => HEAD_ONE,
            };
            let end_head = if to_many { HEAD_ONE_OR_MANY } else { HEAD_ONE };
            links.push(Link {
                id: None,
                from,
                to,
                def: RelationDef {
                    from: from_id,
                    to: to_id,
                    on_delete: action_arg(operation, "on_delete")?,
                    on_update: action_arg(operation, "on_update")?,
                    name: optional_text(operation, "name")?,
                    ignore: ignore_arg(operation)?,
                },
                start_head,
                end_head,
                changed: false,
                key: Some(format!(
                    "{from_table}.{from_column} -> {to_table}.{to_column}"
                )),
                saved: None,
                removed: false,
            });
        }
        "group" => {
            let name = text_arg(operation, "name")?
                .map(|name| name.trim().to_owned())
                .filter(|name| !name.is_empty())
                .ok_or_else(|| ToolError("name: the group's name".into()))?;
            let Some(names) = operation.get("tables").and_then(Value::as_array) else {
                return refuse("tables: not a list of tables' names");
            };
            let tables = names
                .iter()
                .map(|table| {
                    let table = table.as_str().unwrap_or_default();
                    find_table(objects, table)
                        .ok_or_else(|| ToolError(format!("There is no table named {table}.")))
                })
                .collect::<Result<Vec<_>, _>>()?;

            if tables.is_empty() {
                return refuse("tables: name one at least");
            }

            let color = match text_arg(operation, "color")? {
                Some(color) => color_named(&color)?,
                None => GROUP_COLOR,
            };
            groups.push(NewGroup {
                name,
                color,
                tables,
            });
        }
        "set_relation" => {
            let index = link_arg(objects, links, operation, false)?;
            let link = &mut links[index];

            if operation.get("cardinality").is_some() {
                let (from_many, to_many) = cardinality_arg(operation)?;
                let optional = matches!(link.start_head, HEAD_ZERO_OR_MANY | HEAD_ZERO_OR_ONE);
                link.start_head = match (from_many, optional) {
                    (true, true) => HEAD_ZERO_OR_MANY,
                    (true, false) => HEAD_ONE_OR_MANY,
                    (false, true) => HEAD_ZERO_OR_ONE,
                    (false, false) => HEAD_ONE,
                };
                link.end_head = if to_many { HEAD_ONE_OR_MANY } else { HEAD_ONE };
            }
            for (name, field) in [
                ("on_delete", &mut link.def.on_delete),
                ("on_update", &mut link.def.on_update),
            ] {
                if operation.get(name).is_some() {
                    *field = action_arg(operation, name)?;
                }
            }
            if operation.get("name").is_some() {
                link.def.name = optional_text(operation, "name")?;
            }
            link.changed = true;
        }
        "unrelate" => {
            // The later of two relations alike goes: the copy (docs/specs/database-design-checks.md,
            // item 15)
            let index = link_arg(objects, links, operation, true)?;
            links[index].removed = true;
        }
        "ignore" => {
            let on = text_arg(operation, "on")?
                .filter(|on| !on.trim().is_empty())
                .ok_or_else(|| {
                    ToolError(
                        "on: a table, an enum, \"table.column\" or \"table.column->table.column\""
                            .into(),
                    )
                })?;
            let rule = text_arg(operation, "rule")?.unwrap_or_default();
            let ignored = match operation.get("ignored") {
                None | Some(Value::Null) => true,
                Some(Value::Bool(value)) => *value,
                Some(_) => return refuse("ignored: true or false"),
            };

            if rule.is_empty() {
                return refuse("rule: a rule's id, as a problem gives it");
            }

            let list = ignore_target(objects, links, on.trim())?;
            list.retain(|item| *item != rule);
            if ignored {
                list.push(rule);
                list.sort();
            }
        }
        "" => return refuse("op: missing"),
        other => {
            return refuse(format!(
                "op: \"{other}\" is not add_table, add_column, update_column, rename, remove, relate, set_relation, unrelate, add_enum, group, ignore nor checks"
            ));
        }
    }

    Ok(())
}

// The changes the call's objects make: each table and enum added or changed written once, with its
// final text and size; the groups around their tables; the relations added, removed, and those of
// the tables changed set on their columns' rows again. Gives the plan and the columns' ids by
// "table.column" for the tables added or changed
fn plan_of(
    connection: &Connection,
    region: &Region,
    objects: &mut [Object],
    links: &[Link],
    groups: &[NewGroup],
) -> Result<(Plan, Map<String, Value>), ToolError> {
    let mut plan = Plan::default();
    let mut columns = Map::new();

    for object in objects.iter_mut().filter(|object| !object.removed) {
        if !object.changed {
            continue;
        }

        object.fit();
        let (role, text) = match &object.def {
            Def::Table(table) => {
                for column in &table.columns {
                    columns.insert(format!("{}.{}", table.name, column.name), json!(column.id));
                }

                (ROLE_TABLE, write_table(table))
            }
            Def::Enum(enumeration) => (ROLE_ENUM, write_enum(enumeration)),
        };

        match object.id {
            None => {
                let brick = block(role, object.bounds, &text, object.color);
                object.reference = Some(plan.add_brick(Some(object.name()), brick, None)?);
            }
            Some(id) => {
                plan.changes
                    .push(json!({ "op": "update", "id": id, "fields": {
                    "text": text, "width": object.bounds.2, "height": object.bounds.3,
                } }));
                plan.touch.boxes.push(object.bounds);
                plan.changed += 1;
            }
        }
    }

    // The removed: their bricks and, through `remove`, the relations they had
    let mut deleted_arrows: HashSet<i64> = HashSet::new();

    for object in objects.iter().filter(|object| object.removed) {
        let Some(id) = object.id else {
            continue;
        };

        // An arrow tied to the brick that is no relation of the call's goes with it too
        let arrows: Vec<i64> = connection
            .prepare_cached("SELECT id FROM arrow WHERE start_brick = ?1 OR end_brick = ?1")?
            .query_map([id], |row| row.get(0))?
            .collect::<Result<_, _>>()?;

        for arrow in arrows {
            if deleted_arrows.insert(arrow) {
                plan.changes
                    .push(json!({ "kind": "arrow", "op": "delete", "id": arrow }));
            }
        }

        plan.touch.boxes.push(object.bounds);
        plan.changes.push(json!({ "op": "delete", "id": id }));
        plan.deleted += 1;
    }

    for link in links.iter().filter(|link| link.removed) {
        if let Some(id) = link.id
            && deleted_arrows.insert(id)
        {
            plan.changes
                .push(json!({ "kind": "arrow", "op": "delete", "id": id }));
            plan.deleted += 1;
        }
    }

    for group in groups {
        add_group(connection, &mut plan, objects, group)?;
    }

    // The relations: those added, and the saved ones of a table changed, on their rows
    for link in links.iter().filter(|link| !link.removed) {
        let (from, to) = (&objects[link.from], &objects[link.to]);

        if from.removed || to.removed {
            continue;
        }

        let (start, end) = ends_of(link, from, to);

        match (link.id, &link.saved) {
            (None, _) => {
                plan.add_arrow(
                    connection,
                    region,
                    link.key.as_deref(),
                    Target::Brick(from.target()),
                    Target::Brick(to.target()),
                    &json!({ "route": "elbow" }),
                )?;

                // Its ends on the rows, its heads, its definition, and its role
                if let Some(Value::Object(change)) = plan.changes.last_mut()
                    && let Some(Value::Object(arrow)) = change.get_mut("arrow")
                {
                    arrow.insert("start".into(), start);
                    arrow.insert("end".into(), end);
                    arrow.insert("startHead".into(), json!(link.start_head));
                    arrow.insert("endHead".into(), json!(link.end_head));
                    arrow.insert("text".into(), json!(write_relation(&link.def)));
                    arrow.insert("role".into(), json!(ROLE_RELATION));
                }
            }
            (Some(id), Some(saved)) if from.changed || to.changed || link.changed => {
                let mut fields = crate::store::arrow_json(saved);

                if let Some(record) = fields.as_object_mut() {
                    record.retain(|key, _| key == "start" || key == "end");
                    record.insert("start".into(), start);
                    record.insert("end".into(), end);

                    if link.changed {
                        record.insert("startHead".into(), json!(link.start_head));
                        record.insert("endHead".into(), json!(link.end_head));
                        record.insert("text".into(), json!(write_relation(&link.def)));
                    }
                }

                plan.changes
                    .push(json!({ "kind": "arrow", "op": "update", "id": id, "fields": fields }));
                plan.changed += 1;
            }
            _ => {}
        }
    }

    Ok((plan, columns))
}

// A relation's two ends: each on its table's side facing the other (both east for a table to
// itself), at its column's row middle
fn ends_of(link: &Link, from: &Object, to: &Object) -> (Value, Value) {
    let (from_side, to_side) = if link.from == link.to {
        (SIDE_E, SIDE_E)
    } else if from.bounds.0 + from.bounds.2 / 2.0 <= to.bounds.0 + to.bounds.2 / 2.0 {
        (SIDE_E, SIDE_W)
    } else {
        (SIDE_W, SIDE_E)
    };
    let end = |object: &Object, column: u32, side: u8| {
        let (x, y, width, height) = object.bounds;
        let place = object
            .table()
            .and_then(|table| table.column(column))
            .map_or(0, |(place, _)| place);
        let at = row_middle(place, height);

        json!({
            "brick": object.target(),
            "side": side,
            "at": at,
            "x": if side == SIDE_E { x + width } else { x },
            "y": y + at * height,
        })
    };

    (
        end(from, link.def.from, from_side),
        end(to, link.def.to, to_side),
    )
}

// A group made around its tables: a frame with the group's role, its name its text, under them so
// it holds them (a frame holds the bricks after it within its box)
fn add_group(
    connection: &Connection,
    plan: &mut Plan,
    objects: &[Object],
    group: &NewGroup,
) -> Result<(), ToolError> {
    let boxes: Vec<(f64, f64, f64, f64)> = group
        .tables
        .iter()
        .filter(|&&index| !objects[index].removed)
        .map(|&index| objects[index].bounds)
        .collect();

    if boxes.is_empty() {
        return Ok(());
    }

    let mut lowest: Option<u32> = None;

    for &index in &group.tables {
        if let Some(id) = objects[index].id
            && let Some(brick) = read_brick(connection, id)?
        {
            let order = brick.order.unwrap_or(0);
            lowest = Some(lowest.map_or(order, |low| low.min(order)));
        }
    }

    let left = boxes.iter().map(|b| b.0).fold(f64::INFINITY, f64::min) - GROUP_MARGIN;
    let top =
        boxes.iter().map(|b| b.1).fold(f64::INFINITY, f64::min) - GROUP_MARGIN - GROUP_TITLE_ROOM;
    let right = boxes
        .iter()
        .map(|b| b.0 + b.2)
        .fold(f64::NEG_INFINITY, f64::max)
        + GROUP_MARGIN;
    let bottom = boxes
        .iter()
        .map(|b| b.1 + b.3)
        .fold(f64::NEG_INFINITY, f64::max)
        + GROUP_MARGIN;
    let mut brick = block(
        ROLE_GROUP,
        (left, top, right - left, bottom - top),
        &group.name,
        group.color,
    );
    brick.shape = SHAPE_FRAME;
    brick.fill = group.color;
    brick.border = BORDER_THIN;
    brick.text_size = 1;
    // Under its tables; tables added in this call are made after it, so over it already
    brick.order = Some(lowest.map_or(ORDER_STEP, |low| low.saturating_sub(ORDER_STEP).max(1)));
    plan.add_brick(Some(&group.name), brick, None)?;

    Ok(())
}

impl TableDef {
    // The table with the columns an add_table gives: objects, ids from 1 in order
    fn with_columns(mut self, list: &Value) -> Result<Self, ToolError> {
        let Some(list) = list.as_array() else {
            return refuse("columns: a list of columns, each { name, type, pk?, not_null?… }");
        };

        if list.len() > MAX_ROWS {
            return refuse(format!("columns: {MAX_ROWS} at most"));
        }

        for (index, item) in list.iter().enumerate() {
            let at = |error: ToolError| ToolError(format!("columns[{index}]: {}", error.0));

            if !item.is_object() {
                return Err(at(ToolError(
                    "a column is an object, as { \"name\": \"email\", \"type\": \"text\", \"not_null\": true }".into(),
                )));
            }

            let name = name_arg(item, "name").map_err(at)?;

            if self.column_named(&name).is_some() {
                return Err(at(ToolError(format!("{name} is given twice"))));
            }

            let mut column =
                column_fields(item, ColumnDef::blank(self.next, &name, "")).map_err(at)?;
            column.id = self.next;
            self.next += 1;
            self.columns.push(column);
        }

        Ok(self)
    }
}

// A column's fields from an operation, over a column: each one given replaces its value; a key
// is never null, and an auto-increment makes the value, so it takes no default
fn column_fields(args: &Value, mut column: ColumnDef) -> Result<ColumnDef, ToolError> {
    let flag = |name: &str| -> Result<Option<bool>, ToolError> {
        match args.get(name) {
            None | Some(Value::Null) => Ok(None),
            Some(Value::Bool(value)) => Ok(Some(*value)),
            Some(_) => refuse(format!("{name}: true or false")),
        }
    };

    // The column's new name: "name" on add_column and add_table, "to" or "name" on update_column
    if args.get("column").is_some()
        && let Some(to) = text_arg(args, "to")?.or(text_arg(args, "name")?)
    {
        column.name = one_word(&to, "to")?;
    }

    if let Some(kind) = text_arg(args, "type")? {
        let kind = kind.trim();

        if kind.chars().count() > 100 || kind.contains('\n') {
            return refuse("type: a type, as text, varchar(80) or numeric(10,2)");
        }

        column.kind = kind.to_owned();
    }

    if let Some(pk) = flag("pk")? {
        column.pk = pk;
    }

    if let Some(not_null) = flag("not_null")? {
        column.not_null = not_null;
    }

    if let Some(unique) = flag("unique")? {
        column.unique = unique;
    }

    match args.get("increment") {
        None => {}
        Some(Value::Null | Value::Bool(false)) => column.increment = None,
        Some(Value::Bool(true)) => column.increment = Some("identity".into()),
        Some(Value::String(kind)) if kind == "identity" || kind == "serial" => {
            column.increment = Some(kind.clone());
        }
        Some(_) => return refuse("increment: \"identity\", \"serial\", true or null"),
    }

    for (name, field) in [
        ("default", &mut column.default),
        ("check", &mut column.check),
        ("note", &mut column.note),
    ] {
        if args.get(name).is_some() {
            *field = optional_text(args, name)?;
        }
    }

    if args.get("ignore").is_some() {
        column.ignore = ignore_arg(args)?;
    }

    if column.pk {
        column.not_null = true;
    }

    if column.increment.is_some() {
        column.default = None;
    }

    Ok(column)
}

// The rules an object ignores, as an operation gives them (docs/specs/database-design-checks.md,
// item 27): rules' ids; an unknown one is kept, as the definitions keep it
fn ignore_arg(args: &Value) -> Result<Vec<String>, ToolError> {
    match args.get("ignore") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(list)) if list.iter().all(Value::is_string) => {
            Ok(read_ignore(args.get("ignore")))
        }
        Some(_) => refuse("ignore: a list of rules' ids, as problems give them"),
    }
}

// A table or an enum by its name, case aside
fn find_any(objects: &[Object], name: &str) -> Option<usize> {
    objects
        .iter()
        .position(|object| !object.removed && object.name().eq_ignore_ascii_case(name))
}

// A table by its name, case aside
fn find_table(objects: &[Object], name: &str) -> Option<usize> {
    find_any(objects, name).filter(|&index| objects[index].is_table())
}

// The table an argument names
fn table_arg(objects: &[Object], args: &Value, name: &str) -> Result<usize, ToolError> {
    let wanted = name_arg(args, name)?;

    find_table(objects, &wanted)
        .ok_or_else(|| ToolError(format!("There is no table named {wanted}.")))
}

// A name: one word, as SQL names are
fn one_word(value: &str, name: &str) -> Result<String, ToolError> {
    let value = value.trim();

    if value.is_empty() || value.contains(char::is_whitespace) || value.chars().count() > 100 {
        return refuse(format!("{name}: one word, as a table's or column's name"));
    }

    Ok(value.to_owned())
}

// A name argument
fn name_arg(args: &Value, name: &str) -> Result<String, ToolError> {
    one_word(&text_arg(args, name)?.unwrap_or_default(), name)
}

// A text that may be none: missing, null or empty are none
fn optional_text(args: &Value, name: &str) -> Result<Option<String>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(None),
        Some(Value::String(text)) if text.chars().count() <= 1000 => {
            Ok(Some(text.trim().to_owned()))
        }
        Some(_) => refuse(format!("{name}: a text of 1000 characters at most")),
    }
}

// An enum's values: names, or { name, note } each
fn values_arg(args: &Value) -> Result<Vec<EnumValue>, ToolError> {
    let Some(list) = args.get("values").and_then(Value::as_array) else {
        return refuse("values: a list of the values' names");
    };

    if list.len() > MAX_ROWS {
        return refuse(format!("values: {MAX_ROWS} at most"));
    }

    list.iter()
        .map(|item| match item {
            Value::String(name) => Ok(EnumValue {
                name: one_word(name, "values")?,
                note: None,
            }),
            Value::Object(_) => Ok(EnumValue {
                name: name_arg(item, "name")?,
                note: optional_text(item, "note")?,
            }),
            _ => refuse("values: each a name, or { name, note }"),
        })
        .collect()
}

// A table's icon argument: a name of the icon library (`user`, `shopping-cart`…), none for the
// table's own
fn icon_arg(args: &Value) -> Result<Option<String>, ToolError> {
    let Some(icon) = text_arg(args, "icon")? else {
        return Ok(None);
    };
    let icon = icon.trim().to_owned();

    if !is_icon_name(&icon) {
        return refuse("icon: an icon library's name, as user, shopping-cart or credit-card");
    }

    Ok(Some(icon))
}

// A relation's action argument: one of ACTIONS, or none
fn action_arg(args: &Value, name: &str) -> Result<Option<String>, ToolError> {
    match text_arg(args, name)? {
        None => Ok(None),
        Some(action) => {
            let action = action.trim().to_lowercase().replace('_', " ");

            if ACTIONS.contains(&action.as_str()) {
                Ok(Some(action))
            } else {
                refuse(format!("{name}: one of {}", ACTIONS.join(", ")))
            }
        }
    }
}

// A relation's cardinality: whether its start (the foreign key) and its end are many; many to one
// when none is given
fn cardinality_arg(args: &Value) -> Result<(bool, bool), ToolError> {
    match text_arg(args, "cardinality")?.as_deref() {
        None | Some("many_to_one" | "N:1") => Ok((true, false)),
        Some("one_to_one" | "1:1") => Ok((false, false)),
        Some("one_to_many" | "1:N") => Ok((false, true)),
        Some("many_to_many" | "N:N") => Ok((true, true)),
        Some(other) => refuse(format!(
            "cardinality: \"{other}\" is not many_to_one, one_to_one, one_to_many nor many_to_many"
        )),
    }
}

// A "table.column" argument
fn dotted(args: &Value, name: &str) -> Result<(String, String), ToolError> {
    let value = text_arg(args, name)?.unwrap_or_default();

    match value.split_once('.') {
        Some((table, column)) if !table.is_empty() && !column.is_empty() => {
            Ok((table.to_owned(), column.to_owned()))
        }
        _ => refuse(format!("{name}: \"table.column\"")),
    }
}

// A colour's name, by its index
fn color_name(color: u8) -> &'static str {
    COLOR_NAMES
        .get(usize::from(color))
        .copied()
        .unwrap_or("ink")
}

// A column as agents read it, its fields named as edit_database takes them
fn column_view(column: &ColumnDef) -> Value {
    json!({
        "id": column.id,
        "name": column.name,
        "type": column.kind,
        "pk": column.pk,
        "not_null": column.not_null,
        "unique": column.unique,
        "increment": column.increment,
        "default": column.default,
        "check": column.check,
        "note": column.note,
        "ignore": column.ignore,
    })
}

/// database_view
///
/// Args:    connection; page: a Database page
/// Returns: its tables (with their columns), enums, groups and relations as objects, in the page's
///          coordinates and edit_database's words, as read_whiteboard gives them
pub fn database_view(connection: &Connection, page: &Page) -> Result<Value, ToolError> {
    let region = Region::of(page.region);
    let (objects, links, groups) = objects_of(connection, page)?;
    let bricks: HashMap<i64, BrickFields> = objects
        .iter()
        .filter_map(|object| {
            let id = object.id?;
            read_brick(connection, id)
                .ok()
                .flatten()
                .map(|brick| (id, brick))
        })
        .collect();
    let group_of = |id: i64| -> Option<&str> {
        let brick = bricks.get(&id)?;
        groups
            .iter()
            .find(|(_, group)| within(group, brick))
            .map(|(_, group)| group.text.as_str())
    };
    let placed = |object: &Object| {
        json!({
            "x": object.bounds.0 - region.origin.0,
            "y": object.bounds.1 - region.origin.1,
            "width": object.bounds.2,
            "height": object.bounds.3,
        })
    };
    let mut tables = Vec::new();
    let mut enums = Vec::new();

    for object in &objects {
        let id = object.id.unwrap_or_default();
        let mut view = match &object.def {
            Def::Table(table) => json!({
                "id": id,
                "name": table.name,
                "icon": table.icon,
                "note": table.note,
                "color": color_name(object.color),
                "group": group_of(id),
                "ignore": table.ignore,
                "columns": table.columns.iter().map(column_view).collect::<Vec<_>>(),
            }),
            Def::Enum(enumeration) => json!({
                "id": id,
                "name": enumeration.name,
                "color": color_name(object.color),
                "values": enumeration
                    .values
                    .iter()
                    .map(|value| json!({ "name": value.name, "note": value.note }))
                    .collect::<Vec<_>>(),
                "ignore": enumeration.ignore,
            }),
        };

        if let (Some(view), Value::Object(box_view)) = (view.as_object_mut(), placed(object)) {
            view.extend(box_view);
        }

        if object.is_table() {
            tables.push(view);
        } else {
            enums.push(view);
        }
    }

    let groups: Vec<Value> = groups
        .iter()
        .map(|(id, group)| {
            let held: Vec<&str> = objects
                .iter()
                .filter(|object| object.is_table())
                .filter(|object| {
                    object
                        .id
                        .and_then(|id| bricks.get(&id))
                        .is_some_and(|brick| within(group, brick))
                })
                .map(Object::name)
                .collect();

            json!({ "id": id, "name": group.text, "color": color_name(group.color), "tables": held })
        })
        .collect();
    let relations: Vec<Value> = links
        .iter()
        .map(|link| {
            let end = |index: usize, column: u32| {
                let object = &objects[index];
                let name = object
                    .table()
                    .and_then(|table| table.column(column))
                    .map_or("?", |(_, column)| column.name.as_str());
                format!("{}.{name}", object.name())
            };
            let from_many = crate::diagram_rules::database::is_many(link.start_head);
            let to_many = crate::diagram_rules::database::is_many(link.end_head);

            json!({
                "id": link.id,
                "from": end(link.from, link.def.from),
                "to": end(link.to, link.def.to),
                "cardinality": match (from_many, to_many) {
                    (true, false) => "many_to_one",
                    (false, false) => "one_to_one",
                    (false, true) => "one_to_many",
                    (true, true) => "many_to_many",
                },
                "on_delete": link.def.on_delete,
                "on_update": link.def.on_update,
                "name": link.def.name,
                "ignore": link.def.ignore,
            })
        })
        .collect();

    // The page's checks and its problems' counts; the list is check_page's, so a read stays short
    // (docs/specs/database-design-checks.md, item 28)
    let settings = crate::notebook::diagram_of(connection, page.id)?
        .map(|(_, settings, _)| settings)
        .unwrap_or_default();
    let counts = checked_page(connection, page.id)?
        .unwrap_or_default()
        .json()["counts"]
        .clone();

    Ok(json!({
        "tables": tables,
        "enums": enums,
        "groups": groups,
        "relations": relations,
        "checks": Checks::of(&settings).json(),
        "problems": counts,
    }))
}
