// What a database page holds (docs/specs/database-diagram.md): its tables, its enums and
// named types, its groups and its relations, read whole through the two small indexes that find the definitions, whatever the
// board holds beside them; and what it holds that is no block (docs/specs/database-behaviour.md), its roles, its
// functions, the rights on its schemas, its extensions. The marks, what is surely a slip in them, are in
// database_marks.rs.
//
// The front reads it when a database page opens (GET /v1/pages/{id}/database), since the chunks it
// holds are those in view alone, and the agents' tools read and change it (agents/database.rs).

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::{INSIDE_ORIGIN, INSIDE_PAD, INSIDE_SIDE, inside_origin};
use applied_contracts::change::{BrickFields, MAX_BATCH, parse_changes};
use applied_contracts::database::{
    Definition, Group, Level, PageDef, Relation, Table, TypeDef, read_definition, read_page_def,
    write_definition, write_page_def,
};
use applied_contracts::database_layout::{
    Placed, RelationEnd, TableSize, relation_ends, table_size, type_size,
};
use applied_contracts::numbers::json_number;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::{BRICK_COLUMNS, apply_changes, brick_of_row};
use crate::database_marks::{Mark, NO_PURPOSE, NOT_FILTERED, marks_of};
use crate::db::DbError;
use crate::notebook::{page_definition, page_level};

/// Block
///
/// Usage:  a table, an enum, a named type or a group of a page: its brick's id and values, and what it is.
#[derive(Clone, Debug)]
pub struct Block<T> {
    pub id: i64,
    pub brick: BrickFields,
    pub def: T,
}

/// Link
///
/// Usage:  a relation of a page: its arrow's id and values, the bricks of the two tables it joins, and
///         what it is.
#[derive(Clone, Debug)]
pub struct Link {
    pub id: i64,
    pub arrow: ArrowFields,
    pub from: i64,
    pub to: i64,
    pub def: Relation,
}

/// Database
///
/// Usage:  all a page holds of a database, each list in the order things were made, and the page's
///         level of detail; `types` holds the views too, drawn by the same kind of block; `page` is
///         what it holds that is no block, `page_rev` how many times that was written.
#[derive(Clone, Debug, Default)]
pub struct Database {
    pub level: Level,
    pub page: PageDef,
    pub page_rev: i64,
    pub tables: Vec<Block<Table>>,
    pub types: Vec<Block<TypeDef>>,
    pub groups: Vec<Block<Group>>,
    pub links: Vec<Link>,
}

impl Database {
    /// table
    ///
    /// Args:    id: a brick's
    /// Returns: the table it is, None when it is none of the page's
    pub fn table(&self, id: i64) -> Option<&Table> {
        self.tables
            .iter()
            .find(|table| table.id == id)
            .map(|table| &table.def)
    }
}

/// read_database
///
/// Args:    connection; page: a page's id
/// Returns: what it holds of a database, nothing at all for a page without tables; None when there is
///          no such page. A relation whose table is gone is left out: nothing draws it
pub fn read_database(connection: &Connection, page: i64) -> Result<Option<Database>, DbError> {
    let Some((region, level)) = page_level(connection, page)? else {
        return Ok(None);
    };
    let (definition, page_rev) = page_definition(connection, page)?;
    let mut found = Database {
        level,
        page: read_page_def(&definition).unwrap_or_default(),
        page_rev,
        ..Database::default()
    };
    let (min, max) = if region == 0 {
        ((f64::MIN, f64::MIN), (INSIDE_ORIGIN, INSIDE_ORIGIN))
    } else {
        let origin = inside_origin(region as u32);
        let min = (origin.0 - INSIDE_PAD, origin.1 - INSIDE_PAD);
        (min, (min.0 + INSIDE_SIDE, min.1 + INSIDE_SIDE))
    };
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {BRICK_COLUMNS} FROM brick INDEXED BY brick_definition_idx
         WHERE definition <> '' AND x >= ?1 AND x < ?2 AND y >= ?3 AND y < ?4 ORDER BY id"
    ))?;
    let mut rows = statement.query([min.0, max.0, min.1, max.1])?;

    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        let brick = brick_of_row(row, 1)?;

        match read_definition(&brick.definition) {
            Some(Definition::Table(def)) => found.tables.push(Block { id, brick, def }),
            Some(Definition::Type(def)) => found.types.push(Block { id, brick, def }),
            Some(Definition::Group(def)) => found.groups.push(Block { id, brick, def }),
            _ => {}
        }
    }

    if found.tables.is_empty() {
        return Ok(Some(found));
    }

    let held: HashSet<i64> = found.tables.iter().map(|table| table.id).collect();
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {ARROW_COLUMNS} FROM arrow INDEXED BY arrow_definition_idx
         WHERE definition <> '' ORDER BY id"
    ))?;
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        let arrow = fields_of(row, 1)?;
        let (Some(from), Some(to)) = (arrow.start.brick, arrow.end.brick) else {
            continue;
        };
        let (from, to) = (from as i64, to as i64);

        if held.contains(&from)
            && held.contains(&to)
            && let Some(Definition::Relation(def)) = read_definition(&arrow.definition)
        {
            found.links.push(Link {
                id: row.get(0)?,
                arrow,
                from,
                to,
                def,
            });
        }
    }

    Ok(Some(found))
}

