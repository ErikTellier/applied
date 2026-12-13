// edit_database's operations on sequences, functions and a table's parts
// (docs/specs/database-routines.md, item 25), and their part of read_whiteboard's view (item 26).
// A child of database.rs: it works on the same call's objects (its `Object` and `Def`), so an
// operation here and one there in the same call see each other's work, and the call still writes
// each brick once. The cascades a rename or a delete makes (a function's triggers, a sequence's
// defaults and owner) are made here, called by the parent's own `rename` and `remove`.

use serde_json::{Map, Value, json};

use super::super::board::{Placer, color_named};
use super::super::{Region, ToolError, refuse, text_arg};
use super::{
    Def, Object, color_name, find_any, find_table, name_arg, one_word, optional_text, table_arg,
};
use crate::diagram_rules::model::TableDef;
use crate::diagram_rules::routines::{
    COMMANDS, EVENTS, LEVELS, METHODS, MODES, PartitionDef, PartitionPart, PolicyDef, RoutineArg,
    RoutineDef, SequenceDef, TIMINGS, TriggerDef, VOLATILITIES, nextval_of,
};

/// The operations this module takes.
pub const OPS: [&str; 11] = [
    "add_sequence",
    "update_sequence",
    "add_function",
    "update_function",
    "add_trigger",
    "update_trigger",
    "partition",
    "add_partition",
    "row_security",
    "add_policy",
    "update_policy",
];

/// The kinds `rename` and `remove` take beside their target.
pub const KINDS: [&str; 5] = ["sequence", "function", "trigger", "partition", "policy"];

// A sequence's and a function's colours when none is given: Grey, Orange
const SEQUENCE_COLOR: u8 = 1;
const ROUTINE_COLOR: u8 = 5;

// A body's longest text
const MAX_BODY: usize = 20_000;

// A text from a list of words, lower case, its underscores as spaces (`instead_of`)
fn word_in(args: &Value, name: &str, list: &[&str]) -> Result<Option<String>, ToolError> {
    match text_arg(args, name)? {
        None => Ok(None),
        Some(text) => {
            let word = text.trim().to_lowercase().replace('_', " ");

            if list.contains(&word.as_str()) {
                Ok(Some(word))
            } else {
                refuse(format!("{name}: one of {}", list.join(", ")))
            }
        }
    }
}

fn flag(args: &Value, name: &str) -> Result<Option<bool>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => refuse(format!("{name}: true or false")),
    }
}

// An integer given as a number or a text of digits, as a string; Null clears it
fn integer(args: &Value, name: &str) -> Result<Option<Option<String>>, ToolError> {
    match args.get(name) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::Number(number)) if number.is_i64() || number.is_u64() => {
            Ok(Some(Some(number.to_string())))
        }
        Some(Value::String(text)) => {
            let trimmed = text.trim();
            let body = trimmed.strip_prefix(['+', '-']).unwrap_or(trimmed);

            if !body.is_empty() && body.bytes().all(|b| b.is_ascii_digit()) {
                Ok(Some(Some(trimmed.to_owned())))
            } else {
                refuse(format!("{name}: an integer"))
            }
        }
        Some(_) => refuse(format!("{name}: an integer")),
    }
}

fn names_list(args: &Value, name: &str) -> Result<Option<Vec<String>>, ToolError> {
    match args.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(list)) => list
            .iter()
            .map(|item| match item {
                Value::String(text) => Ok(text.trim().to_owned()),
                _ => refuse(format!("{name}: a list of names")),
            })
            .collect::<Result<Vec<_>, _>>()
            .map(Some),
        Some(_) => refuse(format!("{name}: a list of names")),
    }
}

// A body: any text up to MAX_BODY characters, kept as written (its end trimmed)
fn body_arg(args: &Value) -> Result<Option<String>, ToolError> {
    match args.get("body") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(String::new())),
        Some(Value::String(text)) if text.chars().count() <= MAX_BODY => {
            Ok(Some(text.trim_end().to_owned()))
        }
        Some(_) => refuse(format!("body: a text of {MAX_BODY} characters at most")),
    }
}

