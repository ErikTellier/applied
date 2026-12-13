// A table's indexes, checks and generated columns (docs/specs/database-indexes.md): the server's
// side of apps/web/src/diagrams/database-indexes.ts. They are parts of the table's definition
// (model.rs), written in its text only when set, so a table without them keeps its text. This
// reads and writes them as the front does, gives the automatic names, the index that serves a
// lookup (`covering_index`, which the design checks rely on), the edits `edit_database` makes
// (a column renamed or deleted followed), and the one small tokenizer that finds the names an SQL
// expression uses. Both suites check the shared fixtures (packages/contracts/fixtures/
// database-definitions.json and database-expressions.json).

use std::collections::HashSet;

use serde_json::{Value, json};

use super::model::{TableDef, string_or_none, whole};

/// The methods an index may name; none means the database's default (btree).
pub const INDEX_METHODS: [&str; 8] = [
    "btree", "hash", "gin", "gist", "brin", "spgist", "fulltext", "spatial",
];

/// IndexPart
///
/// Usage:  one part of an index, in its order: a column of the table (its id) or an expression as
/// written (exactly one of the two is set), and its direction.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IndexPart {
    pub column: Option<u32>,
    pub expr: Option<String>,
    pub desc: bool,
}

/// IndexDef
///
/// Usage:  an index of a table: its id (from the table's counter, shared with the columns and
/// the checks), its name (None: automatic), whether it is unique, its method (None: the default),
/// its parts in order, its condition (`where`, None: not partial) and its note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IndexDef {
    pub id: u32,
    pub name: Option<String>,
    pub unique: bool,
    pub method: Option<String>,
    pub parts: Vec<IndexPart>,
    pub condition: Option<String>,
    pub note: Option<String>,
}

/// CheckDef
///
/// Usage:  a check constraint of a table: its id, its name (None: automatic), its expression (''
/// for none yet, a problem) and its note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CheckDef {
    pub id: u32,
    pub name: Option<String>,
    pub expr: String,
    pub note: Option<String>,
}

/// GeneratedDef
///
/// Usage:  a generated column's expression ('' for none yet) and whether it is stored (or
/// virtual).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GeneratedDef {
    pub expr: String,
    pub stored: bool,
}

fn objects(value: Option<&Value>) -> impl Iterator<Item = &serde_json::Map<String, Value>> {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
}

fn read_part(item: &serde_json::Map<String, Value>) -> Option<IndexPart> {
    let column = whole(item.get("column"), 0);
    let desc = item.get("desc") == Some(&Value::Bool(true));

    if column > 0 {
        return Some(IndexPart {
            column: Some(column),
            expr: None,
            desc,
        });
    }

    item.get("expr")
        .and_then(Value::as_str)
        .map(|expr| IndexPart {
            column: None,
            expr: Some(expr.to_owned()),
            desc,
        })
}

/// read_indexes
///
/// Args:    value: a definition's `indexes`; seen: the ids the table gave already (its
///          columns'), added to as indexes are read
/// Returns: the indexes, as the front reads them: an index with no id or an id seen before left
///          out, a part with neither a column nor an expression left out, an unknown method none
pub fn read_indexes(value: Option<&Value>, seen: &mut HashSet<u32>) -> Vec<IndexDef> {
    let mut indexes = Vec::new();

    for item in objects(value) {
        let id = whole(item.get("id"), 0);

        if id == 0 || !seen.insert(id) {
            continue;
        }

        indexes.push(IndexDef {
            id,
            name: string_or_none(item.get("name")),
            unique: item.get("unique") == Some(&Value::Bool(true)),
            method: item
                .get("method")
                .and_then(Value::as_str)
                .filter(|method| INDEX_METHODS.contains(method))
                .map(str::to_owned),
            parts: objects(item.get("parts")).filter_map(read_part).collect(),
            condition: string_or_none(item.get("where")),
            note: string_or_none(item.get("note")),
        });
    }

    indexes
}

/// read_checks
///
/// Args:    value: a definition's `checks`; seen: the ids the table gave already, added to
/// Returns: the checks, one with no id or an id seen before left out
pub fn read_checks(value: Option<&Value>, seen: &mut HashSet<u32>) -> Vec<CheckDef> {
    let mut checks = Vec::new();

    for item in objects(value) {
        let id = whole(item.get("id"), 0);

        if id == 0 || !seen.insert(id) {
            continue;
        }

        checks.push(CheckDef {
            id,
            name: string_or_none(item.get("name")),
            expr: item
                .get("expr")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            note: string_or_none(item.get("note")),
        });
    }

    checks
}

