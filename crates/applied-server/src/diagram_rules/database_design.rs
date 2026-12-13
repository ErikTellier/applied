// The design checks of a Database page (docs/specs/database-design-checks.md, items 6 to 19): what
// a reviewer would point out in a schema that is not broken: a foreign key no index serves, names
// off the page's convention, reserved words, names to be quoted or too long, foreign keys in a
// cycle, sizes that differ, cardinalities the keys do not hold, relations made twice, actions that
// cannot apply, a lone table, an unused enum. Each is a warning or a hint with its rule's id, the
// object its ignore is kept on and, when one edit obviously fixes it, its quick fixes. Pure
// functions of the page's tables, enums and relations and of the page's settings (`Checks`), run
// on the server only, as the other rules: people and agents read the same answer.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::columns::{base_type, same_type};
use super::database::{Enumeration, Relation, Table};
use super::indexes::covering_index;
use super::model::ColumnDef;
use super::naming::{self, Case};
use super::reserved::is_reserved;
use super::{Fix, Owner, Problem, Severity};

/// The design checks' rule ids, as the page's settings and the ignores name them.
pub const DESIGN_RULES: [&str; 14] = [
    "fk-index",
    "naming",
    "reserved-word",
    "quoted-name",
    "name-length",
    "fk-cycle",
    "type-size",
    "one-to-one-key",
    "unique-many",
    "same-relation",
    "set-null",
    "set-default",
    "lone-table",
    "unused-enum",
];

/// The longest name PostgreSQL keeps whole (MySQL's limit is 64).
pub const MAX_NAME_LENGTH: usize = 63;

/// CaseRule
///
/// Usage:  how the names of tables, or of columns, are to be written: as most names of the page
/// (the default), in one case, or as anyone likes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CaseRule {
    Consistent,
    Fixed(Case),
    Off,
}

impl CaseRule {
    fn named(name: Option<&str>) -> Option<CaseRule> {
        match name? {
            "consistent" => Some(CaseRule::Consistent),
            "off" => Some(CaseRule::Off),
            other => Case::named(other).map(CaseRule::Fixed),
        }
    }

    fn name(self) -> &'static str {
        match self {
            CaseRule::Consistent => "consistent",
            CaseRule::Off => "off",
            CaseRule::Fixed(case) => case.name(),
        }
    }
}

/// Number
///
/// Usage:  whether tables' names are singular, plural, or either (the default).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Number {
    Any,
    Singular,
    Plural,
}

/// Checks
///
/// Usage:  a page's design checks as its settings keep them (`settings.checks`, item 21): the
/// rules turned off, and the naming conventions.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Checks {
    pub off: HashSet<String>,
    pub tables: CaseRule,
    pub columns: CaseRule,
    pub number: Number,
    pub fk_suffix: bool,
}

impl Default for Checks {
    fn default() -> Self {
        Self {
            off: HashSet::new(),
            tables: CaseRule::Consistent,
            columns: CaseRule::Consistent,
            number: Number::Any,
            fk_suffix: false,
        }
    }
}

impl Checks {
    /// of
    ///
    /// Args:    settings: a page's settings
    /// Returns: its checks, each missing or unknown value its default
    pub fn of(settings: &Value) -> Checks {
        let checks = settings.get("checks");
        let naming = checks.and_then(|checks| checks.get("naming"));
        let text = |key: &str| {
            naming
                .and_then(|naming| naming.get(key))
                .and_then(Value::as_str)
        };
        let defaults = Checks::default();

        Checks {
            off: checks
                .and_then(|checks| checks.get("off"))
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(Value::as_str)
                        .filter(|rule| DESIGN_RULES.contains(rule))
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default(),
            tables: CaseRule::named(text("tables")).unwrap_or(defaults.tables),
            columns: CaseRule::named(text("columns")).unwrap_or(defaults.columns),
            number: match text("number") {
                Some("singular") => Number::Singular,
                Some("plural") => Number::Plural,
                _ => Number::Any,
            },
            fk_suffix: naming
                .and_then(|naming| naming.get("fkSuffix"))
                .and_then(Value::as_bool)
                .unwrap_or(false),
        }
    }

    /// json
    ///
    /// Returns: the checks as the page's settings keep them, every key written
    pub fn json(&self) -> Value {
        let mut off: Vec<&str> = DESIGN_RULES
            .iter()
            .copied()
            .filter(|rule| self.off.contains(*rule))
            .collect();
        off.sort_unstable();

        json!({
            "off": off,
            "naming": {
                "tables": self.tables.name(),
                "columns": self.columns.name(),
                "number": match self.number {
                    Number::Any => "any",
                    Number::Singular => "singular",
                    Number::Plural => "plural",
                },
                "fkSuffix": self.fk_suffix,
            },
        })
    }

    /// checked
    ///
    /// Args:    value: `settings.checks` as a body gives it
    /// Returns: the checks it says, or why it is refused: a key or a value no check knows
    pub fn checked(value: &Value) -> Result<Checks, String> {
        let Some(fields) = value.as_object() else {
            return Err("settings.checks: not an object".into());
        };

        for (key, field) in fields {
            match key.as_str() {
                "off" => {
                    let rules = field.as_array().ok_or("settings.checks.off: not a list")?;

                    if let Some(rule) = rules.iter().find(|rule| {
                        !rule
                            .as_str()
                            .is_some_and(|rule| DESIGN_RULES.contains(&rule))
                    }) {
                        return Err(format!("settings.checks.off: {rule} is not a design check"));
                    }
                }
                "naming" => {
                    let naming = field
                        .as_object()
                        .ok_or("settings.checks.naming: not an object")?;

                    for (name, setting) in naming {
                        let known = match name.as_str() {
                            "tables" | "columns" => CaseRule::named(setting.as_str()).is_some(),
                            "number" => {
                                matches!(setting.as_str(), Some("any" | "singular" | "plural"))
                            }
                            "fkSuffix" => setting.is_boolean(),
                            _ => false,
                        };

                        if !known {
                            return Err(format!(
                                "settings.checks.naming.{name}: not a setting it takes"
                            ));
                        }
                    }
                }
                other => return Err(format!("settings.checks.{other}: not a setting")),
            }
        }

        Ok(Checks::of(&json!({ "checks": value })))
    }

    fn on(&self, rule: &str) -> bool {
        !self.off.contains(rule)
    }
}

/// is_indexed
///
/// Args:    table; columns: a foreign key's columns' ids
/// Returns: whether an index serves them (item 6): an index leading with them, the primary key
///          leading with them, or the one column marked unique, as the indexes' covering_index
///          finds it (docs/specs/database-indexes.md)
pub fn is_indexed(table: &Table, columns: &[u32]) -> bool {
    covering_index(&table.def, columns).is_some()
}

