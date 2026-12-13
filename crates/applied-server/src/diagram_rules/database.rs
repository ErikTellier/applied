// The Database type's rules (docs/specs/database-editor.md, item 20). A table is one brick with the
// role table whose text is its definition (model.rs), its columns in it; an enum is the same with
// its values; a relation is an arrow with the role relation from a table to a table, its text
// naming the column at each end. A problem names the brick and, for a column, the column's id, so
// the front outlines the row inside the block. A problem marks, it never refuses: many to many,
// for one, is only a warning, an existing database being modelled as it is. A view
// (docs/specs/database-schemas-views.md) is a brick of the role view, its text its definition
// (views.rs); each table or view it reads is linked by an arrow of the role view read from it.
// Names are unique per schema, tables, views and enums sharing one namespace.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::{ArrowFields, HEAD_MANY, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY};
use applied_contracts::change::BrickFields;

use super::columns::{SQL_TYPES, base_type, same_type};
use super::database_design::{Checks, design_problems};
use super::model::{
    ColumnDef, EnumDef, RelationDef, TableDef, read_enum, read_relation, read_table,
};
use super::views::{
    NamedObject, ObjectKind, ViewDef, full_name, query_names, read_view, read_view_link,
    resolve_enum,
};
use super::{Checked, Owner, Problem, Severity};

/// The roles of a Database page's bricks and arrows (apps/web/src/diagrams/database.ts). The roles
/// 2 (a table's name), 3 (a column) and 7 (an enum's value) are retired: those are now in the
/// table's and the enum's definitions.
pub const ROLE_TABLE: u8 = 1;
pub const ROLE_RELATION: u8 = 4;
pub const ROLE_GROUP: u8 = 5;
pub const ROLE_ENUM: u8 = 6;
pub const ROLE_VIEW: u8 = 8;
pub const ROLE_VIEW_READ: u8 = 9;

/// Table
///
/// Usage:  a table as the rules read it: its brick's id and its definition (an empty one when
/// the brick's text is not a definition, so it is still checked).
#[derive(Clone, Debug)]
pub struct Table {
    pub id: i64,
    pub def: TableDef,
}

/// Enumeration
///
/// Usage:  an enum as the rules read it: its brick's id and its definition.
#[derive(Clone, Debug)]
pub struct Enumeration {
    pub id: i64,
    pub def: EnumDef,
}

/// tables_of
///
/// Args:    bricks: a page's bricks with a role
/// Returns: its tables, by brick id, each with its definition read from its text
pub fn tables_of(bricks: &[(i64, BrickFields)]) -> Vec<Table> {
    bricks
        .iter()
        .filter(|(_, brick)| brick.role == ROLE_TABLE)
        .map(|(id, brick)| Table {
            id: *id,
            def: read_table(&brick.text).unwrap_or(TableDef {
                name: String::new(),
                schema: None,
                icon: None,
                note: None,
                next: 1,
                columns: Vec::new(),
                ..TableDef::default()
            }),
        })
        .collect()
}

/// enums_of
///
/// Args:    bricks: a page's bricks with a role
/// Returns: its enums, by brick id, each with its definition read from its text
pub fn enums_of(bricks: &[(i64, BrickFields)]) -> Vec<Enumeration> {
    bricks
        .iter()
        .filter(|(_, brick)| brick.role == ROLE_ENUM)
        .map(|(id, brick)| Enumeration {
            id: *id,
            def: read_enum(&brick.text).unwrap_or(EnumDef {
                name: String::new(),
                schema: None,
                values: Vec::new(),
                ..EnumDef::default()
            }),
        })
        .collect()
}

/// View
///
/// Usage:  a view as the rules read it: its brick's id and its definition.
#[derive(Clone, Debug)]
pub struct View {
    pub id: i64,
    pub def: ViewDef,
}

/// views_of
///
/// Args:    bricks: a page's bricks with a role
/// Returns: its views, by brick id, each with its definition read from its text (an empty one
///          when the text is not a definition, so it is still checked)
pub fn views_of(bricks: &[(i64, BrickFields)]) -> Vec<View> {
    bricks
        .iter()
        .filter(|(_, brick)| brick.role == ROLE_VIEW)
        .map(|(id, brick)| View {
            id: *id,
            def: read_view(&brick.text).unwrap_or_else(|| ViewDef::new("")),
        })
        .collect()
}

/// ReadLink
///
/// Usage:  a view's read drawn: its arrow's id, the view's brick, the read's id and the brick
/// read (None for an end on no brick).
#[derive(Clone, Copy, Debug)]
pub struct ReadLink {
    pub id: i64,
    pub view: Option<i64>,
    pub read: u32,
    pub object: Option<i64>,
}

/// read_links_of
///
/// Args:    arrows: a page's arrows with a role
/// Returns: its views' read links
pub fn read_links_of(arrows: &[(i64, ArrowFields)]) -> Vec<ReadLink> {
    arrows
        .iter()
        .filter(|(_, arrow)| arrow.role == ROLE_VIEW_READ)
        .map(|(id, arrow)| ReadLink {
            id: *id,
            view: arrow.start.brick.map(|brick| brick as i64),
            read: read_view_link(&arrow.text),
            object: arrow.end.brick.map(|brick| brick as i64),
        })
        .collect()
}