/// read_generated
///
/// Args:    value: a column's `generated`
/// Returns: its generation, or None for a plain column (null, missing, or not an object)
pub fn read_generated(value: Option<&Value>) -> Option<GeneratedDef> {
    let item = value?.as_object()?;

    Some(GeneratedDef {
        expr: item
            .get("expr")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        stored: item.get("stored") != Some(&Value::Bool(false)),
    })
}

/// index_json, check_json, generated_json
///
/// Args:    a part of a table
/// Returns: its canonical object: keys in a fixed order, nulls written
pub fn index_json(index: &IndexDef) -> Value {
    let parts: Vec<Value> = index
        .parts
        .iter()
        .map(|part| {
            json!({
                "column": part.column,
                "expr": if part.column.is_none() {
                    Some(part.expr.clone().unwrap_or_default())
                } else {
                    None
                },
                "desc": part.desc,
            })
        })
        .collect();

    json!({
        "id": index.id,
        "name": index.name,
        "unique": index.unique,
        "method": index.method,
        "parts": parts,
        "where": index.condition,
        "note": index.note,
    })
}

pub fn check_json(check: &CheckDef) -> Value {
    json!({ "id": check.id, "name": check.name, "expr": check.expr, "note": check.note })
}

pub fn generated_json(generated: &GeneratedDef) -> Value {
    json!({ "expr": generated.expr, "stored": generated.stored })
}

// --- Names -------------------------------------------------------------------------------------

/// auto_index_name
///
/// Args:    table: a definition; index: one of its indexes
/// Returns: the name PostgreSQL would give it: the table's, its parts' columns (`expr` for an
///          expression) joined by `_`, then `_key` for a unique index or `_idx`
pub fn auto_index_name(table: &TableDef, index: &IndexDef) -> String {
    let mut words = vec![table.name.clone()];

    for part in &index.parts {
        words.push(match part.column {
            None => "expr".to_owned(),
            Some(id) => table
                .column(id)
                .map_or_else(|| "column".to_owned(), |(_, column)| column.name.clone()),
        });
    }

    words.push(if index.unique { "key" } else { "idx" }.to_owned());
    words.join("_")
}

/// auto_check_name
///
/// Args:    table: a definition; check: one of its checks
/// Returns: `<table>_check` for the first, then `<table>_check1`, `_check2`… by its place
pub fn auto_check_name(table: &TableDef, check: &CheckDef) -> String {
    match table.checks.iter().position(|item| item.id == check.id) {
        Some(place) if place > 0 => format!("{}_check{place}", table.name),
        _ => format!("{}_check", table.name),
    }
}

/// An index's name: its own, else its automatic one.
pub fn index_name(table: &TableDef, index: &IndexDef) -> String {
    index
        .name
        .clone()
        .unwrap_or_else(|| auto_index_name(table, index))
}

/// A check's name: its own, else its automatic one.
pub fn check_name(table: &TableDef, check: &CheckDef) -> String {
    check
        .name
        .clone()
        .unwrap_or_else(|| auto_check_name(table, check))
}

/// footer_summary
///
/// Args:    table: a definition
/// Returns: its folded footer's line, `3 indexes · 1 check`, or '' when it has neither
pub fn footer_summary(table: &TableDef) -> String {
    let count =
        |n: usize, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    let mut words = Vec::new();

    if !table.indexes.is_empty() {
        words.push(count(table.indexes.len(), "index", "indexes"));
    }

    if !table.checks.is_empty() {
        words.push(count(table.checks.len(), "check", "checks"));
    }

    words.join(" · ")
}

/// is_indexed
///
/// Args:    table: a definition; column: one of its columns' id
/// Returns: whether the column is a part of one of its indexes (its row shows `IX`)
pub fn is_indexed(table: &TableDef, column: u32) -> bool {
    table
        .indexes
        .iter()
        .any(|index| index.parts.iter().any(|part| part.column == Some(column)))
}

// --- The index other specs rely on ---------------------------------------------------------------

/// Covering
///
/// Usage:  what serves a lookup on some columns: an index (its id), the primary key, or a column
/// marked unique (its id).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Covering {
    Index(u32),
    Primary,
    Unique(u32),
}

