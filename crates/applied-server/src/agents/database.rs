// The agents' tools of the database pages (docs/specs/database-diagram.md, item 19): `read_database`
// gives a page's tables, enums, groups and relations with everything said about them, and
// `edit_database` changes them, tables and columns named rather than numbered, sized and placed by
// applied, so an agent never computes a place.
//
// A call reads the page once, applies its changes in order to what it holds in memory, then writes
// each block and each relation that differs, once: the blocks with the size their definition gives
// (the contracts' database_layout.rs, as the front has it), the relations with their ends on their
// columns' rows. It is one batch and one step of the journal, whatever its size. What is surely a slip
// is told in the answer and refuses nothing (database.rs, marks_of); a change is refused only when it
// cannot be made: a name that is not there, or one already taken, since names are how the tools point.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use applied_contracts::arrow::{ARROW_THIN, HEAD_MANY, HEAD_ONE, ROUTE_ELBOW};
use applied_contracts::brick::{SHAPE_ENUM, SHAPE_FRAME, SHAPE_TABLE};
use applied_contracts::change::{BrickFields, BrickRef};
use applied_contracts::chunk::cell_of;
use applied_contracts::database::{
    Column, Definition, EnumValue, Group, Index, MAX_LINE, MAX_PAIRS, ON_DELETE, Relation, Rule,
    State, Table, TypeDef, TypeWhat, full_name, holds_once, linking_column, named_at,
    read_definition, renamed_word, write_definition, write_table,
};
use applied_contracts::database_layout::{
    Placed, RelationEnd, TableSize, relation_ends, table_size, type_size,
};
use applied_contracts::layout::LayoutBox;
use rusqlite::{Connection, params};
use serde_json::{Map, Value, json};

use super::board::{COLOR_NAMES, color_named, content_bounds, save_changes_json};
use super::journal::{Recorder, brick_difference, record};
use super::{
    Page, Region, ToolError, ToolResult, flag_arg, number_arg, page_of, refuse, required_integer,
    required_text, text_arg,
};
use crate::database::{Database, marks_of, read_database};
use crate::store::arrow_json;

mod arrange;
mod place;

/// The most changes one call holds.
pub const MAX_OPERATIONS: usize = 1_000;

// A table's colour when none is given (blue), an enum's and a group's (violet), a relation's (grey)
const TABLE_COLOR: u8 = 2;
const ENUM_COLOR: u8 = 7;
const GROUP_COLOR: u8 = 7;
const RELATION_COLOR: u8 = 1;

// Two places closer than this are the same: the board keeps 1/32 of a unit
const SAME: f64 = 1.0 / 64.0;

// Why a tie that is not a foreign key has no onDelete
const NOT_ENFORCED: &str =
    "onDelete: a relation that is not enforced has none: no foreign key does it";

// How the ends of a relation are said, from the column that points
const ENDS: [(&str, bool, bool); 4] = [
    ("many to one", true, false),
    ("one to one", false, false),
    ("one to many", false, true),
    ("many to many", true, true),
];

// The page asked for, which must be of the kind
fn database_page(connection: &Connection, args: &Value) -> Result<(Page, Database), ToolError> {
    let page = page_of(connection, required_integer(args, "page")?)?;
    let kind: i64 =
        connection.query_row("SELECT kind FROM page WHERE id = ?1", [page.id], |row| {
            row.get(0)
        })?;

    if kind != crate::notebook::DATABASE {
        return refuse(format!(
            "“{}” is not a database page: make one with create_page, kind \"database\".",
            page.title
        ));
    }

    let found = read_database(connection, page.id)?.unwrap_or_default();

    Ok((page, found))
}

/// read_database_tool
///
/// Args:    connection; args: `{ page, tables? }`: a database page's id, and the names of the tables
///          wanted, all of them when left out
/// Returns: its tables with their columns, its enums, its groups, its relations and its marks, what has
///          its usual value left out
pub fn read_database_tool(connection: &Connection, args: &Value) -> ToolResult {
    let (page, found) = database_page(connection, args)?;
    let model = Model::new(&found);
    let wanted: Option<HashSet<usize>> = match names_arg(args, "tables")? {
        Some(names) => Some(
            names
                .iter()
                .map(|name| model.table_at(&json!(name), "tables"))
                .collect::<Result<_, _>>()?,
        ),
        None => None,
    };
    let shown = |at: usize| wanted.as_ref().is_none_or(|wanted| wanted.contains(&at));
    let region = Region::of(page.region);
    let marks = marks_of(&found);
    let shown_id = |id: i64| model.at_id(id).is_none_or(shown);

    Ok(json!({
        "page": page.id,
        "title": page.title,
        "tables": model.tables.iter().enumerate().filter(|(at, _)| shown(*at)).map(|(_, table)| {
            let mut value = table_view(&table.def);
            value.insert("id".into(), json!(table.id));
            value.insert("color".into(), color_view(table.brick.color));
            value.extend(box_view(&table.brick, &region));

            if let Some(group) = model.group_of(&table.brick) {
                value.insert("group".into(), json!(model.groups[group].brick.text));
            }

            value
        }).collect::<Vec<_>>(),
        "enums": model.types.iter().filter(|one| one.def.is_enum()).map(|one| type_view(one, &region)).collect::<Vec<_>>(),
        "types": model.types.iter().filter(|one| !one.def.is_enum()).map(|one| type_view(one, &region)).collect::<Vec<_>>(),
        "groups": model.groups.iter().map(|group| {
            let mut value = told(&[("name", &group.brick.text), ("purpose", &group.def.purpose)], group.def.state);
            value.insert("tables".into(), model.members(group).iter().map(|at| json!(model.table_name(*at))).collect());
            value
        }).collect::<Vec<_>>(),
        "relations": model.links.iter().filter(|link| shown(link.from) || shown(link.to)).map(|link| {
            let mut value = told(&[("purpose", &link.def.purpose), ("onDelete", &link.def.on_delete)], link.def.state);
            let (from, to) = link.def.drawn();

            if link.def.pairs.len() == 1 {
                value.insert("from".into(), json!(model.column_name(link.from, from)));
                value.insert("to".into(), json!(model.column_name(link.to, to)));
            } else {
                value.insert("from".into(), json!(model.table_name(link.from)));
                value.insert("to".into(), json!(model.table_name(link.to)));
                let (from, to) = (&model.tables[link.from].def, &model.tables[link.to].def);
                value.insert("pairs".into(), link.def.pairs.iter().map(|(a, b)| {
                    json!([plain_name(from, *a), plain_name(to, *b)])
                }).collect());
            }

            if link.def.unenforced {
                value.insert("enforced".into(), json!(false));
            }

            value.insert("ends".into(), json!(ends_name(&link.def)));
            value
        }).collect::<Vec<_>>(),
        "marks": marks.iter().filter(|mark| mark.brick.is_none_or(shown_id)).map(|mark| &mark.text).collect::<Vec<_>>(),
    }))
}

// A column's name, without its table's
fn plain_name(table: &Table, id: u32) -> &str {
    table
        .columns
        .iter()
        .find(|column| column.id == id)
        .map_or("", |column| column.name.as_str())
}

// An enum with its values, or a named type with what it is made of, as the agents read it
fn type_view(one: &Item<TypeDef>, region: &Region) -> Map<String, Value> {
    let def = &one.def;
    let mut texts = vec![
        ("schema", def.schema.as_str()),
        ("name", &def.name),
        ("purpose", &def.purpose),
    ];

    if let TypeWhat::Named { kind, size, check } = &def.what {
        texts.extend([("base", kind.as_str()), ("size", size), ("check", check)]);
    }

    let mut value = told(&texts, def.state);

    if let TypeWhat::Enum(values) = &def.what {
        let values = values.iter().map(|value| {
            if value.purpose.is_empty() {
                json!(value.name)
            } else {
                json!({ "name": value.name, "purpose": value.purpose })
            }
        });
        value.insert("values".into(), values.collect());
    }

    value.extend(box_view(&one.brick, region));
    value
}

