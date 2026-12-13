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
//
// Schemas and views (docs/specs/database-schemas-views.md, item 23): every name is read qualified
// (`billing.invoices`; a bare name finds the only object so named, else the default schema's), a
// view is one brick as a table, and each table or view it reads is linked by a read arrow from it.
// Once the operations are applied, every view's sourced columns take their sources' types and its
// reads their objects' names, so a type changed on a table reaches the views reading it.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::{
    ARROW_THIN, ArrowFields, HEAD_DOT, HEAD_MANY, HEAD_NONE, HEAD_ONE, HEAD_ONE_OR_MANY,
    HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE, SIDE_E, SIDE_W,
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
    ROLE_ENUM, ROLE_GROUP, ROLE_RELATION, ROLE_TABLE, ROLE_VIEW, ROLE_VIEW_READ, enums_of, is_many,
    read_links_of, relations_of, tables_of, views_of,
};
use crate::diagram_rules::database_design::Checks;
use crate::diagram_rules::indexes::{rename_column, without_columns};
use crate::diagram_rules::layout::column_at;
use crate::diagram_rules::layout::{BLOCK_BORDER, BLOCK_HEADER, enum_size, table_size, view_size};
use crate::diagram_rules::model::{
    ACTIONS, ColumnDef, Detail, EnumDef, EnumValue, RelationDef, TableDef, end_minimum,
    new_table_def, read_ignore, schema_of, write_enum, write_relation, write_table,
};
use crate::diagram_rules::routine_rules::{routines_of, sequences_of};
use crate::diagram_rules::routines::{
    ROLE_ROUTINE, ROLE_SEQUENCE, RoutineDef, SequenceDef, routine_size, sequence_size,
    write_routine, write_sequence,
};
use crate::diagram_rules::views::{
    MAX_QUERY_LENGTH, NamedObject, ObjectKind, Resolved, ViewColumn, ViewDef, ViewSource,
    full_name, resolve_name, split_name, write_view, write_view_link,
};
use crate::diagram_rules::{checked_with_pages, page_contents};

use super::database_parts::{
    add_check, add_index, generated_arg, generated_view, part_ids, parts_view, remove_part,
    rename_part, table_parts, update_check, update_index,
};

// Sequences, functions and a table's parts (docs/specs/database-routines.md)
mod routines;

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
// A view's colour when none is given (Orange), and its read links' (grey), as the front's
const VIEW_COLOR: u8 = 5;
const READ_LINK_COLOR: u8 = 1;

// The gap under which two blocks overlap in x, their links then both on one side (the front's
// FACING_GAP), and the rounds of views following views a call makes at most
const FACING_GAP: f64 = 40.0;
const MAX_FOLLOW_ROUNDS: usize = 8;

// The fields a table's column has and a view's has not
const TABLE_ONLY: [&str; 6] = ["pk", "not_null", "unique", "increment", "default", "check"];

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
    let checked = checked_with_pages(connection, id)?
        .ok_or_else(|| ToolError(format!("There is no page {id}.")))?;
    let mut answer = checked.json(id);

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

