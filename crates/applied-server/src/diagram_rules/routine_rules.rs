// The rules of a Database page's sequences, functions, triggers, partitioning and row security
// (docs/specs/database-routines.md, items 20 to 24). They only say what cannot be created as
// written or what refers to nothing; design advice is the design checks' spec. Expressions,
// conditions and bodies are text and never parsed. A problem about a table's part marks the
// table's brick (its footer's badge sits in it); one about a sequence or a function marks its
// block. As everywhere, a problem never refuses an edit.

use std::collections::HashMap;

use applied_contracts::change::BrickFields;

use super::columns::{SQL_TYPES, base_type};
use super::database::{Enumeration, Table};
use super::routines::{
    ROLE_ROUTINE, ROLE_SEQUENCE, RoutineDef, SequenceDef, nextval_of, read_routine, read_sequence,
};
use super::{Problem, Severity};

/// Sequence
///
/// Usage:  a sequence as the rules read it: its brick's id and its definition.
#[derive(Clone, Debug)]
pub struct Sequence {
    pub id: i64,
    pub def: SequenceDef,
}

/// Routine
///
/// Usage:  a function or a procedure as the rules read it: its brick's id and its definition.
#[derive(Clone, Debug)]
pub struct Routine {
    pub id: i64,
    pub def: RoutineDef,
}

/// sequences_of
///
/// Args:    bricks: a page's bricks with a role
/// Returns: its sequences, each read from its text (an empty one when it is not a definition)
pub fn sequences_of(bricks: &[(i64, BrickFields)]) -> Vec<Sequence> {
    bricks
        .iter()
        .filter(|(_, brick)| brick.role == ROLE_SEQUENCE)
        .map(|(id, brick)| Sequence {
            id: *id,
            def: read_sequence(&brick.text).unwrap_or_default(),
        })
        .collect()
}

/// routines_of
///
/// Args:    bricks: a page's bricks with a role
/// Returns: its functions and procedures, each read from its text
pub fn routines_of(bricks: &[(i64, BrickFields)]) -> Vec<Routine> {
    bricks
        .iter()
        .filter(|(_, brick)| brick.role == ROLE_ROUTINE)
        .map(|(id, brick)| Routine {
            id: *id,
            def: read_routine(&brick.text).unwrap_or_else(|| RoutineDef::new("", "void")),
        })
        .collect()
}

// The range of a sequence's data type
fn range_of(kind: Option<&str>) -> (i128, i128) {
    match kind.map(str::to_lowercase).as_deref() {
        Some("smallint") => (i128::from(i16::MIN), i128::from(i16::MAX)),
        Some("integer" | "int" | "int4") => (i128::from(i32::MIN), i128::from(i32::MAX)),
        _ => (i128::from(i64::MIN), i128::from(i64::MAX)),
    }
}

fn is_integer_type(kind: &str) -> bool {
    matches!(
        base_type(kind).as_str(),
        "smallint"
            | "integer"
            | "int"
            | "int2"
            | "int4"
            | "int8"
            | "bigint"
            | "tinyint"
            | "mediumint"
            | "serial"
            | "bigserial"
            | "smallserial"
    )
}

// Whether a type a function names is known: an SQL type, an enum or a table of the page (a row
// type), or one of the pseudo-types a function may take or return
fn known_routine_type(kind: &str, names: &[String]) -> bool {
    let lower = kind.trim().to_lowercase();
    let inner = lower.strip_prefix("setof ").unwrap_or(&lower).trim();

    if inner.starts_with("table(") || inner.starts_with("table (") {
        return true;
    }

    let base = base_type(inner);
    matches!(
        base.as_str(),
        "void" | "trigger" | "record" | "anyelement" | "event_trigger"
    ) || SQL_TYPES.contains(&base.as_str())
        || names.contains(&base)
}

// A name's claim in the shared namespace: the brick, what it is, the name as written
type Claim<'a> = (i64, &'a str, &'a str);