/// named_objects
///
/// Args:    tables, views, enums: a page's
/// Returns: them as names find them (views.rs's resolve_name and resolve_enum)
pub fn named_objects(tables: &[Table], views: &[View], enums: &[Enumeration]) -> Vec<NamedObject> {
    let named = |id: i64, kind: ObjectKind, name: &str, schema: &Option<String>| NamedObject {
        id,
        kind,
        name: name.to_owned(),
        schema: schema.clone(),
    };

    tables
        .iter()
        .map(|item| named(item.id, ObjectKind::Table, &item.def.name, &item.def.schema))
        .chain(
            views
                .iter()
                .map(|item| named(item.id, ObjectKind::View, &item.def.name, &item.def.schema)),
        )
        .chain(
            enums
                .iter()
                .map(|item| named(item.id, ObjectKind::Enum, &item.def.name, &item.def.schema)),
        )
        .collect()
}

/// is_many
///
/// Args:    head: an arrow's head
/// Returns: whether it says "many" (a crow's foot), the cardinality a relation's heads carry
pub fn is_many(head: u8) -> bool {
    matches!(head, HEAD_MANY | HEAD_ONE_OR_MANY | HEAD_ZERO_OR_MANY)
}

/// Relation
///
/// Usage:  a relation as the rules and the agents read it: its arrow's id, its tables' bricks
/// (None for an end on no table), its definition, and whether each end is many.
#[derive(Clone, Debug)]
pub struct Relation {
    pub id: i64,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub def: RelationDef,
    pub from_many: bool,
    pub to_many: bool,
}

/// relations_of
///
/// Args:    arrows: a page's arrows with a role
/// Returns: its relations, each read from its arrow's ends, heads and text
pub fn relations_of(arrows: &[(i64, ArrowFields)]) -> Vec<Relation> {
    arrows
        .iter()
        .filter(|(_, arrow)| arrow.role == ROLE_RELATION)
        .map(|(id, arrow)| Relation {
            id: *id,
            from: arrow.start.brick.map(|brick| brick as i64),
            to: arrow.end.brick.map(|brick| brick as i64),
            def: read_relation(&arrow.text),
            from_many: is_many(arrow.start_head),
            to_many: is_many(arrow.end_head),
        })
        .collect()
}

// How the rules word a thing with no name
fn or_unnamed<'a>(name: &'a str, unnamed: &'a str) -> &'a str {
    if name.is_empty() { unnamed } else { name }
}

