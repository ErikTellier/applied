// The definitions of a database page (docs/specs/database-diagram.md): a table with its columns and
// its indexes, an enum, a group, and a relation between the columns of two tables. A table, an enum and a group hold
// theirs beside their brick's other fields, a relation beside its arrow's, as a short JSON.
//
// There is one way to write each definition (its keys in a fixed order, what has its usual value left
// out), so two sides that hold the same thing hold the same text, and a text is accepted only when it
// reads back to itself. Written once here and once in TypeScript
// (packages/contracts/src/board.database.ts), over the same fixtures (fixtures/database.json).
//
// A column is named by a number that is its table's own and never given twice (`next` is the one to
// come), so a relation, an index and an undo hold on to it through a rename or a move.
//
// A default, a check, a rule and an index's condition are short expressions a person reads and writes:
// kept as written, never parsed, and nothing is generated from them.

use serde_json::Value;

/// The longest definition, in characters.
pub const MAX_DEFINITION_LENGTH: usize = 100_000;

/// The longest name, type and length of a type, on one line; the longest default and check; the
/// longest sentence that says what something is for.
pub const MAX_LINE: usize = 200;
pub const MAX_EXPRESSION: usize = 1_000;
pub const MAX_PURPOSE: usize = 5_000;

/// The most columns of a table, indexes of one, and values of an enum.
pub const MAX_COLUMNS: usize = 1_000;
pub const MAX_INDEXES: usize = 100;
pub const MAX_VALUES: usize = 1_000;

/// The most rules of a table.
pub const MAX_RULES: usize = 100;

/// The most pairs of columns a relation joins: as many as PostgreSQL takes.
pub const MAX_PAIRS: usize = 32;

/// State
///
/// Usage:  where a table, a column, an enum, a group or a relation stands beside the real database:
///         in place, to come, or to go.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum State {
    #[default]
    InPlace,
    Planned,
    Remove,
}

/// Level
///
/// Usage:  how much of its table a block shows: everything, its keys and the columns that are linked,
///         or its name alone; the page's, unless a table has one of its own.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Level {
    #[default]
    All,
    Keys,
    Names,
}

impl Level {
    /// name, named
    ///
    /// Usage:  a level as the API and the definitions say it: "all", "keys" or "names"
    pub fn name(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Keys => "keys",
            Self::Names => "names",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        match name {
            "all" => Some(Self::All),
            "keys" => Some(Self::Keys),
            "names" => Some(Self::Names),
            _ => None,
        }
    }
}

impl State {
    /// name, named
    ///
    /// Usage:  a state as the API and the definitions say it: "inPlace" (left out of a definition),
    ///         "planned" or "remove"
    pub fn name(self) -> &'static str {
        match self {
            Self::InPlace => "inPlace",
            Self::Planned => "planned",
            Self::Remove => "remove",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        match name {
            "inPlace" => Some(Self::InPlace),
            "planned" => Some(Self::Planned),
            "remove" => Some(Self::Remove),
            _ => None,
        }
    }
}

/// Column
///
/// Usage:  a table's column: its number, its name, its type and the type's length or precision ("80",
///         "12,2"), whether it is of the primary key, may be empty, is unique, counts by itself, its
///         default and its check as written, and what it is for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Column {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub size: String,
    pub key: bool,
    pub empty: bool,
    pub unique: bool,
    pub increment: bool,
    pub default: String,
    pub check: String,
    pub purpose: String,
    pub state: State,
}

/// Index
///
/// Usage:  an index of a table: its columns by their numbers, in its order; those of them it holds from
///         the last value to the first, in the same order; the rows it holds when it does not hold all of
///         them ("revoked_at is null"), as written; and what it is for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Index {
    pub name: String,
    pub unique: bool,
    pub columns: Vec<u32>,
    pub descending: Vec<u32>,
    pub condition: String,
    pub purpose: String,
}

/// Rule
///
/// Usage:  a rule over a whole table: its name, "" for one without, the condition its rows keep, as
///         written, and what it is for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rule {
    pub name: String,
    pub check: String,
    pub purpose: String,
}

/// Table
///
/// Usage:  a table: its schema, "" for none said, and its name (two that differ by the schema alone are
///         two); `next` is the number its next column takes; `level` its own level of detail, none
///         for its page's.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Table {
    pub schema: String,
    pub name: String,
    pub purpose: String,
    pub state: State,
    pub level: Option<Level>,
    pub next: u32,
    pub columns: Vec<Column>,
    pub indexes: Vec<Index>,
    pub rules: Vec<Rule>,
}