/// covering_index
///
/// Args:    table: a definition; columns: the ids of the columns looked up (a foreign key's)
/// Returns: the first thing that serves a lookup on them, as the front's coveringIndex: an index
///          whose leading parts are exactly those columns, in any order, as columns, with no
///          condition; the primary key whose leading columns are those; a column marked Unique
///          when it is the one looked up. The design checks rely on this alone.
pub fn covering_index(table: &TableDef, columns: &[u32]) -> Option<Covering> {
    let wanted: HashSet<u32> = columns.iter().copied().collect();

    if wanted.is_empty() {
        return None;
    }

    let leads = |ids: &[Option<u32>]| {
        ids.len() >= wanted.len()
            && ids[..wanted.len()]
                .iter()
                .all(|id| id.is_some_and(|id| wanted.contains(&id)))
    };

    for index in &table.indexes {
        let ids: Vec<Option<u32>> = index.parts.iter().map(|part| part.column).collect();

        if index.condition.is_none() && leads(&ids) {
            return Some(Covering::Index(index.id));
        }
    }

    let keys: Vec<Option<u32>> = table
        .columns
        .iter()
        .filter(|column| column.pk)
        .map(|column| Some(column.id))
        .collect();

    if !keys.is_empty() && leads(&keys) {
        return Some(Covering::Primary);
    }

    match columns {
        [only] => table
            .columns
            .iter()
            .find(|column| column.unique && column.id == *only)
            .map(|column| Covering::Unique(column.id)),
        _ => None,
    }
}

// --- Expressions -------------------------------------------------------------------------------

/// The words an expression may use that are not names: SQL's keywords and literals (as the
/// front's SQL_WORDS).
pub const SQL_WORDS: [&str; 60] = [
    "all",
    "and",
    "any",
    "array",
    "as",
    "asc",
    "at",
    "between",
    "both",
    "case",
    "cast",
    "collate",
    "current_date",
    "current_time",
    "current_timestamp",
    "current_user",
    "day",
    "default",
    "desc",
    "distinct",
    "else",
    "end",
    "escape",
    "exists",
    "false",
    "first",
    "from",
    "hour",
    "ilike",
    "in",
    "interval",
    "is",
    "isnull",
    "last",
    "leading",
    "like",
    "localtime",
    "localtimestamp",
    "minute",
    "month",
    "not",
    "notnull",
    "null",
    "nulls",
    "or",
    "second",
    "session_user",
    "similar",
    "some",
    "then",
    "time",
    "trailing",
    "true",
    "unknown",
    "user",
    "when",
    "with",
    "without",
    "year",
    "zone",
];

/// ExpressionName
///
/// Usage:  a name an expression uses: as written (a quoted one without its quotes), whether it
/// was quoted (then compared exactly, else case aside), and where it lies in the text, in bytes
/// (its quotes included).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExpressionName {
    pub name: String,
    pub quoted: bool,
    pub start: usize,
    pub end: usize,
}

fn word_start(c: char) -> bool {
    c.is_ascii_alphabetic() || c == '_' || u32::from(c) >= 0xC0
}

fn word_char(c: char) -> bool {
    word_start(c) || c.is_ascii_digit() || c == '$'
}

/// expression_tokens
///
/// Args:    expr: an SQL expression as written
/// Returns: the names it uses, in order, as the front's expressionTokens: words that are not
///          SQL's keywords or literals, not a function called (followed by `(`), not a type (the
///          words after `::`), not a qualifier (followed by `.`); literals and operators skipped
pub fn expression_tokens(expr: &str) -> Vec<ExpressionName> {
    let chars: Vec<(usize, char)> = expr.char_indices().collect();
    let byte = |k: usize| chars.get(k).map_or(expr.len(), |(at, _)| *at);
    let char_at = |k: usize| chars.get(k).map(|(_, c)| *c);
    let next_char = |from: usize| {
        let mut k = from;

        while char_at(k).is_some_and(char::is_whitespace) {
            k += 1;
        }

        char_at(k)
    };
    let mut names = Vec::new();
    let mut at = 0;
    let mut after_cast = false;

    while let Some(c) = char_at(at) {
        if c == '\'' {
            at += 1;

            while let Some(inner) = char_at(at) {
                if inner == '\'' && char_at(at + 1) == Some('\'') {
                    at += 2;
                } else if inner == '\'' {
                    at += 1;
                    break;
                } else {
                    at += 1;
                }
            }

            after_cast = false;
            continue;
        }

        if c == '"' {
            let start = at;
            let mut name = String::new();
            at += 1;

            while let Some(inner) = char_at(at) {
                if inner == '"' && char_at(at + 1) == Some('"') {
                    name.push('"');
                    at += 2;
                } else if inner == '"' {
                    at += 1;
                    break;
                } else {
                    name.push(inner);
                    at += 1;
                }
            }

            let follows = next_char(at);

            if !after_cast && follows != Some('(') && follows != Some('.') && !name.is_empty() {
                names.push(ExpressionName {
                    name,
                    quoted: true,
                    start: byte(start),
                    end: byte(at),
                });
            }

            after_cast = false;
            continue;
        }

        if c.is_ascii_digit() {
            while char_at(at)
                .is_some_and(|d| d.is_ascii_digit() || d == '.' || d == 'e' || d == 'E')
            {
                at += 1;
            }

            continue;
        }

        if word_start(c) {
            let start = at;

            while char_at(at).is_some_and(word_char) {
                at += 1;
            }

            let name = &expr[byte(start)..byte(at)];
            let follows = next_char(at);

            if !after_cast
                && follows != Some('(')
                && follows != Some('.')
                && !SQL_WORDS.contains(&name.to_lowercase().as_str())
            {
                names.push(ExpressionName {
                    name: name.to_owned(),
                    quoted: false,
                    start: byte(start),
                    end: byte(at),
                });
            }

            // A type's words after `::` (`character varying`) are all the type's
            continue;
        }

        if c == ':' && char_at(at + 1) == Some(':') {
            after_cast = true;
            at += 2;
            continue;
        }

        if !c.is_whitespace() {
            after_cast = false;
        }

        at += 1;
    }

    names
}