// A table, an enum or a view as the call knows it: its definition, its brick (saved, or added in
// this call), its box and colour, and whether the call changed it
#[derive(Clone)]
enum Def {
    Table(TableDef),
    Enum(EnumDef),
    View(ViewDef),
    Sequence(SequenceDef),
    Routine(RoutineDef),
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
            Def::View(view) => &view.name,
            Def::Sequence(sequence) => &sequence.name,
            Def::Routine(routine) => &routine.name,
        }
    }

    fn schema(&self) -> Option<&str> {
        match &self.def {
            Def::Table(table) => table.schema.as_deref(),
            Def::Enum(enumeration) => enumeration.schema.as_deref(),
            Def::View(view) => view.schema.as_deref(),
            // Sequences and functions are named apart from the schemas
            Def::Sequence(_) | Def::Routine(_) => None,
        }
    }

    // Its full name: `schema.name`, or its name in the default schema
    fn full(&self) -> String {
        full_name(self.schema(), self.name())
    }

    fn kind(&self) -> ObjectKind {
        match &self.def {
            Def::Table(_) => ObjectKind::Table,
            Def::Enum(_) => ObjectKind::Enum,
            Def::View(_) => ObjectKind::View,
            Def::Sequence(_) => ObjectKind::Sequence,
            Def::Routine(_) => ObjectKind::Routine,
        }
    }

    // How the answers name what it is
    fn kind_word(&self) -> &'static str {
        match &self.def {
            Def::Table(_) => "a table",
            Def::Enum(_) => "an enum",
            Def::View(_) => "a view",
            Def::Sequence(_) => "a sequence",
            Def::Routine(_) => "a function",
        }
    }

    fn set_name(&mut self, schema: Option<String>, name: String) {
        match &mut self.def {
            Def::Table(table) => (table.schema, table.name) = (schema, name),
            Def::Enum(enumeration) => (enumeration.schema, enumeration.name) = (schema, name),
            Def::View(view) => (view.schema, view.name) = (schema, name),
            Def::Sequence(sequence) => sequence.name = name,
            Def::Routine(routine) => routine.name = name,
        }
    }

    fn view(&self) -> Option<&ViewDef> {
        match &self.def {
            Def::View(view) => Some(view),
            _ => None,
        }
    }

    // A column of a table or a view by its name, case aside: its id and type
    fn column_named(&self, name: &str) -> Option<(u32, String)> {
        match &self.def {
            Def::Table(table) => table
                .column_named(name)
                .map(|(_, column)| (column.id, column.kind.clone())),
            Def::View(view) => view
                .columns
                .iter()
                .find(|column| column.name.eq_ignore_ascii_case(name))
                .map(|column| (column.id, column.kind.clone())),
            Def::Enum(_) | Def::Sequence(_) | Def::Routine(_) => None,
        }
    }

    // A column of a table or a view by its id: its type
    fn column_kind(&self, id: u32) -> Option<&str> {
        match &self.def {
            Def::Table(table) => table.column(id).map(|(_, column)| column.kind.as_str()),
            Def::View(view) => view
                .columns
                .iter()
                .find(|column| column.id == id)
                .map(|column| column.kind.as_str()),
            Def::Enum(_) | Def::Sequence(_) | Def::Routine(_) => None,
        }
    }

    fn is_table(&self) -> bool {
        matches!(self.def, Def::Table(_))
    }

    fn table(&self) -> Option<&TableDef> {
        match &self.def {
            Def::Table(table) => Some(table),
            _ => None,
        }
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
            Def::View(view) => view_size(view),
            Def::Sequence(sequence) => {
                let (width, height, _) = sequence_size(sequence);
                (width, height)
            }
            Def::Routine(routine) => {
                let (width, height, _) = routine_size(routine);
                (width, height)
            }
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

// A view's read as drawn: its arrow (None for one added), its view and the object read (indexes
// in the call's list), the read's id, and whether the call removes it
#[derive(Clone)]
struct ReadLink {
    id: Option<i64>,
    view: usize,
    read: u32,
    object: usize,
    removed: bool,
}

// A page's tables, enums and views, its relations, its views' reads, and its groups' bricks
type Saved = (
    Vec<Object>,
    Vec<Link>,
    Vec<ReadLink>,
    Vec<(i64, BrickFields)>,
);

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

    for view in views_of(&bricks) {
        if let Some(brick) = by_id.get(&view.id) {
            objects.push(Object {
                def: Def::View(view.def),
                id: Some(view.id),
                reference: None,
                bounds: box_of(brick),
                color: brick.color,
                changed: false,
                removed: false,
            });
        }
    }

    let saved = |def: Def, id: i64| {
        by_id.get(&id).map(|brick| Object {
            def,
            id: Some(id),
            reference: None,
            bounds: box_of(brick),
            color: brick.color,
            changed: false,
            removed: false,
        })
    };
    let more: Vec<Object> = sequences_of(&bricks)
        .into_iter()
        .filter_map(|item| saved(Def::Sequence(item.def), item.id))
        .chain(
            routines_of(&bricks)
                .into_iter()
                .filter_map(|item| saved(Def::Routine(item.def), item.id)),
        )
        .collect();
    objects.extend(more);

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

    let reads = read_links_of(&arrows)
        .into_iter()
        .filter_map(|link| {
            Some(ReadLink {
                id: Some(link.id),
                view: index_of(link.view)?,
                read: link.read,
                object: index_of(link.object)?,
                removed: false,
            })
        })
        .collect();
    let groups = bricks
        .into_iter()
        .filter(|(_, brick)| brick.role == ROLE_GROUP)
        .collect();

    Ok((objects, links, reads, groups))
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
///          `add_enum` (name, values, color?, x?, y?), `group` (name, tables, color?), a table's
///          indexes and checks (database_parts.rs): `add_index`, `update_index`, `add_check`,
///          `update_check`, `remove` and `rename` with `index` or `check`, `add_view`
///          (name, schema?, materialized?, query?, reads?, columns?, note?, color?, x?, y?) and
///          `update_view` (view, query?, materialized?, note?, read?, unread?), `detail` (tables:
///          names or "all", level: full, keys or header); names qualified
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

    super::views::check_names(connection, &page, operations)?;
    let (mut objects, mut links, mut reads, _) = objects_of(connection, &page)?;
    let mut placer = Placer::new(connection, &region)?;
    let mut groups: Vec<NewGroup> = Vec::new();
    // The page's design checks, when an operation sets them (docs/specs/database-design-checks.md,
    // item 27)
    let mut checks: Option<Checks> = None;

    for (index, operation) in operations.iter().enumerate() {
        // A view's own operations, planned after the others (agents/views.rs)
        if super::views::is_view_operation(operation) {
            continue;
        }

        if operation.get("op").and_then(Value::as_str) == Some("checks") {
            let at = |error: ToolError| ToolError(format!("operations[{index}]: {}", error.0));
            checks = Some(checks_arg(connection, &page, operation, checks.take()).map_err(at)?);
            continue;
        }

        let at = |error: ToolError| ToolError(format!("operations[{index}]: {}", error.0));
        apply(
            operation,
            &region,
            &mut placer,
            &mut objects,
            &mut links,
            &mut reads,
            &mut groups,
        )
        .map_err(at)?;
    }

    follow_views(&mut objects, &reads);

    let summary = format!(
        "Changed the database “{}” ({} operation{})",
        page.title,
        operations.len(),
        if operations.len() == 1 { "" } else { "s" }
    );
    keep_linked(&mut objects, &links);
    // The tables removed whole leave the model (docs/specs/database-model-pages.md, item 23)
    let removed: Vec<i64> = objects
        .iter()
        .filter(|object| object.removed)
        .filter_map(|object| object.id)
        .collect();
    let removed = super::views::keys_of_ids(connection, &removed)?;
    let (mut plan, mut columns) =
        plan_of(connection, &region, &mut objects, &links, &reads, &groups)?;

    // The indexes' and checks' ids by "table.name", with the columns'
    for object in objects
        .iter()
        .filter(|object| object.changed && !object.removed)
    {
        if let Some(table) = object.table() {
            part_ids(table, &mut columns);
        }
    }

    let view_operations: Vec<Value> = operations
        .iter()
        .filter(|operation| super::views::is_view_operation(operation))
        .cloned()
        .collect();
    super::views::plan_views(connection, &page, &mut placer, &mut plan, &view_operations)?;
    let answer = if plan.changes.is_empty() {
        json!({ "added": 0, "changed": 0, "deleted": 0 })
    } else {
        run_plan(connection, &page, &region, plan, "edit_database", &summary)?
    };
    super::views::remove_elsewhere(connection, &page, &removed)?;

    if let Some(checks) = &checks {
        connection.execute(
            "UPDATE page SET settings = json_set(settings, '$.checks', json(?2)) WHERE id = ?1",
            rusqlite::params![page.id, checks.json().to_string()],
        )?;
    }

    let found = checked_with_pages(connection, page.id)?
        .unwrap_or_default()
        .json(page.id);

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
        links[index].dirty = true;
        return Ok(&mut links[index].def.ignore);
    }

    let (name, column) = match on.rsplit_once('.') {
        Some((name, column)) if find_any(objects, on).is_none() => (name, Some(column)),
        _ => (on, None),
    };
    let at = find(
        objects,
        name,
        &[ObjectKind::Table, ObjectKind::Enum],
        "table nor enum",
    )
    .map_err(|error| ToolError(format!("on: {}", error.0)))?;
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
        // find above names a table or an enum alone
        _ => refuse(format!("on: {name} keeps no ignored checks.")),
    }
}