/// EnumValue
///
/// Usage:  an enum's value, with what it means.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct EnumValue {
    pub name: String,
    pub purpose: String,
}

/// TypeWhat
///
/// Usage:  what a type of the page is: an enum's values; or another type, with its length or precision,
///         and the check its values keep.
#[derive(Clone, Debug, PartialEq)]
pub enum TypeWhat {
    Enum(Vec<EnumValue>),
    Named {
        kind: String,
        size: String,
        check: String,
    },
}

/// TypeDef
///
/// Usage:  what a column may be typed with the name of, an enum or a named type: the two are drawn by the
///         same kind of block.
#[derive(Clone, Debug, PartialEq)]
pub struct TypeDef {
    pub schema: String,
    pub name: String,
    pub purpose: String,
    pub state: State,
    pub what: TypeWhat,
}

impl TypeDef {
    pub fn is_enum(&self) -> bool {
        matches!(self.what, TypeWhat::Enum(_))
    }
}

/// Group
///
/// Usage:  a group of tables, a frame's definition: its name is the frame's title, what it holds are
///         the frame's children.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Group {
    pub purpose: String,
    pub state: State,
}

/// The actions a deletion of the row pointed at may have, "" for none said.
pub const ON_DELETE: [&str; 5] = ["", "restrict", "cascade", "setNull", "setDefault"];

/// Relation
///
/// Usage:  an arrow's definition: the columns it joins, one pair or more, each the number of a column of
///         the table its start is on (the one that points) then of one of the table its end is on, no
///         column twice on a side; whether many rows may stand at each end, and what a deletion of the
///         row pointed at does. `unenforced` is a relation of the database whose foreign key was left out
///         on purpose: nothing guarantees it, and a deletion does nothing there.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Relation {
    pub pairs: Vec<(u32, u32)>,
    pub from_many: bool,
    pub to_many: bool,
    pub on_delete: String,
    pub unenforced: bool,
    pub purpose: String,
    pub state: State,
}

impl Relation {
    /// The pair whose rows its one line ends on: the last. Where a key is of several columns, the first
    /// ones are most often those every relation of the table shares (a tenant), the last its own.
    pub fn drawn(&self) -> (u32, u32) {
        self.pairs.last().copied().unwrap_or_default()
    }
}

/// Definition
///
/// Usage:  any of them, as read_definition gives it.
#[derive(Clone, Debug, PartialEq)]
pub enum Definition {
    Table(Table),
    Type(TypeDef),
    Group(Group),
    Relation(Relation),
}

/// definition_kind
///
/// Args:    text: a definition, "" for none
/// Returns: its kind ("table", "enum", "type", "group" or "relation"), "" for none, read from its first
///          characters as the front's first script reads it (board.brick.ts, definitionKind)
pub fn definition_kind(text: &str) -> &str {
    let Some(rest) = text.strip_prefix("{\"kind\":\"") else {
        return "";
    };
    let Some((kind, after)) = rest.split_once('"') else {
        return "";
    };

    if !kind.is_empty()
        && kind.bytes().all(|b| b.is_ascii_lowercase())
        && after.starts_with([',', '}'])
    {
        kind
    } else {
        ""
    }
}

/// is_definition
///
/// Args:    text: a definition as received
/// Returns: whether it is one, written as write_definition writes it
pub fn is_definition(text: &str) -> bool {
    text.chars().count() <= MAX_DEFINITION_LENGTH
        && read_definition(text).is_some_and(|read| write_definition(&read) == text)
}

