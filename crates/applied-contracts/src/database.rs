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
// kept as written, never parsed, and nothing is generated from them. So are the conditions of a view, a
// trigger and a row rule. What a function or a view is made of is not kept at all
// (docs/specs/database-behaviour.md): what it guarantees is said in a sentence.
//
// The page has a definition of its own beside its blocks', for what has none: its roles, its functions,
// the rights on its schemas and its extensions (PageDef). Triggers, rights and row rules are in their
// table's.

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

/// The most triggers, row rules and rights of a table or a view, and names a view reads.
pub const MAX_TRIGGERS: usize = 200;
pub const MAX_POLICIES: usize = 200;
pub const MAX_RIGHTS: usize = 200;
pub const MAX_READS: usize = 200;

/// The most roles, functions, schemas and extensions of a page.
pub const MAX_ROLES: usize = 200;
pub const MAX_FUNCTIONS: usize = 1_000;
pub const MAX_SCHEMAS: usize = 200;
pub const MAX_EXTENSIONS: usize = 200;

/// What a role may do to a table or a view, in the order they are always written; a trigger acts on the
/// four from "insert", a row rule is over the first four. "references" is to make a foreign key that
/// points there, "trigger" to put triggers on it.
pub const TABLE_ACTIONS: [&str; 7] = [
    "select",
    "insert",
    "update",
    "delete",
    "truncate",
    "references",
    "trigger",
];
pub const TRIGGER_EVENTS: [&str; 4] = ["insert", "update", "delete", "truncate"];
pub const POLICY_ACTIONS: [&str; 4] = ["select", "insert", "update", "delete"];

/// What a role may do to a schema, and to a function.
pub const SCHEMA_ACTIONS: [&str; 2] = ["usage", "create"];
pub const FUNCTION_ACTIONS: [&str; 1] = ["execute"];

/// Those of a table a right may give on some of its columns only.
pub const COLUMN_ACTIONS: [&str; 4] = ["select", "insert", "update", "references"];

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
///         the last value to the first, in the same order; whether it is a unique constraint of the
///         table, which has neither order nor condition; the rows it holds when it does not hold all of
///         them ("revoked_at is null"), as written; and what it is for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Index {
    pub name: String,
    pub unique: bool,
    pub constraint: bool,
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

/// Trigger
///
/// Usage:  a trigger of a table or a view: its number, never given again; whether it acts after the change
///         rather than before, or `instead` of it, which is neither; the changes that set it off, one at least; whether it acts once for the whole
///         statement rather than for each row; the columns whose change alone sets it off, none for
///         any; its condition as written; the function it calls, by its name; what it guarantees.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Trigger {
    pub id: u32,
    pub name: String,
    pub after: bool,
    pub instead: bool,
    pub events: Vec<&'static str>,
    pub statement: bool,
    pub columns: Vec<u32>,
    pub condition: String,
    pub function: String,
    pub purpose: String,
    pub state: State,
}

/// Policy
///
/// Usage:  a rule on a table's rows: the roles it is for, by their names, none for everyone; the actions
///         it is for, none for all four; the condition of the rows seen (USING) and that of the rows
///         written (WITH CHECK), as written; `restrictive`, one that all must pass beside the others,
///         where any of the others is enough.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Policy {
    pub id: u32,
    pub name: String,
    pub roles: Vec<String>,
    pub actions: Vec<&'static str>,
    pub restrictive: bool,
    pub using: String,
    pub check: String,
    pub purpose: String,
    pub state: State,
}

/// Right
///
/// Usage:  what one role may do, by its name: what it is given; what it is given on some columns only;
///         what was taken from it on purpose, which is more than not being given. An action given is in
///         neither of the others; one may be taken back on the whole and given on some columns, as a
///         database holds the two apart. One of the three holds one at least.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Right {
    pub id: u32,
    pub role: String,
    pub given: Vec<&'static str>,
    pub partly: Vec<(&'static str, Vec<u32>)>,
    pub taken: Vec<&'static str>,
    pub purpose: String,
}

