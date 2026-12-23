// What joins the prefabs and Play in the server (docs/specs/variables-and-prefabs.md, items 33, 35
// and 36). Three things:
// - a link belongs to a prefab: one set on an original's object is carried to its copies, but those
//   that have another of their own, which is a change of the copy as any other field is (its two
//   bits of `prefab_part.changed`, prefabs.rs). Every write of a link passes by link_changed, so the
//   page, the agents and an undo are carried the same way;
// - "change a variant": which prefab's copy or original a link changes (the nearest that holds the
//   object and whose prefab has the properties and values it names) and the original it then shows;
// - the variants switched in Play (preview): made in a transaction never committed, by the same code
//   as a variant chosen on the board, so that what Play shows is what the board would be, texts of
//   the copy and layouts around it included.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use applied_contracts::change::BrickFields;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::agents::journal::brick_json;
use crate::changes::{MAX_FRAME_DEPTH, read_brick};
use crate::db::DbError;
use crate::play::{EVENTS, Link, Links, put_link, read_links, read_play};
use crate::prefabs::{
    HOVER_LINK, MAX_LEVELS, PRESS_LINK, Template, lay_out, mask_of, moved_on, parent_of, part_of,
    prefab_of_original, retarget, template_of, tree_of, variants_of,
};

// ---------------------------------------------------------------------------------------------
// A link carried

/// link_bit
///
/// Args:    event: 0 for a press, 1 for the mouse over
/// Returns: the bit of `prefab_part.changed` that says the copy's link for it is its own
pub(crate) fn link_bit(event: usize) -> u64 {
    1 << if event == 1 { HOVER_LINK } else { PRESS_LINK }
}

/// link_mask
///
/// Args:    a, b: the links of a copy's brick and of its original's
/// Returns: the events they differ for, a bit each
pub(crate) fn link_mask(a: &Links, b: &Links) -> u64 {
    (0..EVENTS.len())
        .filter(|&event| a[event] != b[event])
        .fold(0, |mask, event| mask | link_bit(event))
}

/// take_links
///
/// Args:    connection: in a transaction; from, to: two bricks
/// Returns: once `to` has the links of `from`, and none else; the links of a brick deleted are still
///          there to take, so that an undo making it again gives it them back
pub(crate) fn take_links(connection: &Connection, from: i64, to: i64) -> Result<(), DbError> {
    connection
        .prepare_cached("DELETE FROM brick_action WHERE brick = ?1 AND ?1 <> ?2")?
        .execute(params![to, from])?;
    connection
        .prepare_cached(
            "INSERT OR REPLACE INTO brick_action (brick, event, action, target, transition, duration, value)
             SELECT ?1, event, action, target, transition, duration, value
             FROM brick_action WHERE brick = ?2",
        )?
        .execute(params![to, from])?;

    Ok(())
}

/// made_from
///
/// Args:    connection: in a transaction; from: the brick another was copied from, or the one deleted
///          that it is made again from; to: that other
/// Returns: once `to` has its links, and, when `from` is gone, what led to it leads to `to`: the links
///          to a screen whose deletion is undone, and its page's first screen
pub(crate) fn made_from(connection: &Connection, from: i64, to: i64) -> Result<(), DbError> {
    take_links(connection, from, to)?;

    if from != to && read_brick(connection, from)?.is_none() {
        connection.execute(
            "UPDATE brick_action SET target = ?1
             WHERE target = ?2 AND action IN ('screen', 'overlay')",
            params![to, from],
        )?;
        connection.execute(
            "UPDATE play_start SET brick = ?1 WHERE brick = ?2",
            params![to, from],
        )?;
    }

    Ok(())
}