/// read_definition
///
/// Args:    text: a definition
/// Returns: what it says; none when it is not one (a name missing, a column's number given twice or not
///          under `next`, an index of a column that is not there...)
pub fn read_definition(text: &str) -> Option<Definition> {
    let value: Value = serde_json::from_str(text).ok()?;
    let state = state_of(&value)?;
    let purpose = || text_of(&value, "purpose", MAX_PURPOSE, true);

    Some(match value.get("kind")?.as_str()? {
        "table" => Definition::Table(read_table(&value)?),
        kind @ ("enum" | "type") => Definition::Type(TypeDef {
            schema: text_of(&value, "schema", MAX_LINE, false)?,
            name: name_of(&value)?,
            purpose: purpose()?,
            state,
            what: if kind == "enum" {
                TypeWhat::Enum(
                    list_of(&value, "values", MAX_VALUES)?
                        .iter()
                        .map(|value| {
                            Some(EnumValue {
                                name: name_of(value)?,
                                purpose: text_of(value, "purpose", MAX_PURPOSE, true)?,
                            })
                        })
                        .collect::<Option<_>>()?,
                )
            } else {
                TypeWhat::Named {
                    kind: text_of(&value, "type", MAX_LINE, false)?,
                    size: text_of(&value, "size", MAX_LINE, false)?,
                    check: text_of(&value, "check", MAX_EXPRESSION, true)?,
                }
            },
        }),
        "group" => Definition::Group(Group {
            purpose: purpose()?,
            state,
        }),
        "relation" => {
            let unenforced = flag_of(&value, "unenforced")?;

            Definition::Relation(Relation {
                pairs: pairs_of(&value)?,
                from_many: many_of(&value, "fromEnd")?,
                to_many: many_of(&value, "toEnd")?,
                on_delete: text_of(&value, "onDelete", MAX_LINE, false)
                    .filter(|action| ON_DELETE.contains(&action.as_str()))
                    .filter(|action| !unenforced || action.is_empty())?,
                unenforced,
                purpose: purpose()?,
                state,
            })
        }
        _ => return None,
    })
}