/// problems
///
/// Args:    bricks: a page's bricks with a role; tables, enums: as database.rs read them
/// Returns: the problems of items 20 to 24
pub fn problems(
    bricks: &[(i64, BrickFields)],
    tables: &[Table],
    enums: &[Enumeration],
) -> Vec<Problem> {
    let sequences = sequences_of(bricks);
    let routines = routines_of(bricks);
    let mut problems = Vec::new();
    let mark = |severity, message: String, bricks: Vec<i64>| Problem {
        severity,
        message,
        bricks,
        arrows: Vec::new(),
        columns: Vec::new(),
    };

    // Names: a sequence or a partition shares the tables' and enums' space
    let mut names: HashMap<String, Vec<Claim>> = HashMap::new();
    let mut add_name = |id: i64, name: &str, what: &'static str| {
        if !name.is_empty() {
            names
                .entry(name.to_lowercase())
                .or_default()
                .push((id, what, ""));
        }
    };

    for table in tables {
        add_name(table.id, &table.def.name, "table");

        if let Some(partition) = &table.def.parts.partition {
            for part in &partition.parts {
                add_name(table.id, &part.name, "partition");
            }
        }
    }

    for item in enums {
        add_name(item.id, &item.def.name, "enum");
    }

    for sequence in &sequences {
        add_name(sequence.id, &sequence.def.name, "sequence");
    }

    let mut clashes: Vec<(&String, &Vec<Claim>)> = names
        .iter()
        .filter(|(_, list)| {
            list.len() > 1
                && list
                    .iter()
                    .any(|(_, what, _)| *what == "sequence" || *what == "partition")
        })
        .collect();
    clashes.sort_by_key(|(name, _)| (*name).clone());

    for (name, list) in clashes {
        let mut ids: Vec<i64> = list.iter().map(|(id, _, _)| *id).collect();
        ids.dedup();
        let mut whats: Vec<&str> = list.iter().map(|(_, what, _)| *what).collect();
        whats.sort_unstable();
        problems.push(mark(
            Severity::Error,
            format!("The name {name} is taken twice ({})", whats.join(", ")),
            ids,
        ));
    }

    let table_named = |name: &str| {
        tables
            .iter()
            .find(|table| table.def.name.eq_ignore_ascii_case(name))
    };

    // Sequences (item 20)
    for sequence in &sequences {
        let def = &sequence.def;
        let name = if def.name.is_empty() {
            "A sequence"
        } else {
            &def.name
        };
        let on = |severity, message: String| mark(severity, message, vec![sequence.id]);

        if let Some((table, column)) = &def.owner {
            match table_named(table).and_then(|t| t.def.column_named(column).map(|c| (t, c))) {
                None => problems.push(on(
                    Severity::Error,
                    format!("{name} is owned by {table}.{column}, which does not exist"),
                )),
                Some((_, (_, owner)))
                    if !owner.kind.is_empty() && !is_integer_type(&owner.kind) =>
                {
                    problems.push(on(
                        Severity::Warning,
                        format!("{name} is owned by {table}.{column}, which is not an integer"),
                    ));
                }
                Some(_) => {}
            }
        }

        let (low, high) = range_of(def.kind.as_deref());
        let value = |text: &Option<String>| text.as_ref().map(|t| t.parse::<i128>().ok());
        let mut out_of_range = false;

        for (label, text) in [
            ("start", &def.start),
            ("increment", &def.increment),
            ("minimum", &def.min),
            ("maximum", &def.max),
            ("cache", &def.cache),
        ] {
            if let Some(Some(n)) = value(text)
                && (n < low || n > high)
            {
                out_of_range = true;
                problems.push(on(
                    Severity::Error,
                    format!("The {label} of {name} is outside its type"),
                ));
            }
        }

        if out_of_range {
            continue;
        }

        let increment = value(&def.increment).flatten().unwrap_or(1);
        let min = value(&def.min).flatten();
        let max = value(&def.max).flatten();

        if increment == 0 {
            problems.push(on(Severity::Error, format!("{name} has an increment of 0")));
        }

        if let (Some(min), Some(max)) = (min, max)
            && min > max
        {
            problems.push(on(
                Severity::Error,
                format!("{name} has its minimum above its maximum"),
            ));
        }

        if let Some(start) = value(&def.start).flatten()
            && (min.is_some_and(|min| start < min) || max.is_some_and(|max| start > max))
        {
            problems.push(on(
                Severity::Error,
                format!("{name} starts outside its minimum and maximum"),
            ));
        }
    }

    // A column calling nextval of a sequence not on the page (item 20)
    for table in tables {
        for column in &table.def.columns {
            if let Some(called) = column.default.as_deref().and_then(nextval_of)
                && !sequences
                    .iter()
                    .any(|sequence| sequence.def.name.eq_ignore_ascii_case(&called))
            {
                problems.push(Problem {
                    columns: vec![(table.id, column.id)],
                    ..mark(
                        Severity::Warning,
                        format!(
                            "{}.{} calls the sequence {called}, which is not on the page",
                            table.def.name, column.name
                        ),
                        vec![table.id],
                    )
                });
            }
        }
    }

    // Functions (item 21)
    let type_names: Vec<String> = tables
        .iter()
        .map(|table| table.def.name.to_lowercase())
        .chain(enums.iter().map(|item| item.def.name.to_lowercase()))
        .collect();
    let mut signatures: HashMap<String, Vec<i64>> = HashMap::new();

    for routine in &routines {
        let def = &routine.def;
        let name = if def.name.is_empty() {
            "A function"
        } else {
            &def.name
        };
        let on = |severity, message: String| mark(severity, message, vec![routine.id]);

        if !def.name.is_empty() {
            signatures
                .entry(def.signature())
                .or_default()
                .push(routine.id);
        }

        let mut seen: Vec<String> = Vec::new();

        for arg in &def.args {
            if arg.kind.trim().is_empty() {
                problems.push(on(
                    Severity::Error,
                    format!("An argument of {name} has no type"),
                ));
            } else if !known_routine_type(&arg.kind, &type_names) {
                problems.push(on(
                    Severity::Warning,
                    format!("{name} takes {}, which is not a known type", arg.kind),
                ));
            }

            let lower = arg.name.to_lowercase();

            if !lower.is_empty() {
                if seen.contains(&lower) {
                    problems.push(on(
                        Severity::Error,
                        format!("{name} has two arguments named {}", arg.name),
                    ));
                }

                seen.push(lower);
            }
        }

        if let Some(returns) = &def.returns
            && !known_routine_type(returns, &type_names)
        {
            problems.push(on(
                Severity::Warning,
                format!("{name} returns {returns}, which is not a known type"),
            ));
        }

        if def.body.trim().is_empty() {
            problems.push(on(Severity::Warning, format!("{name} has no body")));
        }
    }

    let mut twins: Vec<(&String, &Vec<i64>)> =
        signatures.iter().filter(|(_, ids)| ids.len() > 1).collect();
    twins.sort();

    for (signature, ids) in twins {
        problems.push(mark(
            Severity::Error,
            format!("Two functions are {signature}"),
            ids.clone(),
        ));
    }

    // A table's parts (items 22 to 24)
    for table in tables {
        let parts = &table.def.parts;
        let tname = if table.def.name.is_empty() {
            "A table"
        } else {
            &table.def.name
        };
        let on = |severity, message: String| mark(severity, message, vec![table.id]);
        let mut seen: Vec<String> = Vec::new();

        for trigger in &parts.triggers {
            let label = format!("{tname}.{}", trigger.name);
            let lower = trigger.name.to_lowercase();

            if !lower.is_empty() && seen.contains(&lower) {
                problems.push(on(
                    Severity::Error,
                    format!("{tname} has two triggers named {}", trigger.name),
                ));
            }

            seen.push(lower);

            if trigger.function.is_empty() {
                problems.push(on(Severity::Error, format!("{label} runs no function")));
            } else {
                let called: Vec<&Routine> = routines
                    .iter()
                    .filter(|routine| routine.def.name.eq_ignore_ascii_case(&trigger.function))
                    .collect();

                if called.is_empty() {
                    problems.push(on(
                        Severity::Error,
                        format!("{label} calls {}, which does not exist", trigger.function),
                    ));
                } else if !called.iter().any(|routine| {
                    routine.def.kind == "function"
                        && routine
                            .def
                            .returns
                            .as_deref()
                            .is_some_and(|r| r.trim().eq_ignore_ascii_case("trigger"))
                        && routine.def.args.is_empty()
                }) {
                    problems.push(on(
                        Severity::Error,
                        format!(
                            "{label} calls {}, which is not a trigger function (it must return trigger and take no argument)",
                            trigger.function
                        ),
                    ));
                }
            }

            if trigger.events.is_empty() {
                problems.push(on(Severity::Error, format!("{label} has no event")));
            }

            if trigger.timing == "instead of" {
                problems.push(on(
                    Severity::Error,
                    format!("{label} is instead of, which is for views"),
                ));
            }

            if trigger.level == "row" && trigger.events.iter().any(|event| event == "truncate") {
                problems.push(on(
                    Severity::Error,
                    format!(
                        "{label} fires on truncate for each row: truncate is for each statement"
                    ),
                ));
            }
        }

        if let Some(partition) = &parts.partition {
            if partition.key.is_empty() && partition.expression.is_none() {
                problems.push(on(
                    Severity::Error,
                    format!("The partitioning of {tname} has no key"),
                ));
            }

            if partition.parts.is_empty() {
                problems.push(on(
                    Severity::Warning,
                    format!("{tname} is partitioned but has no partition"),
                ));
            }

            let defaults = partition.parts.iter().filter(|part| part.default).count();

            if defaults > 1 {
                problems.push(on(
                    Severity::Error,
                    format!("{tname} has two default partitions"),
                ));
            }

            if defaults > 0 && partition.method == "hash" {
                problems.push(on(
                    Severity::Error,
                    format!("{tname} is partitioned by hash, which has no default partition"),
                ));
            }

            let mut hash: Option<(u64, Vec<u64>)> = None;

            for part in partition.parts.iter().filter(|part| !part.default) {
                let filled = |n: usize| {
                    part.bounds.len() >= n
                        && part.bounds.iter().take(n).all(|b| !b.trim().is_empty())
                };
                let fits = match partition.method.as_str() {
                    "range" => filled(2),
                    "list" => filled(1),
                    _ => {
                        let numbers: Vec<Option<u64>> = part
                            .bounds
                            .iter()
                            .map(|b| b.trim().parse::<u64>().ok())
                            .collect();

                        match numbers.as_slice() {
                            [Some(modulus), Some(remainder)]
                                if *modulus > 0 && remainder < modulus =>
                            {
                                let entry = hash.get_or_insert((*modulus, Vec::new()));

                                if entry.0 == *modulus {
                                    entry.1.push(*remainder);
                                }

                                true
                            }
                            _ => false,
                        }
                    }
                };

                if !fits {
                    problems.push(on(
                        Severity::Error,
                        format!(
                            "The partition {} of {tname} has bounds that do not fit {}",
                            part.name, partition.method
                        ),
                    ));
                }
            }

            if let Some((modulus, remainders)) = hash
                && modulus <= 1024
                && let Some(missing) = (0..modulus).find(|r| !remainders.contains(r))
            {
                problems.push(on(
                    Severity::Warning,
                    format!("No partition of {tname} takes remainder {missing} of {modulus}"),
                ));
            }

            // A key or a unique column must hold every column of the partition key
            if partition.expression.is_none() && !partition.key.is_empty() {
                let keys: Vec<u32> = table
                    .def
                    .columns
                    .iter()
                    .filter(|column| column.pk)
                    .map(|column| column.id)
                    .collect();
                let missing: Vec<&str> = partition
                    .key
                    .iter()
                    .filter(|id| !keys.is_empty() && !keys.contains(id))
                    .filter_map(|id| table.def.column(*id).map(|(_, c)| c.name.as_str()))
                    .collect();

                if !missing.is_empty() {
                    problems.push(on(
                        Severity::Error,
                        format!(
                            "The primary key of {tname} must include its partition key ({})",
                            missing.join(", ")
                        ),
                    ));
                }

                for column in table.def.columns.iter().filter(|c| c.unique && !c.pk) {
                    if partition.key.iter().any(|id| *id != column.id) {
                        problems.push(Problem {
                            columns: vec![(table.id, column.id)],
                            ..on(
                                Severity::Error,
                                format!(
                                    "{tname}.{} is unique but does not hold the partition key",
                                    column.name
                                ),
                            )
                        });
                    }
                }
            }
        }

        if parts.rls.is_none() && !parts.policies.is_empty() {
            problems.push(on(
                Severity::Warning,
                format!("The policies of {tname} have no effect: row security is off"),
            ));
        }

        if parts.rls.is_some() && parts.policies.is_empty() {
            problems.push(on(
                Severity::Warning,
                format!("{tname} denies every row to all but its owner: it has no policy"),
            ));
        }

        let mut seen: Vec<String> = Vec::new();

        for policy in &parts.policies {
            let lower = policy.name.to_lowercase();

            if !lower.is_empty() && seen.contains(&lower) {
                problems.push(on(
                    Severity::Error,
                    format!("{tname} has two policies named {}", policy.name),
                ));
            }

            seen.push(lower);

            if policy.using.is_none() && policy.check.is_none() {
                problems.push(on(
                    Severity::Warning,
                    format!(
                        "The policy {} of {tname} has neither Using nor With check",
                        policy.name
                    ),
                ));
            }
        }
    }

    problems
}