/// fit_page
///
/// Args:    connection: within a transaction the caller commits; page: a database page's id
/// Purpose: every table and enum at the size its definition calls for at the page's level of detail, and
///          every relation's ends on their rows: what a change of the level calls for. Written here,
///          and not by the window, which holds the bricks in view alone; a locked one is resized too,
///          as its size is not the person's
pub fn fit_page(connection: &Connection, page: i64) -> Result<(), DbError> {
    let Some(database) = read_database(connection, page)? else {
        return Ok(());
    };
    let sizes = sizes_of(&database);
    let places = database
        .tables
        .iter()
        .map(|table| (table.id, &table.brick))
        .chain(database.types.iter().map(|one| (one.id, &one.brick)))
        .map(|(id, brick)| (id, (brick.x, brick.y)))
        .collect();

    write_fit(connection, &database, &sizes, &places)
}

/// fit_old_pages
///
/// Args:    connection: on a file just migrated
/// Purpose: the pages saved with the blocks' sizes of before step DB6 given those of now, once, where a
///          migration left the mark. The mark goes in the same transaction, so an opening cut short does
///          it again. Every table is smaller than it was and stays where it was; an enum or a named type
///          is wider, and moves when it would then cover another block
pub fn fit_old_pages(connection: &mut Connection) -> Result<(), DbError> {
    let transaction =
        connection.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;

    if transaction.execute("DELETE FROM meta WHERE key = 'database_sizes_to_fit'", [])? == 0 {
        return Ok(());
    }

    let pages: Vec<i64> = transaction
        .prepare("SELECT id FROM page WHERE kind = 2")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    for page in pages {
        if let Some(database) = read_database(&transaction, page)? {
            let sizes = sizes_of(&database);
            let places = kept_apart(&database, &sizes);
            write_fit(&transaction, &database, &sizes, &places)?;
        }
    }

    transaction.commit()?;

    Ok(())
}

// The size each block's definition calls for, by its brick: a table's with its rows
enum BlockSize {
    Table(TableSize),
    Type(u32, u32),
}

impl BlockSize {
    fn both(&self) -> (f64, f64) {
        let (width, height) = match self {
            BlockSize::Table(size) => (size.width, size.height),
            BlockSize::Type(width, height) => (*width, *height),
        };

        (f64::from(width), f64::from(height))
    }
}

fn sizes_of(database: &Database) -> HashMap<i64, BlockSize> {
    let mut linked: HashMap<i64, Vec<u32>> = HashMap::new();

    for link in &database.links {
        for (from, to) in &link.def.pairs {
            linked.entry(link.from).or_default().push(*from);
            linked.entry(link.to).or_default().push(*to);
        }
    }

    let tables = database.tables.iter().map(|table| {
        let joined = linked.get(&table.id).map_or(&[][..], Vec::as_slice);
        let size = table_size(&table.def, database.level, joined);
        (table.id, BlockSize::Table(size))
    });
    let types = database.types.iter().map(|one| {
        let (width, height) = type_size(&one.def, database.level);
        (one.id, BlockSize::Type(width, height))
    });

    tables.chain(types).collect()
}

