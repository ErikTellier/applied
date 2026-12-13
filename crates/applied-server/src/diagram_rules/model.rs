// A Database page's objects as data (docs/specs/database-editor.md, "Data"): a table, an enum and a
// relation are each one brick or arrow whose text is its definition, a JSON object written in one
// canonical form (keys in a fixed order, no spaces). This is the server's side of
// apps/web/src/diagrams/database-model.ts: the same reading (lenient: a field missing or of the
// wrong kind takes its default, a column without an id or seen twice is left out) and the same
// writing, so a definition written here reads the same in the front and back. Both suites check
// the shared fixtures (packages/contracts/fixtures/database-definitions.json).

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::indexes::{
    CheckDef, GeneratedDef, IndexDef, check_json, generated_json, index_json, read_checks,
    read_generated, read_indexes, without_columns,
};

use super::routines::{TableParts, read_table_parts, write_table_parts};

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

/// Detail
///
/// Usage:  how much of a table or an enum its block shows (docs/specs/database-detail-levels.md,
/// item 1): every row, its keys and its relations' columns, or its header alone. Written in the
/// definition only when not full, as the front's `Detail`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Detail {
    #[default]
    Full,
    Keys,
    Header,
}

impl Detail {
    /// parse
    ///
    /// Args:    name: `full`, `keys` or `header`
    /// Returns: the level, None for another name
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "full" => Some(Self::Full),
            "keys" => Some(Self::Keys),
            "header" => Some(Self::Header),
            _ => None,
        }
    }

    /// name
    ///
    /// Returns: the level as written
    pub fn name(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Keys => "keys",
            Self::Header => "header",
        }
    }
}

// A level as written; full for anything else
fn read_detail(value: Option<&Value>) -> Detail {
    match value.and_then(Value::as_str) {
        Some("keys") => Detail::Keys,
        Some("header") => Detail::Header,
        _ => Detail::Full,
    }
}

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
    /// Its generation (docs/specs/database-indexes.md), None for a plain column.
    pub generated: Option<GeneratedDef>,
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
            generated: None,
            ignore: Vec::new(),
        }
    }
}

/// TableDef
///
/// Usage:  a table's definition, its brick's text: its name, its header's icon (None for the
/// table icon), its note, the next column id to give, and its columns in order. Its colour is its
/// brick's colour. Its triggers, partitioning, row security and policies are its `parts`
/// (routines.rs), empty when it has none. Its detail level (full by default) and, at keys, the
/// columns a relation of the page joins (`linked`, kept with the relations) follow them.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TableDef {
    pub name: String,
    /// Its schema (docs/specs/database-schemas-views.md); None for the page's default one.
    pub schema: Option<String>,
    pub icon: Option<String>,
    pub note: Option<String>,
    pub next: u32,
    pub columns: Vec<ColumnDef>,
    /// Its indexes and checks (docs/specs/database-indexes.md), empty when it has none.
    pub indexes: Vec<IndexDef>,
    pub checks: Vec<CheckDef>,
    pub parts: TableParts,
    pub detail: Detail,
    pub linked: Vec<u32>,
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

    /// remove_columns
    ///
    /// Args:    ids: the columns removed
    /// Purpose: takes them out of the table and of its indexes (an index left with no part goes
    ///          with them); `next` is kept, so their ids are never given again
    pub fn remove_columns(&mut self, ids: &[u32]) {
        self.columns.retain(|column| !ids.contains(&column.id));
        without_columns(self, ids);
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
/// Usage:  an enum's definition, its brick's text: its name and its values in order, and its
/// detail level (full or header: an enum has no key).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct EnumDef {
    pub name: String,
    /// Its schema; None for the page's default one.
    pub schema: Option<String>,
    pub values: Vec<EnumValue>,
    pub detail: Detail,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

/// RelationDef
///
/// Usage:  a relation's definition, its arrow's text: the column at its start (`from`, in the
/// start's table: the foreign key) and at its end (`to`, in the end's table), its actions and its
/// constraint's name (None: automatic). 0 for a column not chosen yet. A composite foreign key's
/// pairs after the first are in `more` (docs/specs/database-relations-plus.md), each a column of
/// the start's table and one of the end's, in the constraint's order; empty for one pair.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RelationDef {
    pub from: u32,
    pub to: u32,
    pub more: Vec<(u32, u32)>,
    pub on_delete: Option<String>,
    pub on_update: Option<String>,
    pub name: Option<String>,
    /// The design checks ignored on it (docs/specs/database-design-checks.md, item 22)
    pub ignore: Vec<String>,
}