// A type argument: one line of 100 characters at most
fn type_text(text: &str, name: &str) -> Result<String, ToolError> {
    let kind = text.trim();

    if kind.chars().count() > 100 || kind.contains('\n') {
        return refuse(format!("{name}: a type, as text or numeric(10,2)"));
    }

    Ok(kind.to_owned())
}

// The function an object is, by name and, when overloaded, by `signature`
fn find_routine(objects: &[Object], args: &Value) -> Result<usize, ToolError> {
    let name = name_arg(args, "name")?;
    let found: Vec<usize> = objects
        .iter()
        .enumerate()
        .filter(|(_, object)| {
            !object.removed
                && matches!(&object.def, Def::Routine(r) if r.name.eq_ignore_ascii_case(&name))
        })
        .map(|(index, _)| index)
        .collect();

    match found.as_slice() {
        [] => refuse(format!("There is no function named {name}.")),
        [one] => Ok(*one),
        many => {
            let Some(signature) = text_arg(args, "signature")? else {
                return refuse(format!(
                    "{name} is overloaded: give its signature, as {name}(integer,text)."
                ));
            };
            let wanted = signature.replace(' ', "").to_lowercase();
            many.iter()
                .copied()
                .find(|&index| match &objects[index].def {
                    Def::Routine(routine) => routine.signature().replace(' ', "") == wanted,
                    _ => false,
                })
                .ok_or_else(|| ToolError(format!("There is no function {signature}.")))
        }
    }
}

fn find_sequence(objects: &[Object], name: &str) -> Result<usize, ToolError> {
    find_any(objects, name)
        .filter(|&index| matches!(objects[index].def, Def::Sequence(_)))
        .ok_or_else(|| ToolError(format!("There is no sequence named {name}.")))
}

// A sequence's fields from an operation, over a definition
fn sequence_fields(
    args: &Value,
    objects: &[Object],
    mut sequence: SequenceDef,
) -> Result<SequenceDef, ToolError> {
    if let Some(kind) = text_arg(args, "type")? {
        sequence.kind = Some(type_text(&kind, "type")?).filter(|kind| !kind.is_empty());
    }

    for (name, field) in [
        ("start", &mut sequence.start),
        ("increment", &mut sequence.increment),
        ("min", &mut sequence.min),
        ("max", &mut sequence.max),
        ("cache", &mut sequence.cache),
    ] {
        if let Some(value) = integer(args, name)? {
            *field = value;
        }
    }

    if let Some(cycle) = flag(args, "cycle")? {
        sequence.cycle = cycle;
    }

    match args.get("owned_by") {
        None => {}
        Some(Value::Null) => sequence.owner = None,
        Some(_) => {
            let text = text_arg(args, "owned_by")?.unwrap_or_default();
            let Some((table, column)) = text.split_once('.') else {
                return refuse("owned_by: \"table.column\", or null");
            };
            let at = find_table(objects, table)
                .ok_or_else(|| ToolError(format!("There is no table named {table}.")))?;
            let def = objects[at].table().expect("a table");
            let (_, found) = def
                .column_named(column)
                .ok_or_else(|| ToolError(format!("{} has no column {column}.", def.name)))?;
            sequence.owner = Some((def.name.clone(), found.name.clone()));
        }
    }

    if args.get("note").is_some() {
        sequence.note = optional_text(args, "note")?;
    }

    Ok(sequence)
}

