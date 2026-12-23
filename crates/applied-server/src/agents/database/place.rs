// Where edit_database puts what an agent adds without a place (docs/specs/database-diagram.md, item
// 19): below what the page holds, the tables that are tied together side by side (the contracts' own
// arrangement in layers), each group's together in its frame, and nothing over anything else.
//
// What the person placed stays where it is, but for one case: a group that takes a table more and
// whose frame would then cover another table is moved whole below the rest, its tables as they were
// among themselves.

use std::collections::{HashMap, HashSet};

use applied_contracts::database::named_at;
use applied_contracts::graph::{GraphLink, arrange_graph};
use applied_contracts::layout::{
    DEFAULT_LAYOUT, DIRECTION_RIGHT, LAYOUT_LAYERS, Layout, LayoutBox,
};
use applied_contracts::layout_more::LayoutMore;

use super::super::Region;
use super::Model;

// The room between two tables, a group's margin around its tables, and the room its title takes
const GAP: f64 = 64.0;
const MARGIN: f64 = 32.0;
const TITLE: f64 = 40.0;

// How wide a set of tables is beside its height, about a screen's
const WIDE: f64 = 1.7;

// The smallest frame, for a group of no table yet
const EMPTY: (f64, f64) = (320.0, 200.0);

// A block's place in the model: a table, or an enum or a named type
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum At {
    Table(usize),
    Type(usize),
}

// Boxes put together, each where it is from the corner of all
struct Set {
    width: f64,
    height: f64,
    places: Vec<(At, f64, f64)>,
}

/// place
///
/// Args:    model: its blocks with their sizes; region: the page's
/// Returns: the names of the groups moved whole; every block has a place, every group's frame is
///          around its tables
pub(super) fn place(model: &mut Model, region: &Region) -> Vec<String> {
    let groups: Vec<Vec<usize>> = model
        .groups
        .iter()
        .map(|group| model.members(group))
        .collect();
    let grouped: HashSet<usize> = groups.iter().flatten().copied().collect();
    let new_tables = |tables: &[usize], model: &Model| -> Vec<At> {
        tables
            .iter()
            .filter(|at| !model.tables[**at].placed)
            .map(|at| At::Table(*at))
            .collect()
    };
    let mut sets: Vec<(Option<usize>, Set)> = Vec::new();
    let mut moved = Vec::new();

    for (at, members) in groups.iter().enumerate() {
        if model.groups[at].deleted {
            continue;
        }

        let fresh = new_tables(members, model);
        let settled: Vec<usize> = members
            .iter()
            .copied()
            .filter(|table| model.tables[*table].placed)
            .collect();

        if settled.is_empty() {
            if !fresh.is_empty() || model.groups[at].id.is_none() {
                sets.push((Some(at), arranged(model, &fresh)));
            }

            continue;
        }

        // Its new tables under those it has, then its frame around them all
        if !fresh.is_empty() {
            let set = arranged(model, &fresh);
            let held = around(settled.iter().map(|table| box_of(model, At::Table(*table))));
            put(model, &set, held.x, held.y + held.height + GAP);
        }

        if !framed(model, at, members) {
            continue;
        }

        let frame = frame_box(model, at);
        let covers = others(model, at, members)
            .iter()
            .any(|other| overlap(&frame, other));
        let locked = members
            .iter()
            .any(|table| model.tables[*table].brick.locked);

        if covers && !locked {
            sets.push((Some(at), as_they_are(model, members, &frame)));
            moved.push(model.groups[at].brick.text.clone());
        }
    }

    let mut loose: Vec<usize> = (0..model.tables.len())
        .filter(|at| !grouped.contains(at) && !model.tables[*at].deleted)
        .collect();
    loose.retain(|at| !model.tables[*at].placed);
    let mut fresh: Vec<At> = loose.into_iter().map(At::Table).collect();
    fresh.extend(
        (0..model.types.len())
            .filter(|at| !model.types[*at].deleted && !model.types[*at].placed)
            .map(At::Type),
    );

    if !fresh.is_empty() {
        sets.push((None, arranged(model, &fresh)));
    }

    lay_out(model, region, &sets);
    moved
}

