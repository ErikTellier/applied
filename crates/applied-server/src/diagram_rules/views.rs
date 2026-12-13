// A Database page's views and schemas as data (docs/specs/database-schemas-views.md): the server's
// side of apps/web/src/diagrams/database-views.ts. A view is one brick whose text is its
// definition (its name, schema, query, reads and columns), each read drawn as an arrow whose text
// names the read. This also holds how names are written whole (`billing.invoices`), split and
// found again from what an agent wrote, and the one reading a query gets: the names its words
// mention. Both suites check the shared fixtures (database-definitions.json, database-names.json).

use serde_json::{Value, json};

use super::model::{
    DEFAULT_SCHEMA, DEFINITION_VERSION, record, schema_of, string, string_or_none, whole,
    with_schema,
};

/// The longest query a view keeps, in characters.
pub const MAX_QUERY_LENGTH: usize = 8000;

/// ViewSource
///
/// Usage:  a view column's source: a column (its id) of the object a read of the view links to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ViewSource {
    pub read: u32,
    pub column: u32,
}

/// ViewColumn
///
/// Usage:  a view's column: its id, name and type, its source (None when typed by hand), its note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ViewColumn {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub source: Option<ViewSource>,
    pub note: Option<String>,
}

/// ViewRead
///
/// Usage:  a table or a view a view reads: its id and the full name its object last had.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ViewRead {
    pub id: u32,
    pub name: String,
}

/// ViewDef
///
/// Usage:  a view's definition, its brick's text, as the front's ViewDef.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ViewDef {
    pub name: String,
    pub schema: Option<String>,
    pub materialized: bool,
    pub note: Option<String>,
    pub query: String,
    pub next: u32,
    pub reads: Vec<ViewRead>,
    pub columns: Vec<ViewColumn>,
}

impl ViewDef {
    /// new
    ///
    /// Args:    name: the view's name
    /// Returns: a view with no query, read or column, in the default schema
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_owned(),
            schema: None,
            materialized: false,
            note: None,
            query: String::new(),
            next: 1,
            reads: Vec::new(),
            columns: Vec::new(),
        }
    }

    /// read
    ///
    /// Args:    id: a read's
    /// Returns: the read, if the view has it
    pub fn read(&self, id: u32) -> Option<&ViewRead> {
        self.reads.iter().find(|read| read.id == id)
    }

    /// add_read
    ///
    /// Args:    name: the full name of the object read
    /// Returns: the new read's id
    pub fn add_read(&mut self, name: &str) -> u32 {
        let id = self.next;
        self.next += 1;
        self.reads.push(ViewRead {
            id,
            name: name.to_owned(),
        });
        id
    }

    /// add_column
    ///
    /// Args:    name, kind, source: the new column's, added at the end
    /// Returns: its id
    pub fn add_column(&mut self, name: &str, kind: &str, source: Option<ViewSource>) -> u32 {
        let id = self.next;
        self.next += 1;
        self.columns.push(ViewColumn {
            id,
            name: name.to_owned(),
            kind: kind.to_owned(),
            source,
            note: None,
        });
        id
    }
}

fn read_source(value: Option<&Value>) -> Option<ViewSource> {
    let item = value?.as_object()?;
    let read = whole(item.get("read"), 0);
    let column = whole(item.get("column"), 0);

    (read > 0 && column > 0).then_some(ViewSource { read, column })
}