// A function's fields from an operation, over a definition
fn routine_fields(args: &Value, mut routine: RoutineDef) -> Result<RoutineDef, ToolError> {
    if let Some(kind) = word_in(args, "kind", &["function", "procedure"])? {
        routine.kind = kind;
    }

    if let Some(list) = args.get("args") {
        let Some(list) = list.as_array() else {
            return refuse("args: a list of { name, type, mode?, default? }");
        };

        routine.args = list
            .iter()
            .enumerate()
            .map(|(index, item)| {
                let at = |error: ToolError| ToolError(format!("args[{index}]: {}", error.0));
                let name = match text_arg(item, "name").map_err(at)? {
                    Some(name) if !name.trim().is_empty() => one_word(&name, "name").map_err(at)?,
                    _ => String::new(),
                };

                Ok(RoutineArg {
                    name,
                    kind: type_text(
                        &text_arg(item, "type").map_err(at)?.unwrap_or_default(),
                        "type",
                    )
                    .map_err(at)?,
                    mode: word_in(item, "mode", &MODES)
                        .map_err(at)?
                        .unwrap_or_else(|| "in".into()),
                    default: optional_text(item, "default").map_err(at)?,
                })
            })
            .collect::<Result<_, ToolError>>()?;
    }

    if args.get("returns").is_some() {
        routine.returns = text_arg(args, "returns")?
            .map(|text| type_text(&text, "returns"))
            .transpose()?
            .filter(|text| !text.is_empty());
    }

    if routine.kind == "procedure" {
        routine.returns = None;
    } else if routine.returns.is_none() {
        routine.returns = Some("void".into());
    }

    if let Some(language) = text_arg(args, "language")? {
        routine.language = one_word(&language, "language")?.to_lowercase();
    }

    if args.get("volatility").is_some() {
        routine.volatility = word_in(args, "volatility", &VOLATILITIES)?;
    }

    if let Some(definer) = flag(args, "security_definer")? {
        routine.definer = definer;
    }

    if let Some(body) = body_arg(args)? {
        routine.body = body;
    }

    if args.get("note").is_some() {
        routine.note = optional_text(args, "note")?;
    }

    Ok(routine)
}

// Columns' ids from their names in a table
fn column_ids(table: &TableDef, names: &[String], what: &str) -> Result<Vec<u32>, ToolError> {
    names
        .iter()
        .map(|name| {
            table
                .column_named(name)
                .map(|(_, column)| column.id)
                .ok_or_else(|| ToolError(format!("{what}: {} has no column {name}.", table.name)))
        })
        .collect()
}

// A trigger's fields from an operation, over a definition
fn trigger_fields(
    args: &Value,
    table: &TableDef,
    mut trigger: TriggerDef,
) -> Result<TriggerDef, ToolError> {
    if let Some(timing) = word_in(args, "timing", &TIMINGS)? {
        trigger.timing = timing;
    }

    if let Some(events) = names_list(args, "events")? {
        let events: Vec<String> = events.iter().map(|e| e.to_lowercase()).collect();

        if let Some(bad) = events.iter().find(|e| !EVENTS.contains(&e.as_str())) {
            return refuse(format!("events: {bad} is not one of {}", EVENTS.join(", ")));
        }

        trigger.events = EVENTS
            .iter()
            .filter(|event| events.iter().any(|e| e == *event))
            .map(|event| (*event).to_owned())
            .collect();
    }

    if let Some(columns) = names_list(args, "update_of")? {
        trigger.of = column_ids(table, &columns, "update_of")?;
    }

    if !trigger.events.iter().any(|event| event == "update") {
        trigger.of.clear();
    }

    if let Some(level) = word_in(args, "level", &LEVELS)? {
        trigger.level = level;
    }

    if let Some(function) = text_arg(args, "function")? {
        trigger.function = one_word(&function, "function")?;
    }

    for (name, field) in [
        ("condition", &mut trigger.when),
        ("note", &mut trigger.note),
    ] {
        if args.get(name).is_some() {
            *field = optional_text(args, name)?;
        }
    }

    Ok(trigger)
}