/// problems
///
/// Args:    bricks, arrows: a page's with a role
/// Returns: its problems, as item 20 words them
pub fn problems(bricks: &[(i64, BrickFields)], arrows: &[(i64, ArrowFields)]) -> Vec<Problem> {
    let tables = tables_of(bricks);
    let enums = enums_of(bricks);
    let mut problems = Vec::new();
    let problem = |severity, message: String, bricks: Vec<i64>, arrows: Vec<i64>| Problem {
        bricks,
        arrows,
        ..Problem::new("", severity, message)
    };

    let known: HashSet<&str> = SQL_TYPES.iter().copied().collect();
    let views = views_of(bricks);
    let objects = named_objects(&tables, &views, &enums);
    let full_of: HashMap<i64, String> = objects.iter().map(|item| (item.id, item.full())).collect();

    // Two objects of one schema and name: tables, views and enums share one namespace (item 2)
    let mut by_name: Vec<(String, Vec<i64>)> = Vec::new();

    for item in objects.iter().filter(|item| !item.name.is_empty()) {
        let key = item.full().to_lowercase();

        match by_name.iter_mut().find(|(name, _)| *name == key) {
            Some((_, ids)) => ids.push(item.id),
            None => by_name.push((key, vec![item.id])),
        }
    }

    for (_, ids) in by_name.into_iter().filter(|(_, ids)| ids.len() > 1) {
        problems.push(
            problem(
                Severity::Error,
                format!("Two objects are named {}", full_of[&ids[0]]),
                ids,
                vec![],
            )
            .rule("duplicate-name"),
        );
    }

    // A dot is the schema's separator: a name holding one is refused where it is typed
    for item in objects.iter().filter(|item| item.name.contains('.')) {
        problems.push(
            problem(
                Severity::Error,
                format!("{} has a dot in its name", item.name),
                vec![item.id],
                vec![],
            )
            .rule("name-dot"),
        );
    }

    // A column's type: an SQL type, or an enum resolving from the column's schema (item 5)
    let typed = |kind: &str, schema: Option<&str>| {
        let base = base_type(kind);
        known.contains(base.as_str()) || resolve_enum(&objects, schema, &base).is_some()
    };

    for table in &tables {
        let full = full_name(table.def.schema.as_deref(), &table.def.name);
        let name = or_unnamed(&full, "A table");

        if table.def.columns.is_empty() {
            problems.push(
                problem(
                    Severity::Warning,
                    format!("{name} has no columns"),
                    vec![table.id],
                    vec![],
                )
                .rule("no-columns"),
            );
            continue;
        }

        if !table.def.columns.iter().any(|column| column.pk) {
            problems.push(
                problem(
                    Severity::Error,
                    format!("{name} has no primary key"),
                    vec![table.id],
                    vec![],
                )
                .rule("no-primary-key"),
            );
        }

        let mut seen: HashMap<String, u32> = HashMap::new();

        for column in &table.def.columns {
            let on_column = |severity, message: String, ids: Vec<u32>| Problem {
                columns: ids.into_iter().map(|id| (table.id, id)).collect(),
                ..problem(severity, message, vec![table.id], vec![])
            };

            if column.name.is_empty() {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("A column of {name} has no name"),
                        vec![column.id],
                    )
                    .rule("column-name"),
                );
                continue;
            }

            if let Some(first) = seen.insert(column.name.to_lowercase(), column.id) {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("{name} has two columns named {}", column.name),
                        vec![first, column.id],
                    )
                    .rule("duplicate-column"),
                );
            }

            if column.kind.trim().is_empty() {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("{name}.{} has no type", column.name),
                        vec![column.id],
                    )
                    .rule("no-type"),
                );
            } else if !typed(&column.kind, table.def.schema.as_deref()) {
                problems.push(
                    on_column(
                        Severity::Warning,
                        format!("{} is not an SQL type", column.kind),
                        vec![column.id],
                    )
                    .rule("unknown-type"),
                );
            }
        }
    }

    // The tables' indexes, checks and generated columns (docs/specs/database-indexes.md)
    problems.extend(super::index_rules::index_problems(&tables));

    for item in &enums {
        if item.def.values.is_empty() {
            problems.push(
                problem(
                    Severity::Warning,
                    format!("{} has no values", or_unnamed(&item.def.name, "An enum")),
                    vec![item.id],
                    vec![],
                )
                .rule("enum-values"),
            );
        }
    }

    view_problems(
        &views,
        &tables,
        &objects,
        &full_of,
        &read_links_of(arrows),
        &typed,
        &mut problems,
    );

    // The relations: from a column of a table to a column of a table
    let by_id: HashMap<i64, &Table> = tables.iter().map(|table| (table.id, table)).collect();
    let column_at = |brick: Option<i64>, id: u32| -> Option<(&Table, &ColumnDef)> {
        let table = by_id.get(&brick?)?;
        let (_, column) = table.def.column(id)?;
        Some((table, column))
    };
    let dotted = |table: &Table, column: &ColumnDef| format!("{}.{}", table.def.name, column.name);

    for relation in relations_of(arrows) {
        let pairs = relation.def.pairs();
        // The pairs whose two columns are found, the rest each a problem (per pair:
        // docs/specs/database-relations-plus.md, item 15)
        let mut joined: Vec<(&Table, &ColumnDef, &Table, &ColumnDef)> = Vec::new();

        for (from_id, to_id) in &pairs {
            let start = column_at(relation.from, *from_id);
            let end = column_at(relation.to, *to_id);

            if let (Some((from_table, from)), Some((to_table, to))) = (start, end) {
                joined.push((from_table, from, to_table, to));
                continue;
            }

            let message = match start {
                Some((table, column)) => format!("{} refers to no column", dotted(table, column)),
                None => "A relation must join two columns".into(),
            };
            problems.push(
                Problem {
                    columns: start
                        .map(|(table, column)| vec![(table.id, column.id)])
                        .unwrap_or_default(),
                    ..problem(
                        Severity::Error,
                        message,
                        start.map(|(table, _)| vec![table.id]).unwrap_or_default(),
                        vec![relation.id],
                    )
                }
                .rule("relation-ends"),
            );
        }

        let Some(&(from_table, _, to_table, _)) = joined.first() else {
            continue;
        };
        let on_both = |severity, message: String, columns: Vec<(i64, u32)>| Problem {
            columns,
            ..problem(
                severity,
                message,
                vec![from_table.id, to_table.id],
                vec![relation.id],
            )
        };
        let pair_columns =
            |from: &ColumnDef, to: &ColumnDef| vec![(from_table.id, from.id), (to_table.id, to.id)];

        // A column twice at one end
        for (index, (_, from, _, to)) in joined.iter().enumerate() {
            let earlier = &joined[..index];

            if earlier.iter().any(|(_, other, _, _)| other.id == from.id) {
                problems.push(
                    on_both(
                        Severity::Error,
                        format!("{} is twice in the relation", dotted(from_table, from)),
                        vec![(from_table.id, from.id)],
                    )
                    .rule("relation-ends"),
                );
            }

            if earlier.iter().any(|(_, _, _, other)| other.id == to.id) {
                problems.push(
                    on_both(
                        Severity::Error,
                        format!("{} is twice in the relation", dotted(to_table, to)),
                        vec![(to_table.id, to.id)],
                    )
                    .rule("relation-ends"),
                );
            }
        }

        let mut typed = true;

        for (_, from, _, to) in &joined {
            if from_table.id == to_table.id && from.id == to.id {
                problems.push(
                    on_both(
                        Severity::Error,
                        format!("{} refers to itself", dotted(from_table, from)),
                        pair_columns(from, to),
                    )
                    .rule("relation-ends"),
                );
                typed = false;
            } else if !from.kind.is_empty()
                && !to.kind.is_empty()
                && !same_type(&from.kind, &to.kind)
            {
                problems.push(
                    on_both(
                        Severity::Error,
                        format!(
                            "{} and {} do not have the same type",
                            dotted(from_table, from),
                            dotted(to_table, to)
                        ),
                        pair_columns(from, to),
                    )
                    .rule("relation-type"),
                );
                typed = false;
            }
        }

        // The end's columns: its table's primary key (all of it), or one unique column
        let keys: Vec<&ColumnDef> = to_table
            .def
            .columns
            .iter()
            .filter(|column| column.pk)
            .collect();
        let ends: Vec<&ColumnDef> = joined.iter().map(|(_, _, _, to)| *to).collect();
        let whole_key = !keys.is_empty()
            && keys.len() == ends.len()
            && keys
                .iter()
                .all(|key| ends.iter().any(|end| end.id == key.id));
        let unique_one = ends.len() == 1 && ends.iter().all(|end| end.unique);
        let names = |columns: &[&ColumnDef]| {
            columns
                .iter()
                .map(|column| column.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        };
        let end_columns: Vec<(i64, u32)> = ends.iter().map(|end| (to_table.id, end.id)).collect();

        if typed && !whole_key && !unique_one {
            let message = if ends.iter().all(|end| end.pk) {
                let owner = &to_table.def.name;
                let apostrophe = if owner.ends_with('s') { "'" } else { "'s" };
                format!(
                    "({}) is part of {owner}{apostrophe} primary key ({})",
                    names(&ends),
                    names(&keys)
                )
            } else if let [(_, from, _, to)] = joined.as_slice() {
                format!(
                    "{} refers to {}, which is not a key",
                    dotted(from_table, from),
                    dotted(to_table, to)
                )
            } else {
                format!(
                    "{}({}) refers to {}({}), which is not its primary key",
                    from_table.def.name,
                    names(
                        &joined
                            .iter()
                            .map(|(_, from, _, _)| *from)
                            .collect::<Vec<_>>()
                    ),
                    to_table.def.name,
                    names(&ends)
                )
            };
            problems.push(
                on_both(Severity::Warning, message, end_columns.clone())
                    .owned(Owner::Arrow(relation.id))
                    .rule("relation-key"),
            );
        }

        // Set null on a foreign key that cannot be null
        let not_null: Vec<&ColumnDef> = joined
            .iter()
            .map(|(_, from, _, _)| *from)
            .filter(|from| from.not_null || from.pk)
            .collect();

        for (name, action) in [
            ("On delete", &relation.def.on_delete),
            ("On update", &relation.def.on_update),
        ] {
            if let (Some("set null"), Some(column)) = (action.as_deref(), not_null.first()) {
                problems.push(
                    on_both(
                        Severity::Error,
                        format!("{name} set null, but {} is not null", column.name),
                        vec![(from_table.id, column.id)],
                    )
                    .rule("relation-set-null"),
                );
            }
        }

        if relation.from_many && relation.to_many {
            problems.push(
                on_both(
                    Severity::Warning,
                    format!(
                        "{} and {} are many to many: a join table is usual",
                        from_table.def.name, to_table.def.name
                    ),
                    joined
                        .iter()
                        .flat_map(|(_, from, _, to)| {
                            [(from_table.id, from.id), (to_table.id, to.id)]
                        })
                        .collect(),
                )
                .owned(Owner::Arrow(relation.id))
                .rule("many-to-many"),
            );
        }
    }

    // Sequences, functions and a table's parts (docs/specs/database-routines.md)
    problems.extend(super::routine_rules::problems(bricks, &tables, &enums));

    problems
}