// A column alone unique: marked unique, or the whole primary key
fn unique_alone(table: &Table, column: &ColumnDef) -> bool {
    column.unique || (column.pk && table.def.columns.iter().filter(|c| c.pk).count() == 1)
}

// A relation between two columns found: its foreign key's end and its key's end, by the
// cardinality (the many side holds the key; a one to one's start does)
struct Joined<'a> {
    relation: &'a Relation,
    from: End<'a>,
    to: End<'a>,
}

// One end of a relation: its table and its column
type End<'a> = (&'a Table, &'a ColumnDef);

// A column's place, by its table's brick and its id, so two ends compare without names
type Place = (i64, u32);

impl<'a> Joined<'a> {
    // The foreign key and the key it refers to; None for many to many
    fn foreign(&self) -> Option<(End<'a>, End<'a>)> {
        match (self.relation.from_many, self.relation.to_many) {
            (true, true) => None,
            (false, true) => Some((self.to, self.from)),
            _ => Some((self.from, self.to)),
        }
    }
}

fn dotted(table: &Table, column: &ColumnDef) -> String {
    format!("{}.{}", table.def.name, column.name)
}

// The edits and the agents' operations of the fixes
fn rename_fix(brick: i64, owner_name: &str, column: Option<&ColumnDef>, to: &str) -> Fix {
    let label = format!("Rename to {to}");

    match column {
        Some(column) => Fix {
            label,
            edit: json!({ "kind": "rename", "brick": brick, "column": column.id, "to": to }),
            op: json!({ "op": "rename", "table": owner_name, "column": column.name, "to": to }),
        },
        None => Fix {
            label,
            edit: json!({ "kind": "rename", "brick": brick, "to": to }),
            op: json!({ "op": "rename", "table": owner_name, "to": to }),
        },
    }
}

fn column_fix(table: &Table, column: &ColumnDef, label: String, patch: Value) -> Fix {
    let mut op = Map::new();
    op.insert("op".into(), json!("update_column"));
    op.insert("table".into(), json!(table.def.name));
    op.insert("column".into(), json!(column.name));

    if let Some(fields) = patch.as_object() {
        for (key, value) in fields {
            let key = if key == "notNull" { "not_null" } else { key };
            op.insert(key.into(), value.clone());
        }
    }

    Fix {
        label,
        edit: json!({ "kind": "set_column", "brick": table.id, "column": column.id, "patch": patch }),
        op: Value::Object(op),
    }
}

fn relation_fix(joined: &Joined, label: String, patch: Value) -> Fix {
    let mut op = Map::new();
    op.insert("op".into(), json!("set_relation"));
    op.insert("from".into(), json!(dotted(joined.from.0, joined.from.1)));
    op.insert("to".into(), json!(dotted(joined.to.0, joined.to.1)));

    if let Some(fields) = patch.as_object() {
        for (key, value) in fields {
            let key = match key.as_str() {
                "onDelete" => "on_delete",
                "onUpdate" => "on_update",
                other => other,
            };
            op.insert(key.into(), value.clone());
        }
    }

    Fix {
        label,
        edit: json!({ "kind": "set_relation", "arrow": joined.relation.id, "patch": patch }),
        op: Value::Object(op),
    }
}

/// design_problems
///
/// Args:    tables, enums, relations: a page's, as the rules read them; checks: its settings
/// Returns: the design checks' problems, in the order of items 6 to 19, the rules turned off left
///          out
pub fn design_problems(
    tables: &[Table],
    enums: &[Enumeration],
    relations: &[Relation],
    checks: &Checks,
) -> Vec<Problem> {
    let mut problems = Vec::new();
    let by_id: HashMap<i64, &Table> = tables.iter().map(|table| (table.id, table)).collect();
    let column_at = |brick: Option<i64>, id: u32| -> Option<(&Table, &ColumnDef)> {
        let table = by_id.get(&brick?)?;
        let (_, column) = table.def.column(id)?;
        Some((*table, column))
    };
    // The relations that join two columns, not one column to itself
    let joined: Vec<Joined> = relations
        .iter()
        .filter_map(|relation| {
            let from = column_at(relation.from, relation.def.from)?;
            let to = column_at(relation.to, relation.def.to)?;

            (from.0.id != to.0.id || from.1.id != to.1.id).then_some(Joined { relation, from, to })
        })
        .collect();

    if checks.on("fk-index") {
        fk_index(&joined, &mut problems);
    }
    let all = named_all(tables, enums);
    let object_names = object_names(tables, enums);
    if checks.on("naming") {
        naming_problems(&all, &object_names, &joined, checks, &mut problems);
    }
    names(&all, &object_names, checks, &mut problems);
    if checks.on("fk-cycle") {
        cycles(tables, &joined, &mut problems);
    }
    relations_checks(&joined, checks, &mut problems);
    if checks.on("lone-table") {
        lone_tables(tables, &joined, &mut problems);
    }
    if checks.on("unused-enum") {
        unused_enums(tables, enums, &mut problems);
    }

    problems
}

// Item 6: a foreign key no index serves, once per column
fn fk_index(joined: &[Joined], problems: &mut Vec<Problem>) {
    let mut seen: HashSet<(i64, u32)> = HashSet::new();

    for item in joined {
        let Some(((table, column), (key_table, _))) = item.foreign() else {
            continue;
        };

        if is_indexed(table, &[column.id]) || !seen.insert((table.id, column.id)) {
            continue;
        }

        problems.push(
            Problem {
                bricks: vec![table.id, key_table.id],
                arrows: vec![item.relation.id],
                columns: vec![(table.id, column.id)],
                ..Problem::new(
                    "fk-index",
                    Severity::Hint,
                    format!(
                        "{} has no index: a join or a delete on {} scans {}",
                        dotted(table, column),
                        key_table.def.name,
                        table.def.name
                    ),
                )
            }
            .owned(Owner::Column(table.id, column.id)),
        );
    }
}

// A name checked: a table's or an enum's (column None), or a column's
struct Named<'a> {
    brick: i64,
    owner_name: &'a str,
    column: Option<&'a ColumnDef>,
    table: Option<&'a Table>,
    name: &'a str,
}