fn policy_fields(args: &Value, mut policy: PolicyDef) -> Result<PolicyDef, ToolError> {
    if let Some(command) = word_in(args, "command", &COMMANDS)? {
        policy.command = command;
    }

    if let Some(restrictive) = flag(args, "restrictive")? {
        policy.restrictive = restrictive;
    }

    if let Some(roles) = names_list(args, "roles")? {
        policy.roles = roles.into_iter().filter(|role| !role.is_empty()).collect();
    }

    for (name, field) in [
        ("using", &mut policy.using),
        ("check", &mut policy.check),
        ("note", &mut policy.note),
    ] {
        if args.get(name).is_some() {
            *field = optional_text(args, name)?;
        }
    }

    Ok(policy)
}

// A partition from an operation's object, by its table's method
fn partition_of(item: &Value, method: &str) -> Result<PartitionPart, ToolError> {
    let name = name_arg(item, "name")?;

    if flag(item, "default")? == Some(true) {
        return Ok(PartitionPart {
            name,
            default: true,
            bounds: Vec::new(),
        });
    }

    let text = |key: &str| -> Result<String, ToolError> {
        match item.get(key) {
            Some(Value::String(text)) => Ok(text.trim().to_owned()),
            Some(Value::Number(number)) => Ok(number.to_string()),
            _ => refuse(format!("{key}: missing, for a {method} partition")),
        }
    };
    let bounds = match method {
        "range" => vec![text("from")?, text("to")?],
        "list" => match item.get("values") {
            Some(Value::Array(values)) => values
                .iter()
                .map(|value| match value {
                    Value::String(text) => Ok(text.trim().to_owned()),
                    Value::Number(number) => Ok(number.to_string()),
                    _ => refuse("values: texts or numbers"),
                })
                .collect::<Result<_, _>>()?,
            _ => return refuse("values: the list's values, for a list partition"),
        },
        _ => vec![text("modulus")?, text("remainder")?],
    };

    Ok(PartitionPart {
        name,
        default: false,
        bounds,
    })
}

// The index of a table's trigger or policy named in an operation
fn part_index<T>(
    list: &[T],
    name_of: impl Fn(&T) -> &str,
    name: &str,
    what: &str,
    table: &str,
) -> Result<usize, ToolError> {
    list.iter()
        .position(|item| name_of(item).eq_ignore_ascii_case(name))
        .ok_or_else(|| ToolError(format!("{table} has no {what} named {name}.")))
}

/// apply
///
/// Args:    op: the operation's name (one of OPS, or `rename` / `remove` with a `kind`);
///          operation: its arguments; region, placer: where new blocks go; objects: the call's
/// Returns: the operation applied to the call's objects, or why it cannot be
pub fn apply(
    op: &str,
    operation: &Value,
    region: &Region,
    placer: &mut Placer,
    objects: &mut Vec<Object>,
) -> Result<(), ToolError> {
    match op {
        "add_sequence" | "add_function" => {
            let name = name_arg(operation, "name")?;
            let sequence = op == "add_sequence";

            if sequence && find_any(objects, &name).is_some() {
                return refuse(format!("The name {name} is taken."));
            }

            let def = if sequence {
                Def::Sequence(sequence_fields(
                    operation,
                    objects,
                    SequenceDef {
                        name,
                        start: Some("1".into()),
                        increment: Some("1".into()),
                        ..SequenceDef::default()
                    },
                )?)
            } else {
                let routine = routine_fields(operation, RoutineDef::new(&name, "void"))?;
                let signature = routine.signature();

                if objects.iter().any(|object| {
                    !object.removed
                        && matches!(&object.def, Def::Routine(other) if other.signature() == signature)
                }) {
                    return refuse(format!("There is already a function {signature}."));
                }

                Def::Routine(routine)
            };
            let color = match text_arg(operation, "color")? {
                Some(color) => color_named(&color)?,
                None if sequence => SEQUENCE_COLOR,
                None => ROUTINE_COLOR,
            };
            let mut object = Object {
                def,
                id: None,
                reference: None,
                bounds: (0.0, 0.0, 0.0, 0.0),
                color,
                changed: true,
                removed: false,
            };
            object.fit();
            let (x, y) = match (
                operation.get("x").and_then(Value::as_f64),
                operation.get("y").and_then(Value::as_f64),
            ) {
                (Some(x), Some(y)) => (region.origin.0 + x, region.origin.1 + y),
                _ => placer.next(object.bounds.2),
            };
            object.bounds.0 = x;
            object.bounds.1 = y;
            objects.push(object);
        }
        "update_sequence" => {
            let at = find_sequence(objects, &name_arg(operation, "name")?)?;
            let Def::Sequence(sequence) = &objects[at].def else {
                unreachable!("find_sequence gives a sequence");
            };
            let next = sequence_fields(operation, objects, sequence.clone())?;
            objects[at].def = Def::Sequence(next);
            objects[at].changed = true;
        }
        "update_function" => {
            let at = find_routine(objects, operation)?;
            let Def::Routine(routine) = &objects[at].def else {
                unreachable!("find_routine gives a routine");
            };
            let next = routine_fields(operation, routine.clone())?;
            objects[at].def = Def::Routine(next);
            objects[at].changed = true;
        }
        "add_trigger" | "update_trigger" | "add_policy" | "update_policy" | "partition"
        | "add_partition" | "row_security" => {
            let at = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at].def else {
                unreachable!("table_arg gives a table");
            };
            table_part(op, operation, table)?;
            objects[at].changed = true;
        }
        _ => return refuse(format!("op: \"{op}\" is not one of {}", OPS.join(", "))),
    }

    Ok(())
}