// The tables at Keys showing the columns their relations join once the call's operations are
// applied (docs/specs/database-detail-levels.md, item 1, as the front's followRelations keeps
// them): each one whose `linked` changes is changed, so it is fitted and its relations placed
fn keep_linked(objects: &mut [Object], links: &[Link]) {
    for (at, object) in objects.iter_mut().enumerate() {
        if object.removed {
            continue;
        }

        let Def::Table(table) = &mut object.def else {
            continue;
        };

        if table.detail != Detail::Keys {
            continue;
        }

        let mut linked: Vec<u32> = links
            .iter()
            .filter(|link| !link.removed)
            // Every pair of a composite relation (docs/specs/database-relations-plus.md)
            .flat_map(|link| {
                link.def.pairs().into_iter().flat_map(move |(from, to)| {
                    let from = (link.from == at).then_some(from);
                    let to = (link.to == at).then_some(to);
                    from.into_iter().chain(to)
                })
            })
            .filter(|id| *id > 0 && table.column(*id).is_some())
            .collect();
        linked.sort_unstable();
        linked.dedup();

        if linked != table.linked {
            table.linked = linked;
            object.changed = true;
        }
    }
}

// One operation, applied to the call's objects
fn apply(
    operation: &Value,
    region: &Region,
    placer: &mut Placer,
    objects: &mut Vec<Object>,
    links: &mut Vec<Link>,
    reads: &mut Vec<ReadLink>,
    groups: &mut Vec<NewGroup>,
) -> Result<(), ToolError> {
    let op = text_arg(operation, "op")?.unwrap_or_default();

    // Sequences, functions and a table's parts, and a rename or remove of one by its kind
    if routines::OPS.contains(&op.as_str()) {
        return routines::apply(&op, operation, region, placer, objects);
    }

    if operation.get("kind").is_some_and(|kind| !kind.is_null()) {
        match op.as_str() {
            "rename" => return routines::rename_kind(operation, objects),
            "remove" => return routines::remove_kind(operation, objects),
            _ => {}
        }
    }

    match op.as_str() {
        "add_table" | "add_enum" => {
            let enumeration = op == "add_enum";
            let (schema, name) = qualified_arg(operation, "name")?;
            let schema = schema_arg(operation)?.unwrap_or(schema);
            free_name(objects, schema.as_deref(), &name, None)?;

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
                    schema,
                    values: values_arg(operation)?,
                    ignore: ignore_arg(operation)?,
                    ..EnumDef::default()
                })
            } else {
                let mut table = match operation.get("columns") {
                    None | Some(Value::Null) => TableDef {
                        schema: schema.clone(),
                        ..new_table_def(&name)
                    },
                    Some(list) => TableDef {
                        name,
                        schema,
                        icon: None,
                        note: None,
                        next: 1,
                        columns: Vec::new(),
                        ..TableDef::default()
                    }
                    .with_columns(list)?,
                };
                table.icon = icon_arg(operation)?;
                table.ignore = ignore_arg(operation)?;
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
        "add_view" => add_view(operation, region, placer, objects, reads)?,
        "update_view" => update_view(operation, objects, reads)?,
        "add_column" | "update_column"
            if objects[rowed_arg(objects, operation)?].view().is_some() =>
        {
            view_column_op(&op, operation, objects, reads)?;
        }
        "add_column" => {
            let at_table = rowed_arg(objects, operation)?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("a table: views are above");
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
            let at_table = rowed_arg(objects, operation)?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("a table: views are above");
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
            let wanted = name_arg(operation, "table")?;
            let at_table = find(objects, &wanted, &[ObjectKind::Table], "table")?;
            let Def::Table(table) = &mut objects[at_table].def else {
                unreachable!("find gives a table");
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
            let at_object = find(objects, &wanted, &[], "table, view nor enum")?;

            // An index's or a check's name
            if let Def::Table(table) = &mut objects[at_object].def
                && rename_part(table, operation)?
            {
                objects[at_object].changed = true;
                return Ok(());
            }

            match text_arg(operation, "column")? {
                None => {
                    let mut schema = objects[at_object].schema().map(str::to_owned);
                    let mut name = objects[at_object].name().to_owned();
                    let before = name.clone();

                    if operation.get("to").is_none() && operation.get("schema").is_none() {
                        return refuse("to: the new name, or schema: the new schema");
                    }

                    if operation.get("to").is_some() {
                        let (to_schema, to) = qualified_arg(operation, "to")?;
                        name = to;

                        // `billing.payments` moves it too; a bare name keeps its schema
                        if text_arg(operation, "to")?.unwrap_or_default().contains('.') {
                            schema = to_schema;
                        }
                    }

                    if let Some(moved) = schema_arg(operation)? {
                        schema = moved;
                    }

                    free_name(objects, schema.as_deref(), &name, Some(at_object))?;
                    objects[at_object].set_name(schema, name);
                    // What refers to it by name follows: a table's sequences, a function's triggers
                    routines::follow_rename(objects, at_object, &before);
                }
                Some(column) => {
                    let to = name_arg(operation, "to")?;

                    match &mut objects[at_object].def {
                        Def::Enum(_) => {
                            return refuse(format!("{wanted} is an enum: it has no columns."));
                        }
                        Def::Sequence(_) | Def::Routine(_) => {
                            return refuse(format!("{wanted} has no columns."));
                        }
                        Def::Table(table) => {
                            if table.column_named(&to).is_some() {
                                return refuse(format!(
                                    "{} has a column {to} already.",
                                    table.name
                                ));
                            }

                            let (_, found) = table.column_named(&column).ok_or_else(|| {
                                ToolError(format!("{} has no column {column}.", table.name))
                            })?;
                            // Its name follows into the table's expressions, and into
                            // its sequences' owner
                            let id = found.id;
                            let before = found.name.clone();
                            rename_column(table, id, &to);
                            let table_name = table.name.clone();
                            routines::follow_column_rename(objects, &table_name, &before, &to);
                        }
                        Def::View(view) => {
                            let place = view_column_at(view, &column)?;

                            if view
                                .columns
                                .iter()
                                .any(|other| other.name.eq_ignore_ascii_case(&to))
                            {
                                return refuse(format!("{} has a column {to} already.", view.name));
                            }

                            view.columns[place].name = to;
                        }
                    }
                }
            }

            objects[at_object].changed = true;
        }
        "detail" => {
            // A level set on tables and enums by name, or on every one of the page
            // (docs/specs/database-detail-levels.md, item 17)
            let level = text_arg(operation, "level")?.unwrap_or_default();
            let Some(detail) = Detail::parse(&level) else {
                return refuse("level: full, keys or header");
            };
            let wanted: Vec<usize> = match operation.get("tables") {
                Some(Value::String(all)) if all == "all" => (0..objects.len())
                    .filter(|at| {
                        !objects[*at].removed
                            && matches!(objects[*at].def, Def::Table(_) | Def::Enum(_))
                    })
                    .collect(),
                Some(Value::Array(names)) => {
                    let mut found = Vec::new();

                    for name in names {
                        let name = name.as_str().unwrap_or_default();
                        found.push(find(
                            objects,
                            name,
                            &[ObjectKind::Table, ObjectKind::Enum],
                            "table nor enum",
                        )?);
                    }

                    found
                }
                _ => return refuse("tables: a list of names, or \"all\""),
            };

            for at in wanted {
                let object = &mut objects[at];

                match &mut object.def {
                    Def::Table(table) => table.detail = detail,
                    // An enum has no key: keys is its header
                    Def::Enum(enumeration) => {
                        enumeration.detail = if detail == Detail::Full {
                            Detail::Full
                        } else {
                            Detail::Header
                        };
                    }
                    // A view, a sequence and a routine have no level
                    Def::View(_) | Def::Sequence(_) | Def::Routine(_) => continue,
                }

                object.changed = true;
            }
        }
        "remove" => {
            let wanted = name_arg(operation, "table")?;
            let at_object = find(objects, &wanted, &[], "table, view nor enum")?;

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

                    // Its read links go with it; the views reading it keep the read, missing
                    for link in reads
                        .iter_mut()
                        .filter(|link| link.view == at_object || link.object == at_object)
                    {
                        link.removed = true;
                    }

                    // The sequences it owns go with it, as PostgreSQL drops them
                    if objects[at_object].is_table() {
                        let name = objects[at_object].name().to_owned();
                        routines::drop_owned(objects, &name, None);
                    }

                    // Its relations go with it: a relation is about two tables' columns
                    for link in links
                        .iter_mut()
                        .filter(|link| link.from == at_object || link.to == at_object)
                    {
                        link.removed = true;
                    }
                }
                Some(column) => {
                    if let Def::View(view) = &mut objects[at_object].def {
                        let place = view_column_at(view, &column)?;
                        view.columns.remove(place);
                        objects[at_object].changed = true;
                        return Ok(());
                    }

                    let Def::Table(table) = &mut objects[at_object].def else {
                        return refuse(format!("{wanted} is an enum: it has no columns."));
                    };
                    let (place, found) = table.column_named(&column).ok_or_else(|| {
                        ToolError(format!("{} has no column {column}.", table.name))
                    })?;
                    let id = found.id;
                    let removed = found.name.clone();
                    table.columns.remove(place);
                    // Its indexes lose it, and its triggers and partition key
                    without_columns(table, &[id]);
                    routines::prune_column(table, id);
                    let table_name = table.name.clone();
                    objects[at_object].changed = true;
                    routines::drop_owned(objects, &table_name, Some(&removed));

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
                ignore: ignore_arg(operation)?,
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
                    find(
                        objects,
                        table,
                        &[ObjectKind::Table, ObjectKind::View],
                        "table nor view",
                    )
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
            link.dirty = true;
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
                "op: \"{other}\" is not add_table, add_column, update_column, rename, remove, relate, update_relation, set_relation, unrelate, add_enum, group, detail, ignore, checks, add_index, update_index, add_check, update_check, add_view, update_view, {}",
                routines::OPS.join(", ")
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
    reads: &[ReadLink],
    groups: &[NewGroup],
) -> Result<(Plan, Map<String, Value>), ToolError> {
    let mut plan = Plan::default();
    let mut columns = Map::new();

    for object in objects.iter_mut().filter(|object| !object.removed) {
        if !object.changed {
            continue;
        }

        object.fit();
        let full = object.full();
        let (role, text) = match &object.def {
            Def::Table(table) => {
                for column in &table.columns {
                    columns.insert(format!("{full}.{}", column.name), json!(column.id));
                }

                (ROLE_TABLE, write_table(table))
            }
            Def::Enum(enumeration) => (ROLE_ENUM, write_enum(enumeration)),
            Def::View(view) => {
                for column in &view.columns {
                    columns.insert(format!("{full}.{}", column.name), json!(column.id));
                }

                (ROLE_VIEW, write_view(view))
            }
            Def::Sequence(sequence) => (ROLE_SEQUENCE, write_sequence(sequence)),
            Def::Routine(routine) => (ROLE_ROUTINE, write_routine(routine)),
        };

        match object.id {
            None => {
                let brick = block(role, object.bounds, &text, object.color);
                object.reference = Some(plan.add_brick(Some(&full), brick, None)?);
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

    // The views' read links: those removed, those added, and those of a block changed placed again
    for link in reads {
        let (view, object) = (&objects[link.view], &objects[link.object]);

        if link.removed || view.removed || object.removed {
            if let Some(id) = link.id
                && deleted_arrows.insert(id)
            {
                plan.changes
                    .push(json!({ "kind": "arrow", "op": "delete", "id": id }));
                plan.deleted += 1;
            }

            continue;
        }

        let (start, end) = read_ends(view, object);

        match link.id {
            None => {
                plan.add_arrow(
                    connection,
                    region,
                    None,
                    Target::Brick(view.target()),
                    Target::Brick(object.target()),
                    &json!({ "route": "elbow", "dashed": true }),
                )?;

                if let Some(Value::Object(change)) = plan.changes.last_mut()
                    && let Some(Value::Object(arrow)) = change.get_mut("arrow")
                {
                    arrow.insert("start".into(), start);
                    arrow.insert("end".into(), end);
                    arrow.insert("width".into(), json!(ARROW_THIN));
                    arrow.insert("startHead".into(), json!(HEAD_NONE));
                    arrow.insert("endHead".into(), json!(HEAD_DOT));
                    arrow.insert("color".into(), json!(READ_LINK_COLOR));
                    arrow.insert("text".into(), json!(write_view_link(link.read)));
                    arrow.insert("role".into(), json!(ROLE_VIEW_READ));
                }
            }
            Some(id) if view.changed || object.changed => {
                plan.changes.push(json!({
                    "kind": "arrow", "op": "update", "id": id,
                    "fields": { "start": start, "end": end },
                }));
                plan.changed += 1;
            }
            _ => {}
        }
    }

    Ok((plan, columns))
}

// A read link's two ends: on the view's and the object's facing sides (both on one side when they
// overlap in x), at their headers' middle, as the front's readLinkEnds
fn read_ends(view: &Object, object: &Object) -> (Value, Value) {
    let (vx, _, vw, _) = view.bounds;
    let (ox, _, ow, _) = object.bounds;
    let (view_side, object_side) = if vx + vw + FACING_GAP <= ox {
        (SIDE_E, SIDE_W)
    } else if ox + ow + FACING_GAP <= vx {
        (SIDE_W, SIDE_E)
    } else if (vx - ox).abs() < (vx + vw - ox - ow).abs() {
        (SIDE_W, SIDE_W)
    } else {
        (SIDE_E, SIDE_E)
    };
    let end = |object: &Object, side: u8| {
        let (x, y, width, height) = object.bounds;
        let at = if height > 0.0 {
            (BLOCK_BORDER + BLOCK_HEADER / 2.0) / height
        } else {
            0.5
        };

        json!({
            "brick": object.target(),
            "side": side,
            "at": at,
            "x": if side == SIDE_E { x + width } else { x },
            "y": y + at * height,
        })
    };

    (end(view, view_side), end(object, object_side))
}

// Every view's sourced columns take their sources' types and its reads their objects' full names
// (the spec's items 11 and 12), views reading views following in turn, a few rounds at most
fn follow_views(objects: &mut [Object], reads: &[ReadLink]) {
    for _ in 0..MAX_FOLLOW_ROUNDS {
        let mut changed = false;

        for at in 0..objects.len() {
            let Some(view) = objects[at].view().filter(|_| !objects[at].removed) else {
                continue;
            };
            let object_of = |read: u32| {
                reads
                    .iter()
                    .find(|link| !link.removed && link.view == at && link.read == read)
                    .map(|link| link.object)
                    .filter(|object| !objects[*object].removed)
            };
            let mut next = view.clone();

            for read in &mut next.reads {
                if let Some(object) = object_of(read.id) {
                    read.name = objects[object].full();
                }
            }

            for column in &mut next.columns {
                if let Some(source) = column.source
                    && let Some(object) = object_of(source.read)
                    && let Some(kind) = objects[object].column_kind(source.column)
                    && !kind.is_empty()
                    && kind != column.kind
                {
                    column.kind = kind.to_owned();
                }
            }

            if next != *view {
                objects[at].def = Def::View(next);
                objects[at].changed = true;
                changed = true;
            }
        }

        if !changed {
            break;
        }
    }
}

// The objects as names find them, by their index in the call's list (the removed left out)
fn named(objects: &[Object]) -> Vec<NamedObject> {
    objects
        .iter()
        .enumerate()
        // A function's names are its own: overloads share one
        .filter(|(_, object)| !object.removed && !matches!(object.def, Def::Routine(_)))
        .map(|(index, object)| NamedObject {
            id: index as i64,
            kind: object.kind(),
            name: object.name().to_owned(),
            schema: object.schema().map(str::to_owned),
        })
        .collect()
}

// The object a name written finds (the spec's item 4), of the kinds given (any when none)
fn find(
    objects: &[Object],
    text: &str,
    kinds: &[ObjectKind],
    what: &str,
) -> Result<usize, ToolError> {
    match resolve_name(&named(objects), text, kinds) {
        Resolved::One(index) => Ok(index as usize),
        Resolved::Ambiguous(names) => {
            let schemas: Vec<String> = names
                .iter()
                .map(|name| {
                    name.split_once('.')
                        .map_or("public", |(schema, _)| schema)
                        .to_owned()
                })
                .collect();
            refuse(format!(
                "{} is in {}: write {}",
                text.trim(),
                schemas.join(" and "),
                names.join(" or ")
            ))
        }
        Resolved::None => refuse(format!("There is no {what} named {}.", text.trim())),
    }
}

// Refuses a schema and name another object has (tables, views and enums share one namespace)
fn free_name(
    objects: &[Object],
    schema: Option<&str>,
    name: &str,
    except: Option<usize>,
) -> Result<(), ToolError> {
    let wanted = full_name(schema, name).to_lowercase();

    match objects.iter().enumerate().find(|(index, object)| {
        !object.removed
            && !matches!(object.def, Def::Routine(_))
            && Some(*index) != except
            && object.full().to_lowercase() == wanted
    }) {
        Some((_, other)) => refuse(format!(
            "There is already {} named {}.",
            other.kind_word(),
            other.full()
        )),
        None => Ok(()),
    }
}

// The table or view the `table` argument names
fn rowed_arg(objects: &[Object], args: &Value) -> Result<usize, ToolError> {
    let wanted = name_arg(args, "table")?;

    find(
        objects,
        &wanted,
        &[ObjectKind::Table, ObjectKind::View],
        "table nor view",
    )
}

// A name written maybe with its schema: the schema (None for the default) and the name, refused
// when the name holds a dot
fn qualified_arg(args: &Value, name: &str) -> Result<(Option<String>, String), ToolError> {
    let text = name_arg(args, name)?;
    let (schema, bare) = split_name(&text);

    if bare.is_empty() || bare.contains('.') {
        return refuse(format!(
            "{name}: a name holds no dot, as invoices or billing.invoices"
        ));
    }

    Ok((schema, bare))
}

// A `schema` argument: None when not given, Some(None) for the default one
fn schema_arg(args: &Value) -> Result<Option<Option<String>>, ToolError> {
    match args.get("schema") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(text))
            if !text.contains('.')
                && !text.trim().contains(char::is_whitespace)
                && text.chars().count() <= 100 =>
        {
            Ok(Some(schema_of(Some(&Value::String(text.clone())))))
        }
        Some(_) => {
            refuse("schema: one word with no dot, as billing; public or null for the default")
        }
    }
}

// A flag argument: None when not given
fn flag(args: &Value, name: &str) -> Result<Option<bool>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => refuse(format!("{name}: true or false")),
    }
}

// A list of names argument (none when not given)
fn names_arg(args: &Value, name: &str) -> Result<Vec<String>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(list)) => list
            .iter()
            .map(|item| match item.as_str() {
                Some(text) => one_word(text, name),
                None => refuse(format!("{name}: a list of names")),
            })
            .collect(),
        Some(_) => refuse(format!("{name}: a list of names")),
    }
}