// A table as the agents read it: the usual values left out
fn table_view(table: &Table) -> Map<String, Value> {
    let name_of = |id: u32| plain_name(table, id);
    let mut value = told(
        &[
            ("schema", &table.schema),
            ("name", &table.name),
            ("purpose", &table.purpose),
        ],
        table.state,
    );
    value.insert(
        "columns".into(),
        table
            .columns
            .iter()
            .map(|column| {
                let mut value = told(
                    &[
                        ("name", &column.name),
                        ("type", &column.kind),
                        ("size", &column.size),
                        ("default", &column.default),
                        ("check", &column.check),
                        ("purpose", &column.purpose),
                    ],
                    column.state,
                );

                for (name, flag) in [
                    ("key", column.key),
                    ("empty", column.empty),
                    ("unique", column.unique),
                    ("increment", column.increment),
                ] {
                    if flag {
                        value.insert(name.into(), json!(true));
                    }
                }

                Value::Object(value)
            })
            .collect(),
    );

    if !table.indexes.is_empty() {
        value.insert(
            "indexes".into(),
            table
                .indexes
                .iter()
                .map(|index| {
                    let columns: Vec<&str> = index.columns.iter().map(|id| name_of(*id)).collect();
                    let mut value =
                        json!({ "name": index.name, "unique": index.unique, "columns": columns });

                    if !index.condition.is_empty() {
                        value["condition"] = json!(index.condition);
                    }

                    value
                })
                .collect(),
        );
    }

    if !table.rules.is_empty() {
        let rules = table.rules.iter().map(|rule| {
            told(
                &[
                    ("name", &rule.name),
                    ("check", &rule.check),
                    ("purpose", &rule.purpose),
                ],
                State::InPlace,
            )
        });
        value.insert("rules".into(), rules.map(Value::Object).collect());
    }

    value
}

// The texts that say something, and the state when it is not the usual one
fn told(texts: &[(&str, &str)], state: State) -> Map<String, Value> {
    let mut value: Map<String, Value> = texts
        .iter()
        .filter(|(_, text)| !text.is_empty())
        .map(|(name, text)| ((*name).to_owned(), json!(text)))
        .collect();

    if state != State::InPlace {
        value.insert("state".into(), json!(state.name()));
    }

    value
}

fn box_view(brick: &BrickFields, region: &Region) -> Map<String, Value> {
    [
        ("x", brick.x - region.origin.0),
        ("y", brick.y - region.origin.1),
        ("width", brick.width),
        ("height", brick.height),
    ]
    .into_iter()
    .map(|(name, value)| {
        (
            name.to_owned(),
            applied_contracts::numbers::json_number(value),
        )
    })
    .collect()
}

fn color_view(color: u8) -> Value {
    COLOR_NAMES
        .get(usize::from(color))
        .map_or_else(|| json!(color), |name| json!(name))
}

fn ends_name(def: &Relation) -> &'static str {
    ENDS.iter()
        .find(|(_, from, to)| (*from, *to) == (def.from_many, def.to_many))
        .map_or("", |(name, _, _)| name)
}

// A block as the call knows it: its brick's id, None for one it makes, its values as they stand, what
// it is, whether it has a place, and whether the call deletes it
struct Item<T> {
    id: Option<i64>,
    was: Option<BrickFields>,
    brick: BrickFields,
    def: T,
    placed: bool,
    deleted: bool,
}

impl<T> Item<T> {
    fn made(def: T, shape: u8, color: u8) -> Self {
        Self {
            id: None,
            was: None,
            brick: BrickFields {
                width: 1.0,
                height: 1.0,
                shape,
                color,
                hand_sized: true,
                ..empty_brick()
            },
            def,
            placed: false,
            deleted: false,
        }
    }
}

// A relation as the call knows it, its two tables by their places in the model
struct Tie {
    id: Option<i64>,
    was: Option<Value>,
    from: usize,
    to: usize,
    def: Relation,
    deleted: bool,
}

// What the page holds, changed in memory by the call's changes
struct Model {
    level: applied_contracts::database::Level,
    tables: Vec<Item<Table>>,
    // The enums and the named types
    types: Vec<Item<TypeDef>>,
    groups: Vec<Item<Group>>,
    links: Vec<Tie>,
    // The box of all the page holds, what is no part of the database too, for what is added to go
    // below it
    beside: Option<LayoutBox>,
    // The page's other objects, read when all is to be arranged; whether it is
    free: Vec<Free>,
    arranged: bool,
}

// A note, a text, a drawing beside the tables: its box, what holds it
struct Free {
    id: i64,
    was: LayoutBox,
    at: LayoutBox,
    parent: Option<i64>,
    locked: bool,
}

fn empty_brick() -> BrickFields {
    BrickFields {
        x: 0.0,
        y: 0.0,
        width: 1.0,
        height: 1.0,
        fill: 0,
        color: 0,
        border: 0,
        border_width: 0,
        text_px: 0,
        dashed: false,
        text: String::new(),
        text_size: 0,
        align: 0,
        shape: SHAPE_TABLE,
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
        font: 0,
        line_height: 0,
        shadow: 0,
        sizing: 0,
        image_fit: 0,
        dotted: false,
        stroke_color: None,
        parent: BrickRef::None,
        absolute: false,
        clip: false,
        layout_more: String::new(),
        style_more: String::new(),
        definition: String::new(),
        hidden: false,
        name: String::new(),
    }
}

impl Model {
    fn new(found: &Database) -> Self {
        fn items<T: Clone>(blocks: &[crate::database::Block<T>]) -> Vec<Item<T>> {
            blocks
                .iter()
                .map(|block| Item {
                    id: Some(block.id),
                    was: Some(block.brick.clone()),
                    brick: block.brick.clone(),
                    def: block.def.clone(),
                    placed: true,
                    deleted: false,
                })
                .collect()
        }

        let tables = items(&found.tables);
        let at = |id: i64| tables.iter().position(|table| table.id == Some(id));

        Self {
            level: found.level,
            links: found
                .links
                .iter()
                .filter_map(|link| {
                    Some(Tie {
                        id: Some(link.id),
                        was: Some(arrow_json(&link.arrow)),
                        from: at(link.from)?,
                        to: at(link.to)?,
                        def: link.def.clone(),
                        deleted: false,
                    })
                })
                .collect(),
            tables,
            types: items(&found.types),
            groups: items(&found.groups),
            beside: None,
            free: Vec::new(),
            arranged: false,
        }
    }

    fn at_id(&self, id: i64) -> Option<usize> {
        self.tables.iter().position(|table| table.id == Some(id))
    }

    // A table's name, its schema before it when it has one: how the answers and the calls name it
    fn table_name(&self, at: usize) -> String {
        let def = &self.tables[at].def;
        full_name(&def.schema, &def.name)
    }

    // A table by its name, case aside, its schema with it when two have the name, or by its id
    fn table_at(&self, named: &Value, field: &str) -> Result<usize, ToolError> {
        let name = named.as_str().unwrap_or_default();
        let all = |fits: &dyn Fn(usize) -> bool| -> Vec<usize> {
            (0..self.tables.len())
                .filter(|at| !self.tables[*at].deleted && fits(*at))
                .collect()
        };
        let mut found = match named.as_i64() {
            Some(id) => all(&|at| self.tables[at].id == Some(id)),
            None => all(&|at| same(&self.table_name(at), name)),
        };

        if found.is_empty() {
            found = all(&|at| same(&self.tables[at].def.name, name));
        }

        match found.as_slice() {
            [at] => Ok(*at),
            [] => refuse(format!(
                "{field}: there is no table {named} on this page: read_database gives their names"
            )),
            _ => refuse(format!(
                "{field}: several tables are named {named}: say its schema, \"schema.table\", or give the id read_database gives"
            )),
        }
    }

    // A column of a table by its name, case aside
    fn column_at(&self, table: usize, name: &str) -> Result<usize, ToolError> {
        let def = &self.tables[table].def;

        def.columns
            .iter()
            .position(|column| same(&column.name, name))
            .ok_or_else(|| {
                ToolError(format!(
                    "{} has no column \"{name}\"",
                    full_name(&def.schema, &def.name)
                ))
            })
    }

    // "table.column" or "table": the table, and the column when one is named
    fn end_at(&self, named: &str, field: &str) -> Result<(usize, Option<u32>), ToolError> {
        if let Ok(table) = self.table_at(&json!(named), field) {
            return Ok((table, None));
        }

        let Some((table, column)) = named.rsplit_once('.') else {
            return self
                .table_at(&json!(named), field)
                .map(|table| (table, None));
        };
        let table = self.table_at(&json!(table), field)?;
        let column = self.column_at(table, column)?;

        Ok((table, Some(self.tables[table].def.columns[column].id)))
    }