/// checked
///
/// Args:    bricks, arrows: a page's with a role; checks: the page's design checks
///          (docs/specs/database-design-checks.md)
/// Returns: its problems, the rules of item 20 then the design checks, errors then warnings then
///          hints; a warning or a hint whose owner ignores its rule is set apart (an error is
///          never ignored)
pub fn checked(
    bricks: &[(i64, BrickFields)],
    arrows: &[(i64, ArrowFields)],
    checks: &Checks,
) -> Checked {
    let tables = tables_of(bricks);
    let enums = enums_of(bricks);
    let relations = relations_of(arrows);
    let mut all = problems(bricks, arrows);
    all.extend(design_problems(&tables, &enums, &relations, checks));
    all.sort_by_key(|problem| problem.severity);
    // Each object's rules ignored, by its brick, its column or its arrow
    let mut on_bricks: HashMap<i64, &[String]> = HashMap::new();
    let mut on_columns: HashMap<(i64, u32), &[String]> = HashMap::new();

    for table in &tables {
        on_bricks.insert(table.id, &table.def.ignore);

        for column in &table.def.columns {
            on_columns.insert((table.id, column.id), &column.ignore);
        }
    }

    for item in &enums {
        on_bricks.insert(item.id, &item.def.ignore);
    }

    let on_arrows: HashMap<i64, &[String]> = relations
        .iter()
        .map(|relation| (relation.id, relation.def.ignore.as_slice()))
        .collect();
    let ignores = |owner: Owner| -> &[String] {
        match owner {
            Owner::None => None,
            Owner::Brick(id) => on_bricks.get(&id).copied(),
            Owner::Column(id, column) => on_columns.get(&(id, column)).copied(),
            Owner::Arrow(id) => on_arrows.get(&id).copied(),
        }
        .unwrap_or(&[])
    };
    let (ignored, problems): (Vec<Problem>, Vec<Problem>) = all.into_iter().partition(|problem| {
        problem.severity != Severity::Error
            && ignores(problem.owner)
                .iter()
                .any(|rule| rule == problem.rule)
    });

    Checked { problems, ignored }
}

// A column of a table or a view, by brick and column id: its name and type
fn column_of(tables: &[Table], views: &[View], brick: i64, id: u32) -> Option<(String, String)> {
    if let Some(table) = tables.iter().find(|table| table.id == brick) {
        return table
            .def
            .column(id)
            .map(|(_, column)| (column.name.clone(), column.kind.clone()));
    }

    views
        .iter()
        .find(|view| view.id == brick)?
        .def
        .columns
        .iter()
        .find(|column| column.id == id)
        .map(|column| (column.name.clone(), column.kind.clone()))
}

