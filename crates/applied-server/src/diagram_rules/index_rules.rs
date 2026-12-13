// The rules of a table's indexes, checks and generated columns (docs/specs/database-indexes.md,
// item 20), run with the Database type's rules (database.rs). Integrity only: a part on a column
// that is not there, an empty expression, names taken, two indexes alike, an expression naming a
// word that is no column. The design checks (a foreign key without an index…) are another spec's,
// through `covering_index` (indexes.rs). A problem names the table's brick and, in `columns`, the
// id of the index, the check or the column it is about (one counter gives them all, so the front
// finds which by the id). Nothing is refused: a problem marks.

use std::collections::HashMap;

use super::database::Table;
use super::indexes::{IndexDef, check_name, expression_tokens, index_name};
use super::model::ColumnDef;
use super::{Problem, Severity};

// An expression as two indexes are compared by: spaces and case aside
fn squeezed(expr: &str) -> String {
    expr.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

// What makes two indexes alike: their parts and directions, their condition and their method
// (the default is btree); unique or not aside
fn likeness(index: &IndexDef) -> String {
    let parts: Vec<String> = index
        .parts
        .iter()
        .map(|part| {
            let what = match part.column {
                Some(id) => format!("#{id}"),
                None => squeezed(part.expr.as_deref().unwrap_or_default()),
            };
            format!("{what}{}", if part.desc { " desc" } else { "" })
        })
        .collect();

    format!(
        "{}|{}|{}",
        parts.join(","),
        squeezed(index.condition.as_deref().unwrap_or_default()),
        index.method.as_deref().unwrap_or("btree")
    )
}

/// index_problems
///
/// Args:    tables: a Database page's tables
/// Returns: the problems of their indexes, checks and generated columns, as item 20 words them
pub fn index_problems(tables: &[Table]) -> Vec<Problem> {
    let mut problems = Vec::new();
    let on = |table: &Table, severity, message: String, ids: Vec<u32>| Problem {
        bricks: vec![table.id],
        columns: ids.into_iter().map(|id| (table.id, id)).collect(),
        ..Problem::new("", severity, message)
    };

    // Index names are the page's, as tables' are (PostgreSQL keeps them in one namespace)
    let mut named: HashMap<String, Vec<(i64, u32, String)>> = HashMap::new();

    for table in tables {
        for index in &table.def.indexes {
            if let Some(name) = &index.name {
                named.entry(name.to_lowercase()).or_default().push((
                    table.id,
                    index.id,
                    name.clone(),
                ));
            }
        }
    }

    let mut taken: Vec<&Vec<(i64, u32, String)>> =
        named.values().filter(|list| list.len() > 1).collect();
    taken.sort_by_key(|list| list[0].0);

    for list in taken {
        problems.push(Problem {
            bricks: list.iter().map(|(brick, _, _)| *brick).collect(),
            columns: list.iter().map(|(brick, id, _)| (*brick, *id)).collect(),
            ..Problem::new(
                "duplicate-name",
                Severity::Error,
                format!("Two indexes are named {}", list[0].2),
            )
        });
    }

    for table in tables {
        let def = &table.def;
        let column_named = |name: &str, quoted: bool| -> Option<&ColumnDef> {
            def.columns.iter().find(|column| {
                if quoted {
                    column.name == name
                } else {
                    column.name.eq_ignore_ascii_case(name)
                }
            })
        };
        // The words of an expression that are not the table's columns
        let strangers = |expr: &str| -> Vec<String> {
            let mut words: Vec<String> = Vec::new();

            for token in expression_tokens(expr) {
                if column_named(&token.name, token.quoted).is_none() && !words.contains(&token.name)
                {
                    words.push(token.name);
                }
            }

            words
        };

        for index in &def.indexes {
            let name = index_name(def, index);

            if let Some(other) = tables
                .iter()
                .find(|other| index.name.is_some() && other.def.name.eq_ignore_ascii_case(&name))
            {
                problems.push(Problem {
                    bricks: vec![table.id, other.id],
                    ..on(
                        table,
                        Severity::Error,
                        format!("A table and an index are named {name}"),
                        vec![index.id],
                    )
                });
            }

            if index.parts.is_empty() {
                problems.push(on(
                    table,
                    Severity::Error,
                    format!("{name} has no columns"),
                    vec![index.id],
                ));
                continue;
            }

            let mut seen: Vec<u32> = Vec::new();

            for part in &index.parts {
                match (part.column, &part.expr) {
                    (Some(id), _) => match def.column(id) {
                        None => problems.push(on(
                            table,
                            Severity::Error,
                            format!("{name} refers to no column"),
                            vec![index.id],
                        )),
                        Some((_, column)) if seen.contains(&id) => problems.push(on(
                            table,
                            Severity::Error,
                            format!("{name} has {} twice", column.name),
                            vec![index.id],
                        )),
                        Some(_) => seen.push(id),
                    },
                    (None, expr) if expr.as_deref().unwrap_or_default().trim().is_empty() => {
                        problems.push(on(
                            table,
                            Severity::Error,
                            format!("{name} has an empty expression"),
                            vec![index.id],
                        ));
                    }
                    (None, Some(expr)) => {
                        for word in strangers(expr) {
                            problems.push(on(
                                table,
                                Severity::Warning,
                                format!("{name} names {word}, not a column of {}", def.name),
                                vec![index.id],
                            ));
                        }
                    }
                    (None, None) => {}
                }
            }

            if let Some(condition) = &index.condition {
                for word in strangers(condition) {
                    problems.push(on(
                        table,
                        Severity::Warning,
                        format!("{name} names {word}, not a column of {}", def.name),
                        vec![index.id],
                    ));
                }
            }

            if index.unique
                && index
                    .method
                    .as_deref()
                    .is_some_and(|method| method != "btree")
            {
                problems.push(on(
                    table,
                    Severity::Warning,
                    format!(
                        "A {} index cannot be unique",
                        index.method.as_deref().unwrap_or_default()
                    ),
                    vec![index.id],
                ));
            }

            // The same as the primary key, or as a column's unique
            if index.condition.is_none() {
                let ids: Vec<Option<u32>> = index.parts.iter().map(|part| part.column).collect();
                let keys: Vec<Option<u32>> = def
                    .columns
                    .iter()
                    .filter(|column| column.pk)
                    .map(|column| Some(column.id))
                    .collect();

                if !keys.is_empty() && ids == keys {
                    problems.push(on(
                        table,
                        Severity::Warning,
                        format!("{name} repeats the primary key"),
                        vec![index.id],
                    ));
                } else if let [Some(id)] = ids.as_slice()
                    && index.unique
                    && let Some((_, column)) = def.column(*id).filter(|(_, column)| column.unique)
                {
                    problems.push(on(
                        table,
                        Severity::Warning,
                        format!("{name} repeats {}'s unique", column.name),
                        vec![index.id],
                    ));
                }
            }
        }

        // Two indexes alike, each pair once
        for (place, index) in def.indexes.iter().enumerate() {
            if index.parts.is_empty() {
                continue;
            }

            if let Some(other) = def.indexes[..place]
                .iter()
                .find(|other| !other.parts.is_empty() && likeness(other) == likeness(index))
            {
                problems.push(on(
                    table,
                    Severity::Warning,
                    format!(
                        "{} has two indexes alike: {} and {}",
                        def.name,
                        index_name(def, other),
                        index_name(def, index)
                    ),
                    vec![other.id, index.id],
                ));
            }
        }

        let mut checks: HashMap<String, u32> = HashMap::new();

        for check in &def.checks {
            let name = check_name(def, check);

            if let Some(first) = checks.insert(name.to_lowercase(), check.id) {
                problems.push(on(
                    table,
                    Severity::Error,
                    format!("{} has two checks named {name}", def.name),
                    vec![first, check.id],
                ));
            }

            if check.expr.trim().is_empty() {
                problems.push(on(
                    table,
                    Severity::Error,
                    format!("{name} is empty"),
                    vec![check.id],
                ));
                continue;
            }

            for word in strangers(&check.expr) {
                problems.push(on(
                    table,
                    Severity::Warning,
                    format!("{name} names {word}, not a column of {}", def.name),
                    vec![check.id],
                ));
            }
        }

        for column in &def.columns {
            let Some(generated) = &column.generated else {
                continue;
            };
            let dotted = format!("{}.{}", def.name, column.name);

            if generated.expr.trim().is_empty() {
                problems.push(on(
                    table,
                    Severity::Error,
                    format!("{dotted} is generated from nothing"),
                    vec![column.id],
                ));
                continue;
            }

            for token in expression_tokens(&generated.expr) {
                match column_named(&token.name, token.quoted) {
                    Some(other) if other.id == column.id => problems.push(on(
                        table,
                        Severity::Error,
                        format!("{dotted} is generated from itself"),
                        vec![column.id],
                    )),
                    Some(other) if other.generated.is_some() => problems.push(on(
                        table,
                        Severity::Warning,
                        format!(
                            "{dotted} is generated from {}, itself generated",
                            other.name
                        ),
                        vec![column.id],
                    )),
                    Some(_) => {}
                    None => problems.push(on(
                        table,
                        Severity::Warning,
                        format!(
                            "{dotted} names {}, not a column of {}",
                            token.name, def.name
                        ),
                        vec![column.id],
                    )),
                }
            }
        }
    }

    problems
}

#[cfg(test)]
mod tests {
    use super::super::indexes::{CheckDef, GeneratedDef, IndexPart};
    use super::super::model::new_table_def;
    use super::*;

    // orders: id (key), customer_id, created_at, code (unique)
    fn orders(id: i64) -> Table {
        let mut def = new_table_def("orders");

        for name in ["customer_id", "created_at", "code"] {
            def.columns
                .push(ColumnDef::blank(def.next, name, "integer"));
            def.next += 1;
        }

        def.columns[3].unique = true;
        Table { id, def }
    }

    fn index(id: u32, parts: &[(Option<u32>, &str)]) -> IndexDef {
        IndexDef {
            id,
            name: None,
            unique: false,
            method: None,
            parts: parts
                .iter()
                .map(|(column, expr)| IndexPart {
                    column: *column,
                    expr: column.is_none().then(|| (*expr).to_owned()),
                    desc: false,
                })
                .collect(),
            condition: None,
            note: None,
        }
    }

    fn messages(tables: &[Table]) -> Vec<String> {
        index_problems(tables)
            .into_iter()
            .map(|problem| problem.message)
            .collect()
    }

    #[test]
    fn a_sound_table_has_no_problem() {
        let mut table = orders(1);
        table
            .def
            .indexes
            .push(index(5, &[(Some(2), ""), (None, "lower(code::text)")]));
        table.def.indexes[0].condition = Some("created_at IS NOT NULL".into());
        table.def.checks.push(CheckDef {
            id: 6,
            name: None,
            expr: "created_at > '2020-01-01' AND code > 0".into(),
            note: None,
        });
        table.def.columns[2].generated = Some(GeneratedDef {
            expr: "customer_id * 2".into(),
            stored: true,
        });

        assert!(messages(&[table]).is_empty());
    }

    #[test]
    fn broken_indexes_are_errors_marking_them() {
        let mut table = orders(1);
        table.def.indexes.push(index(5, &[]));
        table.def.indexes.push(index(6, &[(Some(9), "")]));
        table
            .def
            .indexes
            .push(index(7, &[(Some(2), ""), (Some(2), "")]));
        table.def.indexes.push(index(8, &[(None, " ")]));

        let found = index_problems(&[table]);
        let words: Vec<&str> = found
            .iter()
            .map(|problem| problem.message.as_str())
            .collect();
        assert_eq!(
            words,
            [
                "orders_idx has no columns",
                "orders_column_idx refers to no column",
                "orders_customer_id_customer_id_idx has customer_id twice",
                "orders_expr_idx has an empty expression",
            ]
        );
        assert_eq!(found[0].columns, [(1, 5)]);
        assert_eq!(found[0].severity, Severity::Error);
    }

    #[test]
    fn names_taken_and_indexes_alike() {
        let mut first = orders(1);
        let mut second = orders(2);
        second.def.name = "payments".into();
        first.def.indexes.push(index(5, &[(Some(2), "")]));
        first.def.indexes.push(index(6, &[(Some(2), "")]));
        first.def.indexes[0].name = Some("by_customer".into());
        second.def.indexes.push(index(5, &[(Some(3), "")]));
        second.def.indexes[0].name = Some("BY_CUSTOMER".into());
        second.def.indexes.push(index(6, &[(Some(1), "")]));
        second.def.indexes.push(index(7, &[(Some(4), "")]));
        second.def.indexes[2].unique = true;
        second.def.indexes[2].method = Some("hash".into());
        second.def.indexes.push(index(8, &[(Some(3), "")]));
        second.def.indexes[3].name = Some("Orders".into());

        assert_eq!(
            messages(&[first, second]),
            [
                "Two indexes are named by_customer",
                "orders has two indexes alike: by_customer and orders_customer_id_idx",
                "payments_id_idx repeats the primary key",
                "A hash index cannot be unique",
                "payments_code_key repeats code's unique",
                "A table and an index are named Orders",
                "payments has two indexes alike: BY_CUSTOMER and Orders",
            ]
        );
    }

    #[test]
    fn checks_and_generations_name_columns() {
        let mut table = orders(1);
        table.def.checks.push(CheckDef {
            id: 5,
            name: Some("dates".into()),
            expr: "shipped_at > created_at".into(),
            note: None,
        });
        table.def.checks.push(CheckDef {
            id: 6,
            name: Some("DATES".into()),
            expr: String::new(),
            note: None,
        });
        table.def.columns[1].generated = Some(GeneratedDef {
            expr: "customer_id + 1".into(),
            stored: true,
        });
        table.def.columns[2].generated = Some(GeneratedDef {
            expr: "customer_id".into(),
            stored: false,
        });
        table.def.columns[3].generated = Some(GeneratedDef {
            expr: String::new(),
            stored: true,
        });

        assert_eq!(
            messages(&[table]),
            [
                "dates names shipped_at, not a column of orders",
                "orders has two checks named DATES",
                "DATES is empty",
                "orders.customer_id is generated from itself",
                "orders.created_at is generated from customer_id, itself generated",
                "orders.code is generated from nothing",
            ]
        );
    }
}