// How far down a block is moved at a time to find it room, a row's height, and how many times at most
const STEP_DOWN: f64 = 26.0;
const STEPS_DOWN: u32 = 400;

// Where the blocks go at their new sizes: where they were, but for one grown over another, which grows to the
// left instead when there is room there, in its group's frame, and goes down otherwise. One that lay over
// another already is left as the person put it
fn kept_apart(database: &Database, sizes: &HashMap<i64, BlockSize>) -> HashMap<i64, (f64, f64)> {
    type Bounds = (f64, f64, f64, f64);
    let of = |brick: &BrickFields| -> Bounds { (brick.x, brick.y, brick.width, brick.height) };
    let over = |a: &Bounds, b: &Bounds| {
        a.0 < b.0 + b.2 && b.0 < a.0 + a.2 && a.1 < b.1 + b.3 && b.1 < a.1 + a.3
    };
    let within = |a: &Bounds, b: &Bounds| {
        a.0 >= b.0 && a.1 >= b.1 && a.0 + a.2 <= b.0 + b.2 && a.1 + a.3 <= b.1 + b.3
    };
    let was: Vec<(i64, Bounds)> = database
        .tables
        .iter()
        .map(|table| (table.id, of(&table.brick)))
        .chain(database.types.iter().map(|one| (one.id, of(&one.brick))))
        .collect();
    let mut now: Vec<Bounds> = was
        .iter()
        .map(|(id, at)| {
            let (width, height) = sizes[id].both();
            (at.0, at.1, width, height)
        })
        .collect();

    for (at, (_, old)) in was.iter().enumerate() {
        let (x, y, width, height) = now[at];
        let covered = |list: &[Bounds], one: &Bounds| {
            list.iter()
                .enumerate()
                .any(|(other, its)| other != at && over(one, its))
        };
        let before: Vec<Bounds> = was.iter().map(|(_, its)| *its).collect();

        if (width <= old.2 && height <= old.3) || covered(&before, old) {
            continue;
        }

        let frame = database
            .groups
            .iter()
            .map(|group| of(&group.brick))
            .find(|frame| within(old, frame));
        let more = width - old.2;
        let aside = [0.0, (more / 2.0).round(), more]
            .into_iter()
            .map(|left| (x - left, y, width, height))
            .find(|one| {
                !covered(&now, one) && frame.as_ref().is_none_or(|frame| within(one, frame))
            });
        let down = || {
            (0..STEPS_DOWN)
                .map(|step| (x, y + f64::from(step) * STEP_DOWN, width, height))
                .find(|one| !covered(&now, one))
        };

        if let Some(found) = aside.or_else(down) {
            now[at] = found;
        }
    }

    was.iter()
        .zip(&now)
        .map(|((id, _), at)| (*id, (at.0, at.1)))
        .collect()
}

// The blocks written at their sizes and their places, those that change, and the relations' ends on their rows
fn write_fit(
    connection: &Connection,
    database: &Database,
    sizes: &HashMap<i64, BlockSize>,
    places: &HashMap<i64, (f64, f64)>,
) -> Result<(), DbError> {
    let mut changes: Vec<Value> = Vec::new();
    let tables = database.tables.iter().map(|one| (one.id, &one.brick));
    let types = database.types.iter().map(|one| (one.id, &one.brick));

    for (id, brick) in tables.chain(types) {
        let (width, height) = sizes[&id].both();
        let (x, y) = places[&id];

        if (brick.width, brick.height, brick.x, brick.y) != (width, height, x, y) {
            let mut fields = json!({ "width": width, "height": height });

            if (brick.x, brick.y) != (x, y) {
                fields["x"] = json!(x);
                fields["y"] = json!(y);
            }

            changes.extend(around_lock(false, id, brick.locked, fields));
        }
    }

    for link in &database.links {
        let (BlockSize::Table(from_size), BlockSize::Table(to_size)) =
            (&sizes[&link.from], &sizes[&link.to])
        else {
            continue;
        };
        let placed = |table: i64, size, column: u32| {
            let (x, y) = places[&table];
            Placed { x, y, size, column }
        };
        let (from, to) = link.def.drawn();
        let (start, end) = relation_ends(
            placed(link.from, from_size, from),
            placed(link.to, to_size, to),
        );
        let on = |table: i64, end: RelationEnd| json!({ "brick": table, "side": end.side, "at": end.at, "x": end.x, "y": end.y });
        let fields = json!({ "start": on(link.from, start), "end": on(link.to, end) });
        changes.extend(around_lock(true, link.id, link.arrow.locked, fields));
    }

    for batch in changes.chunks(MAX_BATCH) {
        let batch = parse_changes(&json!({ "changes": batch })).map_err(|refused| refused.0)?;
        apply_changes(connection, &batch)?;
    }

    Ok(())
}