// A view's query argument: its text as written, 8 000 characters at most
fn query_arg(args: &Value) -> Result<Option<String>, ToolError> {
    match args.get("query") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(String::new())),
        Some(Value::String(text)) if text.chars().count() <= MAX_QUERY_LENGTH => {
            Ok(Some(text.clone()))
        }
        Some(_) => refuse(format!(
            "query: the view's SQL as text, {MAX_QUERY_LENGTH} characters at most"
        )),
    }
}

// A column type argument
fn type_arg(args: &Value) -> Result<Option<String>, ToolError> {
    match text_arg(args, "type")? {
        None => Ok(None),
        Some(kind) if kind.trim().chars().count() > 100 || kind.contains('\n') => {
            refuse("type: a type, as text, varchar(80) or numeric(10,2)")
        }
        Some(kind) => Ok(Some(kind.trim().to_owned())),
    }
}

// A view's reads as linked now: each read's id and the object it reads (indexes)
fn reads_now(reads: &[ReadLink], view: usize) -> Vec<(u32, usize)> {
    reads
        .iter()
        .filter(|link| !link.removed && link.view == view)
        .map(|link| (link.read, link.object))
        .collect()
}

// The reads a view gained in the call (ids from `first` on), linked to their objects
fn link_new_reads(reads: &mut Vec<ReadLink>, view: usize, now: &[(u32, usize)], first: u32) {
    for &(read, object) in now.iter().filter(|(read, _)| *read >= first) {
        reads.push(ReadLink {
            id: None,
            view,
            read,
            object,
            removed: false,
        });
    }
}