// "a and b", "a, b and c": the names of a circle of views
fn and_list(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

// The rules of the views (docs/specs/database-schemas-views.md, item 21)
fn view_problems(
    views: &[View],
    tables: &[Table],
    objects: &[NamedObject],
    full_of: &HashMap<i64, String>,
    links: &[ReadLink],
    typed: &dyn Fn(&str, Option<&str>) -> bool,
    problems: &mut Vec<Problem>,
) {
    let problem = |severity, message: String, bricks: Vec<i64>, arrows: Vec<i64>| Problem {
        bricks,
        arrows,
        ..Problem::new("", severity, message)
    };
    let readable = |brick: i64| {
        objects.iter().any(|item| {
            item.id == brick && matches!(item.kind, ObjectKind::Table | ObjectKind::View)
        })
    };
    let is_view = |brick: Option<i64>| brick.is_some_and(|id| views.iter().any(|v| v.id == id));

    // A link from something that is not a view: the link alone is marked
    for link in links.iter().filter(|link| !is_view(link.view)) {
        problems.push(problem(
            Severity::Error,
            "A read link starts on no view".into(),
            vec![],
            vec![link.id],
        ));
    }

    // Each view's reads, by read id: the brick its link ends on (None: missing)
    let mut reads_of: HashMap<i64, HashMap<u32, (i64, Option<i64>)>> = HashMap::new();

    for link in links {
        if let Some(view) = link.view.filter(|id| is_view(Some(*id))) {
            reads_of
                .entry(view)
                .or_default()
                .insert(link.read, (link.id, link.object));
        }
    }

    for view in views {
        let full = full_name(view.def.schema.as_deref(), &view.def.name);
        let name = or_unnamed(&full, "A view");
        let schema = view.def.schema.as_deref();
        let linked = reads_of.get(&view.id);
        // A read's object, when its link ends on a table or a view
        let object_of = |read: u32| -> Option<i64> {
            let (_, object) = linked?.get(&read)?;
            object.filter(|brick| readable(*brick))
        };

        if view.def.columns.is_empty() {
            problems.push(
                problem(
                    Severity::Error,
                    format!("{name} has no columns"),
                    vec![view.id],
                    vec![],
                )
                .rule("no-columns")
                .owned(Owner::None),
            );
        }

        let mut seen: HashMap<String, u32> = HashMap::new();

        for column in &view.def.columns {
            let on_column = |severity, message: String, ids: Vec<u32>| Problem {
                columns: ids.into_iter().map(|id| (view.id, id)).collect(),
                ..problem(severity, message, vec![view.id], vec![])
            };

            if column.name.is_empty() {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("A column of {name} has no name"),
                        vec![column.id],
                    )
                    .rule("column-name")
                    .owned(Owner::None),
                );
                continue;
            }

            if let Some(first) = seen.insert(column.name.to_lowercase(), column.id) {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("{name} has two columns named {}", column.name),
                        vec![first, column.id],
                    )
                    .rule("duplicate-column")
                    .owned(Owner::None),
                );
            }

            if column.kind.trim().is_empty() {
                problems.push(
                    on_column(
                        Severity::Error,
                        format!("{name}.{} has no type", column.name),
                        vec![column.id],
                    )
                    .rule("no-type")
                    .owned(Owner::None),
                );
            } else if !typed(&column.kind, schema) {
                problems.push(
                    on_column(
                        Severity::Warning,
                        format!("{} is not an SQL type", column.kind),
                        vec![column.id],
                    )
                    .rule("unknown-type")
                    .owned(Owner::None),
                );
            }

            let Some(source) = column.source else {
                continue;
            };
            let read_name = view
                .def
                .read(source.read)
                .map_or("its read", |read| read.name.as_str());
            let found = object_of(source.read)
                .and_then(|brick| column_of(tables, views, brick, source.column));

            match found {
                None => problems.push(on_column(
                    Severity::Error,
                    format!(
                        "{name}.{}'s source in {read_name} does not exist",
                        column.name
                    ),
                    vec![column.id],
                )),
                Some((source_name, kind))
                    if !kind.is_empty()
                        && !column.kind.is_empty()
                        && !same_type(&kind, &column.kind) =>
                {
                    problems.push(on_column(
                        Severity::Warning,
                        format!(
                            "{name}.{} is {}, its source {read_name}.{source_name} is {kind}",
                            column.name, column.kind
                        ),
                        vec![column.id],
                    ));
                }
                Some(_) => {}
            }
        }

        // The reads: each linked to a table or a view
        let mut read_objects: Vec<i64> = Vec::new();

        for read in &view.def.reads {
            match linked.and_then(|reads| reads.get(&read.id)) {
                Some((link, Some(object))) if !readable(*object) => problems.push(problem(
                    Severity::Error,
                    format!(
                        "{name} reads {}, which is not a table or a view",
                        full_of.get(object).map_or("something", String::as_str)
                    ),
                    vec![view.id, *object],
                    vec![*link],
                )),
                Some((_, Some(object))) => read_objects.push(*object),
                _ => problems.push(problem(
                    Severity::Error,
                    format!("{name} reads {}, which does not exist", read.name),
                    vec![view.id],
                    vec![],
                )),
            }
        }

        if view.def.reads.is_empty() {
            problems.push(problem(
                Severity::Warning,
                format!("{name} reads no table"),
                vec![view.id],
                vec![],
            ));
        }

        // The query: the names it mentions against the reads (item 17)
        if view.def.query.trim().is_empty() {
            problems.push(problem(
                Severity::Warning,
                format!("{name} has no query"),
                vec![view.id],
                vec![],
            ));
            continue;
        }

        let named = query_names(&view.def.query, objects);

        for id in named
            .iter()
            .filter(|id| **id != view.id && !read_objects.contains(id))
        {
            problems.push(problem(
                Severity::Warning,
                format!(
                    "{name}'s query names {}, which it does not read",
                    full_of[id]
                ),
                vec![view.id],
                vec![],
            ));
        }

        for object in read_objects.iter().filter(|id| !named.contains(id)) {
            problems.push(problem(
                Severity::Warning,
                format!(
                    "{name} reads {}, which its query does not name",
                    full_of[object]
                ),
                vec![view.id],
                vec![],
            ));
        }
    }

    // Views reading each other in a circle, each circle once
    let edges: HashMap<i64, Vec<i64>> = views
        .iter()
        .map(|view| {
            let reads = reads_of.get(&view.id);
            let next = view
                .def
                .reads
                .iter()
                .filter_map(|read| reads?.get(&read.id)?.1)
                .filter(|brick| is_view(Some(*brick)))
                .collect();
            (view.id, next)
        })
        .collect();
    let mut circles: Vec<Vec<i64>> = Vec::new();

    for view in views {
        // The shortest way back to the view, breadth first
        let mut from: HashMap<i64, i64> = HashMap::new();
        let mut queue = std::collections::VecDeque::from([view.id]);
        let mut closed = None;

        while let Some(at) = queue.pop_front() {
            for next in edges.get(&at).into_iter().flatten() {
                if *next == view.id {
                    closed = Some(at);
                    queue.clear();
                    break;
                }

                if !from.contains_key(next) {
                    from.insert(*next, at);
                    queue.push_back(*next);
                }
            }
        }

        let Some(mut at) = closed else {
            continue;
        };
        let mut circle = vec![at];

        while at != view.id {
            at = from[&at];
            circle.push(at);
        }

        circle.reverse();
        let mut sorted = circle.clone();
        sorted.sort_unstable();

        if circles.iter().any(|known| {
            let mut other = known.clone();
            other.sort_unstable();
            other == sorted
        }) {
            continue;
        }

        let names: Vec<String> = circle
            .iter()
            .take(4)
            .map(|id| full_of[id].clone())
            .collect();
        problems.push(problem(
            Severity::Error,
            if circle.len() == 1 {
                format!("{} reads itself", names[0])
            } else {
                format!("{} read each other", and_list(&names))
            },
            circle.clone(),
            vec![],
        ));
        circles.push(circle);
    }
}