fn read_table(value: &Value) -> Option<Table> {
    let next = number_of(value, "next")?;
    let mut seen = Vec::new();
    let columns = list_of(value, "columns", MAX_COLUMNS)?
        .iter()
        .map(|column| {
            let id = number_of(column, "id").filter(|id| *id < next && !seen.contains(id))?;
            seen.push(id);

            Some(Column {
                id,
                name: name_of(column)?,
                kind: text_of(column, "type", MAX_LINE, false)?,
                size: text_of(column, "size", MAX_LINE, false)?,
                key: flag_of(column, "key")?,
                empty: flag_of(column, "empty")?,
                unique: flag_of(column, "unique")?,
                increment: flag_of(column, "increment")?,
                default: text_of(column, "default", MAX_EXPRESSION, true)?,
                check: text_of(column, "check", MAX_EXPRESSION, true)?,
                purpose: text_of(column, "purpose", MAX_PURPOSE, true)?,
                state: state_of(column)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let indexes = list_of(value, "indexes", MAX_INDEXES)?
        .iter()
        .map(|index| {
            let ids = |name: &str| {
                list_of(index, name, MAX_COLUMNS)?
                    .iter()
                    .map(|id| {
                        let id = u32::try_from(id.as_u64()?).ok()?;
                        seen.contains(&id).then_some(id)
                    })
                    .collect::<Option<Vec<_>>>()
            };
            let columns = ids("columns")?;
            let descending = ids("descending")?;
            // Among its columns, in their order: there is one way to say them
            let mut left = columns.iter();
            let ordered = descending.iter().all(|id| left.any(|column| column == id));

            (!columns.is_empty() && ordered).then_some(Index {
                name: text_of(index, "name", MAX_LINE, false)?,
                unique: flag_of(index, "unique")?,
                columns,
                descending,
                condition: text_of(index, "condition", MAX_EXPRESSION, true)?,
                purpose: text_of(index, "purpose", MAX_PURPOSE, true)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let rules = list_of(value, "rules", MAX_RULES)?
        .iter()
        .map(|rule| {
            Some(Rule {
                name: text_of(rule, "name", MAX_LINE, false)?,
                check: text_of(rule, "check", MAX_EXPRESSION, true)
                    .filter(|check| !check.is_empty())?,
                purpose: text_of(rule, "purpose", MAX_PURPOSE, true)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;

    Some(Table {
        schema: text_of(value, "schema", MAX_LINE, false)?,
        name: name_of(value)?,
        purpose: text_of(value, "purpose", MAX_PURPOSE, true)?,
        state: state_of(value)?,
        level: match value.get("level") {
            None => None,
            Some(level) => Some(Level::named(level.as_str()?)?),
        },
        next,
        columns,
        indexes,
        rules,
    })
}

// A text of a record, "" when it is left out: `longest` characters at most, on one line unless `lines`
fn text_of(value: &Value, name: &str, longest: usize, lines: bool) -> Option<String> {
    let Some(text) = value.get(name) else {
        return Some(String::new());
    };
    let text = text.as_str()?;

    (text.chars().count() <= longest && (lines || !text.contains('\n'))).then(|| text.to_owned())
}

fn name_of(value: &Value) -> Option<String> {
    text_of(value, "name", MAX_LINE, false).filter(|name| !name.is_empty())
}

fn flag_of(value: &Value, name: &str) -> Option<bool> {
    value.get(name).map_or(Some(false), Value::as_bool)
}

fn many_of(value: &Value, name: &str) -> Option<bool> {
    match value.get(name)?.as_str()? {
        "many" => Some(true),
        "one" => Some(false),
        _ => None,
    }
}

fn number_of(value: &Value, name: &str) -> Option<u32> {
    let number = u32::try_from(value.get(name)?.as_u64()?).ok()?;

    (number > 0).then_some(number)
}

// A relation's pairs, one at least, no column twice on a side
fn pairs_of(value: &Value) -> Option<Vec<(u32, u32)>> {
    let mut pairs: Vec<(u32, u32)> = Vec::new();

    for pair in list_of(value, "pairs", MAX_PAIRS)? {
        let [from, to] = pair.as_array()?.as_slice() else {
            return None;
        };
        let number = |side: &Value| {
            let number = u32::try_from(side.as_u64()?).ok()?;
            (number > 0).then_some(number)
        };
        let (from, to) = (number(from)?, number(to)?);

        if pairs.iter().any(|(a, b)| *a == from || *b == to) {
            return None;
        }

        pairs.push((from, to));
    }

    (!pairs.is_empty()).then_some(pairs)
}

fn state_of(value: &Value) -> Option<State> {
    value
        .get("state")
        .map_or(Some(State::InPlace), |state| State::named(state.as_str()?))
}

fn list_of<'a>(value: &'a Value, name: &str, most: usize) -> Option<&'a [Value]> {
    match value.get(name) {
        None => Some(&[]),
        Some(list) => list
            .as_array()
            .filter(|list| list.len() <= most)
            .map(Vec::as_slice),
    }
}

/// write_definition
///
/// Args:    definition: a table, an enum, a group or a relation
/// Returns: its text, the one way to write it
pub fn write_definition(definition: &Definition) -> String {
    match definition {
        Definition::Table(table) => write_table(table),
        Definition::Type(def) => {
            let mut out = Record::new(if def.is_enum() { "enum" } else { "type" });
            out.told("schema", &def.schema);
            out.text("name", &def.name);
            out.told("purpose", &def.purpose);
            out.state(def.state);

            match &def.what {
                TypeWhat::Enum(values) => out.list("values", values.iter(), |value| {
                    let mut out = Record::default();
                    out.text("name", &value.name);
                    out.told("purpose", &value.purpose);
                    out.end()
                }),
                TypeWhat::Named { kind, size, check } => {
                    out.told("type", kind);
                    out.told("size", size);
                    out.told("check", check);
                }
            }

            out.end()
        }
        Definition::Group(group) => {
            let mut out = Record::new("group");
            out.told("purpose", &group.purpose);
            out.state(group.state);
            out.end()
        }
        Definition::Relation(relation) => {
            let end = |many: bool| if many { "many" } else { "one" };
            let mut out = Record::new("relation");
            out.list("pairs", relation.pairs.iter(), |(from, to)| {
                format!("[{from},{to}]")
            });
            out.text("fromEnd", end(relation.from_many));
            out.text("toEnd", end(relation.to_many));
            out.told("onDelete", &relation.on_delete);
            out.flag("unenforced", relation.unenforced);
            out.told("purpose", &relation.purpose);
            out.state(relation.state);
            out.end()
        }
    }
}

/// write_table
///
/// Args:    table
/// Returns: its definition's text
pub fn write_table(table: &Table) -> String {
    let mut out = Record::new("table");
    out.told("schema", &table.schema);
    out.text("name", &table.name);
    out.told("purpose", &table.purpose);
    out.state(table.state);
    out.told("level", table.level.map_or("", Level::name));
    out.raw("next", &table.next.to_string());
    out.list("columns", table.columns.iter(), |column| {
        let mut out = Record::default();
        out.raw("id", &column.id.to_string());
        out.text("name", &column.name);
        out.told("type", &column.kind);
        out.told("size", &column.size);
        out.flag("key", column.key);
        out.flag("empty", column.empty);
        out.flag("unique", column.unique);
        out.flag("increment", column.increment);
        out.told("default", &column.default);
        out.told("check", &column.check);
        out.told("purpose", &column.purpose);
        out.state(column.state);
        out.end()
    });

    if !table.indexes.is_empty() {
        out.list("indexes", table.indexes.iter(), |index| {
            let mut out = Record::default();
            out.told("name", &index.name);
            out.flag("unique", index.unique);
            out.list("columns", index.columns.iter(), u32::to_string);

            if !index.descending.is_empty() {
                out.list("descending", index.descending.iter(), u32::to_string);
            }

            out.told("condition", &index.condition);
            out.told("purpose", &index.purpose);
            out.end()
        });
    }

    if !table.rules.is_empty() {
        out.list("rules", table.rules.iter(), |rule| {
            let mut out = Record::default();
            out.told("name", &rule.name);
            out.text("check", &rule.check);
            out.told("purpose", &rule.purpose);
            out.end()
        });
    }

    out.end()
}

// A record written key after key, as JSON.stringify writes one
#[derive(Default)]
struct Record(String);

impl Record {
    fn new(kind: &str) -> Self {
        let mut out = Self::default();
        out.text("kind", kind);
        out
    }

    fn raw(&mut self, name: &str, value: &str) {
        self.0.push(if self.0.is_empty() { '{' } else { ',' });
        self.0.push('"');
        self.0.push_str(name);
        self.0.push_str("\":");
        self.0.push_str(value);
    }

    fn text(&mut self, name: &str, value: &str) {
        self.raw(name, &Value::from(value).to_string());
    }

    // Left out when it is empty
    fn told(&mut self, name: &str, value: &str) {
        if !value.is_empty() {
            self.text(name, value);
        }
    }

    // Left out when it is false
    fn flag(&mut self, name: &str, value: bool) {
        if value {
            self.raw(name, "true");
        }
    }

    // Left out when it is in place
    fn state(&mut self, state: State) {
        if state != State::InPlace {
            self.text("state", state.name());
        }
    }

    fn list<T>(&mut self, name: &str, items: impl Iterator<Item = T>, write: impl Fn(T) -> String) {
        let items: Vec<String> = items.map(write).collect();
        self.raw(name, &format!("[{}]", items.join(",")));
    }

    fn end(mut self) -> String {
        self.0.push('}');
        self.0
    }
}

/// same_type
///
/// Args:    a, b: two columns' types as written
/// Returns: whether a relation may join them: the same name, case and spaces around aside, a few
///          synonyms taken as one (int and integer, bool and boolean, decimal and numeric...)
pub fn same_type(a: &str, b: &str) -> bool {
    plain_type(a) == plain_type(b)
}

// A type under the one name of its synonyms, in lower case
fn plain_type(kind: &str) -> String {
    let kind = kind.trim().to_lowercase();

    match kind.as_str() {
        "int" | "int4" | "serial" => "integer".into(),
        "int8" | "bigserial" => "bigint".into(),
        "int2" | "smallserial" => "smallint".into(),
        "bool" => "boolean".into(),
        "decimal" => "numeric".into(),
        "character varying" => "varchar".into(),
        "timestamp with time zone" => "timestamptz".into(),
        _ => kind,
    }
}

/// full_name
///
/// Args:    schema, name: a table's, an enum's or a named type's
/// Returns: its name, its schema before it ("auth.session"), as the columns, the marks and the agents'
///          tools may write it
pub fn full_name(schema: &str, name: &str) -> String {
    if schema.is_empty() {
        name.to_owned()
    } else {
        format!("{schema}.{name}")
    }
}

fn plain_name(name: &str) -> String {
    name.trim().to_lowercase()
}

/// named_at
///
/// Args:    word: a column's type, or any name a person or an agent wrote; all: the schema and the name
///          of those it may be of
/// Returns: the place of the one it names: the first whose name with its schema it is, else the only one
///          of that name in whatever schema, case and spaces around aside. A name two schemas have needs
///          its schema
pub fn named_at(word: &str, all: &[(&str, &str)]) -> Option<usize> {
    let word = plain_name(word);

    all.iter()
        .position(|(schema, name)| plain_name(&full_name(schema, name)) == word)
        .or_else(|| {
            let mut bare = all
                .iter()
                .enumerate()
                .filter(|(_, (_, name))| plain_name(name) == word)
                .map(|(at, _)| at);
            let first = bare.next();
            first.filter(|_| bare.next().is_none())
        })
}

/// renamed_word
///
/// Args:    word: a column's type; at: the place of the enum or the named type that changes; before,
///          after: the page's, each at the same place, as they were and as they become
/// Returns: the word that names it from now on, its schema said when it was, or when it has to be; none
///          when the word was not its name
pub fn renamed_word(
    word: &str,
    at: usize,
    before: &[(&str, &str)],
    after: &[(&str, &str)],
) -> Option<String> {
    let ((was_schema, was), (schema, name)) = (before.get(at)?, after.get(at)?);

    if named_at(word, before) != Some(at) {
        return None;
    }

    let whole =
        !was_schema.is_empty() && plain_name(word) == plain_name(&full_name(was_schema, was));

    Some(if !whole && named_at(name, after) == Some(at) {
        (*name).to_owned()
    } else {
        full_name(schema, name)
    })
}

/// The tints a group takes when it is given none, by their colours' numbers, in the order they are taken:
/// violet first, as blue is what a table of no group has; neither ink nor grey, which would not tell it apart.
const TINTS: [u8; 6] = [7, 2, 3, 4, 5, 6];

/// next_tint
///
/// Args:    used: the colours of the page's groups
/// Returns: the tint the fewest of them have, for one made without a colour
pub fn next_tint(used: &[u8]) -> u8 {
    TINTS
        .into_iter()
        .min_by_key(|tint| used.iter().filter(|color| *color == tint).count())
        .unwrap_or(TINTS[0])
}

/// holds_once
///
/// Args:    table; columns: some of its columns, by their numbers
/// Returns: whether no two of its rows may hold the same values there: one of them is unique, or they
///          have among them the whole primary key or all the columns of a unique index. One with a
///          condition says nothing of the rows it does not hold, and does not count. A relation that
///          leaves them comes from one row at most
pub fn holds_once(table: &Table, columns: &[u32]) -> bool {
    let within = |ids: &[u32]| !ids.is_empty() && ids.iter().all(|id| columns.contains(id));
    let key: Vec<u32> = table
        .columns
        .iter()
        .filter(|column| column.key)
        .map(|column| column.id)
        .collect();

    within(&key)
        || table
            .columns
            .iter()
            .any(|column| column.unique && columns.contains(&column.id))
        || table
            .indexes
            .iter()
            .any(|index| index.unique && index.condition.is_empty() && within(&index.columns))
}

/// linking_column
///
/// Args:    to: the table a relation goes to; key: its column there; taken: the names the table it
///          leaves has already
/// Returns: the column that points at it, its number still to give: named after one row of the table
///          ("customers" gives "customer_id"), of the key's type, that of a counter being the
///          number it counts
pub fn linking_column(to: &Table, key: &Column, taken: &[&str]) -> Column {
    let base = format!("{}_id", one_of(&to.name));
    let taken = |name: &str| {
        taken
            .iter()
            .any(|other| other.to_lowercase() == name.to_lowercase())
    };
    let name = std::iter::once(base.clone())
        .chain((2..).map(|n| format!("{base}_{n}")))
        .find(|name| !taken(name))
        .unwrap_or(base);
    let counter = matches!(
        key.kind.trim().to_lowercase().as_str(),
        "serial" | "bigserial" | "smallserial"
    );

    Column {
        name,
        kind: if counter {
            plain_type(&key.kind)
        } else {
            key.kind.clone()
        },
        size: key.size.clone(),
        ..Column::default()
    }
}

// One row of a table named in the plural, by the usual English endings; a name that has none of them
// is kept. Cut so that "_id" and a number still fit on a name's line
fn one_of(table: &str) -> String {
    let name: String = table.chars().take(MAX_LINE - 10).collect();
    let low = name.to_lowercase();
    let cut = |ending: &str, instead: &str| {
        let kept = name.chars().count() - ending.chars().count();
        name.chars().take(kept).collect::<String>() + instead
    };
    let ends = |endings: &[&str]| endings.iter().any(|ending| low.ends_with(ending));

    if ends(&["movies", "cookies"]) {
        cut("s", "")
    } else if ends(&["ss", "us", "is", "series", "news"]) {
        name
    } else if low.chars().count() > 4 && low.ends_with("ies") {
        cut("ies", "y")
    } else if ends(&["sses", "shes", "ches", "xes", "tuses"]) {
        cut("es", "")
    } else if low.chars().count() > 1 && low.ends_with('s') {
        cut("s", "")
    } else {
        name
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_kind_from_the_first_characters() {
        assert_eq!(definition_kind(r#"{"kind":"group"}"#), "group");
        assert_eq!(definition_kind(r#"{"kind":"table","name":"a"}"#), "table");
        assert_eq!(definition_kind(r#"{ "kind":"table"}"#), "");
        assert_eq!(definition_kind(""), "");
    }

    #[test]
    fn takes_synonyms_as_one_type() {
        assert!(same_type("int", " Integer"));
        assert!(same_type("bigserial", "bigint"));
        assert!(!same_type("text", "uuid"));
    }
}
