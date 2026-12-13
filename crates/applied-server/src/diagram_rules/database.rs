// The Database type's rules (docs/specs/diagram-pages.md, item 18). A table is a frame with the
// role table; its header and its columns are the bricks of those roles inside it (as a frame
// holds what lies within its box). An enum is the same with values. A relation is an arrow with
// the role relation, from a column (the foreign key) to the column it refers to.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::change::BrickFields;

use super::columns::{Column, base_type, dialect_name, dialect_types, parse_column, same_type};
use super::{Problem, Severity};

/// The roles of a Database page's bricks and arrows (apps/web/src/diagrams/database.ts).
pub const ROLE_TABLE: u8 = 1;
pub const ROLE_TABLE_NAME: u8 = 2;
pub const ROLE_COLUMN: u8 = 3;
pub const ROLE_RELATION: u8 = 4;
pub const ROLE_GROUP: u8 = 5;
pub const ROLE_ENUM: u8 = 6;
pub const ROLE_ENUM_VALUE: u8 = 7;

// How far a row may stick out of its table and still be one of its rows, in board units
const SAME: f64 = 0.5;

/// Table
///
/// Usage:  a table or an enum as the rules read it: its frame's id, its name, and its rows (their
/// ids and their columns read, or their values for an enum), top to bottom.
#[derive(Debug)]
pub struct Table {
    pub id: i64,
    pub name: String,
    pub rows: Vec<(i64, Column)>,
}

/// tables_of
///
/// Args:    bricks: a page's bricks with a role; role: ROLE_TABLE or ROLE_ENUM
/// Returns: its tables (or enums), each with its name and its rows, by frame id
pub fn tables_of(bricks: &[(i64, BrickFields)], role: u8) -> Vec<Table> {
    let row_role = if role == ROLE_ENUM {
        ROLE_ENUM_VALUE
    } else {
        ROLE_COLUMN
    };
    let mut tables = Vec::new();

    for (id, frame) in bricks.iter().filter(|(_, brick)| brick.role == role) {
        let inside = |brick: &BrickFields| {
            brick.x >= frame.x - SAME
                && brick.y >= frame.y - SAME
                && brick.x + brick.width <= frame.x + frame.width + SAME
                && brick.y + brick.height <= frame.y + frame.height + SAME
        };
        let name = bricks
            .iter()
            .find(|(_, brick)| brick.role == ROLE_TABLE_NAME && inside(brick))
            .map(|(_, brick)| header_name(&brick.text))
            .unwrap_or_default();
        let mut rows: Vec<(i64, f64, Column)> = bricks
            .iter()
            .filter(|(_, brick)| brick.role == row_role && inside(brick))
            .map(|(row, brick)| (*row, brick.y, parse_column(&brick.text)))
            .collect();
        rows.sort_by(|a, b| a.1.total_cmp(&b.1));
        tables.push(Table {
            id: *id,
            name,
            rows: rows
                .into_iter()
                .map(|(id, _, column)| (id, column))
                .collect(),
        });
    }

    tables
}

/// header_name
///
/// Args:    text: a header's text, as kept (`**orders**`)
/// Returns: the name, its bold markers taken off
pub fn header_name(text: &str) -> String {
    let trimmed = text.trim();
    let bare = trimmed
        .strip_prefix("**")
        .and_then(|rest| rest.strip_suffix("**"))
        .unwrap_or(trimmed);

    bare.trim().to_owned()
}

