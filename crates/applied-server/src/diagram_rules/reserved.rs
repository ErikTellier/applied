// The SQL reserved words a Database page's names are checked against
// (docs/specs/database-design-checks.md, item 8): the words reserved in PostgreSQL, MySQL or SQLite,
// one list for every page as the types are (no dialects). Only reserved words are in it, the ones a
// name must be quoted for; mere keywords (`name`, `status`, `date`, `text`, `value`) are common
// column names and need no quotes.

use std::collections::HashSet;
use std::sync::OnceLock;

/// The reserved words, in lower case.
pub const RESERVED_WORDS: [&str; 185] = [
    "accessible",
    "add",
    "all",
    "alter",
    "analyse",
    "analyze",
    "and",
    "any",
    "array",
    "as",
    "asc",
    "asymmetric",
    "authorization",
    "before",
    "between",
    "bigint",
    "binary",
    "blob",
    "both",
    "by",
    "call",
    "cascade",
    "case",
    "cast",
    "change",
    "char",
    "character",
    "check",
    "collate",
    "collation",
    "column",
    "concurrently",
    "condition",
    "constraint",
    "continue",
    "convert",
    "create",
    "cross",
    "current_catalog",
    "current_date",
    "current_role",
    "current_schema",
    "current_time",
    "current_timestamp",
    "current_user",
    "cursor",
    "database",
    "databases",
    "dec",
    "decimal",
    "declare",
    "default",
    "deferrable",
    "delayed",
    "delete",
    "desc",
    "describe",
    "distinct",
    "div",
    "do",
    "double",
    "drop",
    "dual",
    "each",
    "else",
    "elseif",
    "end",
    "escaped",
    "except",
    "exists",
    "exit",
    "explain",
    "false",
    "fetch",
    "float",
    "for",
    "force",
    "foreign",
    "freeze",
    "from",
    "full",
    "fulltext",
    "function",
    "generated",
    "grant",
    "group",
    "groups",
    "having",
    "if",
    "ilike",
    "in",
    "index",
    "initially",
    "inner",
    "insert",
    "int",
    "integer",
    "intersect",
    "interval",
    "into",
    "is",
    "isnull",
    "join",
    "key",
    "keys",
    "kill",
    "lateral",
    "lead",
    "leading",
    "leave",
    "left",
    "like",
    "limit",
    "lines",
    "load",
    "localtime",
    "localtimestamp",
    "lock",
    "long",
    "loop",
    "match",
    "mod",
    "natural",
    "not",
    "notnull",
    "null",
    "numeric",
    "offset",
    "on",
    "only",
    "option",
    "or",
    "order",
    "out",
    "outer",
    "over",
    "overlaps",
    "partition",
    "placing",
    "precision",
    "primary",
    "procedure",
    "range",
    "rank",
    "read",
    "real",
    "references",
    "release",
    "rename",
    "repeat",
    "replace",
    "restrict",
    "return",
    "returning",
    "revoke",
    "right",
    "row",
    "rows",
    "schema",
    "select",
    "session_user",
    "set",
    "show",
    "similar",
    "smallint",
    "some",
    "symmetric",
    "table",
    "tablesample",
    "then",
    "to",
    "trailing",
    "trigger",
    "true",
    "union",
    "unique",
    "update",
    "usage",
    "use",
    "user",
    "using",
    "values",
    "varchar",
    "when",
    "where",
];

/// is_reserved
///
/// Args:    name: a table's, a column's or an enum's
/// Returns: whether it is a reserved word, case aside
pub fn is_reserved(name: &str) -> bool {
    static WORDS: OnceLock<HashSet<&'static str>> = OnceLock::new();

    // No allocation: a name longer than every word is none, the others are lowered on the stack
    let mut lower = [0u8; 24];
    let bytes = name.as_bytes();

    if bytes.len() > lower.len() || !name.is_ascii() {
        return false;
    }

    for (slot, byte) in lower.iter_mut().zip(bytes) {
        *slot = byte.to_ascii_lowercase();
    }

    std::str::from_utf8(&lower[..bytes.len()]).is_ok_and(|word| {
        WORDS
            .get_or_init(|| RESERVED_WORDS.iter().copied().collect())
            .contains(word)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_is_sorted_once_each_and_in_lower_case() {
        let mut sorted = RESERVED_WORDS.to_vec();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted, RESERVED_WORDS.to_vec());
        assert!(
            RESERVED_WORDS
                .iter()
                .all(|word| *word == word.to_lowercase())
        );
    }

    #[test]
    fn reserved_words_but_not_mere_keywords() {
        for word in [
            "order", "User", "GROUP", "table", "select", "key", "index", "desc",
        ] {
            assert!(is_reserved(word), "{word}");
        }
        for word in ["name", "status", "date", "text", "value", "orders", "users"] {
            assert!(!is_reserved(word), "{word}");
        }
    }
}