/// read_view
///
/// Args:    text: a view brick's text
/// Returns: its definition, or None when the text is not one (it needs `query` and `columns`); a
///          read or column with no id or an id seen before is left out, `next` kept above them
pub fn read_view(text: &str) -> Option<ViewDef> {
    let value = record(text)?;
    let list = value.get("columns")?.as_array()?;

    if !value.contains_key("query") {
        return None;
    }

    let mut seen: Vec<u32> = Vec::new();
    let mut reads = Vec::new();
    let mut columns = Vec::new();

    for entry in value
        .get("reads")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let id = whole(entry.get("id"), 0);

        if id > 0 && !seen.contains(&id) {
            seen.push(id);
            reads.push(ViewRead {
                id,
                name: string(entry.get("name")),
            });
        }
    }

    for entry in list {
        let id = whole(entry.get("id"), 0);

        if id > 0 && !seen.contains(&id) {
            seen.push(id);
            columns.push(ViewColumn {
                id,
                name: string(entry.get("name")),
                kind: string(entry.get("type")),
                source: read_source(entry.get("source")),
                note: string_or_none(entry.get("note")),
            });
        }
    }

    let highest = seen.iter().copied().max().unwrap_or(0);

    Some(ViewDef {
        name: string(value.get("name")),
        schema: schema_of(value.get("schema")),
        materialized: value.get("materialized") == Some(&Value::Bool(true)),
        note: string_or_none(value.get("note")),
        query: string(value.get("query")),
        next: whole(value.get("next"), 1).max(highest + 1),
        reads,
        columns,
    })
}

/// write_view
///
/// Args:    view: a definition
/// Returns: its canonical text, as the front's writeView
pub fn write_view(view: &ViewDef) -> String {
    let reads: Vec<Value> = view
        .reads
        .iter()
        .map(|read| json!({ "id": read.id, "name": read.name }))
        .collect();
    let columns: Vec<Value> = view
        .columns
        .iter()
        .map(|column| {
            json!({
                "id": column.id,
                "name": column.name,
                "type": column.kind,
                "source": column.source.map(|source| json!({
                    "read": source.read, "column": source.column,
                })),
                "note": column.note,
            })
        })
        .collect();

    with_schema(
        json!({
            "v": DEFINITION_VERSION,
            "name": view.name,
            "materialized": view.materialized,
            "note": view.note,
            "query": view.query,
            "next": view.next,
            "reads": reads,
            "columns": columns,
        }),
        &view.schema,
    )
    .to_string()
}

/// read_view_link
///
/// Args:    text: a read link's text
/// Returns: the id of the read it draws, 0 when it names none
pub fn read_view_link(text: &str) -> u32 {
    record(text).map_or(0, |value| whole(value.get("read"), 0))
}

/// write_view_link
///
/// Args:    read: a read's id
/// Returns: the link's canonical text
pub fn write_view_link(read: u32) -> String {
    json!({ "v": DEFINITION_VERSION, "read": read }).to_string()
}

/// full_name
///
/// Args:    schema: an object's schema (None: the default); name: its name
/// Returns: `schema.name` outside the default schema, `name` in it
pub fn full_name(schema: Option<&str>, name: &str) -> String {
    match schema {
        Some(schema) => format!("{schema}.{name}"),
        None => name.to_owned(),
    }
}

/// split_name
///
/// Args:    text: a name written, maybe with its schema
/// Returns: its schema (None for none or the default) and its name, split at the first dot
pub fn split_name(text: &str) -> (Option<String>, String) {
    let trimmed = text.trim();

    match trimmed.split_once('.') {
        None => (None, trimmed.to_owned()),
        Some((schema, name)) => (
            schema_of(Some(&Value::String(schema.to_owned()))),
            name.trim().to_owned(),
        ),
    }
}

/// ObjectKind
///
/// Usage:  what a named object of a Database page is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ObjectKind {
    Table,
    View,
    Enum,
    /// A sequence and a function or procedure (docs/specs/database-routines.md): never named by a
    /// schema; a function's names are its own (overloads), so it is never among the named objects
    Sequence,
    Routine,
}

/// NamedObject
///
/// Usage:  an object a name can find: its id (a brick's, or an index while planning), its kind,
/// name and schema.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NamedObject {
    pub id: i64,
    pub kind: ObjectKind,
    pub name: String,
    pub schema: Option<String>,
}