/// The page's default schema, written whole in qualified names; an object in it stores none.
pub const DEFAULT_SCHEMA: &str = "public";

/// schema_of
///
/// Args:    value: a definition's `schema`, or a schema typed
/// Returns: the schema to keep: None for none, an empty or non-string value, a dotted one or the
///          default schema (one form for one meaning), as the front's schemaOf
pub fn schema_of(value: Option<&Value>) -> Option<String> {
    let schema = value?.as_str()?.trim();

    (!schema.is_empty() && !schema.contains('.') && !schema.eq_ignore_ascii_case(DEFAULT_SCHEMA))
        .then(|| schema.to_owned())
}

// The canonical object with `schema` added last, outside the default schema only
pub(crate) fn with_schema(mut value: Value, schema: &Option<String>) -> Value {
    let kept = schema_of(schema.as_ref().map(|s| Value::String(s.clone())).as_ref());

    if let (Some(schema), Value::Object(map)) = (kept, &mut value) {
        map.insert("schema".into(), Value::String(schema));
    }

    value
}

// The text as a JSON object, when it is one (a text not starting with `{` is never parsed)
pub(crate) fn record(text: &str) -> Option<Map<String, Value>> {
    if !text.starts_with('{') {
        return None;
    }

    match serde_json::from_str(text).ok()? {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

pub(crate) fn string(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).unwrap_or_default().to_owned()
}

// A string, or None for a missing, empty or non-string value (as the front's strOrNull)
pub(crate) fn string_or_none(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

// A whole number from 0, as the front's int: a fraction, a negative or another kind is the
// fallback
pub(crate) fn whole(value: Option<&Value>, fallback: u32) -> u32 {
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
        generated: read_generated(item.get("generated")),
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

    // The ids of columns, indexes and checks come from one counter; the triggers' and policies'
    // from the same `next`
    let mut seen: HashSet<u32> = columns.iter().map(|column| column.id).collect();
    let indexes = read_indexes(value.get("indexes"), &mut seen);
    let checks = read_checks(value.get("checks"), &mut seen);
    let (parts, highest_part) = read_table_parts(&value);
    let highest = seen.iter().copied().max().unwrap_or(0).max(highest_part);

    let detail = read_detail(value.get("detail"));
    let mut linked: Vec<u32> = match detail {
        Detail::Keys => value
            .get("linked")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .map(|id| whole(Some(id), 0))
                    .filter(|id| *id > 0)
                    .collect()
            })
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    linked.sort_unstable();
    linked.dedup();

    Some(TableDef {
        name: string(value.get("name")),
        schema: schema_of(value.get("schema")),
        icon: string_or_none(value.get("icon")),
        note: string_or_none(value.get("note")),
        next: whole(value.get("next"), 1).max(highest + 1),
        columns,
        indexes,
        checks,
        parts,
        detail,
        linked,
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
            let mut item = json!({
                "id": column.id,
                "name": column.name,
                "type": column.kind,
                "pk": column.pk,
                "notNull": column.pk || column.not_null,
                "unique": column.unique,
                "increment": column.increment,
                "default": column.default,
            });

            // A generation only when set, after the default (docs/specs/database-indexes.md)
            if let (Some(map), Some(generated)) = (item.as_object_mut(), &column.generated) {
                map.insert("generated".into(), generated_json(generated));
            }

            if let Some(map) = item.as_object_mut() {
                map.insert("check".into(), json!(column.check));
                map.insert("note".into(), json!(column.note));
            }

            with_ignore(item, &column.ignore)
        })
        .collect();
    let mut value = json!({
        "v": DEFINITION_VERSION,
        "name": table.name,
        "icon": table.icon,
        "note": table.note,
        "next": table.next,
        "columns": columns,
    });

    // Indexes and checks only when the table has some, so a table without them keeps its text
    if let Some(map) = value.as_object_mut() {
        if !table.indexes.is_empty() {
            map.insert(
                "indexes".into(),
                Value::Array(table.indexes.iter().map(index_json).collect()),
            );
        }

        if !table.checks.is_empty() {
            map.insert(
                "checks".into(),
                Value::Array(table.checks.iter().map(check_json).collect()),
            );
        }
    }

    // A trigger, a partitioning, row security and policies the same way
    // (docs/specs/database-routines.md)
    if let Some(map) = value.as_object_mut() {
        write_table_parts(map, &table.parts);
    }

    // The detail level after them, and only when not full, so a full table's text is as before;
    // the schema last
    if let Some(object) = value.as_object_mut() {
        match table.detail {
            Detail::Full => {}
            Detail::Keys => {
                let mut linked = table.linked.clone();
                linked.sort_unstable();
                linked.dedup();
                object.insert("detail".to_owned(), json!("keys"));
                object.insert("linked".to_owned(), json!(linked));
            }
            Detail::Header => {
                object.insert("detail".to_owned(), json!("header"));
            }
        }
    }

    with_ignore(with_schema(value, &table.schema), &table.ignore).to_string()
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
        schema: schema_of(value.get("schema")),
        values,
        detail: match read_detail(value.get("detail")) {
            Detail::Full => Detail::Full,
            _ => Detail::Header,
        },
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

    let mut value = json!({ "v": DEFINITION_VERSION, "name": enumeration.name, "values": values });

    if enumeration.detail != Detail::Full
        && let Some(object) = value.as_object_mut()
    {
        object.insert("detail".to_owned(), json!("header"));
    }

    with_ignore(with_schema(value, &enumeration.schema), &enumeration.ignore).to_string()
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
        more: pairs_in(value.get("more")),
        on_delete: action(value.get("onDelete")),
        on_update: action(value.get("onUpdate")),
        name: string_or_none(value.get("name")),
        ignore: read_ignore(value.get("ignore")),
    }
}