    fn column_name(&self, table: usize, column: u32) -> String {
        let name = plain_name(&self.tables[table].def, column);

        format!("{}.{name}", self.table_name(table))
    }

    // The names of the enums and the named types, one deleted named by nothing
    fn type_names(&self) -> Vec<(&str, &str)> {
        self.types
            .iter()
            .map(|one| match one.deleted {
                true => ("", ""),
                false => (one.def.schema.as_str(), one.def.name.as_str()),
            })
            .collect()
    }

    // An enum, or a named type, by its name
    fn type_at(&self, name: &str, is_enum: bool) -> Result<usize, ToolError> {
        let what = if is_enum { "enum" } else { "named type" };

        named_at(name, &self.type_names())
            .filter(|at| self.types[*at].def.is_enum() == is_enum)
            .ok_or_else(|| {
                ToolError(format!(
                    "there is no {what} \"{name}\" on this page, or two schemas have one: say its schema, \"schema.name\""
                ))
            })
    }

    fn group_at(&self, name: &str) -> Result<usize, ToolError> {
        self.groups
            .iter()
            .position(|group| !group.deleted && same(&group.brick.text, name))
            .ok_or_else(|| ToolError(format!("there is no group \"{name}\" on this page")))
    }

    // The group a block is in, by its frame
    fn group_of(&self, brick: &BrickFields) -> Option<usize> {
        match &brick.parent {
            BrickRef::None => None,
            parent => self
                .groups
                .iter()
                .enumerate()
                .find(|(at, group)| !group.deleted && *parent == group_ref(*at, group))
                .map(|(at, _)| at),
        }
    }

    // The group a frame's id is, if it is one's
    fn group_by_id(&self, id: Option<i64>) -> Option<usize> {
        self.groups
            .iter()
            .position(|group| id.is_some() && group.id == id && !group.deleted)
    }

    fn members(&self, group: &Item<Group>) -> Vec<usize> {
        let Some(at) = self
            .groups
            .iter()
            .position(|other| std::ptr::eq(other, group))
        else {
            return Vec::new();
        };

        (0..self.tables.len())
            .filter(|table| !self.tables[*table].deleted)
            .filter(|table| self.group_of(&self.tables[*table].brick) == Some(at))
            .collect()
    }

    // A table's columns that a relation joins
    fn linked(&self, table: usize) -> Vec<u32> {
        self.links
            .iter()
            .filter(|link| !link.deleted)
            .flat_map(|link| {
                link.def
                    .pairs
                    .iter()
                    .flat_map(|(from, to)| [(link.from, *from), (link.to, *to)])
            })
            .filter(|(at, _)| *at == table)
            .map(|(_, column)| column)
            .collect()
    }

    // Every block's definition written and its size set from it; each table's rows, for the ends
    fn fit(&mut self) -> Vec<TableSize> {
        let sizes: Vec<TableSize> = (0..self.tables.len())
            .map(|at| table_size(&self.tables[at].def, self.level, &self.linked(at)))
            .collect();

        for (table, size) in self.tables.iter_mut().zip(&sizes) {
            table.brick.width = f64::from(size.width);
            table.brick.height = f64::from(size.height);
            table.brick.definition = write_table(&table.def);
        }

        for one in &mut self.types {
            let (width, height) = type_size(&one.def, self.level);
            one.brick.width = f64::from(width);
            one.brick.height = f64::from(height);
            one.brick.definition = write_definition(&Definition::Type(one.def.clone()));
        }

        for group in &mut self.groups {
            // Planned, it is outlined in dashes as a table is; its outline is else the person's
            let state = match read_definition(&group.brick.definition) {
                Some(Definition::Group(was)) => was.state,
                _ => State::InPlace,
            };

            if state != group.def.state {
                group.brick.dashed = group.def.state == State::Planned;
            }

            group.brick.definition = write_definition(&Definition::Group(group.def.clone()));
        }

        sizes
    }
}

// How a block names its group's frame: its id, or the reference the call makes it under
fn group_ref(at: usize, group: &Item<Group>) -> BrickRef {
    match group.id {
        Some(id) => BrickRef::Id(id as u64),
        None => BrickRef::Ref(format!("g{at}")),
    }
}

fn same(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.trim().to_lowercase()
}

