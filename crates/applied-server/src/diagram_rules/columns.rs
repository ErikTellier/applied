// A Database page's types (docs/specs/database-editor.md): each dialect's types, a type's base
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

    #[test]
    fn types_of_one_kind_are_the_same() {
        assert!(same_type("integer", "int"));
        assert!(same_type("varchar(80)", "VARCHAR(20)"));
        assert!(!same_type("text", "uuid"));
        assert_eq!(base_type("Numeric(10,2)"), "numeric");
        assert_eq!(base_type("text[]"), "text");
    }
}