impl Named<'_> {
    fn shown(&self) -> String {
        match self.column {
            Some(column) => format!("{}.{}", self.owner_name, column.name),
            None => self.name.to_owned(),
        }
    }

    fn problem(&self, rule: &'static str, severity: Severity, message: String) -> Problem {
        match self.column {
            Some(column) => Problem {
                bricks: vec![self.brick],
                columns: vec![(self.brick, column.id)],
                ..Problem::new(rule, severity, message)
            }
            .owned(Owner::Column(self.brick, column.id)),
            None => Problem {
                bricks: vec![self.brick],
                ..Problem::new(rule, severity, message)
            }
            .owned(Owner::Brick(self.brick)),
        }
    }

    // Whether another table, enum or column of its table has the name, case aside
    fn taken(&self, to: &str, names: &HashSet<String>) -> bool {
        let lower = to.to_lowercase();

        match (self.table, self.column) {
            (Some(table), Some(column)) => table
                .def
                .columns
                .iter()
                .any(|other| other.id != column.id && other.name.to_lowercase() == lower),
            _ => lower != self.name.to_lowercase() && names.contains(&lower),
        }
    }

    fn rename(&self, to: &str, names: &HashSet<String>) -> Option<Fix> {
        if to.is_empty() || to == self.name || self.taken(to, names) {
            return None;
        }

        Some(rename_fix(self.brick, self.owner_name, self.column, to))
    }
}

// Every name a page checks: its tables', enums' and columns'
fn named_all<'a>(tables: &'a [Table], enums: &'a [Enumeration]) -> Vec<Named<'a>> {
    let mut all = Vec::new();

    for table in tables {
        all.push(Named {
            brick: table.id,
            owner_name: &table.def.name,
            column: None,
            table: Some(table),
            name: &table.def.name,
        });
    }

    for item in enums {
        all.push(Named {
            brick: item.id,
            owner_name: &item.def.name,
            column: None,
            table: None,
            name: &item.def.name,
        });
    }

    for table in tables {
        for column in &table.def.columns {
            all.push(Named {
                brick: table.id,
                owner_name: &table.def.name,
                column: Some(column),
                table: Some(table),
                name: &column.name,
            });
        }
    }

    all.retain(|named| !named.name.is_empty());
    all
}

// The tables' and enums' names, in lower case, for the renames' clashes
fn object_names(tables: &[Table], enums: &[Enumeration]) -> HashSet<String> {
    tables
        .iter()
        .map(|table| table.def.name.to_lowercase())
        .chain(enums.iter().map(|item| item.def.name.to_lowercase()))
        .collect()
}

// The case names are written in: the one chosen, or the page's own (None: no case asked)
fn wanted_case(rule: CaseRule, names: &[&str]) -> Option<(Case, bool)> {
    match rule {
        CaseRule::Off => None,
        CaseRule::Fixed(case) => Some((case, false)),
        CaseRule::Consistent => naming::dominant(names.iter().copied()).map(|case| (case, true)),
    }
}

// Item 7: the naming conventions
fn naming_problems(
    all: &[Named],
    names: &HashSet<String>,
    joined: &[Joined],
    checks: &Checks,
    problems: &mut Vec<Problem>,
) {
    let table_names: Vec<&str> = all
        .iter()
        .filter(|named| named.column.is_none())
        .map(|named| named.name)
        .collect();
    let column_names: Vec<&str> = all
        .iter()
        .filter(|named| named.column.is_some())
        .map(|named| named.name)
        .collect();
    let table_case = wanted_case(checks.tables, &table_names);
    let column_case = wanted_case(checks.columns, &column_names);

    // The case of each name
    for named in all {
        let wanted = if named.column.is_some() {
            column_case
        } else {
            table_case
        };
        let Some((case, consistent)) = wanted else {
            continue;
        };

        if naming::fits(named.name, case) || naming::words(named.name).is_empty() {
            continue;
        }

        let message = if consistent {
            format!(
                "{} is not {}, as most names on this page",
                named.shown(),
                case.name()
            )
        } else {
            format!("{} is not {}", named.shown(), case.name())
        };
        let mut problem = named.problem("naming", Severity::Hint, message);
        if let Some(fix) = named.rename(&naming::convert(named.name, case), names) {
            problem = problem.fix(fix);
        }
        problems.push(problem);
    }

    // The tables' number
    if checks.number != Number::Any {
        let plural = checks.number == Number::Plural;

        for named in all
            .iter()
            .filter(|named| named.column.is_none() && named.table.is_some())
        {
            let Some(to) = naming::with_number(named.name, plural) else {
                continue;
            };
            let message = format!(
                "{} is not {}",
                named.name,
                if plural { "plural" } else { "singular" }
            );
            let mut problem = named.problem("naming", Severity::Hint, message);
            if let Some(fix) = named.rename(&to, names) {
                problem = problem.fix(fix);
            }
            problems.push(problem);
        }
    }

    // A foreign key's suffix
    if checks.fk_suffix {
        let mut seen: HashSet<(i64, u32)> = HashSet::new();

        for item in joined {
            let Some(((table, column), (_, key))) = item.foreign() else {
                continue;
            };

            if !key.pk
                || naming::words(&column.name)
                    .last()
                    .is_some_and(|word| word == "id")
                || !seen.insert((table.id, column.id))
            {
                continue;
            }

            let case = column_case
                .map(|(case, _)| case)
                .or_else(|| naming::style_of(&column.name))
                .unwrap_or(Case::Snake);
            let to = match case {
                Case::Snake => format!("{}_id", column.name),
                Case::Camel | Case::Pascal => format!("{}Id", column.name),
            };
            let named = Named {
                brick: table.id,
                owner_name: &table.def.name,
                column: Some(column),
                table: Some(table),
                name: &column.name,
            };
            let mut problem = named.problem(
                "naming",
                Severity::Hint,
                format!("{} refers to a key: {to} is usual", dotted(table, column)),
            );
            if let Some(fix) = named.rename(&to, names) {
                problem = problem.fix(fix);
            }
            problems.push(problem);
        }
    }
}

// Why a name must be quoted, None for a plain identifier
fn quoting(name: &str) -> Option<&'static str> {
    let first = name.chars().next()?;

    if first.is_ascii_digit() {
        Some("a first digit")
    } else if name.contains(' ') {
        Some("a space")
    } else if name.contains('-') {
        Some("a dash")
    } else if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        Some("an accent or a sign")
    } else {
        None
    }
}