// An update, with the lock of what it changes taken off and put back around it
fn around_lock(arrow: bool, id: i64, locked: bool, fields: Value) -> Vec<Value> {
    let update = |fields: Value| {
        let mut change = json!({ "op": "update", "id": id, "fields": fields });

        if arrow {
            change["kind"] = json!("arrow");
        }

        change
    };

    if locked {
        vec![
            update(json!({ "locked": false })),
            update(fields),
            update(json!({ "locked": true })),
        ]
    } else {
        vec![update(fields)]
    }
}

/// database_json
///
/// Args:    connection: in one reading of the file; page: a page's id
/// Returns: what the front reads when a database page opens: `{ seq, level, page, pageRev, tables, types,
///          views, groups, relations, marks }`, `page` its own definition as it is stored; each block with its brick's id, its box on the board and its
///          definition as it is stored, a group with its frame's title, a relation with its arrow's id
///          and its two tables' bricks; `seq` the last change it was read after. None when there is no
///          such page
pub fn database_json(connection: &Connection, page: i64) -> Result<Option<Value>, DbError> {
    let Some(database) = read_database(connection, page)? else {
        return Ok(None);
    };
    let seq: i64 = connection
        .query_row(
            "SELECT value FROM meta WHERE key = 'change_seq'",
            [],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or(0);

    let blocks = |views: bool| -> Vec<Value> {
        database
            .types
            .iter()
            .filter(|one| one.def.view().is_some() == views)
            .map(block_json)
            .collect()
    };

    Ok(Some(json!({
        "seq": seq,
        "level": database.level.name(),
        "tables": database.tables.iter().map(block_json).collect::<Vec<_>>(),
        "page": write_page_def(&database.page),
        "pageRev": database.page_rev,
        "types": blocks(false),
        "views": blocks(true),
        "groups": database.groups.iter().map(|group| {
            let mut value = block_json(group);
            value["name"] = json!(group.brick.text);
            value
        }).collect::<Vec<_>>(),
        "relations": database.links.iter().map(|link| json!({
            "id": link.id,
            "from": link.from,
            "to": link.to,
            "definition": write_definition(&Definition::Relation(link.def.clone())),
        })).collect::<Vec<_>>(),
        "marks": marks_of(&database).iter().map(mark_json).collect::<Vec<_>>(),
    })))
}

fn block_json<T>(block: &Block<T>) -> Value {
    json!({
        "id": block.id,
        "x": json_number(block.brick.x),
        "y": json_number(block.brick.y),
        "width": json_number(block.brick.width),
        "height": json_number(block.brick.height),
        "color": block.brick.color,
        "parent": block.brick.parent_id(),
        "locked": block.brick.locked,
        "definition": block.brick.definition,
    })
}

fn mark_json(mark: &Mark) -> Value {
    let mut value = json!({
        "rule": mark.rule,
        "text": mark.text,
        "underlined": mark.rule != NO_PURPOSE && mark.rule != NOT_FILTERED,
    });

    if !mark.name.is_empty() {
        value["name"] = json!(mark.name);
    }

    if let Some(brick) = mark.brick {
        value["brick"] = json!(brick);
    }

    if let Some(column) = mark.column {
        value["column"] = json!(column);
    }

    if let Some(arrow) = mark.arrow {
        value["arrow"] = json!(arrow);
    }

    value
}