// A table's part added or changed
fn table_part(op: &str, operation: &Value, table: &mut TableDef) -> Result<(), ToolError> {
    let tname = table.name.clone();

    match op {
        "add_trigger" => {
            let name = name_arg(operation, "name")?;

            if table
                .parts
                .triggers
                .iter()
                .any(|t| t.name.eq_ignore_ascii_case(&name))
            {
                return refuse(format!("{tname} has a trigger {name} already."));
            }

            let blank = TriggerDef {
                id: table.next,
                name,
                timing: "before".into(),
                events: vec!["update".into()],
                of: Vec::new(),
                level: "row".into(),
                function: String::new(),
                when: None,
                note: None,
            };
            let trigger = trigger_fields(operation, table, blank)?;
            table.next += 1;
            table.parts.triggers.push(trigger);
        }
        "update_trigger" => {
            let name = name_arg(operation, "name")?;
            let index = part_index(&table.parts.triggers, |t| &t.name, &name, "trigger", &tname)?;
            let trigger = trigger_fields(operation, table, table.parts.triggers[index].clone())?;
            table.parts.triggers[index] = trigger;
        }
        "add_policy" => {
            let name = name_arg(operation, "name")?;

            if table
                .parts
                .policies
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(&name))
            {
                return refuse(format!("{tname} has a policy {name} already."));
            }

            let blank = PolicyDef {
                id: table.next,
                name,
                command: "all".into(),
                restrictive: false,
                roles: Vec::new(),
                using: None,
                check: None,
                note: None,
            };
            let policy = policy_fields(operation, blank)?;
            table.next += 1;
            table.parts.policies.push(policy);
        }
        "update_policy" => {
            let name = name_arg(operation, "name")?;
            let index = part_index(&table.parts.policies, |p| &p.name, &name, "policy", &tname)?;
            table.parts.policies[index] =
                policy_fields(operation, table.parts.policies[index].clone())?;
        }
        "row_security" => {
            table.parts.rls = match word_in(operation, "mode", &["off", "enabled", "forced"])? {
                None => return refuse("mode: off, enabled or forced"),
                Some(mode) if mode == "off" => None,
                Some(mode) => Some(mode),
            };
        }
        "partition" => {
            if operation.get("method") == Some(&Value::Null) {
                table.parts.partition = None;
                return Ok(());
            }

            let Some(method) = word_in(operation, "method", &METHODS)? else {
                return refuse("method: range, list or hash; null removes the partitioning");
            };
            let expression = optional_text(operation, "expression")?;
            let key = match names_list(operation, "key")? {
                Some(columns) => column_ids(table, &columns, "key")?,
                None if expression.is_some() => Vec::new(),
                None => return refuse("key: the key's columns' names, or an expression"),
            };
            let parts = match operation.get("partitions") {
                None | Some(Value::Null) => Vec::new(),
                Some(Value::Array(list)) => list
                    .iter()
                    .enumerate()
                    .map(|(index, item)| {
                        partition_of(item, &method)
                            .map_err(|error| ToolError(format!("partitions[{index}]: {}", error.0)))
                    })
                    .collect::<Result<_, _>>()?,
                Some(_) => return refuse("partitions: a list of { name, bounds… }"),
            };
            table.parts.partition = Some(PartitionDef {
                method,
                key,
                expression,
                parts,
            });
        }
        "add_partition" => {
            let Some(partition) = table.parts.partition.as_mut() else {
                return refuse(format!(
                    "{tname} is not partitioned: use the operation partition first."
                ));
            };
            let part = partition_of(operation, &partition.method.clone())?;

            if partition
                .parts
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(&part.name))
            {
                return refuse(format!("{tname} has a partition {} already.", part.name));
            }

            partition.parts.push(part);
        }
        _ => unreachable!("apply sends only these"),
    }

    Ok(())
}