/// Table
///
/// Usage:  a table: its schema, "" for none said, and its name (two that differ by the schema alone are
///         two); `next` is the number its next column, trigger, row rule or right takes; `level` its own
///         level of detail, none for its page's. `key_order` is its primary key's columns in the key's
///         order, empty until it is said: it is then the columns' own. `filtered` says its rows are
///         filtered by role (row security), `forced` that they are for its owner too.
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
    pub key_order: Vec<u32>,
    pub triggers: Vec<Trigger>,
    pub filtered: bool,
    pub forced: bool,
    pub policies: Vec<Policy>,
    pub rights: Vec<Right>,
}

/// EnumValue
///
/// Usage:  an enum's value, with what it means.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct EnumValue {
    pub name: String,
    pub purpose: String,
}

/// View
///
/// Usage:  a view: the tables and the views it reads, by their names; its condition as written; whether
///         it reads with the rights of who asks rather than its owner's; its columns, only when they are not
///         simply those of its table (their name, type, purpose and state alone are kept, and `empty`, that
///         one may be empty, which nothing says by default); its triggers; its rights. `next` is the number of
///         its next column, trigger or right.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct View {
    pub next: u32,
    pub reads: Vec<String>,
    pub condition: String,
    pub caller: bool,
    pub columns: Vec<Column>,
    pub triggers: Vec<Trigger>,
    pub rights: Vec<Right>,
}

/// TypeWhat
///
/// Usage:  what a block without columns to join is: an enum's values; another type, with its length or
///         precision, and the check its values keep; or a view, which no column is typed with.
#[derive(Clone, Debug, PartialEq)]
pub enum TypeWhat {
    Enum(Vec<EnumValue>),
    Named {
        kind: String,
        size: String,
        check: String,
    },
    View(View),
}

/// TypeDef
///
/// Usage:  an enum or a named type, which a column may be typed with the name of, or a view: the three
///         are drawn by the same kind of block.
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

    /// Its kind as its definition says it: "enum", "type" or "view".
    pub fn kind(&self) -> &'static str {
        match self.what {
            TypeWhat::Enum(_) => "enum",
            TypeWhat::Named { .. } => "type",
            TypeWhat::View(_) => "view",
        }
    }

    pub fn view(&self) -> Option<&View> {
        match &self.what {
            TypeWhat::View(view) => Some(view),
            _ => None,
        }
    }

    pub fn view_mut(&mut self) -> Option<&mut View> {
        match &mut self.what {
            TypeWhat::View(view) => Some(view),
            _ => None,
        }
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
/// Usage:  an arrow's definition: its foreign key's name, "" for none said; the columns it joins, one pair or more, each the number of a column of
///         the table its start is on (the one that points) then of one of the table its end is on, no
///         column twice on a side; whether many rows may stand at each end, and what a deletion of the
///         row pointed at does. `unenforced` is a relation of the database whose foreign key was left out
///         on purpose: nothing guarantees it, and a deletion does nothing there.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Relation {
    pub name: String,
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

/// Role
///
/// Usage:  a role of the page's database: its number, its name, what it is for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Role {
    pub id: u32,
    pub name: String,
    pub purpose: String,
    pub state: State,
}

/// Function
///
/// Usage:  a function: what it takes ("tenant uuid, since date") and what it gives back ("bigint",
///         "table(id uuid)"), as written, "" for nothing, as for one that only serves triggers; whether it
///         runs with its owner's rights rather than those of who calls it; what it guarantees; who may
///         call it. Its body is not kept.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Function {
    pub id: u32,
    pub schema: String,
    pub name: String,
    pub takes: String,
    pub gives: String,
    pub definer: bool,
    pub purpose: String,
    pub state: State,
    pub rights: Vec<Right>,
}