// The sets put in rows below what the page holds, each group's frame drawn around its own
fn lay_out(model: &mut Model, region: &Region, sets: &[(Option<usize>, Set)]) {
    let going: HashSet<At> = sets
        .iter()
        .flat_map(|(_, set)| set.places.iter().map(|(at, _, _)| *at))
        .collect();
    let leaving: HashSet<usize> = sets.iter().filter_map(|(group, _)| *group).collect();
    let mut held: Vec<LayoutBox> = blocks(model)
        .into_iter()
        .filter(|at| !going.contains(at))
        .map(|at| box_of(model, at))
        .collect();
    held.extend(
        (0..model.groups.len())
            .filter(|at| {
                let group = &model.groups[*at];
                !leaving.contains(at) && !group.deleted && group.id.is_some()
            })
            .map(|at| frame_box(model, at)),
    );
    held.extend(model.beside.iter().copied());
    let (left, top) = if held.is_empty() {
        region.origin
    } else {
        let all = around(held.into_iter());
        (all.x, all.y + all.height + GAP * 2.0)
    };
    // Each set with its frame's room, then the rows as wide as a screen is beside its height
    let rooms: Vec<(f64, f64)> = sets
        .iter()
        .map(|(group, set)| match group {
            Some(_) => (set.width + MARGIN * 2.0, set.height + MARGIN * 2.0 + TITLE),
            None => (set.width, set.height),
        })
        .collect();
    let places = in_rows(&rooms, GAP * 1.5);

    for ((group, set), (x, y)) in sets.iter().zip(places) {
        let (x, y) = (left + x, top + y);

        match group {
            Some(at) => {
                put(model, set, x + MARGIN, y + MARGIN + TITLE);
                let frame = &mut model.groups[*at].brick;
                (frame.x, frame.y) = (snapped(x), snapped(y + TITLE));
                frame.width = set.width + MARGIN * 2.0;
                frame.height = set.height + MARGIN * 2.0;
            }
            None => put(model, set, x, y),
        }
    }
}

// Blocks without a place, put together: those tied by a relation or by an enum's type side by side in
// layers, then the sets this gives in rows
fn arranged(model: &Model, blocks: &[At]) -> Set {
    let index: HashMap<At, usize> = blocks.iter().enumerate().map(|(i, at)| (*at, i)).collect();
    let mut links: Vec<(usize, usize)> = model
        .links
        .iter()
        .filter(|link| !link.deleted && link.from != link.to)
        .filter_map(|link| {
            Some((
                *index.get(&At::Table(link.from))?,
                *index.get(&At::Table(link.to))?,
            ))
        })
        .collect();

    let names = model.type_names();

    for one in 0..model.types.len() {
        let Some(to) = index.get(&At::Type(one)) else {
            continue;
        };

        // By the first table that uses it: one line is enough to bring it near
        if let Some(from) = blocks.iter().position(|at| match at {
            At::Table(table) => model.tables[*table]
                .def
                .columns
                .iter()
                .any(|column| named_at(&column.kind, &names) == Some(one)),
            At::Type(_) => false,
        }) {
            links.push((from, *to));
        }
    }

    // Each block's set: the lowest number among those it is tied to
    let mut set: Vec<usize> = (0..blocks.len()).collect();

    loop {
        let before = set.clone();

        for (from, to) in &links {
            let low = set[*from].min(set[*to]);
            (set[*from], set[*to]) = (low, low);
        }

        if set == before {
            break;
        }
    }

    let mut firsts = set.clone();
    firsts.sort_unstable();
    firsts.dedup();
    let sets: Vec<Set> = firsts
        .iter()
        .map(|first| {
            let own: Vec<usize> = (0..blocks.len()).filter(|i| set[*i] == *first).collect();
            layered(model, blocks, &own, &links)
        })
        .collect();
    let rooms: Vec<(f64, f64)> = sets.iter().map(|set| (set.width, set.height)).collect();
    let mut all = Set {
        width: 0.0,
        height: 0.0,
        places: Vec::with_capacity(blocks.len()),
    };

    for (set, (x, y)) in sets.iter().zip(in_rows(&rooms, GAP)) {
        all.width = all.width.max(x + set.width);
        all.height = all.height.max(y + set.height);
        all.places
            .extend(set.places.iter().map(|(at, dx, dy)| (*at, x + dx, y + dy)));
    }

    if blocks.is_empty() {
        (all.width, all.height) = EMPTY;
    }

    all
}

// One set of tied blocks: the tables that point left of those pointed at
fn layered(model: &Model, blocks: &[At], own: &[usize], links: &[(usize, usize)]) -> Set {
    let boxes: Vec<LayoutBox> = own
        .iter()
        .map(|i| LayoutBox {
            x: 0.0,
            y: 0.0,
            ..box_of(model, blocks[*i])
        })
        .collect();
    let within = |i: usize| own.iter().position(|other| *other == i);
    let links: Vec<GraphLink> = links
        .iter()
        .filter_map(|(from, to)| {
            Some(GraphLink {
                from: within(*from)?,
                to: within(*to)?,
            })
        })
        .collect();
    let placed = if own.len() == 1 {
        boxes
    } else {
        arrange_graph(
            LayoutBox {
                x: 0.0,
                y: 0.0,
                width: 1.0,
                height: 1.0,
            },
            Layout {
                mode: LAYOUT_LAYERS,
                direction: DIRECTION_RIGHT,
                ..DEFAULT_LAYOUT
            },
            &boxes,
            &links,
            &LayoutMore {
                gap: Some(GAP as u32),
                ..LayoutMore::default()
            },
        )
        .children
    };
    let all = around(placed.iter().copied());

    Set {
        width: all.width,
        height: all.height,
        places: own
            .iter()
            .zip(&placed)
            .map(|(i, at)| (blocks[*i], at.x - all.x, at.y - all.y))
            .collect(),
    }
}