/// expression_names
///
/// Args:    expr: an SQL expression
/// Returns: the names it uses, each once, in order
pub fn expression_names(expr: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();

    for token in expression_tokens(expr) {
        if !names.contains(&token.name) {
            names.push(token.name);
        }
    }

    names
}

fn same_name(token: &ExpressionName, name: &str) -> bool {
    if token.quoted {
        token.name == name
    } else {
        token.name.to_lowercase() == name.to_lowercase()
    }
}

/// rename_in_expression
///
/// Args:    expr: an SQL expression; from: a column's old name; to: its new one
/// Returns: the expression with every use of the name replaced (whole names only, outside string
///          literals; a quoted one stays quoted)
pub fn rename_in_expression(expr: &str, from: &str, to: &str) -> String {
    let mut out = String::new();
    let mut at = 0;

    for token in expression_tokens(expr) {
        if same_name(&token, from) {
            out.push_str(&expr[at..token.start]);

            if token.quoted {
                out.push('"');
                out.push_str(&to.replace('"', "\"\""));
                out.push('"');
            } else {
                out.push_str(to);
            }

            at = token.end;
        }
    }

    out.push_str(&expr[at..]);
    out
}

/// names_column
///
/// Args:    expr: an SQL expression; name: a column's name
/// Returns: whether the expression uses the column
pub fn names_column(expr: &str, name: &str) -> bool {
    expression_tokens(expr)
        .iter()
        .any(|token| same_name(token, name))
}

// --- Edits -------------------------------------------------------------------------------------

/// without_columns
///
/// Args:    table: a definition whose columns `ids` were removed
/// Purpose: takes those columns out of its indexes; an index left with no part is deleted
pub fn without_columns(table: &mut TableDef, ids: &[u32]) {
    for index in &mut table.indexes {
        index
            .parts
            .retain(|part| part.column.is_none_or(|column| !ids.contains(&column)));
    }

    table.indexes.retain(|index| !index.parts.is_empty());
}