// A read of the view, added when it is not read yet: its id
fn read_of(
    objects: &[Object],
    view: &mut ViewDef,
    now: &mut Vec<(u32, usize)>,
    object: usize,
) -> u32 {
    if let Some((read, _)) = now.iter().find(|(_, other)| *other == object) {
        return *read;
    }

    let read = view.add_read(&objects[object].full());
    now.push((read, object));
    read
}

// A view column's source written "table.column" (the table maybe qualified): the source, read
// added when the view does not read it yet, and the source's type
fn view_source(
    objects: &[Object],
    view: &mut ViewDef,
    now: &mut Vec<(u32, usize)>,
    text: &str,
) -> Result<(ViewSource, String), ToolError> {
    let Some((object_name, column)) = text.trim().rsplit_once('.') else {
        return refuse("from: \"table.column\", as invoices.total or billing.invoices.total");
    };
    let object = find(
        objects,
        object_name,
        &[ObjectKind::Table, ObjectKind::View],
        "table nor view",
    )?;
    let (id, kind) = objects[object].column_named(column).ok_or_else(|| {
        ToolError(format!(
            "{} has no column {column}.",
            objects[object].full()
        ))
    })?;
    let read = read_of(objects, view, now, object);

    Ok((ViewSource { read, column: id }, kind))
}