impl NamedObject {
    /// full
    ///
    /// Returns: the object's full name
    pub fn full(&self) -> String {
        full_name(self.schema.as_deref(), &self.name)
    }
}

/// Resolved
///
/// Usage:  what a name written finds: one object, several (ambiguous, full names listed), none.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Resolved {
    One(i64),
    Ambiguous(Vec<String>),
    None,
}

fn same_schema(a: Option<&str>, b: Option<&str>) -> bool {
    a.unwrap_or(DEFAULT_SCHEMA)
        .eq_ignore_ascii_case(b.unwrap_or(DEFAULT_SCHEMA))
}

/// resolve_name
///
/// Args:    objects: the page's; text: a name written; kinds: the kinds it may name (all if empty)
/// Returns: the object it names, case aside, as the front's resolveName: a bare name is the only
///          object so named, else the default schema's; several elsewhere are ambiguous
pub fn resolve_name(objects: &[NamedObject], text: &str, kinds: &[ObjectKind]) -> Resolved {
    let allowed: Vec<&NamedObject> = objects
        .iter()
        .filter(|item| kinds.is_empty() || kinds.contains(&item.kind))
        .collect();
    let trimmed = text.trim();

    if trimmed.contains('.') {
        let (schema, name) = split_name(trimmed);

        return allowed
            .iter()
            .find(|item| {
                item.name.eq_ignore_ascii_case(&name)
                    && same_schema(item.schema.as_deref(), schema.as_deref())
            })
            .map_or(Resolved::None, |item| Resolved::One(item.id));
    }

    let named: Vec<&&NamedObject> = allowed
        .iter()
        .filter(|item| item.name.eq_ignore_ascii_case(trimmed))
        .collect();

    match named.as_slice() {
        [] => Resolved::None,
        [only] => Resolved::One(only.id),
        _ => {
            let in_default: Vec<&&&NamedObject> =
                named.iter().filter(|item| item.schema.is_none()).collect();

            if let [chosen] = in_default.as_slice() {
                Resolved::One(chosen.id)
            } else {
                let mut names: Vec<String> = named.iter().map(|item| item.full()).collect();
                names.sort();
                Resolved::Ambiguous(names)
            }
        }
    }
}

/// type_base
///
/// Args:    kind: a column's type as written
/// Returns: the name it starts with, its parameters and array marks taken off
pub fn type_base(kind: &str) -> &str {
    let mut base = kind.trim();
    base = base.strip_suffix("[]").unwrap_or(base);

    if base.ends_with(')')
        && let Some(open) = base.find('(')
    {
        base = &base[..open];
    }

    base.trim()
}

/// resolve_enum
///
/// Args:    objects: the page's (enums are picked); schema: the column's table's or view's; kind:
///          the column's type
/// Returns: the id of the enum the type names: `s.name` the one in s, a bare name the one in the
///          column's schema, else in the default schema
pub fn resolve_enum(objects: &[NamedObject], schema: Option<&str>, kind: &str) -> Option<i64> {
    let base = type_base(kind);
    let find = |wanted: Option<&str>, name: &str| {
        objects
            .iter()
            .find(|item| {
                item.kind == ObjectKind::Enum
                    && item.name.eq_ignore_ascii_case(name)
                    && same_schema(item.schema.as_deref(), wanted)
            })
            .map(|item| item.id)
    };

    if base.contains('.') {
        let (named, name) = split_name(base);
        return find(named.as_deref(), &name);
    }

    find(schema, base).or_else(|| find(None, base))
}

fn ident_start(c: char) -> bool {
    c.is_ascii_alphabetic() || c == '_'
}

fn ident_part(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_' || c == '$'
}