/// rename_kind
///
/// Args:    operation: a `rename` with a `kind`; objects: the call's
/// Returns: the sequence, function, trigger, partition or policy renamed, what refers to it
///          following
pub fn rename_kind(operation: &Value, objects: &mut [Object]) -> Result<(), ToolError> {
    let kind = word_in(operation, "kind", &KINDS)?.unwrap_or_default();
    let to = name_arg(operation, "to")?;

    match kind.as_str() {
        "sequence" => {
            let at = find_sequence(objects, &name_arg(operation, "name")?)?;

            if find_any(objects, &to).is_some_and(|other| other != at) {
                return refuse(format!("The name {to} is taken."));
            }

            let before = objects[at].name().to_owned();
            if let Def::Sequence(sequence) = &mut objects[at].def {
                sequence.name = to;
            }
            objects[at].changed = true;
            follow_rename(objects, at, &before);
        }
        "function" => {
            let at = find_routine(objects, operation)?;
            let before = objects[at].name().to_owned();
            if let Def::Routine(routine) = &mut objects[at].def {
                routine.name = to;
            }
            objects[at].changed = true;
            follow_rename(objects, at, &before);
        }
        _ => {
            let at = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at].def else {
                unreachable!("table_arg gives a table");
            };
            let name = name_arg(operation, "name")?;
            let tname = table.name.clone();
            let parts = &mut table.parts;

            match kind.as_str() {
                "trigger" => {
                    let i = part_index(&parts.triggers, |t| &t.name, &name, "trigger", &tname)?;
                    parts.triggers[i].name = to;
                }
                "policy" => {
                    let i = part_index(&parts.policies, |p| &p.name, &name, "policy", &tname)?;
                    parts.policies[i].name = to;
                }
                _ => {
                    let Some(partition) = parts.partition.as_mut() else {
                        return refuse(format!("{tname} is not partitioned."));
                    };
                    let i = part_index(&partition.parts, |p| &p.name, &name, "partition", &tname)?;
                    partition.parts[i].name = to;
                }
            }

            objects[at].changed = true;
        }
    }

    Ok(())
}