#[cfg(test)]
mod tests {
    use super::super::database::problems as page_problems;
    use super::super::model::{ColumnDef, new_table_def, write_table};
    use super::super::routines::{
        PartitionDef, PartitionPart, PolicyDef, TriggerDef, write_routine, write_sequence,
    };
    use super::*;

    fn brick(role: u8, text: String) -> BrickFields {
        BrickFields {
            x: 0.0,
            y: 0.0,
            width: 280.0,
            height: 100.0,
            fill: 0,
            color: 2,
            border: 0,
            dashed: false,
            text,
            text_size: 0,
            align: 0,
            shape: 0,
            hand_sized: true,
            points: Vec::new(),
            order: None,
            groups: Vec::new(),
            angle: 0.0,
            locked: false,
            image: String::new(),
            inside: None,
            inside_scale: None,
            layout: None,
            look: None,
            rich: None,
            role,
        }
    }

    fn messages(bricks: &[(i64, BrickFields)]) -> Vec<String> {
        page_problems(bricks, &[])
            .into_iter()
            .map(|problem| problem.message)
            .collect()
    }

    fn trigger(name: &str, function: &str) -> TriggerDef {
        TriggerDef {
            id: 9,
            name: name.into(),
            timing: "before".into(),
            events: vec!["update".into()],
            of: Vec::new(),
            level: "row".into(),
            function: function.into(),
            when: None,
            note: None,
        }
    }

