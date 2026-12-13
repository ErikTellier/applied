// The Database type's rules (docs/specs/database-editor.md, item 20). A table is one brick with the
// role table whose text is its definition (model.rs), its columns in it; an enum is the same with
// its values; a relation is an arrow with the role relation from a table to a table, its text
// naming the column at each end. A problem names the brick and, for a column, the column's id, so
// the front outlines the row inside the block. A problem marks, it never refuses: many to many,
// for one, is only a warning, an existing database being modelled as it is.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::{ArrowFields, HEAD_MANY, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY};
use applied_contracts::change::BrickFields;

use super::columns::{SQL_TYPES, base_type, same_type};
use super::model::{
    ColumnDef, EnumDef, RelationDef, TableDef, read_enum, read_relation, read_table,
};
use super::{Problem, Severity};

/// The roles of a Database page's bricks and arrows (apps/web/src/diagrams/database.ts). The roles
/// 2 (a table's name), 3 (a column) and 7 (an enum's value) are retired: those are now in the
/// table's and the enum's definitions.
pub const ROLE_TABLE: u8 = 1;
pub const ROLE_RELATION: u8 = 4;
pub const ROLE_GROUP: u8 = 5;
pub const ROLE_ENUM: u8 = 6;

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
                icon: None,
                note: None,
                next: 1,
                columns: Vec::new(),
                indexes: Vec::new(),
                checks: Vec::new(),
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
                values: Vec::new(),
            }),
        })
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
        severity,
        message,
        bricks,
        arrows,
        columns: Vec::new(),
    };

    // Two tables, or two enums, of one name; or a table and an enum (an enum is a type, so its
    // name is the tables' too)
    let named = |list: Vec<(i64, &str)>, what: &str, problems: &mut Vec<Problem>| {
        let mut by_name: Vec<(String, Vec<(i64, &str)>)> = Vec::new();

        for (id, name) in list.into_iter().filter(|(_, name)| !name.is_empty()) {
            let lower = name.to_lowercase();

            match by_name.iter_mut().find(|(key, _)| *key == lower) {
                Some((_, ids)) => ids.push((id, name)),
                None => by_name.push((lower, vec![(id, name)])),
            }
        }

        for (_, ids) in by_name.into_iter().filter(|(_, ids)| ids.len() > 1) {
            problems.push(problem(
                Severity::Error,
                format!("Two {what} are named {}", ids[0].1),
                ids.iter().map(|(id, _)| *id).collect(),
                vec![],
            ));
        }
    };
    named(
        tables
            .iter()
            .map(|table| (table.id, table.def.name.as_str()))
            .collect(),
        "tables",
        &mut problems,
    );
    named(
        enums
            .iter()
            .map(|item| (item.id, item.def.name.as_str()))
            .collect(),
        "enums",
        &mut problems,
    );

    let enum_names: HashSet<String> = enums
        .iter()
        .map(|item| item.def.name.to_lowercase())
        .collect();

    for table in &tables {
        if let Some(other) = enums.iter().find(|item| {
            !table.def.name.is_empty() && item.def.name.eq_ignore_ascii_case(&table.def.name)
        }) {
            problems.push(problem(
                Severity::Error,
                format!("A table and an enum are named {}", table.def.name),
                vec![table.id, other.id],
                vec![],
            ));
        }
    }

    let known: HashSet<&str> = SQL_TYPES.iter().copied().collect();

    for table in &tables {
        let name = or_unnamed(&table.def.name, "A table");

        if table.def.columns.is_empty() {
            problems.push(problem(
                Severity::Warning,
                format!("{name} has no columns"),
                vec![table.id],
                vec![],
            ));
            continue;
        }

        if !table.def.columns.iter().any(|column| column.pk) {
            problems.push(problem(
                Severity::Error,
                format!("{name} has no primary key"),
                vec![table.id],
                vec![],
            ));
        }

        let mut seen: HashMap<String, u32> = HashMap::new();

        for column in &table.def.columns {
            let on_column = |severity, message: String, ids: Vec<u32>| Problem {
                columns: ids.into_iter().map(|id| (table.id, id)).collect(),
                ..problem(severity, message, vec![table.id], vec![])
            };

            if column.name.is_empty() {
                problems.push(on_column(
                    Severity::Error,
                    format!("A column of {name} has no name"),
                    vec![column.id],
                ));
                continue;
            }

            if let Some(first) = seen.insert(column.name.to_lowercase(), column.id) {
                problems.push(on_column(
                    Severity::Error,
                    format!("{name} has two columns named {}", column.name),
                    vec![first, column.id],
                ));
            }

            if column.kind.trim().is_empty() {
                problems.push(on_column(
                    Severity::Error,
                    format!("{name}.{} has no type", column.name),
                    vec![column.id],
                ));
            } else {
                let base = base_type(&column.kind);

                if !known.contains(base.as_str()) && !enum_names.contains(&base) {
                    problems.push(on_column(
                        Severity::Warning,
                        format!("{} is not an SQL type", column.kind),
                        vec![column.id],
                    ));
                }
            }
        }
    }

    // The tables' indexes, checks and generated columns (docs/specs/database-indexes.md)
    problems.extend(super::index_rules::index_problems(&tables));

    for item in &enums {
        if item.def.values.is_empty() {
            problems.push(problem(
                Severity::Warning,
                format!("{} has no values", or_unnamed(&item.def.name, "An enum")),
                vec![item.id],
                vec![],
            ));
        }
    }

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
            problems.push(Problem {
                columns: start
                    .map(|(table, column)| vec![(table.id, column.id)])
                    .unwrap_or_default(),
                ..problem(
                    Severity::Error,
                    message,
                    start.map(|(table, _)| vec![table.id]).unwrap_or_default(),
                    vec![relation.id],
                )
            });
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
                problems.push(on_both(
                    Severity::Error,
                    format!("{} is twice in the relation", dotted(from_table, from)),
                    vec![(from_table.id, from.id)],
                ));
            }

            if earlier.iter().any(|(_, _, _, other)| other.id == to.id) {
                problems.push(on_both(
                    Severity::Error,
                    format!("{} is twice in the relation", dotted(to_table, to)),
                    vec![(to_table.id, to.id)],
                ));
            }
        }

        let mut typed = true;

        for (_, from, _, to) in &joined {
            if from_table.id == to_table.id && from.id == to.id {
                problems.push(on_both(
                    Severity::Error,
                    format!("{} refers to itself", dotted(from_table, from)),
                    pair_columns(from, to),
                ));
                typed = false;
            } else if !from.kind.is_empty()
                && !to.kind.is_empty()
                && !same_type(&from.kind, &to.kind)
            {
                problems.push(on_both(
                    Severity::Error,
                    format!(
                        "{} and {} do not have the same type",
                        dotted(from_table, from),
                        dotted(to_table, to)
                    ),
                    pair_columns(from, to),
                ));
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
            problems.push(on_both(Severity::Warning, message, end_columns.clone()));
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
                problems.push(on_both(
                    Severity::Error,
                    format!("{name} set null, but {} is not null", column.name),
                    vec![(from_table.id, column.id)],
                ));
            }
        }

        if relation.from_many && relation.to_many {
            problems.push(on_both(
                Severity::Warning,
                format!(
                    "{} and {} are many to many: a join table is usual",
                    from_table.def.name, to_table.def.name
                ),
                joined
                    .iter()
                    .flat_map(|(_, from, _, to)| [(from_table.id, from.id), (to_table.id, to.id)])
                    .collect(),
            ));
        }
    }

    problems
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
            icon: None,
            note: None,
            next: columns.len() as u32 + 1,
            columns,
            indexes: Vec::new(),
            checks: Vec::new(),
        };

        (id, brick(ROLE_TABLE, &write_table(&def)))
    }

    fn enumeration(id: i64, name: &str, values: &[&str]) -> (i64, BrickFields) {
        let def = EnumDef {
            name: name.into(),
            values: values
                .iter()
                .map(|value| super::super::model::EnumValue {
                    name: (*value).into(),
                    note: None,
                })
                .collect(),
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

        assert_eq!(found[0].message, "Two tables are named orders");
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
            [
                "Two enums are named kind",
                "A table and an enum are named Kind"
            ]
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
}