/// edit_database_tool
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, changes }` (mcp.rs has
///          the schema): each change made in order, a column's `references` once all are
/// Returns: how many of each were added, changed and deleted, and the page's marks as they are now; one
///          step of the journal
pub fn edit_database_tool(connection: &Connection, args: &Value) -> ToolResult {
    let (page, found) = database_page(connection, args)?;
    let region = Region::of(page.region);
    let Some(changes) = args.get("changes").and_then(Value::as_array) else {
        return refuse("changes: not a list");
    };

    if changes.is_empty() || changes.len() > MAX_OPERATIONS {
        return refuse(format!("changes: 1 to {MAX_OPERATIONS} of them"));
    }

    let mut model = Model::new(&found);
    model.beside = content_bounds(connection, &region)?.map(|(x, y, right, bottom)| LayoutBox {
        x,
        y,
        width: right - x,
        height: bottom - y,
    });
    let mut later = Vec::new();

    for (i, change) in changes.iter().enumerate() {
        apply(connection, &mut model, &region, change, &mut later)
            .map_err(|error| ToolError(format!("changes[{i}]: {}", error.0)))?;
    }

    // Relations between tables of one call, whatever the order they are given in
    for reference in later {
        reference.relate(&mut model)?;
    }

    write(connection, &page, &region, model)
}

// A column's `references`, made a relation once every table of the call is there
struct Reference {
    table: usize,
    column: u32,
    to: String,
    on_delete: String,
    unenforced: bool,
}

impl Reference {
    fn relate(self, model: &mut Model) -> Result<(), ToolError> {
        let (to, key) = model.end_at(&self.to, "references")?;
        let key = key_of(model, to, key)?;
        let link = Relation {
            pairs: vec![(self.column, key)],
            from_many: true,
            on_delete: self.on_delete,
            unenforced: self.unenforced,
            ..Relation::default()
        };

        relate(model, self.table, to, link)
    }
}

// The column a relation goes to: the one named, else the table's primary key, which one column alone
// cannot point at when it is of several
fn key_of(model: &Model, table: usize, column: Option<u32>) -> Result<u32, ToolError> {
    if let Some(column) = column {
        return Ok(column);
    }

    let def = &model.tables[table].def;
    let keys: Vec<&Column> = def.columns.iter().filter(|column| column.key).collect();

    match keys.as_slice() {
        [key] => Ok(key.id),
        [] => refuse(format!(
            "{} has no primary key to go to: name one of its columns, \"{}.column\"",
            def.name, def.name
        )),
        _ => refuse(format!(
            "the primary key of {} is of several columns ({}): use relate with \"pairs\", or name one of them, \"{}.column\"",
            def.name,
            keys.iter()
                .map(|key| key.name.as_str())
                .collect::<Vec<_>>()
                .join(", "),
            def.name
        )),
    }
}

// The pairs of columns a change names, [["tenant_id", "tenant_id"], ["role_id", "id"]], none when it
// says nothing of them
fn pairs_arg(
    model: &Model,
    (from, to): (usize, usize),
    given: &Value,
) -> Result<Option<Vec<(u32, u32)>>, ToolError> {
    let Some(value) = given.get("pairs") else {
        return Ok(None);
    };
    let list = value.as_array().map_or(&[][..], Vec::as_slice);

    if list.is_empty() || list.len() > MAX_PAIRS {
        return refuse(format!(
            "pairs: 1 to {MAX_PAIRS} of them, each [\"the column that points\", \"the one pointed at\"]"
        ));
    }

    let mut pairs: Vec<(u32, u32)> = Vec::new();

    for pair in list {
        let names = pair.as_array().map_or(&[][..], Vec::as_slice);
        let [Value::String(a), Value::String(b)] = names else {
            return refuse("pairs: each is two names, [\"role_id\", \"id\"]");
        };
        let id = |table: usize, name: &str| {
            model
                .column_at(table, name)
                .map(|at| model.tables[table].def.columns[at].id)
        };
        let (a, b) = (id(from, a)?, id(to, b)?);

        if pairs.iter().any(|pair| pair.0 == a || pair.1 == b) {
            return refuse("pairs: a column is there once on each side");
        }

        pairs.push((a, b));
    }

    Ok(Some(pairs))
}

// Refused: columns that point at themselves, and what another relation says already (`but` aside)
fn free_pairs(
    model: &Model,
    (from, to): (usize, usize),
    pairs: &[(u32, u32)],
    but: Option<usize>,
) -> Result<(), ToolError> {
    let (a, b) = pairs.last().copied().unwrap_or_default();

    if from == to && pairs.iter().all(|(a, b)| a == b) {
        return refuse(format!(
            "{} cannot point at itself",
            model.column_name(from, a)
        ));
    }

    let taken = model.links.iter().enumerate().any(|(at, link)| {
        !link.deleted
            && Some(at) != but
            && (link.from, link.to) == (from, to)
            && link.def.pairs.len() == pairs.len()
            && link.def.pairs.iter().all(|pair| pairs.contains(pair))
    });

    if taken {
        return refuse(format!(
            "{} points at {} already: change it with update_relation",
            model.column_name(from, a),
            model.column_name(to, b)
        ));
    }

    Ok(())
}

// A relation added to the model, its columns typed as those they point at when they have no type yet
fn relate(model: &mut Model, from: usize, to: usize, mut def: Relation) -> Result<(), ToolError> {
    free_pairs(model, (from, to), &def.pairs, None)?;
    type_pairs(model, (from, to), &def.pairs);

    // Columns that hold their values once at most point from one row at most
    let pointing: Vec<u32> = def.pairs.iter().map(|pair| pair.0).collect();

    if !def.to_many && holds_once(&model.tables[from].def, &pointing) {
        def.from_many = false;
    }

    model.links.push(Tie {
        id: None,
        was: None,
        from,
        to,
        def,
        deleted: false,
    });

    Ok(())
}

// The columns that point, without a type yet, given that of the column each points at
fn type_pairs(model: &mut Model, (from, to): (usize, usize), pairs: &[(u32, u32)]) {
    for (pointing, pointed) in pairs {
        let key = model.tables[to]
            .def
            .columns
            .iter()
            .find(|column| column.id == *pointed)
            .cloned()
            .unwrap_or_default();
        let typed = linking_column(&model.tables[to].def, &key, &[]);

        for column in &mut model.tables[from].def.columns {
            if column.id == *pointing && column.kind.is_empty() {
                column.kind.clone_from(&typed.kind);
                column.size.clone_from(&typed.size);
            }
        }
    }
}

// One change of the call
fn apply(
    connection: &Connection,
    model: &mut Model,
    region: &Region,
    change: &Value,
    later: &mut Vec<Reference>,
) -> Result<(), ToolError> {
    let op = required_text(change, "op")?;

    match op.as_str() {
        "add_table" => {
            let name = name_arg(change, "name")?;
            let schema = schema_arg(change)?.unwrap_or_default();
            free_table(model, (&schema, &name), None)?;
            let mut item = Item::made(
                Table {
                    schema,
                    name,
                    next: 1,
                    ..Table::default()
                },
                SHAPE_TABLE,
                TABLE_COLOR,
            );
            let at = model.tables.len();

            for (i, column) in list_arg(change, "columns")?.iter().enumerate() {
                let within = |error: ToolError| ToolError(format!("columns[{i}]: {}", error.0));
                add_column(&mut item.def, at, column, None, later).map_err(within)?;
            }

            set_table(connection, &mut item, change)?;
            set_place(&mut item, region, change)?;
            model.tables.push(item);
            join_group(model, at, change)
        }
        "update_table" => {
            let at = model.table_at(change.get("table").unwrap_or(&Value::Null), "table")?;

            let (was_schema, was) = {
                let def = &model.tables[at].def;
                (def.schema.clone(), def.name.clone())
            };
            let (schema, name) = called_arg(change, (was_schema, was))?;
            free_table(model, (&schema, &name), Some(at))?;
            (model.tables[at].def.schema, model.tables[at].def.name) = (schema, name);

            unlocked(&model.tables[at])?;
            set_table(connection, &mut model.tables[at], change)?;
            set_place(&mut model.tables[at], region, change)?;
            join_group(model, at, change)
        }
        "delete_table" => {
            let at = model.table_at(change.get("table").unwrap_or(&Value::Null), "table")?;
            unlocked(&model.tables[at])?;
            model.tables[at].deleted = true;
            drop_links(model, |link| link.from == at || link.to == at);
            later.retain(|reference| reference.table != at);
            Ok(())
        }
        "add_column" => {
            let at = model.table_at(change.get("table").unwrap_or(&Value::Null), "table")?;
            unlocked(&model.tables[at])?;
            let after = place_after(model, at, change)?;
            add_column(&mut model.tables[at].def, at, change, after, later)
        }
        "update_column" => {
            let (at, column) = column_arg(model, change)?;
            let after = place_after(model, at, change)?;
            let def = &mut model.tables[at].def;

            if let Some(name) = text_arg(change, "name")? {
                let name = checked_name(&name, "name")?;
                free_column(def, &name, Some(def.columns[column].id))?;
                def.columns[column].name = name;
            }

            set_column(&mut def.columns[column], change)?;
            let id = def.columns[column].id;

            if let Some(after) = after {
                let moved = def.columns.remove(column);
                let to = if after > column { after - 1 } else { after };
                def.columns.insert(to, moved);
            }

            reference_of(change, at, id, later)
        }
        "delete_column" => {
            let (at, column) = column_arg(model, change)?;
            let def = &mut model.tables[at].def;
            let id = def.columns.remove(column).id;

            for index in &mut def.indexes {
                index.columns.retain(|other| *other != id);
            }

            def.indexes.retain(|index| !index.columns.is_empty());
            // A relation of several pairs goes whole, as the database drops the constraint: what is left
            // of it would say something else
            drop_links(model, |link| {
                link.def
                    .pairs
                    .iter()
                    .any(|(from, to)| (link.from, *from) == (at, id) || (link.to, *to) == (at, id))
            });
            later.retain(|reference| (reference.table, reference.column) != (at, id));
            Ok(())
        }
        "add_enum" | "add_type" => {
            let is_enum = op == "add_enum";
            let name = name_arg(change, "name")?;
            let schema = schema_arg(change)?.unwrap_or_default();
            free_type(model, (&schema, &name), None)?;
            let def = TypeDef {
                schema,
                name,
                purpose: String::new(),
                state: State::InPlace,
                what: if is_enum {
                    TypeWhat::Enum(Vec::new())
                } else {
                    TypeWhat::Named {
                        kind: String::new(),
                        size: String::new(),
                        check: String::new(),
                    }
                },
            };
            let mut item = Item::made(def, SHAPE_ENUM, ENUM_COLOR);
            set_type(&mut item.def, change)?;
            set_place(&mut item, region, change)?;
            model.types.push(item);
            Ok(())
        }
        "update_enum" | "update_type" => {
            let at = type_arg(model, &op, change)?;
            let was = &model.types[at].def;
            let (schema, name) = called_arg(change, (was.schema.clone(), was.name.clone()))?;
            free_type(model, (&schema, &name), Some(at))?;
            rename_type(model, at, schema, name);
            set_type(&mut model.types[at].def, change)?;
            set_place(&mut model.types[at], region, change)
        }
        "delete_enum" | "delete_type" => {
            let at = type_arg(model, &op, change)?;
            model.types[at].deleted = true;
            Ok(())
        }
        "add_group" => {
            let name = name_arg(change, "name")?;

            if model.group_at(&name).is_ok() {
                return refuse(format!(
                    "there is a group {name} already: change it with update_group"
                ));
            }

            let mut item = Item::made(Group::default(), SHAPE_FRAME, GROUP_COLOR);
            item.brick.text = name;
            item.brick.border = 1;
            item.brick.text_size = 1;
            model.groups.push(item);
            set_group(connection, model, model.groups.len() - 1, change)
        }
        "update_group" => {
            let at = model.group_at(&required_text(change, "group")?)?;
            unlocked(&model.groups[at])?;

            if let Some(name) = text_arg(change, "name")? {
                let name = checked_name(&name, "name")?;

                if model.group_at(&name).is_ok_and(|other| other != at) {
                    return refuse(format!("there is a group {name} already"));
                }

                model.groups[at].brick.text = name;
            }

            set_group(connection, model, at, change)
        }
        "delete_group" => {
            let at = model.group_at(&required_text(change, "group")?)?;
            unlocked(&model.groups[at])?;

            // Its tables stay where they are, in no group
            for table in model.members(&model.groups[at]) {
                model.tables[table].brick.parent = BrickRef::None;
            }

            model.groups[at].deleted = true;
            Ok(())
        }
        "relate" => {
            let (from, column) = model.end_at(&required_text(change, "from")?, "from")?;
            let (to, key) = model.end_at(&required_text(change, "to")?, "to")?;
            unlocked(&model.tables[from])?;
            let pairs = match pairs_arg(model, (from, to), change)? {
                Some(_) if column.is_some() || key.is_some() => {
                    return refuse("pairs: from and to then name the tables alone");
                }
                Some(pairs) => pairs,
                None => {
                    let key = key_of(model, to, key)?;
                    let column = match column {
                        Some(column) => column,
                        None => link_column(model, from, to, key)?,
                    };
                    vec![(column, key)]
                }
            };
            let mut def = Relation {
                pairs,
                from_many: true,
                ..Relation::default()
            };
            set_relation(&mut def, change)?;
            relate(model, from, to, def)?;

            // Said, the ends are as they are said
            if let (Some(_), Some(link)) = (text_arg(change, "ends")?, model.links.last_mut()) {
                set_relation(&mut link.def, change)?;
            }

            Ok(())
        }
        "update_relation" => {
            let at = relation_arg(model, change)?;
            let tables = (model.links[at].from, model.links[at].to);

            if let Some(pairs) = pairs_arg(model, tables, change)? {
                unlocked(&model.tables[tables.0])?;
                free_pairs(model, tables, &pairs, Some(at))?;
                type_pairs(model, tables, &pairs);
                model.links[at].def.pairs = pairs;
            }

            set_relation(&mut model.links[at].def, change)
        }
        "unrelate" => {
            let at = relation_arg(model, change)?;
            model.links[at].deleted = true;
            Ok(())
        }
        "arrange" => {
            model.arranged = true;
            Ok(())
        }
        other => refuse(format!("op: \"{other}\" is none of the changes")),
    }
}

// The column a relation makes when it leaves a whole table: numbered, at the table's end
fn link_column(model: &mut Model, from: usize, to: usize, key: u32) -> Result<u32, ToolError> {
    let target = &model.tables[to].def;
    let key = target
        .columns
        .iter()
        .find(|column| column.id == key)
        .cloned()
        .unwrap_or_default();
    let taken: Vec<&str> = model.tables[from]
        .def
        .columns
        .iter()
        .map(|column| column.name.as_str())
        .collect();
    let mut column = linking_column(target, &key, &taken);
    let def = &mut model.tables[from].def;
    column.id = def.next;
    def.next += 1;
    def.columns.push(column);

    Ok(def.next - 1)
}

fn drop_links(model: &mut Model, gone: impl Fn(&Tie) -> bool) {
    for link in &mut model.links {
        if gone(link) {
            link.deleted = true;
        }
    }
}

fn unlocked<T>(item: &Item<T>) -> Result<(), ToolError> {
    if item.brick.locked {
        return refuse("the person locked it: leave it as it is, or ask them");
    }

    Ok(())
}

// The schema a change says, "" for none
fn schema_arg(given: &Value) -> Result<Option<String>, ToolError> {
    match line_arg(given, "schema")? {
        Some(schema) if schema.chars().count() > MAX_LINE => {
            refuse(format!("schema: {MAX_LINE} characters at most"))
        }
        schema => Ok(schema),
    }
}

// The schema and the name of something changed: those the change says, else those it had
fn called_arg(
    given: &Value,
    (schema, name): (String, String),
) -> Result<(String, String), ToolError> {
    let name = match text_arg(given, "name")? {
        Some(name) => checked_name(&name, "name")?,
        None => name,
    };

    Ok((schema_arg(given)?.unwrap_or(schema), name))
}

// Refused: a name the page has already for a table (`but` aside), in the same schema
fn free_table(
    model: &Model,
    (schema, name): (&str, &str),
    but: Option<usize>,
) -> Result<(), ToolError> {
    let name = full_name(schema, name);

    if (0..model.tables.len()).any(|at| {
        !model.tables[at].deleted && Some(at) != but && same(&model.table_name(at), &name)
    }) {
        return refuse(format!(
            "there is a table {name} already: change it with update_table, add_column and update_column"
        ));
    }

    Ok(())
}

fn free_column(table: &Table, name: &str, but: Option<u32>) -> Result<(), ToolError> {
    if table
        .columns
        .iter()
        .any(|column| Some(column.id) != but && same(&column.name, name))
    {
        return refuse(format!("{} has a column {name} already", table.name));
    }

    Ok(())
}

fn add_column(
    table: &mut Table,
    at: usize,
    given: &Value,
    after: Option<usize>,
    later: &mut Vec<Reference>,
) -> Result<(), ToolError> {
    let name = name_arg(given, "name")?;
    free_column(table, &name, None)?;
    let mut column = Column {
        id: table.next,
        name,
        ..Column::default()
    };
    set_column(&mut column, given)?;
    table.next += 1;
    let id = column.id;
    table
        .columns
        .insert(after.unwrap_or(table.columns.len()), column);

    reference_of(given, at, id, later)
}

fn reference_of(
    given: &Value,
    table: usize,
    column: u32,
    later: &mut Vec<Reference>,
) -> Result<(), ToolError> {
    if let Some(to) = text_arg(given, "references")? {
        let unenforced = flag_arg(given, "enforced")? == Some(false);
        let on_delete = on_delete_arg(given)?.unwrap_or_default();

        if unenforced && !on_delete.is_empty() {
            return refuse(NOT_ENFORCED);
        }

        later.push(Reference {
            table,
            column,
            to,
            on_delete,
            unenforced,
        });
    }

    Ok(())
}

// Where a column goes: after the one named, "" for the first place, None when nothing is said
fn place_after(model: &Model, table: usize, given: &Value) -> Result<Option<usize>, ToolError> {
    match text_arg(given, "after")? {
        None => Ok(None),
        Some(name) if name.is_empty() => Ok(Some(0)),
        Some(name) => Ok(Some(model.column_at(table, &name)? + 1)),
    }
}

fn column_arg(model: &Model, change: &Value) -> Result<(usize, usize), ToolError> {
    let at = model.table_at(change.get("table").unwrap_or(&Value::Null), "table")?;
    unlocked(&model.tables[at])?;

    Ok((at, model.column_at(at, &required_text(change, "column")?)?))
}

fn relation_arg(model: &Model, change: &Value) -> Result<usize, ToolError> {
    let (from_text, to_text) = (required_text(change, "from")?, required_text(change, "to")?);
    let from = model.end_at(&from_text, "from")?;
    let to = model.end_at(&to_text, "to")?;
    let fits = |link: &Tie| {
        (from.0, to.0) == (link.from, link.to)
            && link.def.pairs.iter().any(|(a, b)| {
                from.1.is_none_or(|named| named == *a) && to.1.is_none_or(|named| named == *b)
            })
    };
    let found: Vec<usize> = (0..model.links.len())
        .filter(|at| {
            let link = &model.links[*at];
            !link.deleted && fits(link)
        })
        .collect();

    match found.as_slice() {
        [at] => Ok(*at),
        [] => refuse(format!("no relation goes from {from_text} to {to_text}")),
        _ => refuse(format!(
            "several relations go from {from_text} to {to_text}: name their columns"
        )),
    }
}

fn set_table(
    connection: &Connection,
    item: &mut Item<Table>,
    given: &Value,
) -> Result<(), ToolError> {
    set_text(&mut item.def.purpose, given, "purpose")?;
    set_state(&mut item.def.state, given)?;

    if let Some(color) = text_arg(given, "color")? {
        item.brick.color = color_named(connection, &color)?;
    }

    if given.get("indexes").is_some_and(|list| !list.is_null()) {
        let table = &item.def;
        let indexes = list_arg(given, "indexes")?
            .iter()
            .map(|index| {
                let names = names_arg(index, "columns")?.unwrap_or_default();

                if names.is_empty() {
                    return refuse("indexes: an index names its columns");
                }

                let columns = names
                    .iter()
                    .map(|name| {
                        table
                            .columns
                            .iter()
                            .find(|column| same(&column.name, name))
                            .map(|column| column.id)
                            .ok_or_else(|| {
                                ToolError(format!(
                                    "indexes: {} has no column \"{name}\"",
                                    table.name
                                ))
                            })
                    })
                    .collect::<Result<Vec<_>, _>>()?;

                Ok(Index {
                    name: line_arg(index, "name")?.unwrap_or_default(),
                    unique: flag_arg(index, "unique")?.unwrap_or(false),
                    columns,
                    condition: text_arg(index, "condition")?
                        .unwrap_or_default()
                        .trim()
                        .to_owned(),
                })
            })
            .collect::<Result<Vec<_>, ToolError>>()?;
        item.def.indexes = indexes;
    }

    if given.get("rules").is_some_and(|list| !list.is_null()) {
        item.def.rules = list_arg(given, "rules")?
            .iter()
            .map(|given| {
                let mut rule = Rule {
                    name: line_arg(given, "name")?.unwrap_or_default(),
                    ..Rule::default()
                };
                set_text(&mut rule.check, given, "check")?;
                set_text(&mut rule.purpose, given, "purpose")?;

                if rule.check.is_empty() {
                    return refuse("rules: a rule says its check, the condition every row keeps");
                }

                Ok(rule)
            })
            .collect::<Result<_, ToolError>>()?;
    }

    Ok(())
}

fn set_column(column: &mut Column, given: &Value) -> Result<(), ToolError> {
    if let Some(kind) = line_arg(given, "type")? {
        set_kind(&mut column.kind, &mut column.size, kind);
    }

    for (text, field) in [
        (&mut column.size, "size"),
        (&mut column.default, "default"),
        (&mut column.check, "check"),
    ] {
        if let Some(given) = size_arg(given, field)? {
            *text = given;
        }
    }

    for (flag, field) in [
        (&mut column.key, "key"),
        (&mut column.empty, "empty"),
        (&mut column.unique, "unique"),
        (&mut column.increment, "increment"),
    ] {
        if let Some(given) = flag_arg(given, field)? {
            *flag = given;
        }
    }

    set_text(&mut column.purpose, given, "purpose")?;
    set_state(&mut column.state, given)
}

// The enum or the named type an update or a deletion is of
fn type_arg(model: &Model, op: &str, change: &Value) -> Result<usize, ToolError> {
    let is_enum = op.ends_with("enum");
    let field = if is_enum { "enum" } else { "type" };
    let at = model.type_at(&required_text(change, field)?, is_enum)?;
    unlocked(&model.types[at])?;

    Ok(at)
}

// Refused: a name an enum or a named type of the page has already (`but` aside), in the same schema: a
// column's type could then be either
fn free_type(
    model: &Model,
    (schema, name): (&str, &str),
    but: Option<usize>,
) -> Result<(), ToolError> {
    let wanted = full_name(schema, name);
    let taken = model.types.iter().enumerate().find(|(at, one)| {
        !one.deleted
            && Some(*at) != but
            && same(&full_name(&one.def.schema, &one.def.name), &wanted)
    });

    match taken {
        Some((_, one)) if one.def.is_enum() => refuse(format!(
            "there is an enum {wanted} already: change it with update_enum"
        )),
        Some(_) => refuse(format!(
            "there is a named type {wanted} already: change it with update_type"
        )),
        None => Ok(()),
    }
}

fn lent(names: &[(String, String)]) -> Vec<(&str, &str)> {
    names
        .iter()
        .map(|(schema, name)| (schema.as_str(), name.as_str()))
        .collect()
}

// An enum or a named type called otherwise: the columns, and the named types, of it follow its name
fn rename_type(model: &mut Model, at: usize, schema: String, name: String) {
    let owned = |model: &Model| -> Vec<(String, String)> {
        let own = |(schema, name): (&str, &str)| (schema.to_owned(), name.to_owned());
        model.type_names().into_iter().map(own).collect()
    };
    let before = owned(model);
    (model.types[at].def.schema, model.types[at].def.name) = (schema, name);
    let after = owned(model);

    if before == after {
        return;
    }

    let (before, after) = (lent(&before), lent(&after));
    let words = model
        .tables
        .iter_mut()
        .flat_map(|table| table.def.columns.iter_mut().map(|column| &mut column.kind))
        .chain(
            model
                .types
                .iter_mut()
                .filter_map(|one| match &mut one.def.what {
                    TypeWhat::Named { kind, .. } => Some(kind),
                    TypeWhat::Enum(_) => None,
                }),
        );

    for word in words {
        if let Some(now) = renamed_word(word, at, &before, &after) {
            *word = now;
        }
    }
}

fn set_type(def: &mut TypeDef, given: &Value) -> Result<(), ToolError> {
    set_text(&mut def.purpose, given, "purpose")?;
    set_state(&mut def.state, given)?;

    match &mut def.what {
        TypeWhat::Named { kind, size, check } => {
            if let Some(base) = line_arg(given, "base")? {
                set_kind(kind, size, base);
            }

            if let Some(given) = size_arg(given, "size")? {
                *size = given;
            }

            set_text(check, given, "check")
        }
        TypeWhat::Enum(values) => {
            if given.get("values").is_some_and(|list| !list.is_null()) {
                *values = list_arg(given, "values")?
                    .iter()
                    .map(|value| match value {
                        Value::String(name) => Ok(EnumValue {
                            name: checked_name(name, "values")?,
                            purpose: String::new(),
                        }),
                        value => {
                            let mut purpose = String::new();
                            set_text(&mut purpose, value, "purpose")?;
                            Ok(EnumValue {
                                name: name_arg(value, "name")?,
                                purpose,
                            })
                        }
                    })
                    .collect::<Result<_, ToolError>>()?;
            }

            Ok(())
        }
    }
}

// "varchar(80)" is a type and its length
fn set_kind(kind: &mut String, size: &mut String, given: String) {
    match given
        .strip_suffix(')')
        .and_then(|given| given.split_once('('))
    {
        Some((name, length)) => {
            *kind = name.trim().to_owned();
            *size = length.trim().to_owned();
        }
        None => *kind = given,
    }
}

// A text of one line that may be given as a number
fn size_arg(given: &Value, field: &str) -> Result<Option<String>, ToolError> {
    match given.get(field) {
        Some(Value::Number(number)) => Ok(Some(number.to_string())),
        _ => line_arg(given, field),
    }
}

fn set_group(
    connection: &Connection,
    model: &mut Model,
    at: usize,
    given: &Value,
) -> Result<(), ToolError> {
    set_text(&mut model.groups[at].def.purpose, given, "purpose")?;
    set_state(&mut model.groups[at].def.state, given)?;

    if let Some(color) = text_arg(given, "color")? {
        model.groups[at].brick.color = color_named(connection, &color)?;
    }

    // Its tint is its colour's own, the fills and the colours being in the same order
    let color = model.groups[at].brick.color;
    model.groups[at].brick.fill = if color < 8 { color } else { 0 };

    if let Some(names) = names_arg(given, "tables")? {
        let wanted = names
            .iter()
            .map(|name| model.table_at(&json!(name), "tables"))
            .collect::<Result<BTreeSet<_>, _>>()?;

        for table in model.members(&model.groups[at]) {
            if !wanted.contains(&table) {
                model.tables[table].brick.parent = BrickRef::None;
            }
        }

        let frame = group_ref(at, &model.groups[at]);

        for table in wanted {
            model.tables[table].brick.parent = frame.clone();
        }
    }

    Ok(())
}

// A table's `group`: the one it joins, "" for none
fn join_group(model: &mut Model, at: usize, given: &Value) -> Result<(), ToolError> {
    match text_arg(given, "group")? {
        None => {}
        Some(name) if name.is_empty() => model.tables[at].brick.parent = BrickRef::None,
        Some(name) => {
            let group = model.group_at(&name)?;
            model.tables[at].brick.parent = group_ref(group, &model.groups[group]);
        }
    }

    Ok(())
}

fn set_relation(def: &mut Relation, given: &Value) -> Result<(), ToolError> {
    if let Some(ends) = text_arg(given, "ends")? {
        let Some((_, from, to)) = ENDS.iter().find(|(name, _, _)| *name == ends) else {
            return refuse(format!(
                "ends: one of {}",
                ENDS.map(|(name, _, _)| name).join(", ")
            ));
        };
        (def.from_many, def.to_many) = (*from, *to);
    }

    if let Some(enforced) = flag_arg(given, "enforced")? {
        def.unenforced = !enforced;

        if def.unenforced {
            def.on_delete = String::new();
        }
    }

    if let Some(on_delete) = on_delete_arg(given)? {
        if def.unenforced && !on_delete.is_empty() {
            return refuse(NOT_ENFORCED);
        }

        def.on_delete = on_delete;
    }

    set_text(&mut def.purpose, given, "purpose")?;
    set_state(&mut def.state, given)
}

fn on_delete_arg(given: &Value) -> Result<Option<String>, ToolError> {
    match text_arg(given, "onDelete")? {
        Some(action) if !ON_DELETE.contains(&action.as_str()) => refuse(format!(
            "onDelete: one of {}, or \"\" for none said",
            ON_DELETE[1..].join(", ")
        )),
        action => Ok(action),
    }
}

fn set_place<T>(item: &mut Item<T>, region: &Region, given: &Value) -> Result<(), ToolError> {
    match (number_arg(given, "x")?, number_arg(given, "y")?) {
        (Some(x), Some(y)) => {
            (item.brick.x, item.brick.y) = (region.origin.0 + x, region.origin.1 + y);
            item.placed = true;
        }
        (None, None) => {}
        _ => return refuse("x and y: give both, or neither (applied then finds a place)"),
    }

    Ok(())
}

fn set_state(state: &mut State, given: &Value) -> Result<(), ToolError> {
    if let Some(name) = text_arg(given, "state")? {
        *state = State::named(&name)
            .ok_or_else(|| ToolError("state: one of inPlace, planned, remove".into()))?;
    }

    Ok(())
}

fn set_text(text: &mut String, given: &Value, field: &str) -> Result<(), ToolError> {
    if let Some(given) = text_arg(given, field)? {
        *text = given.trim().to_owned();
    }

    Ok(())
}

// A text of one line: its breaks are spaces
fn line_arg(given: &Value, field: &str) -> Result<Option<String>, ToolError> {
    Ok(text_arg(given, field)?.map(|text| text.split_whitespace().collect::<Vec<_>>().join(" ")))
}

fn checked_name(name: &str, field: &str) -> Result<String, ToolError> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");

    if name.is_empty() || name.chars().count() > MAX_LINE {
        return refuse(format!("{field}: 1 to {} characters", MAX_LINE));
    }

    Ok(name)
}

fn name_arg(given: &Value, field: &str) -> Result<String, ToolError> {
    checked_name(&required_text(given, field)?, field)
}

fn list_arg<'a>(given: &'a Value, field: &str) -> Result<&'a [Value], ToolError> {
    match given.get(field) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(list)) => Ok(list),
        Some(_) => refuse(format!("{field}: not a list")),
    }
}

fn names_arg(given: &Value, field: &str) -> Result<Option<Vec<String>>, ToolError> {
    match given.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(_) => list_arg(given, field)?
            .iter()
            .map(|name| {
                name.as_str()
                    .map(str::to_owned)
                    .ok_or_else(|| ToolError(format!("{field}: not a list of names")))
            })
            .collect::<Result<_, _>>()
            .map(Some),
    }
}

// What the call did, counted by kind
#[derive(Default)]
struct Counts(BTreeMap<&'static str, usize>);

impl Counts {
    fn add(&mut self, what: &'static str) {
        *self.0.entry(what).or_default() += 1;
    }
}

// The model written: what differs alone, in one batch, one step of the journal
fn write(connection: &Connection, page: &Page, region: &Region, mut model: Model) -> ToolResult {
    let sizes = model.fit();
    let moved = if model.arranged {
        model.free = free_objects(connection, region)?;
        place::place_again(&mut model, &sizes, region);
        Vec::new()
    } else {
        place::place(&mut model, &sizes, region)
    };
    let (mut added, mut changed, mut deleted) =
        (Counts::default(), Counts::default(), Counts::default());
    let mut changes = Vec::new();
    // The tables whose relations' ends are to be set again
    let mut shaken: HashSet<usize> = HashSet::new();

    // The relations deleted first, so that no table goes with one still on it
    for link in model.links.iter().filter(|link| link.deleted) {
        if let Some(id) = link.id {
            changes.push(json!({ "kind": "arrow", "op": "delete", "id": id }));
            deleted.add("relations");
        }
    }

    for (at, group) in model.groups.iter().enumerate() {
        write_item(
            group,
            &format!("g{at}"),
            "groups",
            &mut changes,
            (&mut added, &mut changed),
        );
    }

    for (at, table) in model.tables.iter().enumerate() {
        if write_item(
            table,
            &format!("t{at}"),
            "tables",
            &mut changes,
            (&mut added, &mut changed),
        ) {
            shaken.insert(at);
        }
    }

    for (at, one) in model.types.iter().enumerate() {
        write_item(
            one,
            &format!("e{at}"),
            type_word(one),
            &mut changes,
            (&mut added, &mut changed),
        );
    }

    for (at, link) in model
        .links
        .iter()
        .enumerate()
        .filter(|(_, link)| !link.deleted)
    {
        let (from, to) = link.def.drawn();
        let ends = relation_ends(
            placed(&model.tables[link.from].brick, &sizes[link.from], from),
            placed(&model.tables[link.to].brick, &sizes[link.to], to),
        );
        let fields = relation_fields(&model, link, ends);

        match (link.id, &link.was) {
            (Some(id), Some(was)) => {
                let told = was.get("definition") != fields.get("definition");

                if told || shaken.contains(&link.from) || shaken.contains(&link.to) {
                    let fields = arrow_difference(was, &fields);

                    if !fields.is_empty() {
                        changes.push(
                            json!({ "kind": "arrow", "op": "update", "id": id, "fields": fields }),
                        );
                    }
                }

                if told {
                    changed.add("relations");
                }
            }
            _ => {
                changes.push(json!({ "kind": "arrow", "op": "create", "ref": format!("r{at}"), "arrow": fields }));
                added.add("relations");
            }
        }
    }

    for (what, id) in model
        .tables
        .iter()
        .filter(|item| item.deleted)
        .map(|item| ("tables", item.id))
        .chain(
            model
                .types
                .iter()
                .filter(|item| item.deleted)
                .map(|item| (type_word(item), item.id)),
        )
        .chain(
            model
                .groups
                .iter()
                .filter(|item| item.deleted)
                .map(|item| ("groups", item.id)),
        )
    {
        if let Some(id) = id {
            changes.push(json!({ "op": "delete", "id": id }));
            deleted.add(what);
        }
    }

    for (id, (x, y)) in moved_free(&model.free) {
        changes.push(json!({ "op": "update", "id": id, "fields": { "x": x, "y": y } }));
    }

    // A frame deleted lets go of what else it held, a note put there by the person
    for group in model.groups.iter().filter(|group| group.deleted) {
        let Some(id) = group.id else { continue };
        let held: Vec<i64> = connection
            .prepare_cached(
                "SELECT id FROM brick WHERE parent = ?1 AND definition = '' ORDER BY id",
            )?
            .query_map([id], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        changes.splice(
            0..0,
            held.iter().map(
                |held| json!({ "op": "update", "id": held, "fields": { "parent": null, "absolute": false } }),
            ),
        );
    }

    let mut recorder = Recorder::start(connection)?;
    save_changes_json(connection, Some(&mut recorder), changes)?;

    if !recorder.is_empty() {
        let undo = json!({ "board": recorder.undo(connection)? });
        let summary = format!(
            "Edited the database “{}”: {}",
            page.title,
            summed(&added, &changed, &deleted)
        );
        record(connection, "edit_database", Some(page.id), &summary, &undo)?;
    }

    let now = read_database(connection, page.id)?.unwrap_or_default();
    let marks: Vec<String> = marks_of(&now).into_iter().map(|mark| mark.text).collect();
    let mut answer = json!({
        "page": page.id,
        "added": added.0,
        "changed": changed.0,
        "deleted": deleted.0,
        "marks": marks,
    });

    if !moved.is_empty() {
        answer["note"] = json!(format!(
            "Moved below the rest, as a group grown would have covered other tables: {}.",
            moved.join(", ")
        ));
    }

    Ok(answer)
}

// What the page holds beside its database, each with its box
fn free_objects(connection: &Connection, region: &Region) -> Result<Vec<Free>, ToolError> {
    let found = connection
        .prepare_cached(
            "SELECT id, x, y, width, height, parent, locked FROM brick
             WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4
               AND x >= ?5 AND x < ?6 AND y >= ?7 AND y < ?8 AND definition = ''",
        )?
        .query_map(
            params![
                cell_of(region.min.1),
                cell_of(region.max.1),
                cell_of(region.min.0),
                cell_of(region.max.0),
                region.min.0,
                region.max.0,
                region.min.1,
                region.max.1
            ],
            |row| {
                let at = LayoutBox {
                    x: row.get(1)?,
                    y: row.get(2)?,
                    width: row.get(3)?,
                    height: row.get(4)?,
                };
                Ok(Free {
                    id: row.get(0)?,
                    was: at,
                    at,
                    parent: row.get(5)?,
                    locked: row.get(6)?,
                })
            },
        )?
        .collect::<Result<_, _>>()?;

    Ok(found)
}

// The free objects a group took along, with what each holds: their new places
fn moved_free(free: &[Free]) -> Vec<(i64, (f64, f64))> {
    let index: HashMap<i64, usize> = free
        .iter()
        .enumerate()
        .map(|(i, one)| (one.id, i))
        .collect();

    free.iter()
        .filter_map(|one| {
            // Its own move, or that of what holds it: a chain has as many links as there are objects at most
            let mut at = one;

            for _ in 0..free.len() {
                match at.parent.and_then(|parent| index.get(&parent)) {
                    Some(&holder) => at = &free[holder],
                    None => break,
                }
            }

            let (dx, dy) = (at.at.x - at.was.x, at.at.y - at.was.y);
            (dx.abs() >= SAME || dy.abs() >= SAME)
                .then_some((one.id, (one.was.x + dx, one.was.y + dy)))
        })
        .collect()
}

/// arranged_json
///
/// Args:    connection: in one reading of the file; page: a page's id
/// Returns: where Arrange puts what the page holds, `{ blocks, groups }`: each block that moves, a free
///          object that goes with its group too, with its brick's id and its corner; each group with its
///          frame's box. None when the page is no database page. Nothing is written: the window makes
///          it one step of its own history
pub fn arranged_json(connection: &Connection, page: i64) -> Result<Option<Value>, ToolError> {
    let Ok((page, found)) = database_page(connection, &json!({ "page": page })) else {
        return Ok(None);
    };
    let region = Region::of(page.region);
    let mut model = Model::new(&found);
    let sizes = model.fit();
    model.free = free_objects(connection, &region)?;
    place::place_again(&mut model, &sizes, &region);
    let mut blocks: Vec<Value> = Vec::new();
    let mut add = |id: Option<i64>, was: Option<&BrickFields>, now: &BrickFields| {
        if let (Some(id), Some(was)) = (id, was)
            && ((was.x - now.x).abs() >= SAME || (was.y - now.y).abs() >= SAME)
        {
            blocks.push(json!({ "id": id, "x": now.x, "y": now.y }));
        }
    };

    for table in &model.tables {
        add(table.id, table.was.as_ref(), &table.brick);
    }

    for one in &model.types {
        add(one.id, one.was.as_ref(), &one.brick);
    }

    for (id, (x, y)) in moved_free(&model.free) {
        let from = model
            .free
            .iter()
            .find(|one| one.id == id)
            .map_or(json!(null), |one| {
                json!([one.was.x, one.was.y, one.was.width, one.was.height])
            });
        blocks.push(json!({ "id": id, "x": x, "y": y, "from": from }));
    }

    Ok(Some(json!({
        "blocks": blocks,
        "groups": model.groups.iter().map(|group| {
            let BrickFields { x, y, width, height, .. } = group.brick;
            json!({ "id": group.id, "x": x, "y": y, "width": width, "height": height })
        }).collect::<Vec<_>>(),
    })))
}

// What a call's answer counts an enum or a named type under
fn type_word(one: &Item<TypeDef>) -> &'static str {
    if one.def.is_enum() { "enums" } else { "types" }
}

fn summed(added: &Counts, changed: &Counts, deleted: &Counts) -> String {
    let parts: Vec<String> = [("added", added), ("changed", changed), ("deleted", deleted)]
        .into_iter()
        .flat_map(|(done, counts)| {
            counts.0.iter().map(move |(what, count)| {
                let what = if *count == 1 {
                    &what[..what.len() - 1]
                } else {
                    what
                };
                format!("{count} {what} {done}")
            })
        })
        .collect();

    if parts.is_empty() {
        "tables placed again".into()
    } else {
        parts.join(", ")
    }
}

// A block's change, if it has one: whether it was made, or changed in any way
fn write_item<T>(
    item: &Item<T>,
    reference: &str,
    what: &'static str,
    changes: &mut Vec<Value>,
    (added, changed): (&mut Counts, &mut Counts),
) -> bool {
    if item.deleted {
        return false;
    }

    let Some((id, was)) = item.id.zip(item.was.as_ref()) else {
        changes.push(json!({
            "op": "create", "ref": reference, "brick": super::journal::brick_json(&item.brick),
        }));
        added.add(what);
        return true;
    };
    let fields = brick_difference(was, &item.brick);

    // One the person locked keeps its size when a relation alone would have changed it
    if fields.is_empty() || item.brick.locked {
        return false;
    }

    if ["definition", "text", "color", "parent"]
        .iter()
        .any(|field| fields.contains_key(*field))
    {
        changed.add(what);
    }

    changes.push(json!({ "op": "update", "id": id, "fields": fields }));
    true
}

fn placed<'a>(brick: &BrickFields, size: &'a TableSize, column: u32) -> Placed<'a> {
    Placed {
        x: brick.x,
        y: brick.y,
        size,
        column,
    }
}

// The arrow a relation is drawn as: an elbow in grey, a mark at each end for one or many, dashed when it
// is to come, dotted when nothing guarantees it; as the front makes it (apps/web/src/database/relations.ts)
fn relation_fields(model: &Model, link: &Tie, (start, end): (RelationEnd, RelationEnd)) -> Value {
    let end_json = |at: usize, end: RelationEnd| {
        let brick = match model.tables[at].id {
            Some(id) => json!(id),
            None => json!(format!("t{at}")),
        };
        json!({ "brick": brick, "side": end.side, "at": end.at, "x": end.x, "y": end.y })
    };
    let head = |many: bool| if many { HEAD_MANY } else { HEAD_ONE };

    json!({
        "start": end_json(link.from, start),
        "end": end_json(link.to, end),
        "width": ARROW_THIN,
        "dashed": link.def.state == State::Planned || link.def.unenforced,
        "dotted": link.def.unenforced,
        "startHead": head(link.def.from_many),
        "endHead": head(link.def.to_many),
        "route": ROUTE_ELBOW,
        "bends": [],
        "text": "",
        "color": RELATION_COLOR,
        "definition": write_definition(&Definition::Relation(link.def.clone())),
    })
}

// What a relation's arrow changes in: its ends, its heads, its dashes and its definition; its colour,
// its bends and its label are the person's
fn arrow_difference(was: &Value, now: &Value) -> Map<String, Value> {
    let mut fields = Map::new();
    let near = |a: &Value, b: &Value, field: &str| {
        let number = |value: &Value| value[field].as_f64().unwrap_or(0.0);
        (number(a) - number(b)).abs() < if field == "at" { 1e-5 } else { SAME }
    };

    for end in ["start", "end"] {
        let (a, b) = (&was[end], &now[end]);

        if a["brick"] != b["brick"]
            || a["side"] != b["side"]
            || !["at", "x", "y"].iter().all(|field| near(a, b, field))
        {
            fields.insert(end.into(), b.clone());
        }
    }

    // A solid line is told without its dots
    let dotted = |arrow: &Value| arrow["dotted"] == json!(true);

    if dotted(was) != dotted(now) {
        fields.insert("dotted".into(), now["dotted"].clone());
    }

    for field in ["startHead", "endHead", "dashed", "definition"] {
        if was[field] != now[field] {
            fields.insert(field.into(), now[field].clone());
        }
    }

    fields
}

/// database_block
///
/// Args:    brick: any brick's values
/// Returns: "table", "enum" or "named type" with its name for one of these, None for another
/// Purpose: read_whiteboard names them, and sends the agent to read_database
pub fn database_block(brick: &BrickFields) -> Option<(&'static str, String)> {
    match read_definition(&brick.definition)? {
        Definition::Table(table) => Some(("table", full_name(&table.schema, &table.name))),
        Definition::Type(def) => Some((
            if def.is_enum() { "enum" } else { "named type" },
            full_name(&def.schema, &def.name),
        )),
        _ => None,
    }
}