/// link_changed
///
/// Args:    connection: in a transaction; brick: an object whose link was just written; event: the
///          link's
/// Returns: once a copy's link is marked as its own change (or no longer, when it is its original's
///          again), and an original's carried to its copies
pub(crate) fn link_changed(connection: &Connection, brick: i64, event: i64) -> Result<(), DbError> {
    let at = usize::from(event == 1);
    let bit = link_bit(at);
    let mut moved = false;

    if let Some((_, source, was)) = part_of(connection, brick)? {
        let differs = read_links(connection, brick)?[at] != read_links(connection, source)?[at];
        let mask = if differs { was | bit } else { was & !bit };
        connection.execute(
            "UPDATE prefab_part SET changed = ?2 WHERE brick = ?1",
            params![brick, mask as i64],
        )?;
        moved = true;
    }

    if carry_link(connection, brick, at)? || moved {
        moved_on(connection)?;
    }

    Ok(())
}

/// carry_link
///
/// Args:    connection: in a transaction; brick: an object; event: 0 or 1
/// Returns: whether a brick that follows it, at any level, was given its link; those whose link for
///          the event is their own are left as they are
pub(crate) fn carry_link(
    connection: &Connection,
    brick: i64,
    event: usize,
) -> Result<bool, DbError> {
    let mut followers =
        connection.prepare_cached("SELECT brick, changed FROM prefab_part WHERE source = ?1")?;
    let mut waiting = vec![brick];
    let mut seen: HashSet<i64> = HashSet::from([brick]);
    let mut carried = false;

    while let Some(source) = waiting.pop() {
        let copies: Vec<(i64, i64)> = followers
            .query_map([source], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;

        if copies.is_empty() {
            continue;
        }

        let link = read_links(connection, source)?[event].clone();

        for (copy, changed) in copies {
            if changed as u64 & link_bit(event) != 0
                || !seen.insert(copy)
                || read_links(connection, copy)?[event] == link
            {
                continue;
            }

            put_link(connection, copy, event as i64, link.as_ref())?;
            carried = true;
            waiting.push(copy);
        }
    }

    Ok(carried)
}

// ---------------------------------------------------------------------------------------------
// Change a variant

// A brick, then what it follows, then what that follows: from a copy to its original, and on when the
// original's brick is a copy's itself
fn followed_by(connection: &Connection, brick: i64) -> Result<Vec<i64>, DbError> {
    let mut chain = vec![brick];

    while let Some((_, source, _)) = part_of(connection, chain[chain.len() - 1])? {
        if chain.contains(&source) || chain.len() > MAX_LEVELS + 1 {
            break;
        }

        chain.push(source);
    }

    Ok(chain)
}

// A prefab's properties, by name
fn properties_of(connection: &Connection, prefab: i64) -> Result<Vec<String>, DbError> {
    let text: Option<String> = connection
        .prepare_cached("SELECT properties FROM prefab WHERE id = ?1")?
        .query_row([prefab], |row| row.get(0))
        .optional()?;

    Ok(text
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default())
}

// A copy or an original that holds an object: its frame, its prefab, and the original it shows
struct Holder {
    instance: i64,
    prefab: i64,
    shown: i64,
}

// The copies and originals that hold an object, itself included, the nearest first; a copy within a
// copy is one, though its bricks follow the outer original's
fn holders_of(connection: &Connection, brick: i64) -> Result<Vec<Holder>, DbError> {
    let mut holders = Vec::new();
    let mut at = Some(brick);
    let mut steps = 0;

    while let Some(instance) = at {
        let chain = followed_by(connection, instance)?;

        for (level, &original) in chain.iter().enumerate() {
            let Some(prefab) = prefab_of_original(connection, original)? else {
                continue;
            };
            let mut shown = original;

            // An original Play switched (preview): it follows the variant it shows
            if level == 0
                && let Some(&next) = chain.get(1)
                && prefab_of_original(connection, next)? == Some(prefab)
            {
                shown = next;
            }

            holders.push(Holder {
                instance,
                prefab,
                shown,
            });

            if shown != original {
                break;
            }
        }

        steps += 1;

        if steps > MAX_FRAME_DEPTH {
            break;
        }

        at = parent_of(connection, instance)?;
    }

    Ok(holders)
}

/// Lead
///
/// Usage:  where a "change a variant" leads: the copy's or the original's frame it changes, and the
/// original it then shows.
pub(crate) struct Lead {
    pub instance: i64,
    pub original: i64,
}

/// variant_lead
///
/// Args:    connection; brick: the object that has the link; wanted: the values the variant takes, by
///          the names of the prefab's properties
/// Returns: the nearest copy or original holding the object whose prefab has a variant with those
///          values, and that variant: the one whose other values are most those it shows now; None
///          when there is none
pub(crate) fn variant_lead(
    connection: &Connection,
    brick: i64,
    wanted: &BTreeMap<String, String>,
) -> Result<Option<Lead>, DbError> {
    if wanted.is_empty() {
        return Ok(None);
    }

    for holder in holders_of(connection, brick)? {
        let properties = properties_of(connection, holder.prefab)?;
        let places: Option<Vec<(usize, &String)>> = wanted
            .iter()
            .map(|(name, value)| {
                properties
                    .iter()
                    .position(|property| property.eq_ignore_ascii_case(name))
                    .map(|place| (place, value))
            })
            .collect();
        let Some(places) = places else {
            continue;
        };
        let variants = variants_of(connection, holder.prefab)?;
        let now = variants
            .iter()
            .find(|(original, _)| *original == holder.shown)
            .map(|(_, values)| values.clone())
            .unwrap_or_default();
        let mut best: Option<(usize, i64)> = None;

        for (original, values) in &variants {
            let suits = places.iter().all(|(place, value)| {
                values
                    .get(*place)
                    .is_some_and(|one| one.eq_ignore_ascii_case(value))
            });

            if !suits {
                continue;
            }

            let same = values.iter().zip(&now).filter(|(a, b)| a == b).count();

            if best.is_none_or(|(most, _)| same > most) {
                best = Some((same, *original));
            }
        }

        if let Some((_, original)) = best {
            return Ok(Some(Lead {
                instance: holder.instance,
                original,
            }));
        }
    }

    Ok(None)
}

/// variant_choices
///
/// Args:    connection; brick: an object
/// Returns: the variants a link of it may change, for the inspector: each copy and original that holds
///          it and whose prefab has properties, the nearest first: `[{ instance, prefab, name,
///          properties: [{ name, values, now }] }]`
pub(crate) fn variant_choices(connection: &Connection, brick: i64) -> Result<Value, DbError> {
    let mut choices: Vec<Value> = Vec::new();
    let mut seen: HashSet<i64> = HashSet::new();

    for holder in holders_of(connection, brick)? {
        let properties = properties_of(connection, holder.prefab)?;

        // A link names properties: it changes the nearest of a prefab
        if properties.is_empty() || !seen.insert(holder.prefab) {
            continue;
        }

        let variants = variants_of(connection, holder.prefab)?;
        let name: String = connection
            .prepare_cached("SELECT name FROM prefab WHERE id = ?1")?
            .query_row([holder.prefab], |row| row.get(0))?;
        let listed: Vec<Value> = properties
            .iter()
            .enumerate()
            .map(|(place, property)| {
                let mut values: Vec<&String> = Vec::new();

                for value in variants.iter().filter_map(|(_, values)| values.get(place)) {
                    if !values.contains(&value) {
                        values.push(value);
                    }
                }

                let now = variants
                    .iter()
                    .find(|(original, _)| *original == holder.shown)
                    .and_then(|(_, values)| values.get(place));
                json!({ "name": property, "values": values, "now": now })
            })
            .collect();
        choices.push(json!({
            "instance": holder.instance,
            "prefab": holder.prefab,
            "name": name,
            "properties": listed,
        }));
    }

    Ok(json!(choices))
}

/// VariantLink
///
/// Usage:  a link that changes a prefab's variant, before its properties are renamed: its object, its
/// event, itself and the original it leads to.
pub(crate) struct VariantLink {
    brick: i64,
    event: i64,
    link: Link,
    original: i64,
}

/// links_to_variants
///
/// Args:    connection; prefab: its id
/// Returns: the links that change its variants
pub(crate) fn links_to_variants(
    connection: &Connection,
    prefab: i64,
) -> Result<Vec<VariantLink>, DbError> {
    let rows: Vec<(i64, i64)> = connection
        .prepare("SELECT brick, event FROM brick_action WHERE action = 'variant'")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut found = Vec::new();

    for (brick, event) in rows {
        let Some(link) = read_links(connection, brick)?[usize::from(event == 1)].take() else {
            continue;
        };

        if let Some(lead) = variant_lead(connection, brick, &link.variant)?
            && prefab_of_original(connection, lead.original)? == Some(prefab)
        {
            found.push(VariantLink {
                brick,
                event,
                link,
                original: lead.original,
            });
        }
    }

    Ok(found)
}

/// rename_in_links
///
/// Args:    connection: in a transaction, the properties renamed; prefab: its id; before: its
///          properties' names before; links: as links_to_variants gave them then
/// Returns: once each names the properties and the values as they now are: a property is known by its
///          place, and one taken away is left out of the link
pub(crate) fn rename_in_links(
    connection: &Connection,
    prefab: i64,
    before: &[String],
    links: Vec<VariantLink>,
) -> Result<(), DbError> {
    let names = properties_of(connection, prefab)?;
    let values: HashMap<i64, Vec<String>> = variants_of(connection, prefab)?.into_iter().collect();

    for one in links {
        let Some(now) = values.get(&one.original) else {
            continue;
        };
        let variant: BTreeMap<String, String> = one
            .link
            .variant
            .keys()
            .filter_map(|name| {
                let place = before
                    .iter()
                    .position(|old| old.eq_ignore_ascii_case(name))?;
                Some((names.get(place)?.clone(), now.get(place)?.clone()))
            })
            .collect();

        if !variant.is_empty() && variant != one.link.variant {
            let link = Link {
                variant,
                ..one.link
            };
            put_link(connection, one.brick, one.event, Some(&link))?;
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The variants switched in Play

/// Switch
///
/// Usage:  a variant switched in Play: the copy or the original changed (its brick's id, then, for one
/// that only a switch before made, the original's bricks it follows within it), and the original shown.
pub(crate) type Switch = (Vec<i64>, i64);

// The brick a switch names: a brick's id, then the original's bricks followed within it
fn brick_at(connection: &Connection, path: &[i64]) -> Result<Option<i64>, DbError> {
    let Some((&first, rest)) = path.split_first() else {
        return Ok(None);
    };
    let mut at = first;

    for source in rest {
        let found: Option<i64> = connection
            .prepare_cached(
                "SELECT brick FROM prefab_part WHERE root = ?1 AND source = ?2 AND brick <> root",
            )?
            .query_row(params![at, source], |row| row.get(0))
            .optional()?;
        let Some(brick) = found else {
            return Ok(None);
        };
        at = brick;
    }

    Ok(Some(at))
}

// How many frames hold a brick
fn depth_of(connection: &Connection, brick: i64) -> Result<usize, DbError> {
    let mut at = parent_of(connection, brick)?;
    let mut depth = 0;

    while let Some(frame) = at
        && depth < MAX_FRAME_DEPTH
    {
        depth += 1;
        at = parent_of(connection, frame)?;
    }

    Ok(depth)
}

// A copy within a copy, or an original itself, made a copy of its own for the time of the preview:
// each of its bricks follows the one it follows at that level, with what differs from it marked
fn adopt(
    connection: &Connection,
    instance: i64,
    level: usize,
    from: &Template,
) -> Result<(), DbError> {
    let tree = tree_of(connection, instance)?;
    let sources: HashMap<i64, &BrickFields> = from.tree.iter().map(|(id, b)| (*id, b)).collect();
    let (Some((_, root)), Some((_, source_root))) = (tree.first(), from.tree.first()) else {
        return Ok(());
    };
    let mut rows: Vec<(i64, i64, u64)> = Vec::new();

    for (brick, fields) in &tree {
        let source = followed_by(connection, *brick)?.get(level).copied();

        if let Some(source) = source
            && let Some(original) = sources.get(&source)
        {
            let links = from.links.get(&source).cloned().unwrap_or_default();
            let mask = mask_of(fields, root, original, source_root, *brick == instance)
                | link_mask(&read_links(connection, *brick)?, &links);
            rows.push((*brick, source, mask));
        }
    }

    for (brick, source, mask) in rows {
        connection.execute(
            "INSERT OR REPLACE INTO prefab_part (brick, root, source, changed) VALUES (?1, ?2, ?3, ?4)",
            params![brick, instance, source, mask as i64],
        )?;
    }

    Ok(())
}

/// preview
///
/// Args:    connection: in a transaction the caller never commits; switches: the variants switched
/// Returns: `{ bricks, links }`: the bricks that differ from the board's (`id`, its `brick`, null once
///          gone, and for one the board has not its `path`, as a switch names it), and the links as
///          read_play gives them, then
/// Purpose: the outer ones first, so that a copy within one is switched in what it then holds; a
///          switch whose copy is no longer there is passed over
pub(crate) fn preview(connection: &Connection, switches: &[Switch]) -> Result<Value, DbError> {
    let _copies = crate::blocks::Copies;
    let last_kept: i64 =
        connection.query_row("SELECT coalesce(max(id), 0) FROM brick", [], |row| {
            row.get(0)
        })?;
    // The originals read before anything is switched: one may itself be switched
    let mut templates: HashMap<i64, Template> = HashMap::new();

    for (_, original) in switches {
        let Some(prefab) = prefab_of_original(connection, *original)? else {
            continue;
        };

        if templates.contains_key(original) {
            continue;
        }

        for (variant, _) in variants_of(connection, prefab)? {
            templates.insert(variant, template_of(connection, variant)?);
        }
    }

    let mut ordered: Vec<(usize, usize, &Switch)> = Vec::new();

    for switch in switches {
        let depth = match switch.0.as_slice() {
            [brick] => depth_of(connection, *brick)?,
            _ => 0,
        };
        ordered.push((switch.0.len(), depth, switch));
    }

    ordered.sort_by_key(|(length, depth, _)| (*length, *depth));
    let mut touched: BTreeSet<i64> = BTreeSet::new();

    for (_, _, (path, original)) in ordered {
        let (Some(instance), Some(to)) = (brick_at(connection, path)?, templates.get(original))
        else {
            continue;
        };

        if read_brick(connection, instance)?.is_none() {
            continue;
        }

        let chain = followed_by(connection, instance)?;
        let Some(level) = chain.iter().position(|one| {
            templates
                .get(one)
                .is_some_and(|template| template.prefab == to.prefab)
        }) else {
            continue;
        };
        let from = &templates[&chain[level]];

        if from.original == to.original {
            continue;
        }

        let own = part_of(connection, instance)?.is_some_and(|(root, _, _)| root == instance);

        if level != 1 || !own {
            adopt(connection, instance, level, from)?;
        }

        let written = retarget(connection, instance, from, to)?;
        touched.extend(lay_out(connection, &[instance], &written)?);
        touched.extend(written);
    }

    let mut bricks = Vec::new();

    for id in touched {
        let brick = read_brick(connection, id)?;

        if id <= last_kept {
            bricks.push(json!({ "id": id, "brick": brick.as_ref().map(brick_json) }));
        } else if let Some(brick) = brick {
            bricks.push(json!({
                "id": id,
                "brick": brick_json(&brick),
                "path": path_of(connection, id, last_kept)?,
            }));
        }
    }

    let mut answer = Map::new();
    answer.insert("bricks".into(), Value::Array(bricks));
    answer.insert("links".into(), read_play(connection)?["links"].take());

    Ok(Value::Object(answer))
}

// How a switch names a brick the preview made: its copy's frame, then the original's brick it follows,
// the same each time the switches are made again
fn path_of(connection: &Connection, id: i64, last_kept: i64) -> Result<Vec<i64>, DbError> {
    let mut path = Vec::new();
    let mut at = id;

    while at > last_kept {
        match part_of(connection, at)? {
            Some((root, source, _)) if root != at => {
                path.push(source);
                at = root;
            }
            _ => break,
        }
    }

    path.push(at);
    path.reverse();

    Ok(path)
}