#[cfg(test)]
mod tests {
    use super::super::model::{ColumnDef, write_enum, write_relation, write_table};
    use super::*;
    use applied_contracts::arrow::{ArrowEnd, HEAD_ONE};

    // A brick of a role and its text
    fn brick(role: u8, text: &str) -> BrickFields {
        BrickFields {
            x: 0.0,
            y: 0.0,
            width: 280.0,
            height: 100.0,
            fill: 0,
            color: 0,
            border: 0,
            dashed: false,
            text: text.into(),
            text_size: 0,
            align: 0,
            shape: 0,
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

    // A column from a short line: `name type [pk] [unique] [nn]`
    fn column(id: u32, line: &str) -> ColumnDef {
        let words: Vec<&str> = line.split_whitespace().collect();
        let mut column = ColumnDef::blank(id, words[0], words.get(1).copied().unwrap_or(""));
        column.pk = words.contains(&"pk");
        column.unique = words.contains(&"unique");
        column.not_null = column.pk || words.contains(&"nn");
        column
    }

    // A table brick, its columns' ids from 1 in order
    fn table(id: i64, name: &str, lines: &[&str]) -> (i64, BrickFields) {
        let columns: Vec<ColumnDef> = lines
            .iter()
            .enumerate()
            .map(|(i, line)| column(i as u32 + 1, line))
            .collect();
        let def = TableDef {
            name: name.into(),
            schema: None,
            icon: None,
            note: None,
            next: columns.len() as u32 + 1,
            columns,
            ..TableDef::default()
        };

        (id, brick(ROLE_TABLE, &write_table(&def)))
    }

    fn enumeration(id: i64, name: &str, values: &[&str]) -> (i64, BrickFields) {
        let def = EnumDef {
            name: name.into(),
            schema: None,
            values: values
                .iter()
                .map(|value| super::super::model::EnumValue {
                    name: (*value).into(),
                    note: None,
                })
                .collect(),
            ..EnumDef::default()
        };

        (id, brick(ROLE_ENUM, &write_enum(&def)))
    }

    // A relation from a table's column to a table's column, many to one
    fn relation(id: i64, from: (i64, u32), to: Option<(i64, u32)>) -> (i64, ArrowFields) {
        let end = |brick: Option<i64>| ArrowEnd {
            brick: brick.map(|b| b as u64),
            side: 1,
            at: 0.5,
            x: 0.0,
            y: 0.0,
            arrow: None,
            carried: false,
        };
        let def = RelationDef {
            from: from.1,
            to: to.map_or(0, |to| to.1),
            more: Vec::new(),
            on_delete: None,
            on_update: None,
            name: None,
            ignore: Vec::new(),
        };

        (
            id,
            ArrowFields {
                start: end(Some(from.0)),
                end: end(to.map(|to| to.0)),
                width: 0,
                dashed: false,
                start_head: HEAD_ONE_OR_MANY,
                end_head: HEAD_ONE,
                route: 0,
                bends: Vec::new(),
                text: write_relation(&def),
                text_size: 0,
                label_at: 0.5,
                color: 0,
                groups: Vec::new(),
                locked: false,
                role: ROLE_RELATION,
            },
        )
    }

    fn messages(bricks: &[(i64, BrickFields)], arrows: &[(i64, ArrowFields)]) -> Vec<String> {
        problems(bricks, arrows)
            .into_iter()
            .map(|problem| problem.message)
            .collect()
    }

    #[test]
    fn a_sound_database_has_no_problem() {
        let bricks = [
            table(1, "customers", &["id uuid pk", "email text unique"]),
            table(2, "orders", &["id uuid pk", "customer_id uuid nn"]),
        ];

        assert!(messages(&bricks, &[relation(100, (2, 2), Some((1, 1)))]).is_empty());
    }

    #[test]
    fn a_table_without_a_key_or_columns_is_marked() {
        assert_eq!(
            messages(&[table(1, "refunds", &["reason text"])], &[]),
            ["refunds has no primary key"]
        );
        assert_eq!(
            messages(&[table(1, "empty", &[])], &[]),
            ["empty has no columns"]
        );
        // A table brick whose text is no definition is still checked
        assert_eq!(
            messages(&[(1, brick(ROLE_TABLE, "orders"))], &[]),
            ["A table has no columns"]
        );
    }

    #[test]
    fn names_twice_are_errors_naming_the_columns() {
        let bricks = [
            table(1, "orders", &["id uuid pk", "id int"]),
            table(2, "Orders", &["id uuid pk"]),
        ];
        let found = problems(&bricks, &[]);

        assert_eq!(found[0].message, "Two objects are named orders");
        assert_eq!(found[0].bricks, [1, 2]);
        assert_eq!(found[1].message, "orders has two columns named id");
        assert_eq!(found[1].bricks, [1]);
        assert_eq!(found[1].columns, [(1, 1), (1, 2)]);
        assert_eq!(
            found[1].json()["columns"],
            serde_json::json!([{ "brick": 1, "id": 1 }, { "brick": 1, "id": 2 }])
        );
        assert_eq!(found[0].json()["columns"], serde_json::json!([]));
    }

    #[test]
    fn a_column_without_a_type_or_of_an_unknown_type_is_marked() {
        let bricks = [table(1, "t", &["id uuid pk", "name", "size bigness"])];
        let found = problems(&bricks, &[]);

        assert_eq!(found[0].message, "t.name has no type");
        assert_eq!(found[0].severity, Severity::Error);
        assert_eq!(found[0].columns, [(1, 2)]);
        assert_eq!(found[1].message, "bigness is not an SQL type");
        assert_eq!(found[1].severity, Severity::Warning);
        assert_eq!(found[1].columns, [(1, 3)]);
    }

    #[test]
    fn an_enums_name_is_a_type_and_an_enum_needs_values() {
        let bricks = [
            table(1, "orders", &["id uuid pk", "status order_status"]),
            enumeration(2, "order_status", &["placed"]),
        ];
        assert!(messages(&bricks, &[]).is_empty());

        assert_eq!(
            messages(&[enumeration(2, "kind", &[])], &[]),
            ["kind has no values"]
        );
        assert_eq!(
            messages(
                &[
                    enumeration(2, "kind", &["a"]),
                    enumeration(3, "kind", &["b"]),
                    table(4, "Kind", &["id uuid pk"])
                ],
                &[]
            ),
            ["Two objects are named Kind"]
        );
    }

    #[test]
    fn relations_are_checked() {
        let bricks = [
            table(1, "orders", &["id uuid pk", "code text unique"]),
            table(2, "payments", &["id uuid pk", "order_id text", "note text"]),
        ];
        let found = messages(
            &bricks,
            &[
                relation(100, (2, 2), Some((1, 1))),
                relation(101, (2, 2), Some((1, 2))),
                relation(102, (2, 2), None),
                relation(103, (2, 9), Some((1, 1))),
                relation(104, (2, 3), Some((2, 3))),
            ],
        );

        assert_eq!(
            found,
            [
                "payments.order_id and orders.id do not have the same type",
                "payments.order_id refers to no column",
                "A relation must join two columns",
                "payments.note refers to itself",
            ]
        );
        assert_eq!(
            messages(
                &[table(1, "a", &["id uuid pk", "ref text", "label text"])],
                &[relation(100, (1, 3), Some((1, 2)))]
            ),
            ["a.label refers to a.ref, which is not a key"]
        );
        let marked = problems(&bricks, &[relation(100, (2, 2), Some((1, 1)))]);
        assert_eq!(marked[0].arrows, [100]);
        assert_eq!(marked[0].columns, [(2, 2), (1, 1)]);
    }

    // A relation with its pairs after the first, and its actions
    fn composite(
        id: i64,
        from: (i64, u32),
        to: (i64, u32),
        more: &[(u32, u32)],
        on_delete: Option<&str>,
    ) -> (i64, ArrowFields) {
        let mut arrow = relation(id, from, Some(to));
        let mut def = super::super::model::read_relation(&arrow.1.text);
        def.more = more.to_vec();
        def.on_delete = on_delete.map(str::to_owned);
        arrow.1.text = write_relation(&def);
        arrow
    }

    #[test]
    fn composite_relations_are_checked_pair_by_pair() {
        let bricks = [
            table(
                1,
                "order_items",
                &["order_id int pk", "line_no int pk", "qty int"],
            ),
            table(
                2,
                "shipments",
                &[
                    "id int pk",
                    "order_id int nn",
                    "line_no int nn",
                    "line_no2 text",
                ],
            ),
        ];

        // The whole key, in order: no problem
        assert!(messages(&bricks, &[composite(100, (2, 2), (1, 1), &[(3, 2)], None)]).is_empty());
        // Part of the key, a type differing, a column twice, set null on not null
        assert_eq!(
            messages(&bricks, &[composite(100, (2, 2), (1, 1), &[], None)]),
            ["(order_id) is part of order_items' primary key (order_id, line_no)"]
        );
        assert_eq!(
            messages(&bricks, &[composite(100, (2, 2), (1, 1), &[(4, 2)], None)]),
            ["shipments.line_no2 and order_items.line_no do not have the same type"]
        );
        assert_eq!(
            messages(
                &bricks,
                &[composite(100, (2, 2), (1, 1), &[(2, 2)], Some("set null"))]
            ),
            [
                "shipments.order_id is twice in the relation",
                "On delete set null, but order_id is not null",
            ]
        );
        assert_eq!(
            messages(&bricks, &[composite(100, (2, 2), (1, 1), &[(3, 9)], None)]),
            [
                "shipments.line_no refers to no column",
                "(order_id) is part of order_items' primary key (order_id, line_no)",
            ]
        );
    }

    #[test]
    fn many_to_many_is_only_a_warning() {
        let bricks = [
            table(1, "students", &["id uuid pk"]),
            table(2, "courses", &["id uuid pk"]),
        ];
        let mut arrow = relation(100, (1, 1), Some((2, 1)));
        arrow.1.end_head = HEAD_ZERO_OR_MANY;
        let found = problems(&bricks, &[arrow]);

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].severity, Severity::Warning);
        assert_eq!(
            found[0].message,
            "students and courses are many to many: a join table is usual"
        );
    }

