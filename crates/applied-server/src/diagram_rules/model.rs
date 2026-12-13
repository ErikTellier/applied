// A Database page's objects as data (docs/specs/database-editor.md, "Data"): a table, an enum and a
// relation are each one brick or arrow whose text is its definition, a JSON object written in one
// canonical form (keys in a fixed order, no spaces). This is the server's side of
// apps/web/src/diagrams/database-model.ts: the same reading (lenient: a field missing or of the
// wrong kind takes its default, a column without an id or seen twice is left out) and the same
// writing, so a definition written here reads the same in the front and back. Both suites check
// the shared fixtures (packages/contracts/fixtures/database-definitions.json).

use serde_json::{Map, Value, json};

/// The version of the definitions' form, written as `v`.
pub const DEFINITION_VERSION: u32 = 1;

/// The referential actions a relation may name (anything else reads as none).
pub const ACTIONS: [&str; 5] = [
    "cascade",
    "restrict",
    "set null",
    "set default",
    "no action",
];

/// ColumnDef
///
/// Usage:  a column of a table: its id (stable within its table, never reused, so a relation
/// keeps it through renames and moves), its name, its type as written, its modifiers, and its
/// increment (`identity`, `serial` or none), default, check and note (None for none).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ColumnDef {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub pk: bool,
    pub not_null: bool,
    pub unique: bool,
    pub increment: Option<String>,
    pub default: Option<String>,
    pub check: Option<String>,
    pub note: Option<String>,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

impl ColumnDef {
    /// blank
    ///
    /// Args:    id, name, kind: the column's ('' for no type yet)
    /// Returns: a column with no modifier
    pub fn blank(id: u32, name: &str, kind: &str) -> Self {
        Self {
            id,
            name: name.to_owned(),
            kind: kind.to_owned(),
            pk: false,
            not_null: false,
            unique: false,
            increment: None,
            default: None,
            check: None,
            note: None,
            ignore: Vec::new(),
        }
    }
}

/// TableDef
///
/// Usage:  a table's definition, its brick's text: its name, its header's icon (None for the
/// table icon), its note, the next column id to give, and its columns in order. Its colour is its
/// brick's colour.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TableDef {
    pub name: String,
    pub icon: Option<String>,
    pub note: Option<String>,
    pub next: u32,
    pub columns: Vec<ColumnDef>,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

impl TableDef {
    /// column
    ///
    /// Args:    id: a column's
    /// Returns: the column and its place, if the table has it
    pub fn column(&self, id: u32) -> Option<(usize, &ColumnDef)> {
        self.columns
            .iter()
            .enumerate()
            .find(|(_, column)| column.id == id)
    }

    /// column_named
    ///
    /// Args:    name: a column's name, case aside
    /// Returns: the column and its place, if the table has one so named
    pub fn column_named(&self, name: &str) -> Option<(usize, &ColumnDef)> {
        let lower = name.to_lowercase();

        self.columns
            .iter()
            .enumerate()
            .find(|(_, column)| column.name.to_lowercase() == lower)
    }
}

/// EnumValue
///
/// Usage:  an enum's value: its name and its note (None for none).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EnumValue {
    pub name: String,
    pub note: Option<String>,
}

/// EnumDef
///
/// Usage:  an enum's definition, its brick's text: its name and its values in order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EnumDef {
    pub name: String,
    pub values: Vec<EnumValue>,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

/// RelationDef
///
/// Usage:  a relation's definition, its arrow's text: the column at its start (`from`, in the
/// start's table: the foreign key) and at its end (`to`, in the end's table), its actions and its
/// constraint's name (None: automatic). 0 for a column not chosen yet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RelationDef {
    pub from: u32,
    pub to: u32,
    pub on_delete: Option<String>,
    pub on_update: Option<String>,
    pub name: Option<String>,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