// Items 8 to 10: reserved words, names to be quoted, names too long
fn names(
    all: &[Named],
    object_names: &HashSet<String>,
    checks: &Checks,
    problems: &mut Vec<Problem>,
) {
    let case_of = |named: &Named| {
        let rule = if named.column.is_some() {
            checks.columns
        } else {
            checks.tables
        };
        match rule {
            CaseRule::Fixed(case) => case,
            _ => Case::Snake,
        }
    };

    for named in all {
        if checks.on("reserved-word") && is_reserved(named.name) {
            let message = match named.column {
                Some(_) => format!(
                    "{} in {} is a reserved word in SQL: it must be quoted in every query",
                    named.name, named.owner_name
                ),
                None => format!(
                    "{} is a reserved word in SQL: it must be quoted in every query",
                    named.name
                ),
            };
            problems.push(named.problem("reserved-word", Severity::Warning, message));
        }

        if checks.on("quoted-name")
            && let Some(reason) = quoting(named.name)
        {
            let mut problem = named.problem(
                "quoted-name",
                Severity::Warning,
                format!("{} must be quoted in SQL ({reason})", named.shown()),
            );
            let to = naming::convert(named.name, case_of(named));

            if to.starts_with(|c: char| c.is_ascii_alphabetic())
                && let Some(fix) = named.rename(&to, object_names)
            {
                problem = problem.fix(fix);
            }
            problems.push(problem);
        }

        if checks.on("name-length") && named.name.chars().count() > MAX_NAME_LENGTH {
            problems.push(named.problem(
                "name-length",
                Severity::Warning,
                format!(
                    "{} is longer than {MAX_NAME_LENGTH} characters: PostgreSQL cuts it, MySQL refuses it",
                    named.shown()
                ),
            ));
        }
    }
}

/// strong_components
///
/// Args:    edges: a graph's, each node's successors (0..n)
/// Returns: its strongly connected components (Tarjan's algorithm, without recursion, so a long
///          chain of tables never runs out of stack), in the order they close
pub fn strong_components(edges: &[Vec<usize>]) -> Vec<Vec<usize>> {
    let n = edges.len();
    let mut index = vec![usize::MAX; n];
    let mut low = vec![0; n];
    let mut on_stack = vec![false; n];
    let mut stack: Vec<usize> = Vec::new();
    let mut components = Vec::new();
    let mut next = 0;

    for root in 0..n {
        if index[root] != usize::MAX {
            continue;
        }

        // The walk: a node and the place among its successors it is at
        let mut walk: Vec<(usize, usize)> = vec![(root, 0)];
        index[root] = next;
        low[root] = next;
        next += 1;
        stack.push(root);
        on_stack[root] = true;

        while let Some(&mut (node, ref mut at)) = walk.last_mut() {
            if let Some(&successor) = edges[node].get(*at) {
                *at += 1;

                if index[successor] == usize::MAX {
                    index[successor] = next;
                    low[successor] = next;
                    next += 1;
                    stack.push(successor);
                    on_stack[successor] = true;
                    walk.push((successor, 0));
                } else if on_stack[successor] {
                    low[node] = low[node].min(index[successor]);
                }
                continue;
            }

            walk.pop();

            if let Some(&(parent, _)) = walk.last() {
                low[parent] = low[parent].min(low[node]);
            }

            if low[node] == index[node] {
                let mut component = Vec::new();

                while let Some(top) = stack.pop() {
                    on_stack[top] = false;
                    component.push(top);
                    if top == node {
                        break;
                    }
                }

                components.push(component);
            }
        }
    }

    components
}

// The shortest loop from a node back to it, through the nodes `within` says: its edges (each its
// node and the edge's index in the list), None when there is none. `previous` is a node's way in,
// every entry None on entry and left so on return
fn shortest_loop(
    start: usize,
    edges: &[Vec<(usize, usize)>],
    within: &dyn Fn(usize) -> bool,
    previous: &mut [Option<(usize, usize)>],
) -> Option<Vec<(usize, usize)>> {
    let mut queue = std::collections::VecDeque::from([start]);
    let mut seen: Vec<usize> = Vec::new();
    let mut path = None;

    'walk: while let Some(node) = queue.pop_front() {
        for &(successor, edge) in &edges[node] {
            if !within(successor) {
                continue;
            }

            if successor == start {
                let mut found = vec![(node, edge)];
                let mut at = node;

                while at != start {
                    let Some((before, edge)) = previous[at] else {
                        break;
                    };
                    found.push((before, edge));
                    at = before;
                }

                found.reverse();
                path = Some(found);
                break 'walk;
            }

            if previous[successor].is_none() {
                previous[successor] = Some((node, edge));
                seen.push(successor);
                queue.push_back(successor);
            }
        }
    }

    for node in seen {
        previous[node] = None;
    }

    path
}

// Each node's component, by index in the list, and the components of more than one node
fn components_of(edges: &[Vec<usize>]) -> (Vec<usize>, Vec<Vec<usize>>) {
    let components = strong_components(edges);
    let mut of = vec![0; edges.len()];

    for (index, component) in components.iter().enumerate() {
        for node in component {
            of[*node] = index;
        }
    }

    let mut loops: Vec<Vec<usize>> = components
        .into_iter()
        .filter(|component| component.len() > 1)
        .map(|mut component| {
            component.sort_unstable();
            component
        })
        .collect();
    loops.sort();

    (of, loops)
}

// Item 11: foreign keys in a cycle, a table referring to itself aside
fn cycles(tables: &[Table], joined: &[Joined], problems: &mut Vec<Problem>) {
    let place: HashMap<i64, usize> = tables
        .iter()
        .enumerate()
        .map(|(place, table)| (table.id, place))
        .collect();
    // Each edge: from the foreign key's table to its key's, with its relation and whether the key
    // is not null
    let mut edges: Vec<(usize, usize, &Joined, bool)> = Vec::new();

    for item in joined {
        let Some(((table, column), (key_table, _))) = item.foreign() else {
            continue;
        };

        if table.id != key_table.id {
            edges.push((
                place[&table.id],
                place[&key_table.id],
                item,
                column.not_null,
            ));
        }
    }

    if edges.is_empty() {
        return;
    }

    let successors = |strict: bool| -> Vec<Vec<(usize, usize)>> {
        let mut list = vec![Vec::new(); tables.len()];
        for (index, (from, to, _, not_null)) in edges.iter().enumerate() {
            if !strict || *not_null {
                list[*from].push((*to, index));
            }
        }
        list
    };
    let plain = |list: &[Vec<(usize, usize)>]| -> Vec<Vec<usize>> {
        list.iter()
            .map(|next| next.iter().map(|(to, _)| *to).collect())
            .collect()
    };
    let all = successors(false);
    let not_null = successors(true);
    let (component_of, loops) = components_of(&plain(&all));
    let (strict_of, strict_loops) = components_of(&plain(&not_null));
    let strict_size: HashMap<usize, usize> = strict_loops
        .iter()
        .map(|component| (strict_of[component[0]], component.len()))
        .collect();
    let mut previous: Vec<Option<(usize, usize)>> = vec![None; tables.len()];

    for component in loops {
        let id = component_of[component[0]];
        // A loop of not-null keys inside, if any: no row of it can be inserted first (a strong
        // component of the not-null keys lies inside one of all the keys)
        let strict = component
            .iter()
            .copied()
            .find(|node| strict_size.contains_key(&strict_of[*node]));
        let (start, severity, path) = match strict {
            Some(start) => {
                let inner = strict_of[start];
                let within = |node: usize| strict_of[node] == inner;
                (
                    start,
                    Severity::Warning,
                    shortest_loop(start, &not_null, &within, &mut previous),
                )
            }
            None => {
                let within = |node: usize| component_of[node] == id;
                (
                    component[0],
                    Severity::Hint,
                    shortest_loop(component[0], &all, &within, &mut previous),
                )
            }
        };
        let Some(path) = path else {
            continue;
        };
        let mut shown: Vec<&str> = path
            .iter()
            .take(6)
            .map(|(node, _)| tables[*node].def.name.as_str())
            .collect();
        let more = path.len().saturating_sub(6);
        let first = tables[start].def.name.as_str();
        let loop_text = if more > 0 {
            format!("{} and {more} more → {first}", shown.join(" → "))
        } else {
            shown.push(first);
            shown.join(" → ")
        };
        let message = match severity {
            Severity::Warning => format!(
                "{loop_text}: every key in this cycle is not null, so no row can be inserted first"
            ),
            _ => format!("{loop_text} form a cycle"),
        };
        let arrows: Vec<i64> = path
            .iter()
            .map(|(_, edge)| edges[*edge].2.relation.id)
            .collect();
        // One relation of the component that ignores it silences it (item 23)
        let owner = edges
            .iter()
            .filter(|(from, to, _, _)| component_of[*from] == id && component_of[*to] == id)
            .map(|(_, _, item, _)| item.relation)
            .find(|relation| relation.def.ignore.iter().any(|rule| rule == "fk-cycle"))
            .map_or(arrows[0], |relation| relation.id);

        problems.push(
            Problem {
                bricks: path.iter().map(|(node, _)| tables[*node].id).collect(),
                arrows,
                ..Problem::new("fk-cycle", severity, message)
            }
            .owned(Owner::Arrow(owner)),
        );
    }
}