/// remove_kind
///
/// Args:    operation: a `remove` with a `kind`; objects: the call's
/// Returns: the sequence or function removed (its triggers left, marked by the rules), or the
///          table's trigger, policy or partition taken out of it
pub fn remove_kind(operation: &Value, objects: &mut [Object]) -> Result<(), ToolError> {
    let kind = word_in(operation, "kind", &KINDS)?.unwrap_or_default();

    match kind.as_str() {
        "sequence" => {
            let at = find_sequence(objects, &name_arg(operation, "name")?)?;
            objects[at].removed = true;
        }
        "function" => {
            let at = find_routine(objects, operation)?;
            objects[at].removed = true;
        }
        _ => {
            let at = table_arg(objects, operation, "table")?;
            let Def::Table(table) = &mut objects[at].def else {
                unreachable!("table_arg gives a table");
            };
            let name = name_arg(operation, "name")?;
            let tname = table.name.clone();
            let parts = &mut table.parts;

            match kind.as_str() {
                "trigger" => {
                    let i = part_index(&parts.triggers, |t| &t.name, &name, "trigger", &tname)?;
                    parts.triggers.remove(i);
                }
                "policy" => {
                    let i = part_index(&parts.policies, |p| &p.name, &name, "policy", &tname)?;
                    parts.policies.remove(i);
                }
                _ => {
                    let Some(partition) = parts.partition.as_mut() else {
                        return refuse(format!("{tname} is not partitioned."));
                    };
                    let i = part_index(&partition.parts, |p| &p.name, &name, "partition", &tname)?;
                    partition.parts.remove(i);
                }
            }

            objects[at].changed = true;
        }
    }

    Ok(())
}

/// follow_rename
///
/// Args:    objects: the call's; at: the object renamed; before: its name before
/// Purpose: what refers to it by name follows, as the front does: a function's triggers, a
///          sequence's columns' `nextval` defaults, a table's sequences' owner
pub fn follow_rename(objects: &mut [Object], at: usize, before: &str) {
    let after = objects[at].name().to_owned();

    if after == before {
        return;
    }

    match objects[at].def.clone() {
        Def::Routine(_) => {
            for object in objects.iter_mut() {
                if let Def::Table(table) = &mut object.def {
                    for trigger in table
                        .parts
                        .triggers
                        .iter_mut()
                        .filter(|t| t.function == before)
                    {
                        trigger.function.clone_from(&after);
                        object.changed = true;
                    }
                }
            }
        }
        Def::Sequence(_) => {
            for object in objects.iter_mut() {
                if let Def::Table(table) = &mut object.def {
                    for column in table.columns.iter_mut().filter(|c| {
                        c.default
                            .as_deref()
                            .and_then(nextval_of)
                            .is_some_and(|called| called == before)
                    }) {
                        column.default = Some(format!("nextval('{after}')"));
                        object.changed = true;
                    }
                }
            }
        }
        Def::Table(_) => {
            for object in objects.iter_mut() {
                if let Def::Sequence(sequence) = &mut object.def
                    && let Some((table, _)) = &mut sequence.owner
                    && table == before
                {
                    table.clone_from(&after);
                    object.changed = true;
                }
            }
        }
        Def::Enum(_) | Def::View(_) => {}
    }
}

/// follow_column_rename
///
/// Args:    objects: the call's; table: the table's name; before, after: the column's names
/// Purpose: the sequences it owns follow its new name
pub fn follow_column_rename(objects: &mut [Object], table: &str, before: &str, after: &str) {
    for object in objects.iter_mut() {
        if let Def::Sequence(sequence) = &mut object.def
            && let Some((owner, column)) = &mut sequence.owner
            && owner == table
            && column == before
        {
            *column = after.to_owned();
            object.changed = true;
        }
    }
}

/// drop_owned
///
/// Args:    objects: the call's; table: a table's name; column: a column removed (None: the
///          whole table)
/// Purpose: the sequences they own removed with them, as PostgreSQL drops an owned sequence
pub fn drop_owned(objects: &mut [Object], table: &str, column: Option<&str>) {
    for object in objects.iter_mut() {
        if let Def::Sequence(sequence) = &object.def
            && let Some((owner, owned)) = &sequence.owner
            && owner == table
            && column.is_none_or(|column| column == owned)
        {
            object.removed = true;
        }
    }
}