/// rename_column
///
/// Args:    table: a definition; id: a column's; name: its new name
/// Purpose: renames the column and replaces its old name in the table's expressions: the
///          checks, the generations, the indexes' expressions and conditions, the columns' own
///          checks
pub fn rename_column(table: &mut TableDef, id: u32, name: &str) {
    let Some((place, column)) = table.column(id) else {
        return;
    };
    let old = column.name.clone();
    table.columns[place].name = name.to_owned();

    if old.is_empty() || old == name {
        return;
    }

    let swap = |expr: &mut String| *expr = rename_in_expression(expr, &old, name);

    for column in &mut table.columns {
        if let Some(check) = &mut column.check {
            swap(check);
        }

        if let Some(generated) = &mut column.generated {
            swap(&mut generated.expr);
        }
    }

    for index in &mut table.indexes {
        for part in &mut index.parts {
            if let Some(expr) = &mut part.expr {
                swap(expr);
            }
        }

        if let Some(condition) = &mut index.condition {
            swap(condition);
        }
    }

    for check in &mut table.checks {
        swap(&mut check.expr);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diagram_rules::model::{ColumnDef, new_table_def, read_table, write_table};

    fn fixtures() -> Value {
        serde_json::from_str(include_str!(
            "../../../../packages/contracts/fixtures/database-expressions.json"
        ))
        .expect("the fixtures are JSON")
    }

    // orders: id, customer_id, created_at, status
    fn orders() -> TableDef {
        let mut table = new_table_def("orders");

        for name in ["customer_id", "created_at", "status"] {
            table
                .columns
                .push(ColumnDef::blank(table.next, name, "integer"));
            table.next += 1;
        }

        table
    }

    fn index(id: u32, columns: &[u32]) -> IndexDef {
        IndexDef {
            id,
            name: None,
            unique: false,
            method: None,
            parts: columns
                .iter()
                .map(|column| IndexPart {
                    column: Some(*column),
                    expr: None,
                    desc: false,
                })
                .collect(),
            condition: None,
            note: None,
        }
    }

    #[test]
    fn finds_and_renames_the_names_as_the_fixtures_say() {
        let fixtures = fixtures();

        for case in fixtures["names"].as_array().expect("names") {
            let expr = case["expr"].as_str().expect("an expression");
            assert_eq!(json!(expression_names(expr)), case["names"], "{expr}");
        }

        for case in fixtures["renames"].as_array().expect("renames") {
            let expr = case["expr"].as_str().expect("an expression");
            let out = rename_in_expression(
                expr,
                case["from"].as_str().expect("from"),
                case["to"].as_str().expect("to"),
            );
            assert_eq!(json!(out), case["out"], "{expr}");
        }
    }

    #[test]
    fn names_indexes_and_checks_and_sums_them_up() {
        let mut table = orders();
        table.indexes.push(index(5, &[2, 3]));
        table.checks.push(CheckDef {
            id: 6,
            name: None,
            expr: "a > 0".into(),
            note: None,
        });
        table.checks.push(CheckDef {
            id: 7,
            name: None,
            expr: "b > 0".into(),
            note: None,
        });
        table.next = 8;

        assert_eq!(
            auto_index_name(&table, &table.indexes[0]),
            "orders_customer_id_created_at_idx"
        );
        assert_eq!(auto_check_name(&table, &table.checks[0]), "orders_check");
        assert_eq!(auto_check_name(&table, &table.checks[1]), "orders_check1");
        assert_eq!(footer_summary(&table), "1 index · 2 checks");
        assert!(is_indexed(&table, 3) && !is_indexed(&table, 4));
        // Written and read back alike
        assert_eq!(read_table(&write_table(&table)), Some(table));
    }

    #[test]
    fn follows_a_column_renamed_or_deleted() {
        let mut table = orders();
        table.indexes.push(index(5, &[2, 3]));
        table.indexes.push(index(6, &[2]));
        table.indexes[1].condition = Some("created_at IS NULL".into());
        table.checks.push(CheckDef {
            id: 7,
            name: None,
            expr: "created_at > now()".into(),
            note: None,
        });
        table.columns[3].generated = Some(GeneratedDef {
            expr: "created_at::text".into(),
            stored: true,
        });

        let mut renamed = table.clone();
        rename_column(&mut renamed, 3, "placed_at");
        assert_eq!(renamed.columns[2].name, "placed_at");
        assert_eq!(renamed.checks[0].expr, "placed_at > now()");
        assert_eq!(
            renamed.columns[3]
                .generated
                .as_ref()
                .map(|g| g.expr.as_str()),
            Some("placed_at::text")
        );
        assert_eq!(
            renamed.indexes[1].condition.as_deref(),
            Some("placed_at IS NULL")
        );

        without_columns(&mut table, &[2]);
        assert_eq!(table.indexes.len(), 1);
        assert_eq!(table.indexes[0].parts[0].column, Some(3));
    }

    #[test]
    fn finds_the_index_that_serves_a_lookup() {
        let mut table = orders();
        assert_eq!(covering_index(&table, &[2]), None);
        assert_eq!(covering_index(&table, &[1]), Some(Covering::Primary));

        table.indexes.push(index(5, &[3, 2]));
        assert_eq!(covering_index(&table, &[2]), None);
        assert_eq!(covering_index(&table, &[2, 3]), Some(Covering::Index(5)));
        assert_eq!(covering_index(&table, &[3]), Some(Covering::Index(5)));

        table.indexes[0].condition = Some("status = 1".into());
        assert_eq!(covering_index(&table, &[3]), None);

        table.columns[3].unique = true;
        assert_eq!(covering_index(&table, &[4]), Some(Covering::Unique(4)));
    }
}