// A type's parameters and array marks, the base aside: `(20)`, `(10,2)`, `[]`
fn type_rest(kind: &str) -> String {
    let lower: String = kind.to_lowercase().split_whitespace().collect();

    match lower.find(['(', '[']) {
        Some(at) => lower[at..].to_owned(),
        None => String::new(),
    }
}

// Items 12 to 17: what each relation's columns and actions say
fn relations_checks(joined: &[Joined], checks: &Checks, problems: &mut Vec<Problem>) {
    let mut seen: HashMap<(Place, Place), i64> = HashMap::new();

    for item in joined {
        let relation = item.relation;
        let ends = (
            (item.from.0.id, item.from.1.id),
            (item.to.0.id, item.to.1.id),
        );
        let on = |table_column: &[(&Table, &ColumnDef)], severity, rule, message: String| Problem {
            bricks: table_column.iter().map(|(table, _)| table.id).collect(),
            arrows: vec![relation.id],
            columns: table_column
                .iter()
                .map(|(table, column)| (table.id, column.id))
                .collect(),
            ..Problem::new(rule, severity, message)
        };

        // Item 15: made twice, either way round
        if checks.on("same-relation") {
            let key = if ends.0 <= ends.1 {
                ends
            } else {
                (ends.1, ends.0)
            };

            if let Some(first) = seen.get(&key) {
                problems.push(
                    Problem {
                        arrows: vec![*first, relation.id],
                        ..on(
                            &[item.from, item.to],
                            Severity::Warning,
                            "same-relation",
                            format!(
                                "Two relations join {} to {}",
                                dotted(item.from.0, item.from.1),
                                dotted(item.to.0, item.to.1)
                            ),
                        )
                    }
                    .owned(Owner::Arrow(relation.id))
                    .fix(Fix {
                        label: "Delete the copy".into(),
                        edit: json!({ "kind": "delete_relation", "arrow": relation.id }),
                        op: json!({
                            "op": "unrelate",
                            "from": dotted(item.from.0, item.from.1),
                            "to": dotted(item.to.0, item.to.1),
                        }),
                    }),
                );
                continue;
            }
            seen.insert(key, relation.id);
        }

        let Some(((table, column), (key_table, key))) = item.foreign() else {
            continue;
        };
        let fk = dotted(table, column);

        // Item 12: one base type, other parameters
        if checks.on("type-size")
            && !column.kind.is_empty()
            && !key.kind.is_empty()
            && same_type(&column.kind, &key.kind)
            && type_rest(&column.kind) != type_rest(&key.kind)
        {
            problems.push(
                on(
                    &[(table, column), (key_table, key)],
                    Severity::Hint,
                    "type-size",
                    format!(
                        "{fk} is {} but refers to {}, {}",
                        column.kind,
                        dotted(key_table, key),
                        key.kind
                    ),
                )
                .owned(Owner::Column(table.id, column.id))
                .fix(column_fix(
                    table,
                    column,
                    format!("Set {fk} to {}", key.kind),
                    json!({ "type": key.kind }),
                )),
            );
        }

        let one_to_one = !relation.from_many && !relation.to_many;

        // Item 13: one to one, nothing keeping it so
        if checks.on("one-to-one-key") && one_to_one && !unique_alone(table, column) {
            problems.push(
                on(
                    &[(table, column)],
                    Severity::Warning,
                    "one-to-one-key",
                    format!("{fk} is one to one but not unique"),
                )
                .owned(Owner::Column(table.id, column.id))
                .fix(column_fix(
                    table,
                    column,
                    format!("Make {fk} unique"),
                    json!({ "unique": true }),
                )),
            );
        }

        // Item 14: many to one, the key unique
        if checks.on("unique-many") && !one_to_one && unique_alone(table, column) {
            problems.push(
                on(
                    &[(table, column)],
                    Severity::Hint,
                    "unique-many",
                    format!("{fk} is unique: the relation is one to one"),
                )
                .owned(Owner::Column(table.id, column.id))
                .fix(relation_fix(
                    item,
                    "Make it one to one".into(),
                    json!({ "cardinality": "1:1" }),
                )),
            );
        }

        // Items 16 and 17: actions that cannot apply
        let actions = [
            ("onDelete", "On delete", relation.def.on_delete.as_deref()),
            ("onUpdate", "On update", relation.def.on_update.as_deref()),
        ];
        let failing = |wanted: &str| -> Vec<(&str, &str)> {
            actions
                .iter()
                .filter(|(_, _, action)| *action == Some(wanted))
                .map(|(key, label, _)| (*key, *label))
                .collect()
        };
        let no_action = |list: &[(&str, &str)]| {
            let patch: Map<String, Value> = list
                .iter()
                .map(|(key, _)| ((*key).to_owned(), json!("no action")))
                .collect();
            let label = match list {
                [(_, label)] => format!("{label}: no action"),
                _ => "Actions: no action".into(),
            };
            relation_fix(item, label, Value::Object(patch))
        };

        let set_null = failing("set null");
        if checks.on("set-null") && column.not_null && !set_null.is_empty() {
            let mut problem = on(
                &[(table, column)],
                Severity::Warning,
                "set-null",
                format!("{fk} is not null: {} set null cannot apply", set_null[0].1),
            )
            .owned(Owner::Arrow(relation.id));
            if !column.pk {
                problem = problem.fix(column_fix(
                    table,
                    column,
                    format!("Allow null on {fk}"),
                    json!({ "notNull": false }),
                ));
            }
            problems.push(problem.fix(no_action(&set_null)));
        }

        let set_default = failing("set default");
        if checks.on("set-default")
            && column.default.is_none()
            && column.increment.is_none()
            && !set_default.is_empty()
        {
            problems.push(
                on(
                    &[(table, column)],
                    Severity::Warning,
                    "set-default",
                    format!(
                        "{} has no default: {} set default cannot apply",
                        fk, set_default[0].1
                    ),
                )
                .owned(Owner::Arrow(relation.id))
                .fix(no_action(&set_default)),
            );
        }
    }
}