// A view's column at its name
fn view_column_at(view: &ViewDef, name: &str) -> Result<usize, ToolError> {
    view.columns
        .iter()
        .position(|column| column.name.eq_ignore_ascii_case(name))
        .ok_or_else(|| ToolError(format!("{} has no column {name}.", view.name)))
}

// A view column's fields from an operation or a column object, over a column: name (or `to` with
// `column`), type, from and note; a table's other fields refused
fn view_column_fields(
    objects: &[Object],
    view: &mut ViewDef,
    now: &mut Vec<(u32, usize)>,
    args: &Value,
    mut column: ViewColumn,
) -> Result<ViewColumn, ToolError> {
    if let Some(field) = TABLE_ONLY.iter().find(|field| args.get(**field).is_some()) {
        return refuse(format!(
            "{field}: a view's column has none, only name, type, from and note"
        ));
    }

    if args.get("column").is_some()
        && let Some(to) = text_arg(args, "to")?.or(text_arg(args, "name")?)
    {
        column.name = one_word(&to, "to")?;
    }

    let kind = type_arg(args)?;

    match args.get("from") {
        None => {}
        Some(Value::Null) => column.source = None,
        Some(Value::String(text)) => {
            let (source, source_kind) = view_source(objects, view, now, text)?;
            column.source = Some(source);
            column.kind = source_kind;
        }
        Some(_) => return refuse("from: \"table.column\" the column comes from, or null"),
    }

    if let Some(kind) = kind {
        column.kind = kind;
    }

    if args.get("note").is_some() {
        column.note = optional_text(args, "note")?;
    }

    Ok(column)
}