// A group's tables as they are among themselves
fn as_they_are(model: &Model, members: &[usize], frame: &LayoutBox) -> Set {
    Set {
        width: frame.width - MARGIN * 2.0,
        height: frame.height - MARGIN * 2.0,
        places: members
            .iter()
            .map(|table| {
                let at = box_of(model, At::Table(*table));
                (
                    At::Table(*table),
                    at.x - frame.x - MARGIN,
                    at.y - frame.y - MARGIN,
                )
            })
            .collect(),
    }
}

// Boxes in rows, in their order, the whole about as wide as WIDE times its height: each one's corner
fn in_rows(rooms: &[(f64, f64)], gap: f64) -> Vec<(f64, f64)> {
    let area: f64 = rooms.iter().map(|(w, h)| (w + gap) * (h + gap)).sum();
    let widest = rooms.iter().map(|(width, _)| *width).fold(0.0, f64::max);
    let most = (area * WIDE).sqrt().max(widest);
    let (mut x, mut y, mut row) = (0.0, 0.0, 0.0_f64);

    rooms
        .iter()
        .map(|(width, height)| {
            if x > 0.0 && x + width > most {
                (x, y, row) = (0.0, y + row + gap, 0.0);
            }

            let at = (x, y);
            x += width + gap;
            row = row.max(*height);
            at
        })
        .collect()
}

// A group's frame set around its tables; whether it changed. One the person drew larger than its
// tables keeps its sides where they reach further
fn framed(model: &mut Model, group: usize, members: &[usize]) -> bool {
    let held = around(members.iter().map(|table| box_of(model, At::Table(*table))));
    let mut wanted = LayoutBox {
        x: held.x - MARGIN,
        y: held.y - MARGIN,
        width: held.width + MARGIN * 2.0,
        height: held.height + MARGIN * 2.0,
    };

    if model.groups[group].id.is_some() {
        let now = frame_box(model, group);

        if holds(&now, &held) {
            return false;
        }

        wanted = around([wanted, now].into_iter());
    }

    let frame = &mut model.groups[group].brick;
    (frame.x, frame.y) = (snapped(wanted.x), snapped(wanted.y));
    (frame.width, frame.height) = (wanted.width, wanted.height);
    true
}

fn holds(outer: &LayoutBox, inner: &LayoutBox) -> bool {
    inner.x >= outer.x
        && inner.y >= outer.y
        && inner.x + inner.width <= outer.x + outer.width
        && inner.y + inner.height <= outer.y + outer.height
}

// The boxes a group's frame must not cover: the blocks placed that are not its own, the other frames
fn others(model: &Model, group: usize, members: &[usize]) -> Vec<LayoutBox> {
    let mut boxes: Vec<LayoutBox> = blocks(model)
        .into_iter()
        .filter(|at| match at {
            At::Table(table) => model.tables[*table].placed && !members.contains(table),
            At::Type(list) => model.types[*list].placed,
        })
        .map(|at| box_of(model, at))
        .collect();
    boxes.extend(
        (0..model.groups.len())
            .filter(|at| {
                let other = &model.groups[*at];
                *at != group && !other.deleted && other.id.is_some()
            })
            .map(|at| frame_box(model, at)),
    );

    boxes
}

fn blocks(model: &Model) -> Vec<At> {
    let tables = (0..model.tables.len())
        .filter(|at| !model.tables[*at].deleted)
        .map(At::Table);
    let enums = (0..model.types.len())
        .filter(|at| !model.types[*at].deleted)
        .map(At::Type);

    tables.chain(enums).collect()
}

fn box_of(model: &Model, at: At) -> LayoutBox {
    let brick = match at {
        At::Table(at) => &model.tables[at].brick,
        At::Type(at) => &model.types[at].brick,
    };

    LayoutBox {
        x: brick.x,
        y: brick.y,
        width: brick.width,
        height: brick.height,
    }
}

fn frame_box(model: &Model, at: usize) -> LayoutBox {
    let brick = &model.groups[at].brick;

    LayoutBox {
        x: brick.x,
        y: brick.y,
        width: brick.width,
        height: brick.height,
    }
}

fn put(model: &mut Model, set: &Set, x: f64, y: f64) {
    for (at, dx, dy) in &set.places {
        let (brick, placed) = match at {
            At::Table(at) => {
                let item = &mut model.tables[*at];
                (&mut item.brick, &mut item.placed)
            }
            At::Type(at) => {
                let item = &mut model.types[*at];
                (&mut item.brick, &mut item.placed)
            }
        };
        (brick.x, brick.y) = (snapped(x + dx), snapped(y + dy));
        *placed = true;
    }
}

// The board's step, a whole unit here so that the tables' lines are sharp
fn snapped(value: f64) -> f64 {
    value.round()
}

fn overlap(a: &LayoutBox, b: &LayoutBox) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

fn around(boxes: impl Iterator<Item = LayoutBox>) -> LayoutBox {
    let (mut left, mut top) = (f64::MAX, f64::MAX);
    let (mut right, mut bottom) = (f64::MIN, f64::MIN);

    for at in boxes {
        (left, top) = (left.min(at.x), top.min(at.y));
        (right, bottom) = (right.max(at.x + at.width), bottom.max(at.y + at.height));
    }

    LayoutBox {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    }
}