    fn touch() -> RoutineDef {
        RoutineDef {
            body: "BEGIN RETURN NEW; END;".into(),
            ..RoutineDef::new("touch", "trigger")
        }
    }

    #[test]
    fn a_sound_set_has_no_problem() {
        let mut orders = new_table_def("orders");
        orders.parts.triggers.push(trigger("orders_touch", "touch"));
        orders.parts.rls = Some("enabled".into());
        orders.parts.policies.push(PolicyDef {
            id: 10,
            name: "mine".into(),
            command: "select".into(),
            restrictive: false,
            roles: Vec::new(),
            using: Some("true".into()),
            check: None,
            note: None,
        });
        let sequence = SequenceDef {
            name: "orders_seq".into(),
            owner: Some(("orders".into(), "id".into())),
            ..SequenceDef::default()
        };
        let bricks = vec![
            (1, brick(1, write_table(&orders))),
            (2, brick(ROLE_ROUTINE, write_routine(&touch()))),
            (3, brick(ROLE_SEQUENCE, write_sequence(&sequence))),
        ];
        assert_eq!(messages(&bricks), Vec::<String>::new());
    }

    #[test]
    fn triggers_and_sequences_refer_to_what_exists() {
        let mut orders = new_table_def("orders");
        orders.parts.triggers.push(trigger("t1", "missing"));
        orders.parts.triggers.push(TriggerDef {
            id: 10,
            ..trigger("t2", "plain")
        });
        orders.columns.push(ColumnDef {
            default: Some("nextval('nowhere')".into()),
            ..ColumnDef::blank(2, "n", "integer")
        });
        let sequence = SequenceDef {
            name: "s".into(),
            increment: Some("0".into()),
            owner: Some(("orders".into(), "gone".into())),
            ..SequenceDef::default()
        };
        let plain = RoutineDef {
            body: "SELECT 1".into(),
            ..RoutineDef::new("plain", "integer")
        };
        let bricks = vec![
            (1, brick(1, write_table(&orders))),
            (2, brick(ROLE_ROUTINE, write_routine(&plain))),
            (3, brick(ROLE_SEQUENCE, write_sequence(&sequence))),
        ];
        let found = messages(&bricks);
        for want in [
            "orders.t1 calls missing, which does not exist",
            "s is owned by orders.gone, which does not exist",
            "s has an increment of 0",
            "orders.n calls the sequence nowhere, which is not on the page",
        ] {
            assert!(found.iter().any(|m| m == want), "{want} in {found:?}");
        }
        assert!(found.iter().any(|m| m.starts_with("orders.t2 calls plain")));
    }

