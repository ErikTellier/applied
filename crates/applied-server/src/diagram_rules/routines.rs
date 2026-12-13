// A Database page's less common objects as data (docs/specs/database-routines.md): a sequence and
// a function (or procedure) are each one brick whose text is its definition; a table's triggers,
// partitioning, row security and policies are parts of the table's own definition, written after
// its columns and only when not empty, so a simple table's text never changes. This is the
// server's side of apps/web/src/diagrams/database-routines.ts and database-routines-layout.ts:
// the same lenient reading, the same canonical writing, the same blocks' sizes and the footer's
// badges. Both suites check the shared fixtures (packages/contracts/fixtures/
// database-definitions.json and database-sizes.json).

use serde_json::{Map, Value, json};

use super::layout::{
    BLOCK_BORDER, BLOCK_HEADER, BODY_PADDING_X, BlockFont, CELL_GAP, FLAG_PADDING, ROW_PADDING,
    VALUE_HEIGHT, block_width, header_width, measure_block_text, rows_height,
};
use super::model::TableDef;

/// The roles of a sequence's and a routine's bricks (8 and 9 are the views').
pub const ROLE_SEQUENCE: u8 = 10;
pub const ROLE_ROUTINE: u8 = 11;

/// The timings, events, levels, methods, commands and modes a definition may name.
pub const TIMINGS: [&str; 3] = ["before", "after", "instead of"];
pub const EVENTS: [&str; 4] = ["insert", "update", "delete", "truncate"];
pub const LEVELS: [&str; 2] = ["row", "statement"];
pub const METHODS: [&str; 3] = ["range", "list", "hash"];
pub const COMMANDS: [&str; 5] = ["all", "select", "insert", "update", "delete"];
pub const MODES: [&str; 4] = ["in", "out", "inout", "variadic"];
pub const VOLATILITIES: [&str; 3] = ["volatile", "stable", "immutable"];

/// TriggerDef
///
/// Usage:  a trigger of a table: its id (from the table's `next`), its name, timing, events (in
/// the order of EVENTS), the columns of `UPDATE OF` (ids), its level, the function it runs (by
/// name), its condition and note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TriggerDef {
    pub id: u32,
    pub name: String,
    pub timing: String,
    pub events: Vec<String>,
    pub of: Vec<u32>,
    pub level: String,
    pub function: String,
    pub when: Option<String>,
    pub note: Option<String>,
}

/// PartitionPart
///
/// Usage:  a partition: its name, whether it is the Default one, and its bounds by the method
/// (`[from, to]`, the values, or `[modulus, remainder]`; none for Default).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PartitionPart {
    pub name: String,
    pub default: bool,
    pub bounds: Vec<String>,
}

/// PartitionDef
///
/// Usage:  a table's partitioning: its method, its key (columns' ids) or an expression, and its
/// partitions in order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PartitionDef {
    pub method: String,
    pub key: Vec<u32>,
    pub expression: Option<String>,
    pub parts: Vec<PartitionPart>,
}

/// PolicyDef
///
/// Usage:  a row-level security policy of a table: its id, name, command, whether restrictive,
/// its roles (none: public), its USING and WITH CHECK expressions and its note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PolicyDef {
    pub id: u32,
    pub name: String,
    pub command: String,
    pub restrictive: bool,
    pub roles: Vec<String>,
    pub using: Option<String>,
    pub check: Option<String>,
    pub note: Option<String>,
}

/// TableParts
///
/// Usage:  the parts of a table's definition this file adds, each empty (or None) when absent:
/// its triggers, its partitioning, its row security (`enabled`, `forced`, None for off) and its
/// policies.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TableParts {
    pub triggers: Vec<TriggerDef>,
    pub partition: Option<PartitionDef>,
    pub rls: Option<String>,
    pub policies: Vec<PolicyDef>,
}