// `add_view`: a view with its reads and columns, linked to what it reads
fn add_view(
    operation: &Value,
    region: &Region,
    placer: &mut Placer,
    objects: &mut Vec<Object>,
    reads: &mut Vec<ReadLink>,
) -> Result<(), ToolError> {
    let (schema, name) = qualified_arg(operation, "name")?;
    let schema = schema_arg(operation)?.unwrap_or(schema);
    free_name(objects, schema.as_deref(), &name, None)?;
    let mut view = ViewDef::new(&name);
    view.schema = schema;
    view.materialized = flag(operation, "materialized")?.unwrap_or(false);
    view.note = optional_text(operation, "note")?;
    view.query = query_arg(operation)?.unwrap_or_default();
    let mut now = Vec::new();

    for read in names_arg(operation, "reads")? {
        let object = find(
            objects,
            &read,
            &[ObjectKind::Table, ObjectKind::View],
            "table nor view",
        )?;
        read_of(objects, &mut view, &mut now, object);
    }

    match operation.get("columns") {
        None | Some(Value::Null) => {}
        Some(Value::Array(list)) if list.len() <= MAX_ROWS => {
            for (index, item) in list.iter().enumerate() {
                let at = |error: ToolError| ToolError(format!("columns[{index}]: {}", error.0));
                let name = name_arg(item, "name").map_err(at)?;

                if view_column_at(&view, &name).is_ok() {
                    return Err(at(ToolError(format!("{name} is given twice"))));
                }

                let blank = ViewColumn {
                    id: 0,
                    name,
                    kind: String::new(),
                    source: None,
                    note: None,
                };
                let column =
                    view_column_fields(objects, &mut view, &mut now, item, blank).map_err(at)?;
                let id = view.add_column(&column.name, &column.kind, column.source);

                if let Some(added) = view.columns.iter_mut().find(|item| item.id == id) {
                    added.note = column.note;
                }
            }
        }
        Some(_) => {
            return refuse(format!(
                "columns: {MAX_ROWS} at most, each {{ name, type?, from?: \"table.column\", note? }}"
            ));
        }
    }

    let color = match text_arg(operation, "color")? {
        Some(color) => color_named(&color)?,
        None => VIEW_COLOR,
    };
    let mut object = Object {
        def: Def::View(view),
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
    let at = objects.len();
    objects.push(object);
    link_new_reads(reads, at, &now, 0);

    Ok(())
}

// `update_view`: its query, materialized, note; reads added (`read`) and removed (`unread`)
fn update_view(
    operation: &Value,
    objects: &mut [Object],
    reads: &mut Vec<ReadLink>,
) -> Result<(), ToolError> {
    let at = find(
        objects,
        &name_arg(operation, "view")?,
        &[ObjectKind::View],
        "view",
    )?;
    let mut view = objects[at].view().cloned().expect("find gives a view");
    let first = view.next;
    let mut now = reads_now(reads, at);

    if let Some(query) = query_arg(operation)? {
        view.query = query;
    }

    if let Some(materialized) = flag(operation, "materialized")? {
        view.materialized = materialized;
    }

    if operation.get("note").is_some() {
        view.note = optional_text(operation, "note")?;
    }

    for name in names_arg(operation, "unread")? {
        // A read by its object, or by its last name when its object is gone
        let object = find(
            objects,
            &name,
            &[ObjectKind::Table, ObjectKind::View],
            "table nor view",
        )
        .ok();
        let read = now
            .iter()
            .find(|(_, other)| Some(*other) == object)
            .map(|(read, _)| *read)
            .or_else(|| {
                view.reads
                    .iter()
                    .find(|read| read.name.eq_ignore_ascii_case(&name))
                    .map(|read| read.id)
            })
            .ok_or_else(|| ToolError(format!("{} does not read {name}.", view.name)))?;
        view.reads.retain(|item| item.id != read);

        for column in &mut view.columns {
            if column.source.is_some_and(|source| source.read == read) {
                column.source = None;
            }
        }

        for link in reads
            .iter_mut()
            .filter(|link| link.view == at && link.read == read)
        {
            link.removed = true;
        }

        now.retain(|(item, _)| *item != read);
    }

    for name in names_arg(operation, "read")? {
        let object = find(
            objects,
            &name,
            &[ObjectKind::Table, ObjectKind::View],
            "table nor view",
        )?;
        read_of(objects, &mut view, &mut now, object);
    }

    link_new_reads(reads, at, &now, first);
    objects[at].def = Def::View(view);
    objects[at].changed = true;

    Ok(())
}

// `add_column` and `update_column` on a view: name, type, from (its source) and note
fn view_column_op(
    op: &str,
    operation: &Value,
    objects: &mut [Object],
    reads: &mut Vec<ReadLink>,
) -> Result<(), ToolError> {
    let at = rowed_arg(objects, operation)?;
    let mut view = objects[at].view().cloned().expect("a view");
    let first = view.next;
    let mut now = reads_now(reads, at);

    if op == "add_column" {
        let name = name_arg(operation, "name")?;

        if view_column_at(&view, &name).is_ok() {
            return refuse(format!("{} has a column {name} already.", view.name));
        }

        let blank = ViewColumn {
            id: 0,
            name,
            kind: String::new(),
            source: None,
            note: None,
        };
        let column = view_column_fields(objects, &mut view, &mut now, operation, blank)?;
        let place = match text_arg(operation, "after")? {
            Some(after) => view_column_at(&view, &after)? + 1,
            None => view.columns.len(),
        };
        let id = view.next;
        view.next += 1;
        view.columns.insert(place, ViewColumn { id, ..column });
    } else {
        let place = view_column_at(&view, &name_arg(operation, "column")?)?;
        let column = view.columns[place].clone();
        let column = view_column_fields(objects, &mut view, &mut now, operation, column)?;

        if view
            .columns
            .iter()
            .any(|other| other.id != column.id && other.name.eq_ignore_ascii_case(&column.name))
        {
            return refuse(format!(
                "{} has a column {} already.",
                view.name, column.name
            ));
        }

        view.columns[place] = column;
    }

    link_new_reads(reads, at, &now, first);
    objects[at].def = Def::View(view);
    objects[at].changed = true;

    Ok(())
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
        // Each column's row among those its table's level shows, or its header
        // (docs/specs/database-detail-levels.md, item 4); a composite end's unknown columns left
        // out, as the front's rowsSpan
        let ats: Vec<f64> = columns
            .iter()
            .filter(|column| {
                columns.len() == 1
                    || object
                        .table()
                        .is_some_and(|table| table.column(**column).is_some())
            })
            .map(|column| {
                object
                    .table()
                    .map_or(0.5, |table| column_at(table, *column, height))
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

    if args.get("ignore").is_some() {
        column.ignore = ignore_arg(args)?;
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

// A table, a view, an enum or a sequence by its name, maybe qualified, case aside (a function's
// names are its own): the routines' operations' finder (database/routines.rs)
fn find_any(objects: &[Object], name: &str) -> Option<usize> {
    match resolve_name(&named(objects), name, &[]) {
        Resolved::One(index) => Some(index as usize),
        _ => None,
    }
}

// A table by its name, maybe qualified, case aside
fn find_table(objects: &[Object], name: &str) -> Option<usize> {
    match resolve_name(&named(objects), name, &[ObjectKind::Table]) {
        Resolved::One(index) => Some(index as usize),
        _ => None,
    }
}

// The table an argument names
fn table_arg(objects: &[Object], args: &Value, name: &str) -> Result<usize, ToolError> {
    let wanted = name_arg(args, name)?;

    find(objects, &wanted, &[ObjectKind::Table], "table")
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
    let at = find(objects, table, &[ObjectKind::Table], "table")?;
    let def = objects[at].table().expect("find gives a table");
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
        [one] => format!("{}.{one}", object.full()),
        _ => format!("{}.({})", object.full(), names.join(", ")),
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
        [one] => json!(format!("{}.{one}", object.full())),
        _ => json!({ "table": object.full(), "columns": names }),
    }
}

// A "table.column" argument, the table maybe qualified ("billing.payments.order_id"): split at
// the last dot
fn dotted(args: &Value, name: &str) -> Result<(String, String), ToolError> {
    let value = text_arg(args, name)?.unwrap_or_default();

    match value.rsplit_once('.') {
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
        "ignore": column.ignore,
    })
}

/// database_view
///
/// Args:    connection; page: a Database page
/// Returns: its tables (with their columns), enums, views, groups and relations as objects, in the
///          page's coordinates and edit_database's words (names qualified by their schema), as
///          read_whiteboard gives them
pub fn database_view(connection: &Connection, page: &Page) -> Result<Value, ToolError> {
    let region = Region::of(page.region);
    let (objects, links, reads, groups) = objects_of(connection, page)?;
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
    let mut views = Vec::new();
    let mut sequences = Vec::new();
    let mut functions = Vec::new();

    for object in &objects {
        let id = object.id.unwrap_or_default();

        if let Some(mut view) = routines::object_view(object) {
            if let (Some(view), Value::Object(box_view)) = (view.as_object_mut(), placed(object)) {
                view.extend(box_view);
            }

            if matches!(object.def, Def::Sequence(_)) {
                sequences.push(view);
            } else {
                functions.push(view);
            }

            continue;
        }

        let mut view = match &object.def {
            Def::Table(table) => json!({
                "id": id,
                "schema": table.schema,
                "name": table.name,
                "icon": table.icon,
                "note": table.note,
                "color": color_name(object.color),
                "group": group_of(id),
                "ignore": table.ignore,
                "columns": table.columns.iter().map(column_view).collect::<Vec<_>>(),
                "indexes": parts_view(table).0,
                "checks": parts_view(table).1,
            }),
            Def::Sequence(_) | Def::Routine(_) => unreachable!("viewed above"),
            Def::Enum(enumeration) => json!({
                "id": id,
                "schema": enumeration.schema,
                "name": enumeration.name,
                "color": color_name(object.color),
                "values": enumeration
                    .values
                    .iter()
                    .map(|value| json!({ "name": value.name, "note": value.note }))
                    .collect::<Vec<_>>(),
                "ignore": enumeration.ignore,
            }),
            Def::View(def) => {
                let at = objects
                    .iter()
                    .position(|other| std::ptr::eq(other, object))
                    .unwrap_or_default();
                let object_of = |read: u32| {
                    reads
                        .iter()
                        .find(|link| link.view == at && link.read == read)
                        .map(|link| &objects[link.object])
                };
                let source = |column: &ViewColumn| {
                    let source = column.source?;
                    let read = object_of(source.read)?;
                    let name = match &read.def {
                        Def::Table(table) => &table.column(source.column)?.1.name,
                        Def::View(view) => {
                            &view
                                .columns
                                .iter()
                                .find(|column| column.id == source.column)?
                                .name
                        }
                        Def::Enum(_) | Def::Sequence(_) | Def::Routine(_) => return None,
                    };
                    Some(format!("{}.{name}", read.full()))
                };

                json!({
                    "id": id,
                    "schema": def.schema,
                    "name": def.name,
                    "materialized": def.materialized,
                    "note": def.note,
                    "color": color_name(object.color),
                    "query": def.query,
                    "reads": def.reads.iter().map(|read| json!({
                        "name": object_of(read.id).map_or(read.name.clone(), Object::full),
                        "exists": object_of(read.id).is_some(),
                    })).collect::<Vec<_>>(),
                    "columns": def.columns.iter().map(|column| json!({
                        "id": column.id,
                        "name": column.name,
                        "type": column.kind,
                        "from": source(column),
                        "note": column.note,
                    })).collect::<Vec<_>>(),
                })
            }
        };

        if let (Some(view), Value::Object(box_view)) = (view.as_object_mut(), placed(object)) {
            view.extend(box_view);
        }

        // Its detail level, when not full (docs/specs/database-detail-levels.md, item 17)
        let detail = match &object.def {
            Def::Table(table) => table.detail,
            Def::Enum(enumeration) => enumeration.detail,
            Def::View(_) | Def::Sequence(_) | Def::Routine(_) => Detail::Full,
        };

        if let (Some(view), true) = (view.as_object_mut(), detail != Detail::Full) {
            view.insert("detail".to_owned(), json!(detail.name()));
        }

        if let (Some(view), Some(table)) = (view.as_object_mut(), object.table()) {
            routines::table_parts_view(view, table);
        }

        match object.kind() {
            ObjectKind::Table => tables.push(view),
            ObjectKind::Enum => enums.push(view),
            ObjectKind::View => views.push(view),
            ObjectKind::Sequence | ObjectKind::Routine => unreachable!("viewed above"),
        }
    }

    let groups: Vec<Value> = groups
        .iter()
        .map(|(id, group)| {
            let held: Vec<String> = objects
                .iter()
                .filter(|object| matches!(object.kind(), ObjectKind::Table | ObjectKind::View))
                .filter(|object| {
                    object
                        .id
                        .and_then(|id| bricks.get(&id))
                        .is_some_and(|brick| within(group, brick))
                })
                .map(Object::full)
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
                "ignore": link.def.ignore,
            })
        })
        .collect();

    // The page's checks and its problems' counts; the list is check_page's, so a read stays short
    // (docs/specs/database-design-checks.md, item 28)
    let settings = crate::notebook::diagram_of(connection, page.id)?
        .map(|(_, settings, _)| settings)
        .unwrap_or_default();
    let counts = checked_with_pages(connection, page.id)?
        .unwrap_or_default()
        .json(page.id)["counts"]
        .clone();

    Ok(json!({
        "tables": tables,
        "enums": enums,
        "views": views,
        "sequences": sequences,
        "functions": functions,
        "groups": groups,
        "relations": relations,
        "checks": Checks::of(&settings).json(),
        "problems": counts,
    }))
}