/// Schema
///
/// Usage:  a schema, by its name, there only for the rights on it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Schema {
    pub name: String,
    pub rights: Vec<Right>,
}

/// PageDef
///
/// Usage:  what a page holds of its database that is no block: `next` is the number its next role,
///         function or right takes. That of a page that has none of it is written "".
#[derive(Clone, Debug, PartialEq)]
pub struct PageDef {
    pub next: u32,
    pub roles: Vec<Role>,
    pub functions: Vec<Function>,
    pub schemas: Vec<Schema>,
    pub extensions: Vec<String>,
}

impl Default for PageDef {
    fn default() -> Self {
        Self {
            next: 1,
            roles: Vec::new(),
            functions: Vec::new(),
            schemas: Vec::new(),
            extensions: Vec::new(),
        }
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
/// Returns: its kind ("table", "enum", "type", "view", "group" or "relation"), "" for none, read from its first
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
        "view" => Definition::Type(TypeDef {
            schema: text_of(&value, "schema", MAX_LINE, false)?,
            name: name_of(&value)?,
            purpose: purpose()?,
            state,
            what: TypeWhat::View(read_view(&value)?),
        }),
        "group" => Definition::Group(Group {
            purpose: purpose()?,
            state,
        }),
        "relation" => {
            let unenforced = flag_of(&value, "unenforced")?;

            Definition::Relation(Relation {
                name: text_of(&value, "name", MAX_LINE, false)?,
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
            let columns = held_of(index, "columns", &seen)?;
            let descending = held_of(index, "descending", &seen)?;
            let unique = flag_of(index, "unique")?;
            let constraint = flag_of(index, "constraint")?;
            let condition = text_of(index, "condition", MAX_EXPRESSION, true)?;
            let plain = unique && descending.is_empty() && condition.is_empty();
            // Among its columns, in their order: there is one way to say them
            let mut left = columns.iter();
            let ordered = descending.iter().all(|id| left.any(|column| column == id));

            (!columns.is_empty() && ordered && (plain || !constraint)).then_some(Index {
                name: text_of(index, "name", MAX_LINE, false)?,
                unique,
                constraint,
                columns,
                descending,
                condition,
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

    let keys: Vec<u32> = columns
        .iter()
        .filter(|column| column.key)
        .map(|column| column.id)
        .collect();
    let key_order = some_ids(value, "keyOrder", &keys)?;
    // The numbers given so far: one of a trigger, of a row rule or of a right is of nothing else
    let mut given = seen.clone();
    let triggers = triggers_of(value, next, &mut given, &seen)?;
    let policies = list_of(value, "policies", MAX_POLICIES)?
        .iter()
        .map(|policy| {
            Some(Policy {
                id: fresh_of(policy, next, &mut given)?,
                name: name_of(policy)?,
                roles: names_of(policy, "roles", MAX_ROLES)?,
                // All four are said by none
                actions: some_of(policy, "actions", &POLICY_ACTIONS)
                    .filter(|actions| actions.len() < POLICY_ACTIONS.len())?,
                restrictive: flag_of(policy, "restrictive")?,
                using: text_of(policy, "using", MAX_EXPRESSION, true)?,
                check: text_of(policy, "check", MAX_EXPRESSION, true)?,
                purpose: text_of(policy, "purpose", MAX_PURPOSE, true)?,
                state: state_of(policy)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let rights = rights_of(value, &TABLE_ACTIONS, next, &mut given, &seen)?;
    let filtered = flag_of(value, "filtered")?;
    let forced = flag_of(value, "forced")?;

    if (!key_order.is_empty() && (key_order.len() < 2 || key_order.len() != keys.len()))
        || (forced && !filtered)
    {
        return None;
    }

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
        key_order,
        triggers,
        filtered,
        forced,
        policies,
        rights,
    })
}

fn read_view(value: &Value) -> Option<View> {
    let next = number_of(value, "next")?;
    let mut given = Vec::new();
    let columns = list_of(value, "columns", MAX_COLUMNS)?
        .iter()
        .map(|column| {
            Some(Column {
                id: fresh_of(column, next, &mut given)?,
                name: name_of(column)?,
                kind: text_of(column, "type", MAX_LINE, false)?,
                size: text_of(column, "size", MAX_LINE, false)?,
                empty: flag_of(column, "empty")?,
                purpose: text_of(column, "purpose", MAX_PURPOSE, true)?,
                state: state_of(column)?,
                ..Column::default()
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let own = given.clone();

    Some(View {
        next,
        reads: names_of(value, "reads", MAX_READS)?,
        condition: text_of(value, "condition", MAX_EXPRESSION, true)?,
        caller: flag_of(value, "caller")?,
        columns,
        triggers: triggers_of(value, next, &mut given, &own)?,
        rights: rights_of(value, &TABLE_ACTIONS, next, &mut given, &own)?,
    })
}

// The triggers of a table or a view, `columns` being its own
fn triggers_of(
    value: &Value,
    next: u32,
    given: &mut Vec<u32>,
    columns: &[u32],
) -> Option<Vec<Trigger>> {
    list_of(value, "triggers", MAX_TRIGGERS)?
        .iter()
        .map(|trigger| {
            let id = fresh_of(trigger, next, given)?;
            let events = some_of(trigger, "events", &TRIGGER_EVENTS)?;
            let columns = some_ids(trigger, "columns", columns)?;
            let after = flag_of(trigger, "after")?;
            let instead = flag_of(trigger, "instead")?;
            let sets_off = !events.is_empty() && (columns.is_empty() || events.contains(&"update"));

            (sets_off && !(after && instead)).then_some(Trigger {
                id,
                name: name_of(trigger)?,
                after,
                instead,
                events,
                statement: flag_of(trigger, "statement")?,
                columns,
                condition: text_of(trigger, "condition", MAX_EXPRESSION, true)?,
                function: text_of(trigger, "function", MAX_EXPRESSION, false)?,
                purpose: text_of(trigger, "purpose", MAX_PURPOSE, true)?,
                state: state_of(trigger)?,
            })
        })
        .collect()
}

// The rights on something, one a role, each action said once; those on some columns only for a table or a
// view, `columns` being its own
fn rights_of(
    value: &Value,
    actions: &[&'static str],
    next: u32,
    given: &mut Vec<u32>,
    columns: &[u32],
) -> Option<Vec<Right>> {
    let mut rights: Vec<Right> = Vec::new();

    for right in list_of(value, "rights", MAX_RIGHTS)? {
        let id = fresh_of(right, next, given)?;
        let role = text_of(right, "role", MAX_LINE, false)
            .filter(|role| !role.is_empty() && !rights.iter().any(|other| other.role == *role))?;
        let whole = some_of(right, "given", actions)?;
        let taken = some_of(right, "taken", actions)?;
        let mut partly: Vec<(&'static str, Vec<u32>)> = Vec::new();

        for part in list_of(right, "partly", COLUMN_ACTIONS.len())? {
            let at = COLUMN_ACTIONS
                .iter()
                .position(|known| part.get("action").and_then(Value::as_str) == Some(known))?;
            let held = some_ids(part, "columns", columns).filter(|held| !held.is_empty())?;
            let last = partly
                .last()
                .and_then(|(action, _)| COLUMN_ACTIONS.iter().position(|known| known == action));

            if last.is_some_and(|last| last >= at) {
                return None;
            }

            partly.push((COLUMN_ACTIONS[at], held));
        }

        // Taken back on the whole and given on some columns is no contradiction: the two are held apart
        let twice = taken.iter().any(|action| whole.contains(action))
            || partly.iter().any(|(action, _)| whole.contains(action));

        if twice || (whole.is_empty() && taken.is_empty() && partly.is_empty()) {
            return None;
        }

        rights.push(Right {
            id,
            role,
            given: whole,
            partly,
            taken,
            purpose: text_of(right, "purpose", MAX_PURPOSE, true)?,
        });
    }

    Some(rights)
}

/// is_page_def
///
/// Args:    text: a page's own definition as received
/// Returns: whether it is one, "" included, written as write_page_def writes it
pub fn is_page_def(text: &str) -> bool {
    text.chars().count() <= MAX_DEFINITION_LENGTH
        && read_page_def(text).is_some_and(|read| write_page_def(&read) == text)
}

/// read_page_def
///
/// Args:    text: a page's own definition, "" for none
/// Returns: what it says; none when it is not one
pub fn read_page_def(text: &str) -> Option<PageDef> {
    if text.is_empty() {
        return Some(PageDef::default());
    }

    let value: Value = serde_json::from_str(text).ok()?;

    if value.get("kind")?.as_str()? != "page" {
        return None;
    }

    let next = number_of(&value, "next")?;
    let mut given = Vec::new();
    let roles = list_of(&value, "roles", MAX_ROLES)?
        .iter()
        .map(|role| {
            Some(Role {
                id: fresh_of(role, next, &mut given)?,
                name: name_of(role)?,
                purpose: text_of(role, "purpose", MAX_PURPOSE, true)?,
                state: state_of(role)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let functions = list_of(&value, "functions", MAX_FUNCTIONS)?
        .iter()
        .map(|function| {
            Some(Function {
                id: fresh_of(function, next, &mut given)?,
                schema: text_of(function, "schema", MAX_LINE, false)?,
                name: name_of(function)?,
                takes: text_of(function, "takes", MAX_EXPRESSION, false)?,
                gives: text_of(function, "gives", MAX_EXPRESSION, false)?,
                definer: flag_of(function, "definer")?,
                purpose: text_of(function, "purpose", MAX_PURPOSE, true)?,
                state: state_of(function)?,
                rights: rights_of(function, &FUNCTION_ACTIONS, next, &mut given, &[])?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let mut schemas: Vec<Schema> = Vec::new();

    for schema in list_of(&value, "schemas", MAX_SCHEMAS)? {
        let name = name_of(schema)?;
        let rights = rights_of(schema, &SCHEMA_ACTIONS, next, &mut given, &[])?;

        // One is there for the rights on it alone
        if rights.is_empty() || schemas.iter().any(|other| other.name == name) {
            return None;
        }

        schemas.push(Schema { name, rights });
    }

    Some(PageDef {
        next,
        roles,
        functions,
        schemas,
        extensions: names_of(&value, "extensions", MAX_EXTENSIONS)?,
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

// The number of a trigger, a row rule, a right, a role... : under `next`, given to nothing else
fn fresh_of(value: &Value, next: u32, given: &mut Vec<u32>) -> Option<u32> {
    let id = number_of(value, "id").filter(|id| *id < next && !given.contains(id))?;
    given.push(id);

    Some(id)
}

// Some of the columns known, as they are given
fn held_of(value: &Value, name: &str, known: &[u32]) -> Option<Vec<u32>> {
    list_of(value, name, MAX_COLUMNS)?
        .iter()
        .map(|id| {
            let id = u32::try_from(id.as_u64()?).ok()?;
            known.contains(&id).then_some(id)
        })
        .collect()
}

// The same, each once
fn some_ids(value: &Value, name: &str, known: &[u32]) -> Option<Vec<u32>> {
    held_of(value, name, known).filter(|ids| all_once(ids))
}

fn all_once<T: PartialEq>(list: &[T]) -> bool {
    list.iter()
        .enumerate()
        .all(|(at, one)| !list[..at].contains(one))
}

// Some of a few words, each once, in the order they are known in: there is one way to say them
fn some_of(value: &Value, name: &str, known: &[&'static str]) -> Option<Vec<&'static str>> {
    let said = list_of(value, name, known.len())?;
    let mut left = known.iter();

    said.iter()
        .map(|word| {
            let word = word.as_str()?;
            left.find(|known| **known == word).copied()
        })
        .collect()
}

// Names on one line, each once
fn names_of(value: &Value, name: &str, most: usize) -> Option<Vec<String>> {
    list_of(value, name, most)?
        .iter()
        .map(|one| {
            let text = one.as_str()?;

            (!text.is_empty() && !text.contains('\n') && text.chars().count() <= MAX_LINE)
                .then(|| text.to_owned())
        })
        .collect::<Option<Vec<_>>>()
        .filter(|names| all_once(names))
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
            let mut out = Record::new(def.kind());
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
                TypeWhat::View(view) => {
                    out.raw("next", &view.next.to_string());
                    out.names("reads", &view.reads);
                    out.told("condition", &view.condition);
                    out.flag("caller", view.caller);
                    out.some("columns", &view.columns, |column| {
                        let mut out = Record::default();
                        out.raw("id", &column.id.to_string());
                        out.text("name", &column.name);
                        out.told("type", &column.kind);
                        out.told("size", &column.size);
                        out.flag("empty", column.empty);
                        out.told("purpose", &column.purpose);
                        out.state(column.state);
                        out.end()
                    });
                    out.some("triggers", &view.triggers, write_trigger);
                    out.some("rights", &view.rights, write_right);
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
            out.told("name", &relation.name);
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
            out.flag("constraint", index.constraint);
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

    out.some("keyOrder", &table.key_order, u32::to_string);
    out.some("triggers", &table.triggers, write_trigger);
    out.flag("filtered", table.filtered);
    out.flag("forced", table.forced);
    out.some("policies", &table.policies, |policy| {
        let mut out = Record::default();
        out.raw("id", &policy.id.to_string());
        out.text("name", &policy.name);
        out.names("roles", &policy.roles);
        out.names("actions", &policy.actions);
        out.flag("restrictive", policy.restrictive);
        out.told("using", &policy.using);
        out.told("check", &policy.check);
        out.told("purpose", &policy.purpose);
        out.state(policy.state);
        out.end()
    });
    out.some("rights", &table.rights, write_right);

    out.end()
}

/// write_page_def
///
/// Args:    page: a page's own definition
/// Returns: its text, the one way to write it; "" for one that says nothing, and never did
pub fn write_page_def(page: &PageDef) -> String {
    if page.next == 1 && page.extensions.is_empty() {
        return String::new();
    }

    let mut out = Record::new("page");
    out.raw("next", &page.next.to_string());
    out.some("roles", &page.roles, |role| {
        let mut out = Record::default();
        out.raw("id", &role.id.to_string());
        out.text("name", &role.name);
        out.told("purpose", &role.purpose);
        out.state(role.state);
        out.end()
    });
    out.some("functions", &page.functions, |function| {
        let mut out = Record::default();
        out.raw("id", &function.id.to_string());
        out.told("schema", &function.schema);
        out.text("name", &function.name);
        out.told("takes", &function.takes);
        out.told("gives", &function.gives);
        out.flag("definer", function.definer);
        out.told("purpose", &function.purpose);
        out.state(function.state);
        out.some("rights", &function.rights, write_right);
        out.end()
    });
    out.some("schemas", &page.schemas, |schema| {
        let mut out = Record::default();
        out.text("name", &schema.name);
        out.some("rights", &schema.rights, write_right);
        out.end()
    });
    out.names("extensions", &page.extensions);
    out.end()
}

fn write_trigger(trigger: &Trigger) -> String {
    let mut out = Record::default();
    out.raw("id", &trigger.id.to_string());
    out.text("name", &trigger.name);
    out.flag("after", trigger.after);
    out.flag("instead", trigger.instead);
    out.names("events", &trigger.events);
    out.flag("statement", trigger.statement);
    out.some("columns", &trigger.columns, u32::to_string);
    out.told("condition", &trigger.condition);
    out.told("function", &trigger.function);
    out.told("purpose", &trigger.purpose);
    out.state(trigger.state);
    out.end()
}

fn write_right(right: &Right) -> String {
    let mut out = Record::default();
    out.raw("id", &right.id.to_string());
    out.text("role", &right.role);
    out.names("given", &right.given);
    out.some("partly", &right.partly, |(action, columns)| {
        let mut out = Record::default();
        out.text("action", action);
        out.some("columns", columns, u32::to_string);
        out.end()
    });
    out.names("taken", &right.taken);
    out.told("purpose", &right.purpose);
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

    // Left out when it is empty
    fn some<T>(&mut self, name: &str, items: &[T], write: impl Fn(&T) -> String) {
        if !items.is_empty() {
            self.list(name, items.iter(), write);
        }
    }

    fn names<T: AsRef<str>>(&mut self, name: &str, items: &[T]) {
        self.some(name, items, |one| Value::from(one.as_ref()).to_string());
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

/// function_name
///
/// Args:    function
/// Returns: its whole name with what it takes: "ops.held(depot uuid)"
pub fn function_name(function: &Function) -> String {
    format!(
        "{}({})",
        full_name(&function.schema, &function.name),
        function.takes
    )
}

/// function_at
///
/// Args:    word: the function a trigger calls, or any a person or an agent named; functions: the page's
/// Returns: the place of the one it names: by its whole name with what it takes
///          ("ops.held(depot uuid)"), else as named_at, one that takes nothing first, since those
///          alone serve triggers
pub fn function_at(word: &str, functions: &[Function]) -> Option<usize> {
    let wanted = plain_name(word);
    let among = |plain: bool| {
        let (places, names): (Vec<usize>, Vec<(&str, &str)>) = functions
            .iter()
            .enumerate()
            .filter(|(_, one)| !plain || one.takes.is_empty())
            .map(|(at, one)| (at, (one.schema.as_str(), one.name.as_str())))
            .unzip();

        named_at(word, &names).map(|at| places[at])
    };

    functions
        .iter()
        .position(|one| plain_name(&function_name(one)) == wanted)
        .or_else(|| among(true))
        .or_else(|| among(false))
}

/// renamed_function
///
/// Args:    word: the function a trigger calls; at: the place of the one that changes; before, after: the
///          page's, each at the same place, as they were and as they become
/// Returns: the word that names it from now on, no longer than it has to be; none when it was not its
///          name
pub fn renamed_function(
    word: &str,
    at: usize,
    before: &[Function],
    after: &[Function],
) -> Option<String> {
    let (was, now) = (before.get(at)?, after.get(at)?);

    if function_at(word, before) != Some(at) {
        return None;
    }

    if was.schema == now.schema && was.name == now.name && was.takes == now.takes {
        return Some(word.to_owned());
    }

    let whole = !was.schema.is_empty()
        && plain_name(word).starts_with(&format!("{}.", plain_name(&was.schema)));
    let names = [
        now.name.clone(),
        full_name(&now.schema, &now.name),
        function_name(now),
    ];

    Some(
        names
            .iter()
            .skip(usize::from(whole))
            .find(|name| function_at(name, after) == Some(at))
            .cloned()
            .unwrap_or_else(|| function_name(now)),
    )
}

/// The role every other is of: a right may be given to it or taken from it on any page.
pub const EVERYONE: &str = "public";

/// type_names
///
/// Args:    types: a page's blocks without columns to join, its views among them
/// Returns: the schema and the name of each, as named_at takes them, for the word of a column's type; a
///          view is there with a name no word is, as no column is typed with one
pub fn type_names<'a>(types: impl IntoIterator<Item = &'a TypeDef>) -> Vec<(&'a str, &'a str)> {
    types
        .into_iter()
        .map(|def| match def.what {
            TypeWhat::View(_) => ("", "\0"),
            _ => (def.schema.as_str(), def.name.as_str()),
        })
        .collect()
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