// Item 18: a table joined to no other, on a page with relations
fn lone_tables(tables: &[Table], joined: &[Joined], problems: &mut Vec<Problem>) {
    let mut joined_tables: HashSet<i64> = HashSet::new();

    for item in joined.iter().filter(|item| item.from.0.id != item.to.0.id) {
        joined_tables.insert(item.from.0.id);
        joined_tables.insert(item.to.0.id);
    }

    if tables.len() < 2 || joined_tables.is_empty() {
        return;
    }

    for table in tables
        .iter()
        .filter(|table| !joined_tables.contains(&table.id))
    {
        problems.push(
            Problem {
                bricks: vec![table.id],
                ..Problem::new(
                    "lone-table",
                    Severity::Hint,
                    format!(
                        "{} is joined to no other table",
                        if table.def.name.is_empty() {
                            "A table"
                        } else {
                            &table.def.name
                        }
                    ),
                )
            }
            .owned(Owner::Brick(table.id)),
        );
    }
}

// Item 19: an enum no column is typed with
fn unused_enums(tables: &[Table], enums: &[Enumeration], problems: &mut Vec<Problem>) {
    let used: HashSet<String> = tables
        .iter()
        .flat_map(|table| table.def.columns.iter())
        .map(|column| base_type(&column.kind))
        .collect();

    for item in enums
        .iter()
        .filter(|item| !item.def.name.is_empty() && !used.contains(&item.def.name.to_lowercase()))
    {
        problems.push(
            Problem {
                bricks: vec![item.id],
                ..Problem::new(
                    "unused-enum",
                    Severity::Hint,
                    format!("{} is the type of no column", item.def.name),
                )
            }
            .owned(Owner::Brick(item.id)),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::super::model::{EnumDef, EnumValue, RelationDef, TableDef};
    use super::*;

    // A column from a short line: `name type [pk] [unique] [nn] [default=x]`
    fn column(id: u32, line: &str) -> ColumnDef {
        let words: Vec<&str> = line.split_whitespace().collect();
        let mut column = ColumnDef::blank(id, words[0], words.get(1).copied().unwrap_or(""));
        column.pk = words.contains(&"pk");
        column.unique = words.contains(&"unique");
        column.not_null = column.pk || words.contains(&"nn");
        column.default = words
            .iter()
            .find_map(|word| word.strip_prefix("default="))
            .map(str::to_owned);
        column
    }

    fn table(id: i64, name: &str, lines: &[&str]) -> Table {
        let columns: Vec<ColumnDef> = lines
            .iter()
            .enumerate()
            .map(|(i, line)| column(i as u32 + 1, line))
            .collect();

        Table {
            id,
            def: TableDef {
                name: name.into(),
                icon: None,
                note: None,
                next: columns.len() as u32 + 1,
                columns,
                ignore: Vec::new(),
                ..TableDef::default()
            },
        }
    }

    fn enumeration(id: i64, name: &str) -> Enumeration {
        Enumeration {
            id,
            def: EnumDef {
                name: name.into(),
                values: vec![EnumValue {
                    name: "a".into(),
                    note: None,
                }],
                ignore: Vec::new(),
                ..EnumDef::default()
            },
        }
    }

    // A relation, many to one unless `one` says the start is one
    fn relation(id: i64, from: (i64, u32), to: (i64, u32), cardinality: &str) -> Relation {
        Relation {
            id,
            from: Some(from.0),
            to: Some(to.0),
            def: RelationDef {
                from: from.1,
                to: to.1,
                more: Vec::new(),
                on_delete: None,
                on_update: None,
                name: None,
                ignore: Vec::new(),
            },
            from_many: cardinality.starts_with('N'),
            to_many: cardinality.ends_with('N'),
        }
    }

    fn found(tables: &[Table], enums: &[Enumeration], relations: &[Relation]) -> Vec<Problem> {
        design_problems(tables, enums, relations, &Checks::default())
    }

    fn of_rule<'a>(problems: &'a [Problem], rule: &str) -> Vec<&'a Problem> {
        problems
            .iter()
            .filter(|problem| problem.rule == rule)
            .collect()
    }

    fn messages(problems: &[Problem], rule: &str) -> Vec<String> {
        of_rule(problems, rule)
            .iter()
            .map(|problem| problem.message.clone())
            .collect()
    }

    #[test]
    fn a_sound_schema_has_no_design_problem() {
        let tables = [
            table(1, "customers", &["id uuid pk", "email text unique nn"]),
            table(2, "orders", &["id uuid pk", "customer_id uuid nn unique"]),
        ];
        let relations = [relation(10, (2, 2), (1, 1), "1:1")];

        assert_eq!(found(&tables, &[], &relations), []);
    }

    #[test]
    fn a_foreign_key_without_an_index_is_a_hint_on_its_column() {
        let tables = [
            table(1, "orders", &["id uuid pk"]),
            table(2, "payments", &["id uuid pk", "order_id uuid nn"]),
            table(3, "order_lines", &["order_id uuid pk", "line int pk"]),
        ];
        let relations = [
            relation(10, (2, 2), (1, 1), "N:1"),
            relation(11, (3, 1), (1, 1), "N:1"),
        ];
        let problems = found(&tables, &[], &relations);
        let hints = of_rule(&problems, "fk-index");

        // order_lines.order_id is the first column of its key: indexed
        assert_eq!(hints.len(), 1);
        assert_eq!(
            hints[0].message,
            "payments.order_id has no index: a join or a delete on orders scans payments"
        );
        assert_eq!(hints[0].severity, Severity::Hint);
        assert_eq!(hints[0].columns, [(2, 2)]);
        assert_eq!(hints[0].owner, Owner::Column(2, 2));
        assert!(is_indexed(&tables[2], &[1]));
        assert!(!is_indexed(&tables[2], &[2]));
        assert!(is_indexed(&tables[2], &[2, 1]));

        // An index leading with the foreign key serves it; a partial one does not
        // (docs/specs/database-indexes.md, covering_index)
        let mut payments = tables[1].clone();
        let index = |id, condition: Option<&str>| super::super::indexes::IndexDef {
            id,
            name: None,
            unique: false,
            method: None,
            parts: vec![super::super::indexes::IndexPart {
                column: Some(2),
                expr: None,
                desc: false,
            }],
            condition: condition.map(str::to_owned),
            note: None,
        };
        payments.def.indexes = vec![index(3, Some("order_id IS NOT NULL"))];
        assert!(!is_indexed(&payments, &[2]));
        payments.def.indexes.push(index(4, None));
        assert!(is_indexed(&payments, &[2]));
        let problems = found(&[tables[0].clone(), payments], &[], &relations[..1]);
        assert!(of_rule(&problems, "fk-index").is_empty());
    }

    #[test]
    fn reserved_words_quoted_names_and_long_names_are_warnings() {
        let long = "a".repeat(64);
        let tables = [
            table(
                1,
                "order",
                &["id uuid pk", "user text", "unit_price numeric"],
            ),
            table(2, &long, &["id uuid pk"]),
        ];
        let mut tables = tables;
        tables[0].def.columns[2].name = "unit price".into();
        let problems = found(&tables, &[enumeration(3, "group")], &[]);

        assert_eq!(
            messages(&problems, "reserved-word"),
            [
                "order is a reserved word in SQL: it must be quoted in every query",
                "group is a reserved word in SQL: it must be quoted in every query",
                "user in order is a reserved word in SQL: it must be quoted in every query",
            ]
        );
        let quoted = of_rule(&problems, "quoted-name");
        assert_eq!(
            quoted[0].message,
            "order.unit price must be quoted in SQL (a space)"
        );
        assert_eq!(quoted[0].fixes[0].label, "Rename to unit_price");
        assert_eq!(
            quoted[0].fixes[0].edit,
            json!({ "kind": "rename", "brick": 1, "column": 3, "to": "unit_price" })
        );
        assert_eq!(
            quoted[0].fixes[0].op,
            json!({ "op": "rename", "table": "order", "column": "unit price", "to": "unit_price" })
        );
        assert_eq!(of_rule(&problems, "name-length").len(), 1);
        assert_eq!(of_rule(&problems, "name-length")[0].owner, Owner::Brick(2));
    }

    #[test]
    fn naming_follows_the_pages_own_case() {
        let tables = [
            table(
                1,
                "customers",
                &["id uuid pk", "first_name text", "last_name text"],
            ),
            table(
                2,
                "OrderItems",
                &["id uuid pk", "unit_price numeric", "created_at text"],
            ),
            table(3, "order_lines", &["id uuid pk", "orderId uuid"]),
            table(4, "line_notes", &["id uuid pk"]),
            table(5, "user_roles", &["id uuid pk"]),
            table(6, "audit_logs", &["id uuid pk"]),
        ];
        let problems = found(&tables, &[], &[]);
        let hints = of_rule(&problems, "naming");

        assert_eq!(
            hints
                .iter()
                .map(|hint| hint.message.as_str())
                .collect::<Vec<_>>(),
            [
                "OrderItems is not snake_case, as most names on this page",
                "order_lines.orderId is not snake_case, as most names on this page",
            ]
        );
        assert_eq!(hints[0].fixes[0].label, "Rename to order_items");
        assert_eq!(hints[1].fixes[0].edit["to"], "order_id");

        // Too few names showing a case: nothing
        let small = [table(1, "Orders", &["id uuid pk", "customerId uuid"])];
        assert!(of_rule(&found(&small, &[], &[]), "naming").is_empty());
    }

    #[test]
    fn naming_set_on_the_page() {
        let tables = [
            table(1, "customer", &["id uuid pk"]),
            table(2, "orders", &["id uuid pk", "customer uuid nn"]),
        ];
        let relations = [relation(10, (2, 2), (1, 1), "N:1")];
        let checks = Checks {
            tables: CaseRule::Fixed(Case::Snake),
            columns: CaseRule::Fixed(Case::Camel),
            number: Number::Plural,
            fk_suffix: true,
            ..Checks::default()
        };
        let problems = design_problems(&tables, &[], &relations, &checks);

        assert_eq!(
            messages(&problems, "naming"),
            [
                "customer is not plural",
                "orders.customer refers to a key: customerId is usual"
            ]
        );
        assert_eq!(
            of_rule(&problems, "naming")[0].fixes[0].edit["to"],
            "customers"
        );

        // Off: none
        let off = Checks {
            off: HashSet::from(["naming".to_owned()]),
            ..checks
        };
        assert!(of_rule(&design_problems(&tables, &[], &relations, &off), "naming").is_empty());
    }

    #[test]
    fn foreign_key_cycles() {
        let tables = [
            table(1, "orders", &["id uuid pk", "invoice_id uuid nn"]),
            table(2, "invoices", &["id uuid pk", "order_id uuid nn"]),
            table(3, "employees", &["id uuid pk", "manager_id uuid"]),
            table(4, "a", &["id uuid pk", "b_id uuid"]),
            table(5, "b", &["id uuid pk", "a_id uuid nn"]),
        ];
        let relations = [
            relation(10, (1, 2), (2, 1), "N:1"),
            relation(11, (2, 2), (1, 1), "N:1"),
            // A table referring to itself is no cycle
            relation(12, (3, 2), (3, 1), "N:1"),
            relation(13, (4, 2), (5, 1), "N:1"),
            relation(14, (5, 2), (4, 1), "N:1"),
        ];
        let problems = found(&tables, &[], &relations);
        let cycles = of_rule(&problems, "fk-cycle");

        assert_eq!(cycles.len(), 2);
        assert_eq!(
            cycles[0].message,
            "orders → invoices → orders: every key in this cycle is not null, so no row can be inserted first"
        );
        assert_eq!(cycles[0].severity, Severity::Warning);
        assert_eq!(cycles[0].arrows, [10, 11]);
        assert_eq!(cycles[1].message, "a → b → a form a cycle");
        assert_eq!(cycles[1].severity, Severity::Hint);
    }

    #[test]
    fn tarjan_on_a_long_chain_and_two_loops() {
        // A chain of 100 000 nodes: no stack overflow, no component
        let chain: Vec<Vec<usize>> = (0..100_000)
            .map(|i| if i + 1 < 100_000 { vec![i + 1] } else { vec![] })
            .collect();
        assert!(strong_components(&chain).iter().all(|c| c.len() == 1));

        let edges = vec![vec![1], vec![0], vec![3], vec![4], vec![2]];
        let mut big: Vec<Vec<usize>> = strong_components(&edges)
            .into_iter()
            .filter(|c| c.len() > 1)
            .map(|mut c| {
                c.sort_unstable();
                c
            })
            .collect();
        big.sort();
        assert_eq!(big, [vec![0, 1], vec![2, 3, 4]]);
    }

    #[test]
    fn what_relations_say_of_their_columns() {
        let tables = [
            table(1, "customers", &["id uuid pk", "code varchar(80) unique"]),
            table(
                2,
                "orders",
                &[
                    "id uuid pk",
                    "customer_id uuid nn",
                    "code varchar(20)",
                    "profile_id uuid unique",
                    "status text",
                    "partner_id uuid nn",
                ],
            ),
        ];
        let mut set_null = relation(13, (2, 2), (1, 1), "N:1");
        set_null.def.on_delete = Some("set null".into());
        let mut set_default = relation(14, (2, 5), (1, 2), "N:1");
        set_default.def.on_update = Some("set default".into());
        let relations = [
            relation(10, (2, 3), (1, 2), "N:1"),
            relation(11, (2, 6), (1, 1), "1:1"),
            relation(12, (2, 4), (1, 1), "N:1"),
            set_null,
            set_default,
            // The same as 10, the other way round
            relation(15, (1, 2), (2, 3), "1:N"),
        ];
        let problems = found(&tables, &[], &relations);

        assert_eq!(
            messages(&problems, "type-size"),
            ["orders.code is varchar(20) but refers to customers.code, varchar(80)"]
        );
        assert_eq!(
            of_rule(&problems, "type-size")[0].fixes[0].op,
            json!({ "op": "update_column", "table": "orders", "column": "code", "type": "varchar(80)" })
        );
        assert_eq!(
            messages(&problems, "one-to-one-key"),
            ["orders.partner_id is one to one but not unique"]
        );
        assert_eq!(
            messages(&problems, "unique-many"),
            ["orders.profile_id is unique: the relation is one to one"]
        );
        assert_eq!(
            of_rule(&problems, "unique-many")[0].fixes[0].edit,
            json!({ "kind": "set_relation", "arrow": 12, "patch": { "cardinality": "1:1" } })
        );
        let null = of_rule(&problems, "set-null");
        assert_eq!(
            null[0].message,
            "orders.customer_id is not null: On delete set null cannot apply"
        );
        assert_eq!(null[0].owner, Owner::Arrow(13));
        assert_eq!(
            null[0]
                .fixes
                .iter()
                .map(|fix| fix.label.as_str())
                .collect::<Vec<_>>(),
            ["Allow null on orders.customer_id", "On delete: no action"]
        );
        assert_eq!(
            messages(&problems, "set-default"),
            ["orders.status has no default: On update set default cannot apply"]
        );
        let same = of_rule(&problems, "same-relation");
        assert_eq!(
            same[0].message,
            "Two relations join customers.code to orders.code"
        );
        assert_eq!(same[0].arrows, [10, 15]);
        assert_eq!(
            same[0].fixes[0].edit,
            json!({ "kind": "delete_relation", "arrow": 15 })
        );
    }

    #[test]
    fn lone_tables_and_unused_enums() {
        let tables = [
            table(1, "orders", &["id uuid pk", "status order_status"]),
            table(2, "payments", &["id uuid pk", "order_id uuid unique"]),
            table(3, "audit_log", &["id uuid pk"]),
        ];
        let enums = [enumeration(4, "order_status"), enumeration(5, "kind")];
        let problems = found(&tables, &enums, &[relation(10, (2, 2), (1, 1), "1:1")]);

        assert_eq!(
            messages(&problems, "lone-table"),
            ["audit_log is joined to no other table"]
        );
        assert_eq!(
            messages(&problems, "unused-enum"),
            ["kind is the type of no column"]
        );
        // No relation yet: no table is alone
        assert!(of_rule(&found(&tables, &enums, &[]), "lone-table").is_empty());
    }

    #[test]
    fn the_settings_read_and_checked() {
        let checks = Checks::of(&json!({ "checks": {
            "off": ["lone-table", "nonsense"],
            "naming": { "tables": "PascalCase", "number": "plural", "fkSuffix": true }
        } }));

        assert_eq!(checks.off, HashSet::from(["lone-table".to_owned()]));
        assert_eq!(checks.tables, CaseRule::Fixed(Case::Pascal));
        assert_eq!(checks.columns, CaseRule::Consistent);
        assert_eq!(checks.number, Number::Plural);
        assert!(checks.fk_suffix);
        assert_eq!(
            Checks::of(
                &checks
                    .json()
                    .as_object()
                    .map(|_| json!({ "checks": checks.json() }))
                    .unwrap_or_default()
            ),
            checks
        );
        assert_eq!(Checks::of(&json!({})), Checks::default());
        assert!(Checks::checked(&json!({ "off": ["nonsense"] })).is_err());
        assert!(Checks::checked(&json!({ "naming": { "tables": "kebab" } })).is_err());
        assert!(Checks::checked(&json!({ "other": 1 })).is_err());
        assert!(
            Checks::checked(&json!({ "off": ["fk-index"], "naming": { "columns": "off" } }))
                .is_ok()
        );
    }

    #[test]
    fn a_large_page_is_checked_quickly() {
        // 2 000 tables of 20 columns, 3 000 relations (docs/specs/database-design-checks.md,
        // "Performance")
        let lines: Vec<String> = (0..20)
            .map(|i| match i {
                0 => "id uuid pk".to_owned(),
                1..=3 => format!("ref_{i}_id uuid nn"),
                _ => format!("column_{i} text"),
            })
            .collect();
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        let tables: Vec<Table> = (0..2000)
            .map(|i| table(i + 1, &format!("table_{i}"), &lines))
            .collect();
        let relations: Vec<Relation> = (0..3000)
            .map(|i| {
                let from = (i % 2000) as i64 + 1;
                let to = ((i * 7 + 1) % 2000) as i64 + 1;
                relation(
                    100_000 + i as i64,
                    (from, (i / 2000) as u32 + 2),
                    (to, 1),
                    "N:1",
                )
            })
            .collect();
        // The best of 5 runs: other work on the machine only ever slows one
        let mut problems = Vec::new();
        let mut spent = std::time::Duration::MAX;
        for _ in 0..5 {
            let started = std::time::Instant::now();
            problems = found(&tables, &[], &relations);
            spent = spent.min(started.elapsed());
        }

        assert!(!problems.is_empty());
        if !cfg!(debug_assertions) {
            assert!(spent.as_millis() < 25, "{spent:?}");
        }
        eprintln!("2 000 tables checked in {spent:?}");
    }
}