/// prune_column
///
/// Args:    table: a definition; id: a column removed from it
/// Purpose: the column taken out of its triggers' `UPDATE OF` and its partition key
pub fn prune_column(table: &mut TableDef, id: u32) {
    for trigger in &mut table.parts.triggers {
        trigger.of.retain(|other| *other != id);
    }

    if let Some(partition) = &mut table.parts.partition {
        partition.key.retain(|other| *other != id);
    }
}

/// table_parts_view
///
/// Args:    view: a table's view in read_whiteboard; table: its definition
/// Purpose: its triggers, partitioning, row security and policies added, each only when it has
///          some, in edit_database's words (columns by name)
pub fn table_parts_view(view: &mut Map<String, Value>, table: &TableDef) {
    let parts = &table.parts;
    let names = |ids: &[u32]| -> Vec<String> {
        ids.iter()
            .filter_map(|id| table.column(*id).map(|(_, c)| c.name.clone()))
            .collect()
    };

    if !parts.triggers.is_empty() {
        let triggers: Vec<Value> = parts
            .triggers
            .iter()
            .map(|trigger| {
                json!({
                    "name": trigger.name,
                    "timing": trigger.timing,
                    "events": trigger.events,
                    "update_of": names(&trigger.of),
                    "level": trigger.level,
                    "function": trigger.function,
                    "condition": trigger.when,
                    "note": trigger.note,
                })
            })
            .collect();
        view.insert("triggers".into(), Value::Array(triggers));
    }

    if let Some(partition) = &parts.partition {
        let list: Vec<Value> = partition
            .parts
            .iter()
            .map(|part| {
                if part.default {
                    return json!({ "name": part.name, "default": true });
                }

                match partition.method.as_str() {
                    "range" => json!({
                        "name": part.name,
                        "from": part.bounds.first(),
                        "to": part.bounds.get(1),
                    }),
                    "list" => json!({ "name": part.name, "values": part.bounds }),
                    _ => json!({
                        "name": part.name,
                        "modulus": part.bounds.first(),
                        "remainder": part.bounds.get(1),
                    }),
                }
            })
            .collect();
        view.insert(
            "partitioning".into(),
            json!({
                "method": partition.method,
                "columns": names(&partition.key),
                "expression": partition.expression,
                "partitions": list,
            }),
        );
    }

    if parts.rls.is_some() || !parts.policies.is_empty() {
        view.insert(
            "row_security".into(),
            json!(parts.rls.as_deref().unwrap_or("off")),
        );
    }

    if !parts.policies.is_empty() {
        let policies: Vec<Value> = parts
            .policies
            .iter()
            .map(|policy| {
                json!({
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
        view.insert("policies".into(), Value::Array(policies));
    }
}

/// object_view
///
/// Args:    object: a sequence or a function of the call's
/// Returns: its view in read_whiteboard, without its box (the parent adds it); None for another
pub fn object_view(object: &Object) -> Option<Value> {
    let id = object.id.unwrap_or_default();

    match &object.def {
        Def::Sequence(sequence) => Some(json!({
            "id": id,
            "name": sequence.name,
            "type": sequence.kind,
            "start": sequence.start,
            "increment": sequence.increment,
            "min": sequence.min,
            "max": sequence.max,
            "cache": sequence.cache,
            "cycle": sequence.cycle,
            "owned_by": sequence.owner.as_ref().map(|(t, c)| format!("{t}.{c}")),
            "note": sequence.note,
            "color": color_name(object.color),
        })),
        Def::Routine(routine) => Some(json!({
            "id": id,
            "kind": routine.kind,
            "name": routine.name,
            "args": routine
                .args
                .iter()
                .map(|arg| json!({
                    "name": arg.name, "type": arg.kind, "mode": arg.mode, "default": arg.default,
                }))
                .collect::<Vec<_>>(),
            "returns": routine.returns,
            "language": routine.language,
            "volatility": routine.volatility,
            "security_definer": routine.definer,
            "body": routine.body,
            "note": routine.note,
            "color": color_name(object.color),
        })),
        _ => None,
    }
}