// One part of a word at `at`: a quoted name or an identifier; its text and where it ends
fn part_at(chars: &[char], at: usize) -> Option<(String, usize)> {
    match chars.get(at) {
        Some('"') => {
            let close = chars[at + 1..].iter().position(|c| *c == '"')? + at + 1;
            (close > at + 1).then(|| (chars[at + 1..close].iter().collect(), close + 1))
        }
        Some(c) if ident_start(*c) => {
            let mut end = at + 1;
            while chars.get(end).is_some_and(|c| ident_part(*c)) {
                end += 1;
            }
            Some((chars[at..end].iter().collect(), end))
        }
        _ => None,
    }
}

/// query_words
///
/// Args:    query: a view's query
/// Returns: its words as dotted parts, quotes taken off, string literals and comments left out:
///          the only reading the query gets (the spec's item 17), as the front's queryWords
pub fn query_words(query: &str) -> Vec<Vec<String>> {
    let chars: Vec<char> = query.chars().collect();
    let mut words = Vec::new();
    let mut at = 0;

    while at < chars.len() {
        let here = chars[at];
        let next = chars.get(at + 1).copied();

        if here == '\'' {
            at += 1;
            while at < chars.len() {
                if chars[at] == '\'' {
                    if chars.get(at + 1) == Some(&'\'') {
                        at += 2;
                        continue;
                    }
                    break;
                }
                at += 1;
            }
            at += 1;
        } else if here == '-' && next == Some('-') {
            while at < chars.len() && chars[at] != '\n' {
                at += 1;
            }
        } else if here == '/' && next == Some('*') {
            at += 2;
            while at < chars.len() && !(chars[at] == '*' && chars.get(at + 1) == Some(&'/')) {
                at += 1;
            }
            at += 2;
        } else if let Some((first, end)) = part_at(&chars, at) {
            let mut parts = vec![first];
            at = end;

            loop {
                let mut look = at;
                while chars.get(look).is_some_and(|c| c.is_whitespace()) {
                    look += 1;
                }
                if chars.get(look) != Some(&'.') {
                    break;
                }
                look += 1;
                while chars.get(look).is_some_and(|c| c.is_whitespace()) {
                    look += 1;
                }
                match part_at(&chars, look) {
                    Some((part, end)) => {
                        parts.push(part);
                        at = end;
                    }
                    None => {
                        at = look;
                        break;
                    }
                }
            }

            words.push(parts);
        } else if here == '"' {
            // An unclosed quote: the rest is not a name
            break;
        } else {
            at += 1;
        }
    }

    words
}

