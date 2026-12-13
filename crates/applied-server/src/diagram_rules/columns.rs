// A Database page's column line, read (docs/specs/diagram-pages.md, item 11): `name type [flags]
// [-- note]`; a column may be null unless it says `not null` (docs/specs/database-tables.md). The same reading as the front's (apps/web/src/diagrams/columns.ts), checked by both
// test suites against the shared fixtures (packages/contracts/fixtures/columns.json).

/// Column
///
/// Usage:  a column line read: its name and type (empty when the line has none), its flags, its
/// default's text and its note (empty for none).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Column {
    pub name: String,
    pub kind: String,
    pub pk: bool,
    pub unique: bool,
    pub null: bool,
    pub default: String,
    pub increment: bool,
    pub check: String,
    pub note: String,
}

/// parse_column
///
/// Args:    line: a column's text, as typed
/// Returns: the column it says: the first word its name, the second its type (parentheses may
///          hold spaces), then the flags in any order (a word not a flag ignored), `default` and
///          `check` taking the word after them, `null` true unless the column is a key or says
///          `not null`, `--` starting the note
pub fn parse_column(line: &str) -> Column {
    let first = line.split('\n').next().unwrap_or("");
    let (body, note) = match first.find("--") {
        Some(at) => (&first[..at], first[at + 2..].trim().to_owned()),
        None => (first, String::new()),
    };
    let words = split_words(body);
    let mut column = Column {
        name: words.first().cloned().unwrap_or_default(),
        kind: words.get(1).cloned().unwrap_or_default(),
        note,
        ..Column::default()
    };
    let mut i = 2;
    let mut null_written: Option<bool> = None;

    while i < words.len() {
        match words[i].to_lowercase().as_str() {
            "pk" | "primary" => column.pk = true,
            "unique" => column.unique = true,
            "null" => null_written = Some(true),
            "not"
                if words
                    .get(i + 1)
                    .is_some_and(|next| next.eq_ignore_ascii_case("null")) =>
            {
                null_written = Some(false);
                i += 1;
            }
            "check" => {
                column.check = words.get(i + 1).cloned().unwrap_or_default();
                i += 1;
            }
            "increment" => column.increment = true,
            "default" => {
                column.default = words.get(i + 1).cloned().unwrap_or_default();
                i += 1;
            }
            _ => {}
        }

        i += 1;
    }

    // A key is never null; another column may be, unless its line says `not null`
    column.null = !column.pk && null_written.unwrap_or(true);

    column
}

// The line's words: split at spaces, but not inside parentheses nor quotes
fn split_words(text: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut depth = 0usize;
    let mut quote: Option<char> = None;

    for c in text.chars() {
        if let Some(q) = quote {
            word.push(c);

            if c == q {
                quote = None;
            }
        } else if c == '\'' || c == '"' {
            quote = Some(c);
            word.push(c);
        } else if c == '(' {
            depth += 1;
            word.push(c);
        } else if c == ')' {
            depth = depth.saturating_sub(1);
            word.push(c);
        } else if c.is_whitespace() && depth == 0 {
            if !word.is_empty() {
                words.push(std::mem::take(&mut word));
            }
        } else {
            word.push(c);
        }
    }

    if !word.is_empty() {
        words.push(word);
    }

    words
}

/// base_type
///
/// Args:    kind: a column's type as written
/// Returns: the type's name alone, lower case: its size, an array's brackets and a `?` taken off
pub fn base_type(kind: &str) -> String {
    let lower = kind.to_lowercase();
    let name = lower.split('(').next().unwrap_or("");
    let name = name.strip_suffix("[]").unwrap_or(name);
    let name = name.strip_suffix('?').unwrap_or(name);

    name.trim().to_owned()
}

/// same_type
///
/// Args:    a, b: two columns' types as written
/// Returns: whether a relation may join them: the same base type, a few synonyms taken as one
///          (int and integer, bool and boolean, a serial and its integer)
pub fn same_type(a: &str, b: &str) -> bool {
    fn canonical(kind: &str) -> String {
        match base_type(kind).as_str() {
            "integer" | "int4" | "serial" => "int".into(),
            "int8" | "bigserial" => "bigint".into(),
            "boolean" => "bool".into(),
            "decimal" => "numeric".into(),
            other => other.into(),
        }
    }

    canonical(a) == canonical(b)
}

/// dialect_types
///
/// Args:    dialect: a Database page's (`generic`, `postgresql`, `mysql`, `sqlite`)
/// Returns: the types it offers and checks (apps/web/src/diagrams/columns.ts's DIALECT_TYPES)
pub fn dialect_types(dialect: &str) -> &'static [&'static str] {
    match dialect {
        "postgresql" => &[
            "smallint",
            "integer",
            "int",
            "bigint",
            "serial",
            "bigserial",
            "numeric",
            "decimal",
            "real",
            "double",
            "money",
            "boolean",
            "bool",
            "char",
            "varchar",
            "text",
            "bytea",
            "date",
            "time",
            "timetz",
            "timestamp",
            "timestamptz",
            "interval",
            "uuid",
            "json",
            "jsonb",
            "inet",
            "cidr",
            "xml",
        ],
        "mysql" => &[
            "tinyint",
            "smallint",
            "mediumint",
            "int",
            "integer",
            "bigint",
            "decimal",
            "numeric",
            "float",
            "double",
            "bit",
            "bool",
            "boolean",
            "char",
            "varchar",
            "tinytext",
            "text",
            "mediumtext",
            "longtext",
            "binary",
            "varbinary",
            "blob",
            "longblob",
            "date",
            "time",
            "datetime",
            "timestamp",
            "year",
            "json",
            "enum",
        ],
        "sqlite" => &[
            "integer", "int", "real", "text", "blob", "numeric", "boolean", "date", "datetime",
        ],
        _ => &[
            "int",
            "bigint",
            "smallint",
            "decimal",
            "numeric",
            "float",
            "double",
            "real",
            "bool",
            "boolean",
            "char",
            "varchar",
            "text",
            "date",
            "time",
            "timestamp",
            "datetime",
            "uuid",
            "json",
            "blob",
            "binary",
        ],
    }
}

/// dialect_name
///
/// Args:    dialect: a dialect's id
/// Returns: its name as the problems say it
pub fn dialect_name(dialect: &str) -> &'static str {
    match dialect {
        "postgresql" => "PostgreSQL",
        "mysql" => "MySQL",
        "sqlite" => "SQLite",
        _ => "SQL",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn reads_the_shared_fixtures() {
        let text = include_str!("../../../../packages/contracts/fixtures/columns.json");
        let fixtures: Value = serde_json::from_str(text).expect("the fixtures are JSON");

        for case in fixtures["cases"].as_array().expect("cases") {
            let line = case["line"].as_str().expect("a line");
            let want = &case["column"];
            let column = parse_column(line);

            assert_eq!(column.name, want["name"], "{line}");
            assert_eq!(column.kind, want["type"], "{line}");
            assert_eq!(column.pk, want["pk"], "{line}");
            assert_eq!(column.unique, want["unique"], "{line}");
            assert_eq!(column.null, want["null"], "{line}");
            assert_eq!(column.default, want["default"], "{line}");
            assert_eq!(column.increment, want["increment"], "{line}");
            assert_eq!(column.check, want["check"], "{line}");
            assert_eq!(column.note, want["note"], "{line}");
        }
    }

    #[test]
    fn types_of_one_kind_are_the_same() {
        assert!(same_type("integer", "int"));
        assert!(same_type("varchar(80)", "VARCHAR(20)"));
        assert!(!same_type("text", "uuid"));
    }
}