    #[test]
    fn partitions_and_policies_are_checked() {
        let mut events = new_table_def("events");
        events
            .columns
            .push(ColumnDef::blank(2, "at", "timestamptz"));
        events.parts.partition = Some(PartitionDef {
            method: "hash".into(),
            key: vec![2],
            expression: None,
            parts: vec![
                PartitionPart {
                    name: "events_p1".into(),
                    default: false,
                    bounds: vec!["3".into(), "0".into()],
                },
                PartitionPart {
                    name: "orders".into(),
                    default: false,
                    bounds: vec!["3".into(), "5".into()],
                },
            ],
        });
        events.parts.policies.push(PolicyDef {
            id: 9,
            name: "p".into(),
            command: "all".into(),
            restrictive: false,
            roles: Vec::new(),
            using: None,
            check: None,
            note: None,
        });
        let bricks = vec![
            (1, brick(1, write_table(&events))),
            (2, brick(1, write_table(&new_table_def("orders")))),
        ];
        let found = messages(&bricks);
        for want in [
            "The primary key of events must include its partition key (at)",
            "The partition orders of events has bounds that do not fit hash",
            "No partition of events takes remainder 1 of 3",
            "The policies of events have no effect: row security is off",
            "The policy p of events has neither Using nor With check",
            "The name orders is taken twice (partition, table)",
        ] {
            assert!(found.iter().any(|m| m == want), "{want} in {found:?}");
        }
    }

    #[test]
    fn overloads_are_allowed_but_not_twins() {
        let mut other = touch();
        other.args.push(super::super::routines::RoutineArg {
            name: "a".into(),
            kind: "integer".into(),
            mode: "in".into(),
            default: None,
        });
        let bricks = vec![
            (1, brick(ROLE_ROUTINE, write_routine(&touch()))),
            (2, brick(ROLE_ROUTINE, write_routine(&other))),
        ];
        assert!(messages(&bricks).is_empty(), "{:?}", messages(&bricks));
        let twins = vec![
            (1, brick(ROLE_ROUTINE, write_routine(&touch()))),
            (2, brick(ROLE_ROUTINE, write_routine(&touch()))),
        ];
        assert_eq!(messages(&twins), ["Two functions are touch()"]);
    }
}
