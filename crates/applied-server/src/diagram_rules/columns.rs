// A Database page's types (docs/specs/database-editor.md): the SQL types, a type's base
// name and whether two types may be joined by a relation. A column is no longer a line of text
// (its definition is in its table's, model.rs); these helpers are what is left of that reading,
// the same as the front's (apps/web/src/diagrams/columns.ts).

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

/// The SQL types a column is checked against (docs/specs/database-editor.md): one list for every
/// page, PostgreSQL's, MySQL's and SQLite's together, as the front's SQL_TYPES
/// (apps/web/src/diagrams/columns.ts); an enum's name counts as a type too.
pub const SQL_TYPES: [&str; 43] = [
    "smallint",
    "integer",
    "int",
    "bigint",
    "tinyint",
    "mediumint",
    "serial",
    "bigserial",
    "decimal",
    "numeric",
    "real",
    "float",
    "double",
    "money",
    "boolean",
    "bool",
    "bit",
    "char",
    "varchar",
    "text",
    "tinytext",
    "mediumtext",
    "longtext",
    "date",
    "time",
    "timetz",
    "timestamp",
    "timestamptz",
    "datetime",
    "year",
    "interval",
    "uuid",
    "json",
    "jsonb",
    "xml",
    "blob",
    "longblob",
    "bytea",
    "binary",
    "varbinary",
    "enum",
    "inet",
    "cidr",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn types_of_one_kind_are_the_same() {
        assert!(same_type("integer", "int"));
        assert!(same_type("varchar(80)", "VARCHAR(20)"));
        assert!(!same_type("text", "uuid"));
        assert_eq!(base_type("Numeric(10,2)"), "numeric");
        assert_eq!(base_type("text[]"), "text");
    }
}