// A relation's further pairs: each entry two whole numbers, any other entry dropped (as the
// front's pairsIn)
fn pairs_in(value: Option<&Value>) -> Vec<(u32, u32)> {
    let Some(Value::Array(items)) = value else {
        return Vec::new();
    };

    items
        .iter()
        .filter_map(|item| match item.as_array().map(Vec::as_slice) {
            Some([from, to]) => {
                let from = whole(Some(from), u32::MAX);
                let to = whole(Some(to), u32::MAX);
                (from != u32::MAX && to != u32::MAX).then_some((from, to))
            }
            _ => None,
        })
        .collect()
}

impl RelationDef {
    /// pairs
    ///
    /// Returns: its column pairs in order, (from, to) each, the first being `from` and `to`
    pub fn pairs(&self) -> Vec<(u32, u32)> {
        let mut pairs = Vec::with_capacity(1 + self.more.len());
        pairs.push((self.from, self.to));
        pairs.extend(self.more.iter().copied());
        pairs
    }

    /// set_pairs
    ///
    /// Args:    pairs: its new column pairs, one at least (none: no column chosen)
    /// Purpose: `from`, `to` the first pair, `more` the rest
    pub fn set_pairs(&mut self, pairs: &[(u32, u32)]) {
        let (from, to) = pairs.first().copied().unwrap_or((0, 0));
        self.from = from;
        self.to = to;
        self.more = pairs.iter().skip(1).copied().collect();
    }
}