/// query_names
///
/// Args:    query: a view's query; objects: the page's
/// Returns: the ids of the tables and views its words name, in the order first named
pub fn query_names(query: &str, objects: &[NamedObject]) -> Vec<i64> {
    let kinds = [ObjectKind::Table, ObjectKind::View];
    let mut named = Vec::new();

    for parts in query_words(query) {
        let found = match parts.as_slice() {
            [first, second, ..] => {
                match resolve_name(objects, &format!("{first}.{second}"), &kinds) {
                    Resolved::One(id) => Resolved::One(id),
                    _ => resolve_name(objects, first, &kinds),
                }
            }
            [first] => resolve_name(objects, first, &kinds),
            [] => Resolved::None,
        };

        if let Resolved::One(id) = found
            && !named.contains(&id)
        {
            named.push(id);
        }
    }

    named
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixtures(name: &str) -> Value {
        let text = match name {
            "definitions" => {
                include_str!("../../../../packages/contracts/fixtures/database-definitions.json")
            }
            _ => include_str!("../../../../packages/contracts/fixtures/database-names.json"),
        };
        serde_json::from_str(text).expect("the fixtures are JSON")
    }

    fn view_json(view: &ViewDef) -> Value {
        let mut value = json!({
            "name": view.name,
            "materialized": view.materialized,
            "note": view.note,
            "query": view.query,
            "next": view.next,
            "reads": view.reads.iter().map(|read| json!({ "id": read.id, "name": read.name }))
                .collect::<Vec<_>>(),
            "columns": view.columns.iter().map(|column| json!({
                "id": column.id, "name": column.name, "type": column.kind,
                "source": column.source.map(|s| json!({ "read": s.read, "column": s.column })),
                "note": column.note,
            })).collect::<Vec<_>>(),
        });
        if let (Some(schema), Value::Object(map)) = (&view.schema, &mut value) {
            map.insert("schema".into(), json!(schema));
        }
        value
    }

    #[test]
    fn reads_and_writes_the_shared_views_and_links() {
        let fixtures = fixtures("definitions");

        for case in fixtures["views"].as_array().expect("views") {
            let text = case["text"].as_str().expect("a text");
            let view = read_view(text).expect("a view");

            assert_eq!(view_json(&view), case["view"], "{text}");
            assert_eq!(write_view(&view), case["canonical"], "{text}");
            assert_eq!(read_view(&write_view(&view)), Some(view));
        }

        for text in fixtures["notViews"].as_array().expect("notViews") {
            assert_eq!(read_view(text.as_str().expect("a text")), None, "{text}");
        }

        for case in fixtures["viewLinks"].as_array().expect("viewLinks") {
            let read = read_view_link(case["text"].as_str().expect("a text"));
            assert_eq!(json!(read), case["read"]);
            if read > 0 {
                assert_eq!(write_view_link(read), case["canonical"]);
            }
        }
    }

    fn objects_of(value: &Value) -> Vec<NamedObject> {
        value
            .as_array()
            .expect("objects")
            .iter()
            .enumerate()
            .map(|(index, item)| NamedObject {
                id: index as i64,
                kind: match item["kind"].as_str() {
                    Some("view") => ObjectKind::View,
                    Some("enum") => ObjectKind::Enum,
                    _ => ObjectKind::Table,
                },
                name: item["name"].as_str().unwrap_or_default().to_owned(),
                schema: item["schema"].as_str().map(str::to_owned),
            })
            .collect()
    }

    fn key_of(objects: &Value, id: i64) -> Value {
        objects[id as usize]["key"].clone()
    }

    #[test]
    fn names_as_the_shared_fixtures_say() {
        let fixtures = fixtures("names");

        for case in fixtures["split"].as_array().expect("split") {
            let (schema, name) = split_name(case["text"].as_str().expect("a text"));
            assert_eq!(json!(schema), case["schema"], "{case}");
            assert_eq!(name, case["name"], "{case}");
        }

        for case in fixtures["schemas"].as_array().expect("schemas") {
            assert_eq!(
                json!(schema_of(Some(&case["value"]))),
                case["schema"],
                "{case}"
            );
        }

        let raw = &fixtures["objects"];
        let objects = objects_of(raw);

        for case in fixtures["resolve"].as_array().expect("resolve") {
            let found = resolve_name(&objects, case["text"].as_str().expect("a text"), &[]);
            let got = match found {
                Resolved::One(id) => json!({ "key": key_of(raw, id) }),
                Resolved::Ambiguous(names) => json!({ "ambiguous": names }),
                Resolved::None => json!({ "none": true }),
            };
            assert_eq!(got, case["found"], "{case}");
        }

        for case in fixtures["enums"].as_array().expect("enums") {
            let found = resolve_enum(
                &objects,
                case["schema"].as_str(),
                case["type"].as_str().expect("a type"),
            );
            assert_eq!(
                found.map_or(Value::Null, |id| key_of(raw, id)),
                case["key"],
                "{case}"
            );
        }

        for case in fixtures["words"].as_array().expect("words") {
            assert_eq!(
                json!(query_words(case["query"].as_str().expect("a query"))),
                case["words"],
                "{case}"
            );
        }

        for case in fixtures["queries"].as_array().expect("queries") {
            let names: Vec<Value> = query_names(case["query"].as_str().expect("a query"), &objects)
                .into_iter()
                .map(|id| key_of(raw, id))
                .collect();
            assert_eq!(Value::Array(names), case["keys"], "{case}");
        }
    }
}