/// SequenceDef
///
/// Usage:  a sequence's definition, its brick's text: its name, data type, start, increment,
/// minimum, maximum and cache (strings of digits, None for the default), whether it cycles, its
/// owner (a table's and a column's names) and note.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SequenceDef {
    pub name: String,
    pub kind: Option<String>,
    pub start: Option<String>,
    pub increment: Option<String>,
    pub min: Option<String>,
    pub max: Option<String>,
    pub cache: Option<String>,
    pub cycle: bool,
    pub owner: Option<(String, String)>,
    pub note: Option<String>,
}

/// RoutineArg
///
/// Usage:  a function's argument: its name, type, mode and default.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoutineArg {
    pub name: String,
    pub kind: String,
    pub mode: String,
    pub default: Option<String>,
}

/// RoutineDef
///
/// Usage:  a function's or a procedure's definition: its kind (`function`, `procedure`), name,
/// arguments, return type (None for a procedure), language, volatility, security definer, body
/// and note.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoutineDef {
    pub kind: String,
    pub name: String,
    pub args: Vec<RoutineArg>,
    pub returns: Option<String>,
    pub language: String,
    pub volatility: Option<String>,
    pub definer: bool,
    pub body: String,
    pub note: Option<String>,
}

impl RoutineDef {
    /// new
    ///
    /// Args:    name: its name; returns: its return type
    /// Returns: a function in plpgsql with no argument and an empty body, as the front's
    pub fn new(name: &str, returns: &str) -> Self {
        Self {
            kind: "function".into(),
            name: name.into(),
            args: Vec::new(),
            returns: Some(returns.into()),
            language: "plpgsql".into(),
            volatility: None,
            definer: false,
            body: String::new(),
            note: None,
        }
    }

    /// signature
    ///
    /// Returns: how PostgreSQL tells it from its overloads: its name and its input arguments'
    ///          types, lower case, `touch(integer,text)`
    pub fn signature(&self) -> String {
        let types: Vec<String> = self
            .args
            .iter()
            .filter(|arg| arg.mode != "out")
            .map(|arg| arg.kind.trim().to_lowercase())
            .collect();

        format!("{}({})", self.name.to_lowercase(), types.join(","))
    }
}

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