/// problems
///
/// Args:    bricks, arrows: a page's with a role; dialect: its setting
/// Returns: its problems, as item 18 words them
pub fn problems(
    bricks: &[(i64, BrickFields)],
    arrows: &[(i64, ArrowFields)],
    dialect: &str,
) -> Vec<Problem> {
    let tables = tables_of(bricks, ROLE_TABLE);
    let enums = tables_of(bricks, ROLE_ENUM);
    let mut problems = Vec::new();
    let error = |message: String, bricks: Vec<i64>, arrows: Vec<i64>| Problem {
        severity: Severity::Error,
        message,
        bricks,
        arrows,
    };
    let warning = |message: String, bricks: Vec<i64>, arrows: Vec<i64>| Problem {
        severity: Severity::Warning,
        message,
        bricks,
        arrows,
    };

    // Two tables, or two enums, of one name
    for (list, what) in [(&tables, "tables"), (&enums, "enums")] {
        let mut by_name: HashMap<String, Vec<i64>> = HashMap::new();

        for table in list.iter().filter(|table| !table.name.is_empty()) {
            by_name
                .entry(table.name.to_lowercase())
                .or_default()
                .push(table.id);
        }

        let mut named: Vec<_> = by_name
            .into_iter()
            .filter(|(_, ids)| ids.len() > 1)
            .collect();
        named.sort_by_key(|(_, ids)| ids[0]);

        for (_, ids) in named {
            let name = list
                .iter()
                .find(|table| table.id == ids[0])
                .map(|table| table.name.clone())
                .unwrap_or_default();
            problems.push(error(format!("Two {what} are named {name}"), ids, vec![]));
        }
    }

    let enum_names: HashSet<String> = enums.iter().map(|e| e.name.to_lowercase()).collect();
    let known: HashSet<&str> = dialect_types(dialect).iter().copied().collect();

    for table in &tables {
        let name = if table.name.is_empty() {
            "A table"
        } else {
            &table.name
        };

        if table.rows.is_empty() {
            problems.push(warning(
                format!("{name} has no columns"),
                vec![table.id],
                vec![],
            ));
            continue;
        }

        if !table.rows.iter().any(|(_, column)| column.pk) {
            problems.push(error(
                format!("{name} has no primary key"),
                vec![table.id],
                vec![],
            ));
        }

        let mut seen: HashMap<String, i64> = HashMap::new();

        for (row, column) in &table.rows {
            if column.name.is_empty() {
                continue;
            }

            if let Some(first) = seen.insert(column.name.to_lowercase(), *row) {
                problems.push(error(
                    format!("{name} has two columns named {}", column.name),
                    vec![first, *row],
                    vec![],
                ));
            }

            if column.kind.is_empty() {
                problems.push(error(
                    format!("{name}.{} has no type", column.name),
                    vec![*row],
                    vec![],
                ));
            } else {
                let base = base_type(&column.kind);

                if !known.contains(base.as_str()) && !enum_names.contains(&base) {
                    problems.push(warning(
                        format!("{} is not a {} type", column.kind, dialect_name(dialect)),
                        vec![*row],
                        vec![],
                    ));
                }
            }
        }
    }

    for item in &enums {
        if item.rows.is_empty() {
            let name = if item.name.is_empty() {
                "An enum"
            } else {
                &item.name
            };
            problems.push(warning(
                format!("{name} has no values"),
                vec![item.id],
                vec![],
            ));
        }
    }

    // The relations: from a column to a column
    let column_of: HashMap<i64, (&Table, &Column)> = tables
        .iter()
        .flat_map(|table| {
            table
                .rows
                .iter()
                .map(move |(id, column)| (*id, (table, column)))
        })
        .collect();
    let named = |table: &Table, column: &Column| format!("{}.{}", table.name, column.name);

    for (id, arrow) in arrows
        .iter()
        .filter(|(_, arrow)| arrow.role == ROLE_RELATION)
    {
        let start = arrow
            .start
            .brick
            .and_then(|brick| column_of.get(&(brick as i64)));
        let end = arrow
            .end
            .brick
            .and_then(|brick| column_of.get(&(brick as i64)));

        match (start, end) {
            (Some((table, column)), None) => problems.push(error(
                format!("{} refers to no column", named(table, column)),
                vec![],
                vec![*id],
            )),
            (None, _) => problems.push(error(
                "A relation must join two columns".into(),
                vec![],
                vec![*id],
            )),
            (Some((from_table, from)), Some((to_table, to))) => {
                let rows = vec![
                    arrow.start.brick.unwrap_or_default() as i64,
                    arrow.end.brick.unwrap_or_default() as i64,
                ];

                if !from.kind.is_empty() && !to.kind.is_empty() && !same_type(&from.kind, &to.kind)
                {
                    problems.push(error(
                        format!(
                            "{} and {} do not have the same type",
                            named(from_table, from),
                            named(to_table, to)
                        ),
                        rows,
                        vec![*id],
                    ));
                } else if !to.pk && !to.unique {
                    problems.push(warning(
                        format!(
                            "{} refers to {}, which is not a key",
                            named(from_table, from),
                            named(to_table, to)
                        ),
                        rows,
                        vec![*id],
                    ));
                }
            }
        }
    }

    problems
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::arrow::ArrowEnd;

    // A brick of a role, its box and its text
    fn brick(role: u8, x: f64, y: f64, width: f64, height: f64, text: &str) -> BrickFields {
        BrickFields {
            x,
            y,
            width,
            height,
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

    // A table at a place: its frame, its header and its rows, ids from `first`
    fn table(first: i64, x: f64, name: &str, lines: &[&str]) -> Vec<(i64, BrickFields)> {
        let height = 34.0 + 30.0 * lines.len() as f64;
        let mut bricks = vec![
            (first, brick(ROLE_TABLE, x, 0.0, 240.0, height, "")),
            (
                first + 1,
                brick(ROLE_TABLE_NAME, x, 0.0, 240.0, 34.0, &format!("**{name}**")),
            ),
        ];

        for (i, line) in lines.iter().enumerate() {
            bricks.push((
                first + 2 + i as i64,
                brick(ROLE_COLUMN, x, 34.0 + 30.0 * i as f64, 240.0, 30.0, line),
            ));
        }

        bricks
    }

    // A relation from a row to a row, or to nothing
    fn relation(id: i64, from: i64, to: Option<i64>) -> (i64, ArrowFields) {
        let end = |brick: Option<i64>| ArrowEnd {
            brick: brick.map(|b| b as u64),
            side: 0,
            at: 0.5,
            x: 0.0,
            y: 0.0,
            arrow: None,
            carried: false,
        };

        (
            id,
            ArrowFields {
                start: end(Some(from)),
                end: end(to),
                width: 0,
                dashed: false,
                start_head: 0,
                end_head: 0,
                route: 0,
                bends: Vec::new(),
                text: String::new(),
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
        problems(bricks, arrows, "postgresql")
            .into_iter()
            .map(|problem| problem.message)
            .collect()
    }

    #[test]
    fn a_sound_database_has_no_problem() {
        let mut bricks = table(1, 0.0, "customers", &["id uuid pk", "email text unique"]);
        bricks.extend(table(
            10,
            400.0,
            "orders",
            &["id uuid pk", "customer_id uuid"],
        ));

        assert!(messages(&bricks, &[relation(100, 13, Some(3))]).is_empty());
    }

    #[test]
    fn a_table_without_a_key_is_an_error() {
        let bricks = table(1, 0.0, "refunds", &["reason text"]);

        assert_eq!(messages(&bricks, &[]), ["refunds has no primary key"]);
    }

    #[test]
    fn names_twice_are_errors() {
        let mut bricks = table(1, 0.0, "orders", &["id uuid pk", "id int"]);
        bricks.extend(table(10, 400.0, "Orders", &["id uuid pk"]));
        let found = messages(&bricks, &[]);

        assert!(found.contains(&"Two tables are named orders".to_owned()));
        assert!(found.contains(&"orders has two columns named id".to_owned()));
    }

    #[test]
    fn a_column_without_a_type_or_of_an_unknown_type_is_marked() {
        let bricks = table(1, 0.0, "t", &["id uuid pk", "name", "size bigness"]);
        let found = problems(&bricks, &[], "postgresql");

        assert_eq!(found[0].message, "t.name has no type");
        assert_eq!(found[0].severity, Severity::Error);
        assert_eq!(found[1].message, "bigness is not a PostgreSQL type");
        assert_eq!(found[1].severity, Severity::Warning);
    }

    #[test]
    fn an_enums_name_is_a_type() {
        let mut bricks = table(1, 0.0, "orders", &["id uuid pk", "status order_status"]);
        bricks.push((20, brick(ROLE_ENUM, 400.0, 0.0, 170.0, 60.0, "")));
        bricks.push((
            21,
            brick(ROLE_TABLE_NAME, 400.0, 0.0, 170.0, 34.0, "**order_status**"),
        ));
        bricks.push((22, brick(ROLE_ENUM_VALUE, 400.0, 34.0, 170.0, 26.0, "new")));

        assert!(messages(&bricks, &[]).is_empty());
    }

    #[test]
    fn an_enum_without_values_is_a_warning() {
        let bricks = vec![
            (20, brick(ROLE_ENUM, 400.0, 0.0, 170.0, 34.0, "")),
            (
                21,
                brick(ROLE_TABLE_NAME, 400.0, 0.0, 170.0, 34.0, "**kind**"),
            ),
        ];

        assert_eq!(messages(&bricks, &[]), ["kind has no values"]);
    }

    #[test]
    fn relations_are_checked() {
        let mut bricks = table(1, 0.0, "orders", &["id uuid pk", "code text unique"]);
        bricks.extend(table(
            10,
            400.0,
            "payments",
            &["id uuid pk", "order_id text", "note text"],
        ));
        let found = messages(
            &bricks,
            &[
                relation(100, 13, Some(3)),
                relation(101, 14, Some(4)),
                relation(102, 13, None),
                relation(103, 1, Some(2)),
            ],
        );

        assert_eq!(
            found,
            [
                "payments.order_id and orders.id do not have the same type",
                "payments.order_id refers to no column",
                "A relation must join two columns",
            ]
        );
        assert!(
            !messages(&bricks, &[relation(101, 14, Some(4))])
                .iter()
                .any(|m| m.contains("not a key"))
        );
        assert_eq!(
            messages(
                &table(1, 0.0, "a", &["id uuid pk", "ref text", "label text"]),
                &[relation(100, 5, Some(4))]
            ),
            ["a.label refers to a.ref, which is not a key"]
        );
    }

    #[test]
    fn an_empty_table_is_a_warning() {
        let bricks = table(1, 0.0, "empty", &[]);

        assert_eq!(messages(&bricks, &[]), ["empty has no columns"]);
    }
}