/// end_minimum
///
/// Args:    start_table: the foreign key's table (None when unknown); relation: a definition
/// Returns: the minimum at the relation's end, the referenced table (docs/specs/
///          database-relations-plus.md, item 6): 1 when every column of the foreign key is not
///          null or a primary key, else 0; 0 when the table or a column is unknown
pub fn end_minimum(start_table: Option<&TableDef>, relation: &RelationDef) -> u8 {
    let Some(table) = start_table else {
        return 0;
    };

    let mandatory = relation.pairs().iter().all(|(from, _)| {
        table
            .column(*from)
            .is_some_and(|(_, column)| column.not_null || column.pk)
    });

    u8::from(mandatory)
}

/// write_relation
///
/// Args:    relation: a definition
/// Returns: its canonical text (`more` written only when it holds a pair, after `to`)
pub fn write_relation(relation: &RelationDef) -> String {
    let mut value = Map::new();
    value.insert("v".into(), json!(DEFINITION_VERSION));
    value.insert("from".into(), json!(relation.from));
    value.insert("to".into(), json!(relation.to));

    if !relation.more.is_empty() {
        let more: Vec<Value> = relation
            .more
            .iter()
            .map(|(from, to)| json!([from, to]))
            .collect();
        value.insert("more".into(), Value::Array(more));
    }

    value.insert("onDelete".into(), json!(relation.on_delete));
    value.insert("onUpdate".into(), json!(relation.on_update));
    value.insert("name".into(), json!(relation.name));
    with_ignore(Value::Object(value), &relation.ignore).to_string()
}

/// new_table_def
///
/// Args:    name: the table's name
/// Returns: a table with its `id` primary key, an integer with identity (the spec's open
///          question 2), as the front's newTableDef
pub fn new_table_def(name: &str) -> TableDef {
    TableDef {
        name: name.to_owned(),
        schema: None,
        icon: None,
        note: None,
        next: 2,
        columns: vec![ColumnDef {
            pk: true,
            not_null: true,
            increment: Some("identity".to_owned()),
            ..ColumnDef::blank(1, "id", "integer")
        }],
        ..TableDef::default()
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
        let mut item = json!({
            "id": column.id, "name": column.name, "type": column.kind, "pk": column.pk,
            "notNull": column.not_null, "unique": column.unique, "increment": column.increment,
            "default": column.default, "check": column.check, "note": column.note,
        });

        if let (Some(map), Some(generated)) = (item.as_object_mut(), &column.generated) {
            map.insert("generated".into(), generated_json(generated));
        }

        item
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
            // Indexes and checks, absent from the fixture when the table has none
            let listed = |items: Vec<Value>| match items.is_empty() {
                true => Value::Null,
                false => Value::Array(items),
            };
            assert_eq!(
                listed(table.indexes.iter().map(index_json).collect()),
                want["indexes"],
                "{text}"
            );
            assert_eq!(
                listed(table.checks.iter().map(check_json).collect()),
                want["checks"],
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
            let more: Vec<Value> = relation.more.iter().map(|(a, b)| json!([a, b])).collect();
            let want_more = want.get("more").cloned().unwrap_or_else(|| json!([]));
            assert_eq!(Value::Array(more), want_more, "{text}");
            assert_eq!(write_relation(&relation), case["canonical"], "{text}");
        }
    }

    #[test]
    fn derives_the_end_minimum_as_the_shared_fixtures_say() {
        let fixtures = fixtures();

        for case in fixtures["endMinimums"].as_array().expect("endMinimums") {
            let table = read_table(case["table"].as_str().expect("a text"));
            let text = case["relation"].to_string();
            let relation = read_relation(&text);
            assert_eq!(
                json!(end_minimum(table.as_ref(), &relation)),
                case["minimum"],
                "{text}"
            );
        }
    }

    #[test]
    fn sets_and_gives_the_pairs_in_order() {
        let mut relation = read_relation("{\"from\":2,\"to\":1}");
        relation.set_pairs(&[(3, 4), (5, 6)]);
        assert_eq!(relation.pairs(), vec![(3, 4), (5, 6)]);
        relation.set_pairs(&[(7, 8)]);
        assert!(relation.more.is_empty());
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