// The text as a JSON object, when it is one (a text not starting with `{` is never parsed)
fn record(text: &str) -> Option<Map<String, Value>> {
    if !text.starts_with('{') {
        return None;
    }

    match serde_json::from_str(text).ok()? {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

fn string(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).unwrap_or_default().to_owned()
}

// A string, or None for a missing, empty or non-string value (as the front's strOrNull)
fn string_or_none(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

// A whole number from 0, as the front's int: a fraction, a negative or another kind is the
// fallback
fn whole(value: Option<&Value>, fallback: u32) -> u32 {
    match value {
        Some(Value::Number(number)) => match (number.as_u64(), number.as_f64()) {
            (Some(n), _) => u32::try_from(n).unwrap_or(fallback),
            (None, Some(f)) if f.fract() == 0.0 && f >= 0.0 && f <= f64::from(u32::MAX) => f as u32,
            _ => fallback,
        },
        _ => fallback,
    }
}

/// read_ignore
///
/// Args:    value: a definition's `ignore`
/// Returns: the rule ids in it, sorted, each once; empty for a missing or malformed list (an
///          unknown id is kept: a later rule, or one removed)
pub fn read_ignore(value: Option<&Value>) -> Vec<String> {
    let mut rules: Vec<String> = value
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .filter(|rule| !rule.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    rules.sort();
    rules.dedup();
    rules
}

// A canonical object with its `ignore` written last, and only when it holds a rule, so every
// definition written before the design checks keeps its exact text
fn with_ignore(mut value: Value, ignore: &[String]) -> Value {
    if !ignore.is_empty()
        && let Value::Object(map) = &mut value
    {
        map.insert("ignore".into(), json!(ignore));
    }

    value
}

fn read_column(value: &Value) -> Option<ColumnDef> {
    let item = value.as_object()?;
    let id = whole(item.get("id"), 0);

    if id == 0 {
        return None;
    }

    let pk = item.get("pk") == Some(&Value::Bool(true));
    let increment = item
        .get("increment")
        .and_then(Value::as_str)
        .filter(|kind| *kind == "identity" || *kind == "serial")
        .map(str::to_owned);

    Some(ColumnDef {
        id,
        name: string(item.get("name")),
        kind: string(item.get("type")),
        pk,
        // A key is never null
        not_null: pk || item.get("notNull") == Some(&Value::Bool(true)),
        unique: item.get("unique") == Some(&Value::Bool(true)),
        increment,
        default: string_or_none(item.get("default")),
        check: string_or_none(item.get("check")),
        note: string_or_none(item.get("note")),
        ignore: read_ignore(item.get("ignore")),
    })
}

/// read_table
///
/// Args:    text: a table brick's text
/// Returns: its definition, or None when the text is not one. A column with no id, or an id seen
///          before, is left out; `next` is kept above every id
pub fn read_table(text: &str) -> Option<TableDef> {
    let value = record(text)?;
    let list = value.get("columns")?.as_array()?;
    let mut columns: Vec<ColumnDef> = Vec::new();

    for column in list.iter().filter_map(read_column) {
        if !columns.iter().any(|seen| seen.id == column.id) {
            columns.push(column);
        }
    }

    let highest = columns.iter().map(|column| column.id).max().unwrap_or(0);

    Some(TableDef {
        name: string(value.get("name")),
        icon: string_or_none(value.get("icon")),
        note: string_or_none(value.get("note")),
        next: whole(value.get("next"), 1).max(highest + 1),
        columns,
        ignore: read_ignore(value.get("ignore")),
    })
}

/// write_table
///
/// Args:    table: a definition
/// Returns: its canonical text: keys in a fixed order, no spaces, nulls written
pub fn write_table(table: &TableDef) -> String {
    let columns: Vec<Value> = table
        .columns
        .iter()
        .map(|column| {
            with_ignore(
                json!({
                    "id": column.id,
                    "name": column.name,
                    "type": column.kind,
                    "pk": column.pk,
                    "notNull": column.pk || column.not_null,
                    "unique": column.unique,
                    "increment": column.increment,
                    "default": column.default,
                    "check": column.check,
                    "note": column.note,
                }),
                &column.ignore,
            )
        })
        .collect();

    with_ignore(
        json!({
            "v": DEFINITION_VERSION,
            "name": table.name,
            "icon": table.icon,
            "note": table.note,
            "next": table.next,
            "columns": columns,
        }),
        &table.ignore,
    )
    .to_string()
}

/// read_enum
///
/// Args:    text: an enum brick's text
/// Returns: its definition, or None when the text is not one
pub fn read_enum(text: &str) -> Option<EnumDef> {
    let value = record(text)?;
    let values = value
        .get("values")?
        .as_array()?
        .iter()
        .filter_map(Value::as_object)
        .map(|entry| EnumValue {
            name: string(entry.get("name")),
            note: string_or_none(entry.get("note")),
        })
        .collect();

    Some(EnumDef {
        name: string(value.get("name")),
        values,
        ignore: read_ignore(value.get("ignore")),
    })
}

/// write_enum
///
/// Args:    enumeration: a definition
/// Returns: its canonical text
pub fn write_enum(enumeration: &EnumDef) -> String {
    let values: Vec<Value> = enumeration
        .values
        .iter()
        .map(|value| json!({ "name": value.name, "note": value.note }))
        .collect();

    with_ignore(
        json!({ "v": DEFINITION_VERSION, "name": enumeration.name, "values": values }),
        &enumeration.ignore,
    )
    .to_string()
}

fn action(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|name| ACTIONS.contains(name))
        .map(str::to_owned)
}

/// read_relation
///
/// Args:    text: a relation arrow's text
/// Returns: its definition; an arrow whose text is not one reads as a relation with no column
///          chosen at either end, as the front reads it
pub fn read_relation(text: &str) -> RelationDef {
    let value = record(text).unwrap_or_default();

    RelationDef {
        from: whole(value.get("from"), 0),
        to: whole(value.get("to"), 0),
        on_delete: action(value.get("onDelete")),
        on_update: action(value.get("onUpdate")),
        name: string_or_none(value.get("name")),
        ignore: read_ignore(value.get("ignore")),
    }
}

/// write_relation
///
/// Args:    relation: a definition
/// Returns: its canonical text
pub fn write_relation(relation: &RelationDef) -> String {
    with_ignore(
        json!({
            "v": DEFINITION_VERSION,
            "from": relation.from,
            "to": relation.to,
            "onDelete": relation.on_delete,
            "onUpdate": relation.on_update,
            "name": relation.name,
        }),
        &relation.ignore,
    )
    .to_string()
}

/// new_table_def
///
/// Args:    name: the table's name
/// Returns: a table with its `id` primary key, an integer with identity (the spec's open
///          question 2), as the front's newTableDef
pub fn new_table_def(name: &str) -> TableDef {
    TableDef {
        name: name.to_owned(),
        icon: None,
        note: None,
        next: 2,
        ignore: Vec::new(),
        columns: vec![ColumnDef {
            pk: true,
            not_null: true,
            increment: Some("identity".to_owned()),
            ..ColumnDef::blank(1, "id", "integer")
        }],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixtures() -> Value {
        serde_json::from_str(include_str!(
            "../../../../packages/contracts/fixtures/database-definitions.json"
        ))
        .expect("the fixtures are JSON")
    }

    // A column as the fixtures write it
    fn column_json(column: &ColumnDef) -> Value {
        json!({
            "id": column.id, "name": column.name, "type": column.kind, "pk": column.pk,
            "notNull": column.not_null, "unique": column.unique, "increment": column.increment,
            "default": column.default, "check": column.check, "note": column.note,
        })
    }

    #[test]
    fn reads_and_writes_the_shared_tables() {
        let fixtures = fixtures();

        for case in fixtures["tables"].as_array().expect("tables") {
            let text = case["text"].as_str().expect("a text");
            let table = read_table(text).expect("a table");
            let want = &case["table"];

            assert_eq!(table.name, want["name"], "{text}");
            assert_eq!(json!(table.icon), want["icon"], "{text}");
            assert_eq!(json!(table.note), want["note"], "{text}");
            assert_eq!(json!(table.next), want["next"], "{text}");
            assert_eq!(
                Value::Array(table.columns.iter().map(column_json).collect()),
                want["columns"],
                "{text}"
            );
            assert_eq!(write_table(&table), case["canonical"], "{text}");
            // The canonical form reads back to itself
            assert_eq!(read_table(&write_table(&table)), Some(table));
        }

        for text in fixtures["notTables"].as_array().expect("notTables") {
            assert_eq!(read_table(text.as_str().expect("a text")), None, "{text}");
        }
    }

    #[test]
    fn reads_and_writes_the_shared_enums_and_relations() {
        let fixtures = fixtures();

        for case in fixtures["enums"].as_array().expect("enums") {
            let text = case["text"].as_str().expect("a text");
            let enumeration = read_enum(text).expect("an enum");
            let values: Vec<Value> = enumeration
                .values
                .iter()
                .map(|value| json!({ "name": value.name, "note": value.note }))
                .collect();

            assert_eq!(enumeration.name, case["enum"]["name"]);
            assert_eq!(Value::Array(values), case["enum"]["values"]);
            assert_eq!(write_enum(&enumeration), case["canonical"]);
        }

        for case in fixtures["relations"].as_array().expect("relations") {
            let text = case["text"].as_str().expect("a text");
            let relation = read_relation(text);
            let want = &case["relation"];

            assert_eq!(json!(relation.from), want["from"], "{text}");
            assert_eq!(json!(relation.to), want["to"], "{text}");
            assert_eq!(json!(relation.on_delete), want["onDelete"], "{text}");
            assert_eq!(json!(relation.on_update), want["onUpdate"], "{text}");
            assert_eq!(json!(relation.name), want["name"], "{text}");
            assert_eq!(write_relation(&relation), case["canonical"], "{text}");
        }
    }

    #[test]
    fn reads_and_writes_the_shared_ignores() {
        let fixtures = fixtures();

        for case in fixtures["ignores"].as_array().expect("ignores") {
            let text = case["text"].as_str().expect("a text");
            let (ignore, canonical) = match case["kind"].as_str() {
                Some("table") => {
                    let table = read_table(text).expect("a table");
                    for column in &table.columns {
                        assert_eq!(
                            json!(column.ignore),
                            case["columns"][column.id.to_string()],
                            "{text}"
                        );
                    }
                    (table.ignore.clone(), write_table(&table))
                }
                Some("enum") => {
                    let enumeration = read_enum(text).expect("an enum");
                    (enumeration.ignore.clone(), write_enum(&enumeration))
                }
                _ => {
                    let relation = read_relation(text);
                    (relation.ignore.clone(), write_relation(&relation))
                }
            };

            assert_eq!(json!(ignore), case["ignore"], "{text}");
            assert_eq!(canonical, case["canonical"], "{text}");
        }
    }

    #[test]
    fn a_new_table_has_an_integer_id_with_identity() {
        let users = new_table_def("users");
        assert_eq!(users.next, 2);
        assert_eq!(users.columns[0].kind, "integer");
        assert!(users.columns[0].pk && users.columns[0].not_null);
        assert_eq!(users.columns[0].increment.as_deref(), Some("identity"));
        assert!(write_table(&users).starts_with(r#"{"v":1,"name":"users","icon":null"#));
    }
}