fn string_or_none(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

fn one_of(value: Option<&Value>, list: &[&str], fallback: &str) -> String {
    value
        .and_then(Value::as_str)
        .filter(|name| list.contains(name))
        .unwrap_or(fallback)
        .to_owned()
}

fn items(value: Option<&Value>) -> &[Value] {
    value.and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn strings(value: Option<&Value>) -> Vec<String> {
    items(value)
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}

// A whole number from 1, as the front's int (0 for anything else)
fn id_of(value: Option<&Value>) -> u32 {
    match value {
        Some(Value::Number(number)) => match (number.as_u64(), number.as_f64()) {
            (Some(n), _) => u32::try_from(n).unwrap_or(0),
            (None, Some(f)) if f.fract() == 0.0 && f >= 0.0 && f <= f64::from(u32::MAX) => f as u32,
            _ => 0,
        },
        _ => 0,
    }
}

fn ids(value: Option<&Value>) -> Vec<u32> {
    let mut seen = Vec::new();

    for id in items(value).iter().map(|item| id_of(Some(item))) {
        if id > 0 && !seen.contains(&id) {
            seen.push(id);
        }
    }

    seen
}

// A digits' string: an integer written as a string or a number, a sign allowed
fn digits(value: Option<&Value>) -> Option<String> {
    match value {
        Some(Value::Number(number)) if number.is_i64() || number.is_u64() => {
            Some(number.to_string())
        }
        Some(Value::String(text)) => {
            let trimmed = text.trim();
            let body = trimmed.strip_prefix(['+', '-']).unwrap_or(trimmed);

            (!body.is_empty() && body.bytes().all(|b| b.is_ascii_digit()))
                .then(|| trimmed.to_owned())
        }
        _ => None,
    }
}

/// read_table_parts
///
/// Args:    value: a table's definition as a JSON object
/// Returns: its parts (a trigger or a policy with no id, or an id seen before, left out), and the
///          highest id they use, for the table's `next`
pub fn read_table_parts(value: &Map<String, Value>) -> (TableParts, u32) {
    let mut parts = TableParts::default();
    let mut seen: Vec<u32> = Vec::new();

    for entry in items(value.get("triggers"))
        .iter()
        .filter_map(Value::as_object)
    {
        let id = id_of(entry.get("id"));

        if id == 0 || seen.contains(&id) {
            continue;
        }

        seen.push(id);
        let events = strings(entry.get("events"));
        parts.triggers.push(TriggerDef {
            id,
            name: string(entry.get("name")),
            timing: one_of(entry.get("timing"), &TIMINGS, "before"),
            events: EVENTS
                .iter()
                .filter(|event| events.iter().any(|e| e == *event))
                .map(|event| (*event).to_owned())
                .collect(),
            of: ids(entry.get("of")),
            level: one_of(entry.get("level"), &LEVELS, "row"),
            function: string(entry.get("function")),
            when: string_or_none(entry.get("when")),
            note: string_or_none(entry.get("note")),
        });
    }

    if let Some(entry) = value.get("partition").and_then(Value::as_object) {
        parts.partition = Some(PartitionDef {
            method: one_of(entry.get("method"), &METHODS, "range"),
            key: ids(entry.get("key")),
            expression: string_or_none(entry.get("expression")),
            parts: items(entry.get("parts"))
                .iter()
                .filter_map(Value::as_object)
                .map(|part| PartitionPart {
                    name: string(part.get("name")),
                    default: part.get("default") == Some(&Value::Bool(true)),
                    bounds: strings(part.get("bounds")),
                })
                .collect(),
        });
    }

    parts.rls = value
        .get("rls")
        .and_then(Value::as_str)
        .filter(|rls| *rls == "enabled" || *rls == "forced")
        .map(str::to_owned);

    for entry in items(value.get("policies"))
        .iter()
        .filter_map(Value::as_object)
    {
        let id = id_of(entry.get("id"));

        if id == 0 || seen.contains(&id) {
            continue;
        }

        seen.push(id);
        parts.policies.push(PolicyDef {
            id,
            name: string(entry.get("name")),
            command: one_of(entry.get("command"), &COMMANDS, "all"),
            restrictive: entry.get("restrictive") == Some(&Value::Bool(true)),
            roles: strings(entry.get("roles"))
                .into_iter()
                .filter(|role| !role.is_empty())
                .collect(),
            using: string_or_none(entry.get("using")),
            check: string_or_none(entry.get("check")),
            note: string_or_none(entry.get("note")),
        });
    }

    let highest = seen.into_iter().max().unwrap_or(0);
    (parts, highest)
}

/// write_table_parts
///
/// Args:    out: a table's canonical object, its columns written; parts: its parts
/// Purpose: each part added after the columns only when not empty, in the order triggers,
///          partition, rls, policies (the front's writeTableParts)
pub fn write_table_parts(out: &mut Map<String, Value>, parts: &TableParts) {
    if !parts.triggers.is_empty() {
        let triggers: Vec<Value> = parts
            .triggers
            .iter()
            .map(|trigger| {
                json!({
                    "id": trigger.id,
                    "name": trigger.name,
                    "timing": trigger.timing,
                    "events": EVENTS
                        .iter()
                        .filter(|event| trigger.events.iter().any(|e| e == *event))
                        .collect::<Vec<_>>(),
                    "of": trigger.of,
                    "level": trigger.level,
                    "function": trigger.function,
                    "when": trigger.when,
                    "note": trigger.note,
                })
            })
            .collect();
        out.insert("triggers".into(), Value::Array(triggers));
    }

    if let Some(partition) = &parts.partition {
        let list: Vec<Value> = partition
            .parts
            .iter()
            .map(|part| {
                json!({
                    "name": part.name,
                    "default": part.default,
                    "bounds": if part.default { Vec::new() } else { part.bounds.clone() },
                })
            })
            .collect();
        out.insert(
            "partition".into(),
            json!({
                "method": partition.method,
                "key": partition.key,
                "expression": partition.expression,
                "parts": list,
            }),
        );
    }

    if let Some(rls) = &parts.rls {
        out.insert("rls".into(), json!(rls));
    }

    if !parts.policies.is_empty() {
        let policies: Vec<Value> = parts
            .policies
            .iter()
            .map(|policy| {
                json!({
                    "id": policy.id,
                    "name": policy.name,
                    "command": policy.command,
                    "restrictive": policy.restrictive,
                    "roles": policy.roles,
                    "using": policy.using,
                    "check": policy.check,
                    "note": policy.note,
                })
            })
            .collect();
        out.insert("policies".into(), Value::Array(policies));
    }
}

/// read_sequence
///
/// Args:    text: a sequence brick's text
/// Returns: its definition, or None when the text is not an object
pub fn read_sequence(text: &str) -> Option<SequenceDef> {
    let value = record(text)?;
    let owner = value.get("owner").and_then(Value::as_object).and_then(|o| {
        let table = string(o.get("table"));
        let column = string(o.get("column"));
        (!table.is_empty() && !column.is_empty()).then_some((table, column))
    });

    Some(SequenceDef {
        name: string(value.get("name")),
        kind: string_or_none(value.get("type")),
        start: digits(value.get("start")),
        increment: digits(value.get("increment")),
        min: digits(value.get("min")),
        max: digits(value.get("max")),
        cache: digits(value.get("cache")),
        cycle: value.get("cycle") == Some(&Value::Bool(true)),
        owner,
        note: string_or_none(value.get("note")),
    })
}

/// write_sequence
///
/// Args:    sequence: a definition
/// Returns: its canonical text
pub fn write_sequence(sequence: &SequenceDef) -> String {
    json!({
        "v": 1,
        "name": sequence.name,
        "type": sequence.kind,
        "start": sequence.start,
        "increment": sequence.increment,
        "min": sequence.min,
        "max": sequence.max,
        "cache": sequence.cache,
        "cycle": sequence.cycle,
        "owner": sequence
            .owner
            .as_ref()
            .map(|(table, column)| json!({ "table": table, "column": column })),
        "note": sequence.note,
    })
    .to_string()
}

/// read_routine
///
/// Args:    text: a routine brick's text
/// Returns: its definition, or None when the text is not an object; a procedure has no return
///          type, a missing language is `plpgsql`
pub fn read_routine(text: &str) -> Option<RoutineDef> {
    let value = record(text)?;
    let kind = if value.get("kind").and_then(Value::as_str) == Some("procedure") {
        "procedure"
    } else {
        "function"
    };

    Some(RoutineDef {
        kind: kind.into(),
        name: string(value.get("name")),
        args: items(value.get("args"))
            .iter()
            .filter_map(Value::as_object)
            .map(|arg| RoutineArg {
                name: string(arg.get("name")),
                kind: string(arg.get("type")),
                mode: one_of(arg.get("mode"), &MODES, "in"),
                default: string_or_none(arg.get("default")),
            })
            .collect(),
        returns: if kind == "procedure" {
            None
        } else {
            string_or_none(value.get("returns"))
        },
        language: value
            .get("language")
            .and_then(Value::as_str)
            .unwrap_or("plpgsql")
            .to_owned(),
        volatility: value
            .get("volatility")
            .and_then(Value::as_str)
            .filter(|v| VOLATILITIES.contains(v))
            .map(str::to_owned),
        definer: value.get("definer") == Some(&Value::Bool(true)),
        body: string(value.get("body")),
        note: string_or_none(value.get("note")),
    })
}

/// write_routine
///
/// Args:    routine: a definition
/// Returns: its canonical text
pub fn write_routine(routine: &RoutineDef) -> String {
    let args: Vec<Value> = routine
        .args
        .iter()
        .map(|arg| {
            json!({ "name": arg.name, "type": arg.kind, "mode": arg.mode, "default": arg.default })
        })
        .collect();

    json!({
        "v": 1,
        "kind": routine.kind,
        "name": routine.name,
        "args": args,
        "returns": if routine.kind == "procedure" { None } else { routine.returns.clone() },
        "language": routine.language,
        "volatility": routine.volatility,
        "definer": routine.definer,
        "body": routine.body,
        "note": routine.note,
    })
    .to_string()
}

/// nextval_of
///
/// Args:    text: a column's default
/// Returns: the sequence it calls when it is `nextval('<name>')` (with or without `::regclass`)
pub fn nextval_of(text: &str) -> Option<String> {
    let trimmed = text.trim();
    let lower = trimmed.to_lowercase();
    let inner = lower
        .strip_prefix("nextval(")?
        .strip_suffix(')')?
        .trim()
        .to_owned();
    let inner = inner.strip_suffix("::regclass").unwrap_or(&inner).trim();
    let name = inner.strip_prefix('\'')?.strip_suffix('\'')?;

    if name.is_empty() || name.contains('\'') {
        return None;
    }

    // The name as written, not lower case: its place in the original text
    let start = trimmed.find('\'')? + 1;
    Some(trimmed[start..start + name.len()].to_owned())
}

/// FooterBadge
///
/// Usage:  a badge of a table's footer: its kind (`triggers`, `partition`, `security`), its icon
/// and its label, as the front's footerBadges.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FooterBadge {
    pub kind: &'static str,
    pub icon: &'static str,
    pub label: String,
}

/// footer_badges
///
/// Args:    table: a definition
/// Returns: its footer's badges, in order: triggers, partitioning, row security; none without
///          parts
pub fn footer_badges(table: &TableDef) -> Vec<FooterBadge> {
    let parts = &table.parts;
    let mut badges = Vec::new();

    if !parts.triggers.is_empty() {
        badges.push(FooterBadge {
            kind: "triggers",
            icon: "zap",
            label: parts.triggers.len().to_string(),
        });
    }

    if let Some(partition) = &parts.partition {
        let key = if partition.expression.is_some() {
            "expr".to_owned()
        } else {
            partition
                .key
                .iter()
                .map(|id| {
                    table
                        .column(*id)
                        .map_or("?".to_owned(), |(_, c)| c.name.clone())
                })
                .collect::<Vec<_>>()
                .join(", ")
        };
        let key = if key.is_empty() {
            String::new()
        } else {
            format!(" {key}")
        };
        badges.push(FooterBadge {
            kind: "partition",
            icon: "layers",
            label: format!(
                "{}{key} · {}",
                partition.method.to_uppercase(),
                partition.parts.len()
            ),
        });
    }

    if parts.rls.is_some() || !parts.policies.is_empty() {
        badges.push(FooterBadge {
            kind: "security",
            icon: match parts.rls.as_deref() {
                Some("forced") => "shield-check",
                Some(_) => "shield",
                None => "shield-off",
            },
            label: parts.policies.len().to_string(),
        });
    }

    badges
}

/// A table's footer: its height, padding, a badge's padding, icon and gap, the gap between two.
pub const FOOTER_HEIGHT: f64 = 28.0;
pub const FOOTER_PADDING: f64 = 12.0;
pub const FOOTER_BADGE_PADDING: f64 = 6.0;
pub const FOOTER_ICON: f64 = 11.0;
pub const FOOTER_ICON_GAP: f64 = 4.0;
pub const FOOTER_GAP: f64 = 6.0;

/// footer_width
///
/// Args:    badges: a table's footer's
/// Returns: the width the footer needs inside the block (0 with no badge)
pub fn footer_width(badges: &[FooterBadge]) -> f64 {
    if badges.is_empty() {
        return 0.0;
    }

    let sum: f64 = badges
        .iter()
        .map(|badge| {
            FOOTER_BADGE_PADDING * 2.0
                + FOOTER_ICON
                + FOOTER_ICON_GAP
                + measure_block_text(&badge.label, BlockFont::Flag)
        })
        .sum();

    BLOCK_BORDER * 2.0 + FOOTER_PADDING * 2.0 + sum + (badges.len() as f64 - 1.0) * FOOTER_GAP
}

// A block's row: its label, value, pill
struct LabelRow {
    label: String,
    value: String,
    pill: &'static str,
}

fn sequence_rows(sequence: &SequenceDef) -> Vec<LabelRow> {
    let row = |label: &str, value: String| LabelRow {
        label: label.into(),
        value,
        pill: "",
    };
    let mut rows = vec![
        row(
            "start",
            sequence.start.clone().unwrap_or_else(|| "1".into()),
        ),
        row(
            "increment",
            sequence.increment.clone().unwrap_or_else(|| "1".into()),
        ),
    ];

    for (label, value) in [
        ("min", &sequence.min),
        ("max", &sequence.max),
        ("cache", &sequence.cache),
        ("type", &sequence.kind),
    ] {
        if let Some(value) = value {
            rows.push(row(label, value.clone()));
        }
    }

    if sequence.cycle {
        rows.push(row("cycle", "yes".into()));
    }

    if let Some((table, column)) = &sequence.owner {
        rows.push(row("owned by", format!("{table}.{column}")));
    }

    rows
}

fn routine_rows(routine: &RoutineDef) -> Vec<LabelRow> {
    let mut rows: Vec<LabelRow> = routine
        .args
        .iter()
        .map(|arg| LabelRow {
            label: arg.name.clone(),
            value: arg.kind.clone(),
            pill: match arg.mode.as_str() {
                "out" => "OUT",
                "inout" => "INOUT",
                "variadic" => "VAR",
                _ => "",
            },
        })
        .collect();

    if routine.kind == "function"
        && let Some(returns) = &routine.returns
    {
        rows.push(LabelRow {
            label: "returns".into(),
            value: returns.clone(),
            pill: "",
        });
    }

    rows
}

fn label_row_width(row: &LabelRow) -> f64 {
    ROW_PADDING * 2.0
        + measure_block_text(&row.label, BlockFont::Name)
        + CELL_GAP
        + if row.pill.is_empty() {
            0.0
        } else {
            measure_block_text(row.pill, BlockFont::Flag) + FLAG_PADDING * 2.0 + CELL_GAP
        }
        + measure_block_text(&row.value, BlockFont::Kind)
}

// A block's content width and size from its rows and its header's extra width
fn sized(name: &str, rows: &[LabelRow], extra: f64) -> (f64, f64, f64) {
    let widest = rows.iter().map(label_row_width).fold(0.0, f64::max);
    let content = (widest + (BODY_PADDING_X + BLOCK_BORDER) * 2.0)
        .max(header_width(name) + extra + BLOCK_BORDER * 2.0);

    (
        block_width(content),
        BLOCK_BORDER * 2.0 + BLOCK_HEADER + rows_height(rows.len(), VALUE_HEIGHT),
        content,
    )
}

/// sequence_size
///
/// Args:    sequence: a definition
/// Returns: its block's width, height and content width (before the least width)
pub fn sequence_size(sequence: &SequenceDef) -> (f64, f64, f64) {
    sized(&sequence.name, &sequence_rows(sequence), 0.0)
}

/// routine_size
///
/// Args:    routine: a definition
/// Returns: its block's width, height and content width, its header holding its language's pill
pub fn routine_size(routine: &RoutineDef) -> (f64, f64, f64) {
    let pill = if routine.language.is_empty() {
        0.0
    } else {
        measure_block_text(&routine.language, BlockFont::Flag) + FLAG_PADDING * 2.0
    };

    sized(
        &routine.name,
        &routine_rows(routine),
        if pill > 0.0 { pill + CELL_GAP } else { 0.0 },
    )
}

#[cfg(test)]
mod tests {
    use super::super::model::{read_table, write_table};
    use super::*;

    fn fixtures(name: &str) -> Value {
        let text = match name {
            "definitions" => {
                include_str!("../../../../packages/contracts/fixtures/database-definitions.json")
            }
            _ => include_str!("../../../../packages/contracts/fixtures/database-sizes.json"),
        };
        serde_json::from_str(text).expect("the fixtures are JSON")
    }

    fn sequence_json(sequence: &SequenceDef) -> Value {
        serde_json::from_str::<Value>(&write_sequence(sequence))
            .map(|mut value| {
                value.as_object_mut().map(|o| o.remove("v"));
                value
            })
            .expect("JSON")
    }

    fn routine_json(routine: &RoutineDef) -> Value {
        serde_json::from_str::<Value>(&write_routine(routine))
            .map(|mut value| {
                value.as_object_mut().map(|o| o.remove("v"));
                value
            })
            .expect("JSON")
    }

    #[test]
    fn reads_and_writes_the_shared_sequences_routines_and_parts() {
        let fixtures = fixtures("definitions");

        for case in fixtures["sequences"].as_array().expect("sequences") {
            let text = case["text"].as_str().expect("a text");
            let sequence = read_sequence(text).expect("a sequence");
            assert_eq!(sequence_json(&sequence), case["sequence"], "{text}");
            assert_eq!(write_sequence(&sequence), case["canonical"], "{text}");
        }

        for case in fixtures["routines"].as_array().expect("routines") {
            let text = case["text"].as_str().expect("a text");
            let routine = read_routine(text).expect("a routine");
            assert_eq!(routine_json(&routine), case["routine"], "{text}");
            assert_eq!(write_routine(&routine), case["canonical"], "{text}");
        }

        for case in fixtures["tablesWithParts"]
            .as_array()
            .expect("tablesWithParts")
        {
            let text = case["text"].as_str().expect("a text");
            let table = read_table(text).expect("a table");
            assert_eq!(json!(table.next), case["next"], "{text}");
            let written = write_table(&table);
            assert_eq!(written, case["canonical"], "{text}");
            let parts: Value = serde_json::from_str(&written).expect("JSON");
            for key in ["triggers", "partition", "rls", "policies"] {
                assert_eq!(parts.get(key), case["parts"].get(key), "{key} of {text}");
            }
        }
    }

    #[test]
    fn gives_the_shared_fixtures_sizes() {
        let fixtures = fixtures("sizes");

        for case in fixtures["sequences"].as_array().expect("sequences") {
            let sequence = read_sequence(case["text"].as_str().expect("a text")).expect("one");
            let (width, height, content) = sequence_size(&sequence);
            assert_eq!(width, case["width"].as_f64().expect("a width"));
            assert_eq!(height, case["height"].as_f64().expect("a height"));
            assert_eq!(
                (content * 100.0).round() / 100.0,
                case["contentWidth"].as_f64().expect("a content width")
            );
        }

        for case in fixtures["routines"].as_array().expect("routines") {
            let routine = read_routine(case["text"].as_str().expect("a text")).expect("one");
            let (width, height, content) = routine_size(&routine);
            assert_eq!(width, case["width"].as_f64().expect("a width"));
            assert_eq!(height, case["height"].as_f64().expect("a height"));
            assert_eq!(
                (content * 100.0).round() / 100.0,
                case["contentWidth"].as_f64().expect("a content width")
            );
        }
    }

    #[test]
    fn nextval_is_read_with_or_without_regclass() {
        assert_eq!(nextval_of("nextval('Seq_A')").as_deref(), Some("Seq_A"));
        assert_eq!(
            nextval_of(" NEXTVAL( 'a_seq'::regclass ) ").as_deref(),
            Some("a_seq")
        );
        assert_eq!(nextval_of("now()"), None);
        assert_eq!(nextval_of("nextval('')"), None);
    }

    #[test]
    fn signatures_tell_overloads_apart() {
        let mut routine = RoutineDef::new("Touch", "trigger");
        routine.args.push(RoutineArg {
            name: "a".into(),
            kind: "Integer".into(),
            mode: "in".into(),
            default: None,
        });
        routine.args.push(RoutineArg {
            name: "b".into(),
            kind: "text".into(),
            mode: "out".into(),
            default: None,
        });
        assert_eq!(routine.signature(), "touch(integer)");
    }
}