    // A table brick in a schema
    fn in_schema(brick: (i64, BrickFields), schema: &str) -> (i64, BrickFields) {
        let (id, mut fields) = brick;
        let text = if fields.role == ROLE_TABLE {
            let mut def = read_table(&fields.text).expect("a table");
            def.schema = Some(schema.into());
            write_table(&def)
        } else {
            let mut def = read_enum(&fields.text).expect("an enum");
            def.schema = Some(schema.into());
            write_enum(&def)
        };
        fields.text = text;
        (id, fields)
    }

    // A view's column in a test: its name, type and source (read, column)
    type Col<'a> = (&'a str, &'a str, Option<(u32, u32)>);

    // A view brick: its query, its reads' names, its columns as (name, type, source)
    fn view(
        id: i64,
        name: &str,
        query: &str,
        reads: &[&str],
        columns: &[Col],
    ) -> (i64, BrickFields) {
        let mut def = ViewDef::new(name);
        def.query = query.into();

        for read in reads {
            def.add_read(read);
        }

        for (name, kind, source) in columns {
            def.add_column(
                name,
                kind,
                source.map(|(read, column)| super::super::views::ViewSource { read, column }),
            );
        }

        (id, brick(ROLE_VIEW, &super::super::views::write_view(&def)))
    }

