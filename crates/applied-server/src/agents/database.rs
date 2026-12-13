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
    ArrowFields, HEAD_MANY, HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE,
    SIDE_E, SIDE_W,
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
    ROLE_ENUM, ROLE_GROUP, ROLE_RELATION, ROLE_TABLE, enums_of, is_many, relations_of, tables_of,
};
use crate::diagram_rules::indexes::{rename_column, without_columns};
use crate::diagram_rules::layout::{enum_size, row_middle, table_size};
use crate::diagram_rules::model::{
    ACTIONS, ColumnDef, EnumDef, EnumValue, RelationDef, TableDef, end_minimum, new_table_def,
    write_enum, write_relation, write_table,
};
use crate::diagram_rules::{Problem, page_contents, problems_of_page};

use super::database_parts::{
    add_check, add_index, generated_arg, generated_view, part_ids, parts_view, remove_part,
    rename_part, table_parts, update_check, update_index,
};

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
    let problems = problems_of_page(connection, id)?
        .ok_or_else(|| ToolError(format!("There is no page {id}.")))?;

    Ok(json!({ "page": id, "problems": problems.iter().map(Problem::json).collect::<Vec<_>>() }))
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
    // Its colour (docs/specs/database-relations-plus.md, item 12), and whether the call changed
    // its definition, heads or colour (update_relation)
    color: u8,
    dirty: bool,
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
                color: saved.as_ref().map_or(0, |f| f.color),
                saved,
                removed: false,
                dirty: false,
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
///          `relate` (from, to: "table.column" or {table, columns?}, cardinality?, from_min?,
///          on_delete?, on_update?, name?, color?), `update_relation` (relation: its id, and any of
///          relate's fields),
///          `add_enum` (name, values, color?, x?, y?), `group` (name, tables, color?), and a
///          table's indexes and checks (database_parts.rs): `add_index`, `update_index`,
///          `add_check`, `update_check`, `remove` and `rename` with `index` or `check`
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

    for (index, operation) in operations.iter().enumerate() {
        let at = |error: ToolError| ToolError(format!("operations[{index}]: {}", error.0));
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
    let (plan, mut columns) = plan_of(connection, &region, &mut objects, &links, &groups)?;

    // The indexes' and checks' ids by "table.name", with the columns'
    for object in objects
        .iter()
        .filter(|object| object.changed && !object.removed)
    {
        if let Some(table) = object.table() {
            part_ids(table, &mut columns);
        }
    }

    let answer = run_plan(connection, &page, &region, plan, "edit_database", &summary)?;
    let problems = problems_of_page(connection, page.id)?.unwrap_or_default();

    Ok(json!({
        "page": page.id,
        "ids": answer.get("ids"),
        "columns": columns,
        "added": answer.get("added"),
        "changed": answer.get("changed"),
        "deleted": answer.get("deleted"),
        "problems": problems.iter().map(Problem::json).collect::<Vec<_>>(),
    }))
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
                        indexes: Vec::new(),
                        checks: Vec::new(),
                    }
                    .with_columns(list)?,
                };
                table.icon = icon_arg(operation)?;
                table.note = optional_text(operation, "note")?;
                table_parts(&mut table, operation)?;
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

            // A new name follows into the table's expressions
            let (id, name) = (column.id, column.name.clone());
            table.columns[place] = ColumnDef {
                name: table.columns[place].name.clone(),
                ..column
            };
            rename_column(table, id, &name);
            objects[at_table].changed = true;
        }
        "add_index" | "update_index" | "add_check" | "update_check" => {
            let at_table = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("table_arg gives a table");
            };

            match op.as_str() {
                "add_index" => drop(add_index(table, operation)?),
                "update_index" => update_index(table, operation)?,
                "add_check" => drop(add_check(table, operation)?),
                _ => update_check(table, operation)?,
            }

            objects[at_table].changed = true;
        }
        "rename" => {
            let wanted = name_arg(operation, "table")?;
            let to = name_arg(operation, "to")?;
            let at_object = find_any(objects, &wanted)
                .ok_or_else(|| ToolError(format!("There is no table nor enum named {wanted}.")))?;

            // An index's or a check's name
            if let Def::Table(table) = &mut objects[at_object].def
                && rename_part(table, operation)?
            {
                objects[at_object].changed = true;
                return Ok(());
            }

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

                    let (_, found) = table.column_named(&column).ok_or_else(|| {
                        ToolError(format!("{} has no column {column}.", table.name))
                    })?;
                    // Its name follows into the table's expressions
                    let id = found.id;
                    rename_column(table, id, &to);
                }
            }

            objects[at_object].changed = true;
        }
        "remove" => {
            let wanted = name_arg(operation, "table")?;
            let at_object = find_any(objects, &wanted)
                .ok_or_else(|| ToolError(format!("There is no table nor enum named {wanted}.")))?;

            // An index or a check
            if let Def::Table(table) = &mut objects[at_object].def
                && remove_part(table, operation)?
            {
                objects[at_object].changed = true;
                return Ok(());
            }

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
                    // Its indexes lose it
                    without_columns(table, &[id]);
                    objects[at_object].changed = true;

                    for link in links.iter_mut().filter(|link| {
                        link.def.pairs().iter().any(|(from, to)| {
                            (link.from == at_object && *from == id)
                                || (link.to == at_object && *to == id)
                        })
                    }) {
                        link.removed = true;
                    }
                }
            }
        }
        "relate" => {
            let Some((from_table, Some(from_columns))) = end_arg(operation, "from")? else {
                return refuse(
                    "from: \"table.column\", or {\"table\", \"columns\"} naming the foreign key's columns",
                );
            };
            let Some((to_table, to_columns)) = end_arg(operation, "to")? else {
                return refuse("to: \"table.column\", or {\"table\", \"columns\"?}");
            };
            let (from, from_ids) = resolve_end(objects, &from_table, Some(&from_columns))?;
            let (to, to_ids) = resolve_end(objects, &to_table, to_columns.as_deref())?;
            let pairs = paired(&from_ids, &to_ids, from == to)?;
            let (from_many, to_many) = cardinality_arg(operation)?;
            let from_min = min_arg(operation)?.unwrap_or(0);
            let color = match text_arg(operation, "color")? {
                Some(color) => color_named(&color)?,
                None => 0,
            };
            type_foreign_key(objects, from, to, &pairs);
            let mut def = RelationDef {
                from: 0,
                to: 0,
                more: Vec::new(),
                on_delete: action_arg(operation, "on_delete")?,
                on_update: action_arg(operation, "on_update")?,
                name: optional_text(operation, "name")?,
            };
            def.set_pairs(&pairs);
            let key = format!(
                "{} -> {}",
                end_name(&objects[from], pairs.iter().map(|pair| pair.0)),
                end_name(&objects[to], pairs.iter().map(|pair| pair.1)),
            );
            // The heads say the cardinality; the start's minimum is the agent's, the end's follows
            // the foreign key's not null (plan_of)
            links.push(Link {
                id: None,
                from,
                to,
                def,
                start_head: head_of(from_many, from_min),
                end_head: head_of(to_many, 1),
                key: Some(key),
                saved: None,
                removed: false,
                color,
                dirty: true,
            });
        }
        "update_relation" => {
            let id = required_integer(operation, "relation")?;
            let at_link = links
                .iter()
                .position(|link| link.id == Some(id) && !link.removed)
                .ok_or_else(|| ToolError(format!("There is no relation {id} on this page.")))?;
            let mut link = links[at_link].clone();
            let current = link.def.pairs();
            let from_spec = end_arg(operation, "from")?;
            let to_spec = end_arg(operation, "to")?;

            if from_spec.is_some() || to_spec.is_some() {
                let (from, from_ids) = match from_spec {
                    Some((table, Some(columns))) => resolve_end(objects, &table, Some(&columns))?,
                    Some((_, None)) => return refuse("from: name the foreign key's columns"),
                    None => (link.from, current.iter().map(|pair| pair.0).collect()),
                };
                let (to, to_ids) = match to_spec {
                    Some((table, columns)) => resolve_end(objects, &table, columns.as_deref())?,
                    None => (link.to, current.iter().map(|pair| pair.1).collect()),
                };
                let pairs = paired(&from_ids, &to_ids, from == to)?;
                type_foreign_key(objects, from, to, &pairs);
                link.from = from;
                link.to = to;
                link.def.set_pairs(&pairs);
            }

            if text_arg(operation, "cardinality")?.is_some() {
                let (from_many, to_many) = cardinality_arg(operation)?;
                link.start_head = head_of(from_many, min_of(link.start_head));
                link.end_head = head_of(to_many, min_of(link.end_head));
            }

            if let Some(min) = min_arg(operation)? {
                link.start_head = head_of(is_many(link.start_head), min);
            }

            if operation.get("on_delete").is_some() {
                link.def.on_delete = action_arg(operation, "on_delete")?;
            }

            if operation.get("on_update").is_some() {
                link.def.on_update = action_arg(operation, "on_update")?;
            }

            if operation.get("name").is_some() {
                link.def.name = optional_text(operation, "name")?;
            }

            if let Some(color) = text_arg(operation, "color")? {
                link.color = color_named(&color)?;
            }

            link.dirty = true;
            links[at_link] = link;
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
        "" => return refuse("op: missing"),
        other => {
            return refuse(format!(
                "op: \"{other}\" is not add_table, add_column, update_column, rename, remove, relate, update_relation, add_enum, group, add_index, update_index, add_check nor update_check"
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
        // The end's minimum follows the foreign key's not null, as the front keeps it
        // (docs/specs/database-relations-plus.md, item 8)
        let end_head = head_of(is_many(link.end_head), end_minimum(from.table(), &link.def));
        let start_head = head_of(is_many(link.start_head), min_of(link.start_head));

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
                    arrow.insert("startHead".into(), json!(start_head));
                    arrow.insert("endHead".into(), json!(end_head));
                    arrow.insert("text".into(), json!(write_relation(&link.def)));
                    arrow.insert("role".into(), json!(ROLE_RELATION));
                    arrow.insert("color".into(), json!(link.color));
                }
            }
            (Some(id), Some(saved)) if from.changed || to.changed || link.dirty => {
                let mut fields = crate::store::arrow_json(saved);

                if let Some(record) = fields.as_object_mut() {
                    record.retain(|key, _| key == "start" || key == "end");
                    record.insert("start".into(), start);
                    record.insert("end".into(), end);
                    record.insert("startHead".into(), json!(start_head));
                    record.insert("endHead".into(), json!(end_head));

                    if link.dirty {
                        record.insert("text".into(), json!(write_relation(&link.def)));
                        record.insert("color".into(), json!(link.color));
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
// itself), at its column's row middle; a composite end at the middle of its rows' span
fn ends_of(link: &Link, from: &Object, to: &Object) -> (Value, Value) {
    let pairs = link.def.pairs();
    let (from_side, to_side) = if link.from == link.to {
        (SIDE_E, SIDE_E)
    } else if from.bounds.0 + from.bounds.2 / 2.0 <= to.bounds.0 + to.bounds.2 / 2.0 {
        (SIDE_E, SIDE_W)
    } else {
        (SIDE_W, SIDE_E)
    };
    let end = |object: &Object, columns: Vec<u32>, side: u8| {
        let (x, y, width, height) = object.bounds;
        let ats: Vec<f64> = columns
            .iter()
            .map(|column| {
                let place = object
                    .table()
                    .and_then(|table| table.column(*column))
                    .map_or(0, |(place, _)| place);
                row_middle(place, height)
            })
            .collect();
        let top = ats.iter().copied().fold(f64::INFINITY, f64::min);
        let bottom = ats.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let at = if ats.is_empty() {
            0.5
        } else {
            (top + bottom) / 2.0
        };

        json!({
            "brick": object.target(),
            "side": side,
            "at": at,
            "x": if side == SIDE_E { x + width } else { x },
            "y": y + at * height,
        })
    };

    (
        end(from, pairs.iter().map(|pair| pair.0).collect(), from_side),
        end(to, pairs.iter().map(|pair| pair.1).collect(), to_side),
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

    if column.pk {
        column.not_null = true;
    }

    if column.increment.is_some() {
        column.default = None;
    }

    // A generation (docs/specs/database-indexes.md) clears the default and the increment
    generated_arg(args, &mut column)?;

    Ok(column)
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
pub(super) fn one_word(value: &str, name: &str) -> Result<String, ToolError> {
    let value = value.trim();

    if value.is_empty() || value.contains(char::is_whitespace) || value.chars().count() > 100 {
        return refuse(format!("{name}: one word, as a table's or column's name"));
    }

    Ok(value.to_owned())
}

// A name argument
pub(super) fn name_arg(args: &Value, name: &str) -> Result<String, ToolError> {
    one_word(&text_arg(args, name)?.unwrap_or_default(), name)
}

// A text that may be none: missing, null or empty are none
pub(super) fn optional_text(args: &Value, name: &str) -> Result<Option<String>, ToolError> {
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

// A relation end's head from what it says: many or one, and its minimum
fn head_of(many: bool, min: u8) -> u8 {
    match (many, min > 0) {
        (true, true) => HEAD_ONE_OR_MANY,
        (true, false) => HEAD_ZERO_OR_MANY,
        (false, true) => HEAD_ONE,
        (false, false) => HEAD_ZERO_OR_ONE,
    }
}

// An end's minimum from its stored head: HEAD_MANY reads as 0..N, HEAD_NONE (or any other) as 1
fn min_of(head: u8) -> u8 {
    match head {
        HEAD_ZERO_OR_ONE | HEAD_ZERO_OR_MANY | HEAD_MANY => 0,
        _ => 1,
    }
}

// An end's notation, as read_whiteboard gives it: 0..1, 1, 0..N or 1..N
fn notation_of(head: u8) -> &'static str {
    match (is_many(head), min_of(head)) {
        (true, 0) => "0..N",
        (true, _) => "1..N",
        (false, 0) => "0..1",
        (false, _) => "1",
    }
}

// The `from_min` argument: the minimum at the foreign key's end, 0 or 1
fn min_arg(args: &Value) -> Result<Option<u8>, ToolError> {
    match args.get("from_min") {
        None | Some(Value::Null) => Ok(None),
        Some(value) => match value.as_u64() {
            Some(0) => Ok(Some(0)),
            Some(1) => Ok(Some(1)),
            _ => refuse("from_min: 0 or 1"),
        },
    }
}

// An end as an argument gives: its table, and its columns when named
type EndArg = (String, Option<Vec<String>>);

// A relation's end as an argument: "table.column", or {"table", "columns"?} for a composite one
// (docs/specs/database-relations-plus.md, item 16); no columns: the table's primary key
fn end_arg(args: &Value, name: &str) -> Result<Option<EndArg>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(_)) => {
            let (table, column) = dotted(args, name)?;
            Ok(Some((table, Some(vec![column]))))
        }
        Some(Value::Object(end)) => {
            let table = end
                .get("table")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|table| !table.is_empty())
                .ok_or_else(|| ToolError(format!("{name}.table: a table's name")))?;
            let columns = match end.get("columns") {
                None | Some(Value::Null) => None,
                Some(Value::Array(items)) if !items.is_empty() => Some(
                    items
                        .iter()
                        .map(|item| {
                            item.as_str().map(str::to_owned).ok_or_else(|| {
                                ToolError(format!("{name}.columns: the columns' names"))
                            })
                        })
                        .collect::<Result<Vec<_>, _>>()?,
                ),
                Some(_) => return refuse(format!("{name}.columns: a list of columns' names")),
            };

            Ok(Some((table.to_owned(), columns)))
        }
        Some(_) => refuse(format!(
            "{name}: \"table.column\", or {{\"table\", \"columns\"}}"
        )),
    }
}

// An end's table and its columns' ids: the columns named, or the table's primary key in order
fn resolve_end(
    objects: &[Object],
    table: &str,
    columns: Option<&[String]>,
) -> Result<(usize, Vec<u32>), ToolError> {
    let at = find_table(objects, table)
        .ok_or_else(|| ToolError(format!("There is no table named {table}.")))?;
    let def = objects[at].table().expect("find_table gives a table");
    let ids = match columns {
        Some(names) => names
            .iter()
            .map(|column| {
                def.column_named(column)
                    .map(|(_, found)| found.id)
                    .ok_or_else(|| ToolError(format!("{} has no column {column}.", def.name)))
            })
            .collect::<Result<Vec<_>, _>>()?,
        None => {
            let keys: Vec<u32> = def
                .columns
                .iter()
                .filter(|column| column.pk)
                .map(|column| column.id)
                .collect();

            if keys.is_empty() {
                return refuse(format!(
                    "{} has no primary key: name its columns.",
                    def.name
                ));
            }

            keys
        }
    };

    Ok((at, ids))
}

// A relation's pairs from its two ends' columns, in order: as many at each end, and no column
// joined to itself
fn paired(from: &[u32], to: &[u32], same_table: bool) -> Result<Vec<(u32, u32)>, ToolError> {
    if from.len() != to.len() {
        return refuse(format!(
            "from names {} column{} and to {}: they pair in order.",
            from.len(),
            if from.len() == 1 { "" } else { "s" },
            to.len()
        ));
    }

    let pairs: Vec<(u32, u32)> = from.iter().copied().zip(to.iter().copied()).collect();

    if same_table && pairs.iter().any(|(a, b)| a == b) {
        return refuse("A relation joins two columns: from and to are the same.");
    }

    Ok(pairs)
}

// The foreign key's columns with no type yet take their pairs' (item 17)
fn type_foreign_key(objects: &mut [Object], from: usize, to: usize, pairs: &[(u32, u32)]) {
    for (from_id, to_id) in pairs {
        let kind = objects[to]
            .table()
            .and_then(|table| table.column(*to_id))
            .map(|(_, column)| column.kind.clone())
            .unwrap_or_default();
        let Def::Table(table) = &mut objects[from].def else {
            return;
        };

        if let Some((place, column)) = table.column(*from_id)
            && column.kind.is_empty()
            && !kind.is_empty()
        {
            table.columns[place].kind = kind;
            objects[from].changed = true;
        }
    }
}

// An end's name: "table.column", or "table.(a, b)" for a composite one
fn end_name(object: &Object, columns: impl Iterator<Item = u32>) -> String {
    let names: Vec<&str> = columns
        .map(|id| {
            object
                .table()
                .and_then(|table| table.column(id))
                .map_or("?", |(_, column)| column.name.as_str())
        })
        .collect();

    match names.as_slice() {
        [one] => format!("{}.{one}", object.name()),
        _ => format!("{}.({})", object.name(), names.join(", ")),
    }
}

// An end as read_whiteboard gives it: "table.column", or {table, columns} for a composite one, the
// shape relate takes
fn end_view(object: &Object, columns: &[u32]) -> Value {
    let names: Vec<&str> = columns
        .iter()
        .map(|id| {
            object
                .table()
                .and_then(|table| table.column(*id))
                .map_or("?", |(_, column)| column.name.as_str())
        })
        .collect();

    match names.as_slice() {
        [one] => json!(format!("{}.{one}", object.name())),
        _ => json!({ "table": object.name(), "columns": names }),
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
        "generated": generated_view(column),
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
                "columns": table.columns.iter().map(column_view).collect::<Vec<_>>(),
                "indexes": parts_view(table).0,
                "checks": parts_view(table).1,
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
            let pairs = link.def.pairs();
            let from_columns: Vec<u32> = pairs.iter().map(|pair| pair.0).collect();
            let to_columns: Vec<u32> = pairs.iter().map(|pair| pair.1).collect();
            let from_many = is_many(link.start_head);
            let to_many = is_many(link.end_head);
            // The end's minimum read from the foreign key, whatever was stored (item 8)
            let to_head = head_of(to_many, end_minimum(objects[link.from].table(), &link.def));

            json!({
                "id": link.id,
                "from": end_view(&objects[link.from], &from_columns),
                "to": end_view(&objects[link.to], &to_columns),
                "from_end": notation_of(link.start_head),
                "to_end": notation_of(to_head),
                "color": color_name(link.color),
                "cardinality": match (from_many, to_many) {
                    (true, false) => "many_to_one",
                    (false, false) => "one_to_one",
                    (false, true) => "one_to_many",
                    (true, true) => "many_to_many",
                },
                "on_delete": link.def.on_delete,
                "on_update": link.def.on_update,
                "name": link.def.name,
            })
        })
        .collect();

    Ok(json!({ "tables": tables, "enums": enums, "groups": groups, "relations": relations }))
}