    // A view's read link to a brick
    fn read_link(id: i64, view: i64, read: u32, object: i64) -> (i64, ArrowFields) {
        let (_, mut arrow) = relation(id, (view, 0), Some((object, 0)));
        arrow.role = ROLE_VIEW_READ;
        arrow.text = super::super::views::write_view_link(read);
        (id, arrow)
    }

    #[test]
    fn names_are_unique_per_schema_and_enums_resolve_from_the_columns_schema() {
        let bricks = [
            table(1, "invoices", &["id uuid pk", "state status"]),
            in_schema(
                table(2, "invoices", &["id uuid pk", "state status"]),
                "billing",
            ),
            in_schema(enumeration(3, "status", &["open"]), "billing"),
        ];

        // The public table's status resolves to no enum: billing's is not in its schema
        assert_eq!(messages(&bricks, &[]), ["status is not an SQL type"]);
        assert_eq!(problems(&bricks, &[])[0].bricks, [1]);

        let twice = [
            in_schema(table(1, "invoices", &["id uuid pk"]), "billing"),
            in_schema(table(2, "Invoices", &["id uuid pk"]), "billing"),
        ];
        assert_eq!(
            messages(&twice, &[]),
            ["Two objects are named billing.invoices"]
        );
        assert_eq!(
            messages(&[table(1, "a.b", &["id uuid pk"])], &[]),
            ["a.b has a dot in its name"]
        );
    }

    #[test]
    fn a_sound_view_has_no_problem() {
        let bricks = [
            in_schema(
                table(1, "invoices", &["id uuid pk", "total numeric"]),
                "billing",
            ),
            view(
                2,
                "unpaid",
                "select id, total from billing.invoices",
                &["billing.invoices"],
                &[
                    ("id", "uuid", Some((1, 1))),
                    ("total", "numeric", Some((1, 2))),
                ],
            ),
        ];

        assert!(messages(&bricks, &[read_link(100, 2, 1, 1)]).is_empty());
    }

    #[test]
    fn a_views_reads_sources_and_query_are_checked() {
        let bricks = [
            table(1, "orders", &["id uuid pk", "total numeric"]),
            table(3, "customers", &["id uuid pk"]),
            enumeration(4, "kind", &["a"]),
            view(
                2,
                "v",
                "select * from orders join customers using (id)",
                &["orders", "gone", "kind"],
                &[
                    ("total", "int", Some((1, 2))),
                    ("lost", "text", Some((1, 9))),
                    ("x", "", None),
                ],
            ),
        ];
        let found = messages(&bricks, &[read_link(100, 2, 1, 1), read_link(101, 2, 3, 4)]);

        assert_eq!(
            found,
            [
                "v.total is int, its source orders.total is numeric",
                "v.lost's source in orders does not exist",
                "v.x has no type",
                "v reads gone, which does not exist",
                "v reads kind, which is not a table or a view",
                "v's query names customers, which it does not read",
            ]
        );

        assert_eq!(
            messages(&[view(2, "w", " ", &[], &[("a", "int", None)])], &[]),
            ["w reads no table", "w has no query"]
        );
    }

    #[test]
    fn views_reading_each_other_are_an_error() {
        let bricks = [
            view(1, "a", "select x from b", &["b"], &[("x", "int", None)]),
            view(2, "b", "select x from a", &["a"], &[("x", "int", None)]),
        ];
        let found = messages(&bricks, &[read_link(100, 1, 1, 2), read_link(101, 2, 1, 1)]);

        assert_eq!(found, ["a and b read each other"]);
    }
}
