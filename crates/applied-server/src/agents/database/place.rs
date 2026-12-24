// Where a database's blocks go (docs/specs/database-diagram.md, items 15 and 19). What edit_database adds
// without a place goes below what the page holds, and nothing over anything else: what the person placed
// stays where it is. What a group takes more goes under what it has, or, when its frame would then cover
// something, wherever in it or beside it the frame grows the least and covers nothing; only when there is no
// such place is the group moved whole below the rest. Arrange places all of them again, but what is
// locked, where they were as far as the page's free objects (notes, texts) leave the room. Both find the
// places the same way (arrange.rs).

use std::collections::{HashMap, HashSet};

use applied_contracts::change::BrickFields;
use applied_contracts::database::named_at;
use applied_contracts::database_layout::{HEADER, TableSize};
use applied_contracts::layout::LayoutBox;

use super::super::Region;
use super::arrange::{MARGIN, Piece, TITLE, Tie, arrange};
use super::{Free, Model};

// The room between what is placed and what was there
const GAP: f64 = 64.0;

// How many blocks and objects a group holds at most for a place among them to be looked for: each gives four
// lines a side, and every crossing is tried
const MAX_AMONG: usize = 60;

// How much an enum's tie to a table counts beside a relation: no line shows it
const TYPED: f64 = 0.35;

// A block's place in the model: a table, an enum or a named type; a group moved as it is; or a free
// object a group holds
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum At {
    Table(usize),
    Type(usize),
    Whole(usize),
    Free(usize),
}

// A set of blocks to place together: a group's, whose frame goes around them, or those of none
type Set = (Option<usize>, Vec<At>);

/// place
///
/// Args:    model: its blocks with their sizes; sizes: its tables' rows; region: the page's
/// Returns: the names of the groups moved whole; every block has a place, every group's frame is
///          around its tables and its types
pub(super) fn place(model: &mut Model, sizes: &[TableSize], region: &Region) -> Vec<String> {
    let groups: Vec<Vec<At>> = (0..model.groups.len())
        .map(|at| held_by(model, at))
        .collect();
    let grouped: HashSet<At> = groups.iter().flatten().copied().collect();
    let mut sets: Vec<Set> = Vec::new();
    let mut moved = Vec::new();

    for (at, members) in groups.iter().enumerate() {
        if model.groups[at].deleted {
            continue;
        }

        let (settled, fresh): (Vec<At>, Vec<At>) =
            members.iter().partition(|at| is_placed(model, **at));

        if settled.is_empty() {
            if !fresh.is_empty() || model.groups[at].id.is_none() {
                sets.push((Some(at), fresh));
            }

            continue;
        }

        // What it has new under what it has, then its frame around them all
        if !fresh.is_empty() {
            let held = around(settled.iter().map(|at| box_of(model, *at)));
            let corner = (held.x, held.y + held.height + GAP);
            let was = frame_box(model, at);
            let under = |model: &mut Model| {
                lay_out(model, sizes, &[(None, fresh.clone())], |_, _| corner);
                framed(model, at, members) && covers(model, at, members)
            };

            if !under(model) {
                continue;
            }

            set_frame(model, at, &was);

            if among(model, sizes, at, &settled, &fresh) {
                continue;
            }

            // Nowhere: under it all the same, to be moved whole
            set_frame(model, at, &was);
            under(model);
        } else if !framed(model, at, members) {
            continue;
        }

        let covers = covers(model, at, members);
        let locked = members
            .iter()
            .any(|at| brick_of(model, *at).is_some_and(|brick| brick.locked));

        if covers && !locked {
            sets.push((None, vec![At::Whole(at)]));
            moved.push(model.groups[at].brick.text.clone());
        }
    }

    let loose: Vec<At> = blocks(model)
        .into_iter()
        .filter(|at| !grouped.contains(at) && !is_placed(model, *at))
        .collect();

    if !loose.is_empty() {
        sets.push((None, loose));
    }

    if !sets.is_empty() {
        let corner = below(model, region, &sets);
        lay_out(model, sizes, &sets, |_, _| corner);
    }

    moved
}

// Whether a group's frame is over something that is not its own
fn covers(model: &Model, group: usize, members: &[At]) -> bool {
    let frame = frame_box(model, group);

    others(model, group, members)
        .iter()
        .any(|other| overlap(&frame, other))
}

fn set_frame(model: &mut Model, group: usize, at: &LayoutBox) {
    let frame = &mut model.groups[group].brick;
    (frame.x, frame.y, frame.width, frame.height) = (at.x, at.y, at.width, at.height);
}

// What a group has new put where its frame grows the least and covers nothing: together, else one by one, each
// then being of what it has. Whether all found a place
fn among(
    model: &mut Model,
    sizes: &[TableSize],
    group: usize,
    settled: &[At],
    fresh: &[At],
) -> bool {
    let now = with_title(frame_box(model, group));
    let members: Vec<At> = settled.iter().chain(fresh).copied().collect();
    let frames = (0..model.groups.len())
        .filter(|at| *at != group && !model.groups[*at].deleted && model.groups[*at].id.is_some())
        .map(|at| with_title(frame_box(model, at)));
    // What is over it already, a note of its own or a table left there, is gone round and does not hold it back
    let (within, beside): (Vec<LayoutBox>, Vec<LayoutBox>) = others(model, group, &members)
        .into_iter()
        .chain(frames)
        .chain(model.free.iter().map(|free| free.at))
        .partition(|other| overlap(&now, other));
    let mut one_by_one: Vec<Vec<At>> = fresh.iter().map(|at| vec![*at]).collect();

    // The highest first: the others then fit in what it opens
    one_by_one.sort_by(|a, b| {
        let height = |set: &[At]| box_of(model, set[0]).height;
        height(b).total_cmp(&height(a))
    });

    for sets in [vec![fresh.to_vec()], one_by_one] {
        let frame = frame_box(model, group);
        let mut held: Vec<LayoutBox> = settled.iter().map(|at| box_of(model, *at)).collect();
        held.extend(&within);

        let all = held.len() + fresh.len() <= MAX_AMONG
            && sets.into_iter().all(|set| {
                let now = frame_box(model, group);
                let mut found = None;
                lay_out(model, sizes, &[(None, set.clone())], |width, height| {
                    found = corner_among((width, height), &now, &held, &beside);
                    found.unwrap_or((now.x, now.y))
                });

                if found.is_none() {
                    return false;
                }

                let placed: Vec<LayoutBox> = set.iter().map(|at| box_of(model, *at)).collect();
                let grown = grown(&now, &around(placed.iter().copied()));
                set_frame(model, group, &grown);
                held.extend(placed);
                true
            });

        if all {
            return true;
        }

        set_frame(model, group, &frame);
    }

    false
}

// A frame around what it held and something more
fn grown(now: &LayoutBox, more: &LayoutBox) -> LayoutBox {
    let inside = LayoutBox {
        x: now.x + MARGIN,
        y: now.y + MARGIN,
        width: now.width - MARGIN * 2.0,
        height: now.height - MARGIN * 2.0,
    };

    if holds(&inside, more) {
        return *now;
    }

    around([*now, room_around(more, MARGIN)].into_iter())
}

fn room_around(at: &LayoutBox, room: f64) -> LayoutBox {
    LayoutBox {
        x: at.x - room,
        y: at.y - room,
        width: at.width + room * 2.0,
        height: at.height + room * 2.0,
    }
}

// The corner, on the lines of what a frame holds, where a box of this size is clear of it and makes the frame
// grow the least without reaching what is beside; the highest, then the leftmost of those alike
fn corner_among(
    (width, height): (f64, f64),
    now: &LayoutBox,
    held: &[LayoutBox],
    beside: &[LayoutBox],
) -> Option<(f64, f64)> {
    let lines = |from: f64, to: f64, size: f64| [to + GAP, from, to - size, from - GAP - size];
    let xs = held
        .iter()
        .flat_map(|one| lines(one.x, one.x + one.width, width));
    let ys: Vec<f64> = held
        .iter()
        .flat_map(|one| lines(one.y, one.y + one.height, height))
        .collect();
    let mut best: Option<(f64, f64, f64)> = None;

    for x in xs {
        for &y in &ys {
            let at = LayoutBox {
                x,
                y,
                width,
                height,
            };
            let grown = grown(now, &at);
            let growth = grown.width * grown.height - now.width * now.height;
            let better = best.is_none_or(|(least, left, top)| (growth, y, x) < (least, top, left));

            if better
                && !held
                    .iter()
                    .any(|one| overlap(&room_around(&at, GAP / 2.0), one))
                && !beside.iter().any(|one| {
                    overlap(&with_title(grown), one)
                        || overlap(&room_around(&at, MARGIN + GAP / 2.0), one)
                })
            {
                best = Some((growth, x, y));
            }
        }
    }

    best.map(|(_, x, y)| (x, y))
}

/// place_again
///
/// Args:    model: its blocks with their sizes, `free` the page's other objects; sizes: its tables' rows;
///          region: the page's
/// Purpose: every block given a new place, from the corner of where they were or as near it as the free
///          objects leave the room; what is locked stays, a group that holds something locked too, and
///          what a group holds beside its tables goes with it
pub(super) fn place_again(model: &mut Model, sizes: &[TableSize], region: &Region) {
    let mut sets: Vec<Set> = Vec::new();
    let mut stays: Vec<LayoutBox> = Vec::new();
    // What lies in something: in a frame that is no group, a table is that frame's
    let mut held: HashMap<usize, Vec<At>> = HashMap::new();
    let mut loose = Vec::new();

    for at in blocks(model) {
        let Some(brick) = brick_of(model, at) else {
            continue;
        };

        match model.group_of(brick) {
            Some(group) => held.entry(group).or_default().push(at),
            None if brick.locked || brick.parent != super::BrickRef::None => {
                stays.push(box_of(model, at));
            }
            None => loose.push(at),
        }
    }

    for (at, free) in model.free.iter().enumerate() {
        match model.group_by_id(free.parent) {
            Some(group) => held.entry(group).or_default().push(At::Free(at)),
            None if free.parent.is_none() => stays.push(free.at),
            None => {}
        }
    }

    for group in 0..model.groups.len() {
        let own = held.remove(&group).unwrap_or_default();
        let item = &model.groups[group];

        if item.deleted {
            continue;
        }

        let locked = item.brick.locked
            || item.brick.parent != super::BrickRef::None
            // A group in a group is left where it is, and so is the one it is in
            || model.groups.iter().any(|other| {
                !other.deleted && item.id.is_some() && model.group_of(&other.brick) == Some(group)
            })
            || own.iter().any(|at| match at {
                At::Table(at) => model.tables[*at].brick.locked,
                At::Type(at) => model.types[*at].brick.locked,
                At::Free(at) => model.free[*at].locked,
                At::Whole(_) => false,
            });

        if locked {
            stays.push(with_title(frame_box(model, group)));
        } else {
            sets.push((Some(group), own));
        }
    }

    if !loose.is_empty() {
        sets.push((None, loose));
    }

    if sets.is_empty() {
        return;
    }

    // Where they were: what the same call makes was nowhere yet
    let was: Vec<LayoutBox> = sets
        .iter()
        .flat_map(|(group, own)| {
            let frame = group
                .filter(|at| model.groups[*at].id.is_some())
                .map(|at| with_title(frame_box(model, at)));
            let loose = own
                .iter()
                .filter(|_| group.is_none())
                .filter(|at| match at {
                    At::Table(at) => model.tables[*at].id.is_some(),
                    At::Type(at) => model.types[*at].id.is_some(),
                    At::Whole(_) | At::Free(_) => false,
                })
                .map(|at| box_of(model, *at));
            frame.into_iter().chain(loose).collect::<Vec<_>>()
        })
        .collect();
    let from = if was.is_empty() {
        below(model, region, &sets)
    } else {
        let all = around(was.into_iter());
        (all.x, all.y)
    };
    lay_out(model, sizes, &sets, |width, height| {
        beside(from, (width, height), &stays)
    });
}

// The corner nearest `from` where a box of this size is over none of those that stay
fn beside(from: (f64, f64), (width, height): (f64, f64), stays: &[LayoutBox]) -> (f64, f64) {
    let mut xs = vec![from.0];
    let mut ys = vec![from.1];

    for one in stays {
        xs.extend([one.x + one.width + GAP, one.x - GAP - width]);
        ys.extend([one.y + one.height + GAP, one.y - GAP - height]);
    }

    let clear = |x: f64, y: f64| {
        let all = LayoutBox {
            x: x - GAP / 2.0,
            y: y - GAP / 2.0,
            width: width + GAP,
            height: height + GAP,
        };
        !stays.iter().any(|one| overlap(&all, one))
    };
    let away = |(x, y): (f64, f64)| (x - from.0).abs() + (y - from.1).abs();
    let mut best: Option<(f64, f64)> = None;

    for &x in &xs {
        for &y in &ys {
            if best.is_none_or(|best| away((x, y)) < away(best)) && clear(x, y) {
                best = Some((x, y));
            }
        }
    }

    // There is always one: past the furthest of them
    best.unwrap_or(from)
}

// Below all the page holds, from its left edge; the page's own corner when it holds nothing
fn below(model: &Model, region: &Region, sets: &[Set]) -> (f64, f64) {
    let going: HashSet<At> = sets.iter().flat_map(|(_, own)| own).copied().collect();
    let leaving: HashSet<usize> = sets
        .iter()
        .filter_map(|(group, _)| *group)
        .chain(going.iter().filter_map(|at| match at {
            At::Whole(group) => Some(*group),
            _ => None,
        }))
        .collect();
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

    if held.is_empty() {
        region.origin
    } else {
        let all = around(held.into_iter());
        (all.x, all.y + all.height + GAP * 2.0)
    }
}

// The sets arranged, from the corner `corner` gives for their size, each group's frame around its own
fn lay_out(
    model: &mut Model,
    sizes: &[TableSize],
    sets: &[Set],
    corner: impl FnOnce(f64, f64) -> (f64, f64),
) {
    let going: Vec<(At, usize)> = sets
        .iter()
        .enumerate()
        .flat_map(|(set, (_, own))| own.iter().map(move |at| (*at, set)))
        .collect();
    let pieces: Vec<Piece> = going
        .iter()
        .map(|(at, set)| {
            let LayoutBox { width, height, .. } = box_of(model, *at);
            Piece {
                width,
                height,
                set: *set,
            }
        })
        .collect();
    let places = arrange(
        &pieces,
        &ties(model, sizes, &going),
        &sets.iter().map(|(at, _)| at.is_some()).collect::<Vec<_>>(),
    );
    let (left, top) = corner(places.width, places.height);

    for ((group, _), (x, y, width, height)) in sets.iter().zip(&places.sets) {
        if let Some(at) = group {
            let frame = &mut model.groups[*at].brick;
            (frame.x, frame.y) = (snapped(left + x), snapped(top + y));
            (frame.width, frame.height) = (width.round(), height.round());
        }
    }

    for ((at, _), (x, y)) in going.iter().zip(&places.pieces) {
        put(model, *at, snapped(left + x), snapped(top + y));
    }
}

// What ties the blocks placed: the relations, the types of the columns, and what the views read
fn ties(model: &Model, sizes: &[TableSize], going: &[(At, usize)]) -> Vec<Tie> {
    let mut index: HashMap<At, usize> = HashMap::new();

    for (i, (at, _)) in going.iter().enumerate() {
        index.insert(*at, i);

        // What a group moved whole holds is tied by it
        if let At::Whole(group) = at {
            for own in held_by(model, *group) {
                index.insert(own, i);
            }
        }
    }

    // How far down its piece a table's row is
    let down = |table: usize, column: u32| {
        let piece = box_of(model, going[index[&At::Table(table)]].0);
        let own = box_of(model, At::Table(table));
        let inside = if model.tables[table].placed && own.height < piece.height {
            own.y - piece.y
        } else {
            0.0
        };
        inside + sizes[table].middle_of(column)
    };
    let mut ties: Vec<Tie> = model
        .links
        .iter()
        .filter(|link| !link.deleted && link.from != link.to)
        .filter_map(|link| {
            let from = *index.get(&At::Table(link.from))?;
            let to = *index.get(&At::Table(link.to))?;
            let (pointing, pointed) = link.def.drawn();

            (from != to).then(|| Tie {
                from,
                from_y: down(link.from, pointing),
                to,
                to_y: down(link.to, pointed),
                weight: 1.0,
            })
        })
        .collect();
    let names = model.type_names();

    for (&at, &from) in &index {
        if let At::Type(one) = at
            && let Some(view) = model.types[one].def.view()
        {
            for read in super::behaviour::reads_of(model, view) {
                if let Some(&to) = index.get(&read).filter(|to| **to != from) {
                    ties.push(Tie {
                        from,
                        from_y: f64::from(HEADER),
                        to,
                        to_y: f64::from(HEADER),
                        weight: TYPED,
                    });
                }
            }
        }

        let At::Table(table) = at else { continue };

        for column in &model.tables[table].def.columns {
            if let Some(one) = named_at(&column.kind, &names)
                && let Some(&to) = index.get(&At::Type(one)).filter(|to| **to != from)
            {
                ties.push(Tie {
                    from,
                    from_y: down(table, column.id),
                    to,
                    to_y: f64::from(HEADER),
                    weight: TYPED,
                });
            }
        }
    }

    // Read from a map: put in one order, for the same page to be arranged the same
    ties.sort_by(|a, b| {
        (a.from, a.to)
            .cmp(&(b.from, b.to))
            .then(a.from_y.total_cmp(&b.from_y))
    });
    ties
}

// A group's frame set around what it holds; whether it changed. One the person drew larger keeps its sides where they reach further
fn framed(model: &mut Model, group: usize, members: &[At]) -> bool {
    let held = around(members.iter().map(|at| box_of(model, *at)));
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
fn others(model: &Model, group: usize, members: &[At]) -> Vec<LayoutBox> {
    let mut boxes: Vec<LayoutBox> = blocks(model)
        .into_iter()
        .filter(|at| is_placed(model, *at) && !members.contains(at))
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

// What a group holds, its tables then its enums and named types
fn held_by(model: &Model, group: usize) -> Vec<At> {
    let tables = model.members(group).into_iter().map(At::Table);
    let types = model.type_members(group).into_iter().map(At::Type);

    tables.chain(types).collect()
}

// The brick of a table or of a type, none for what is no block
fn brick_of(model: &Model, at: At) -> Option<&BrickFields> {
    match at {
        At::Table(at) => Some(&model.tables[at].brick),
        At::Type(at) => Some(&model.types[at].brick),
        At::Whole(_) | At::Free(_) => None,
    }
}

fn is_placed(model: &Model, at: At) -> bool {
    match at {
        At::Table(at) => model.tables[at].placed,
        At::Type(at) => model.types[at].placed,
        At::Whole(_) | At::Free(_) => false,
    }
}

fn box_of(model: &Model, at: At) -> LayoutBox {
    let brick = match at {
        At::Table(at) => &model.tables[at].brick,
        At::Type(at) => &model.types[at].brick,
        At::Whole(group) => return with_title(frame_box(model, group)),
        At::Free(at) => return model.free[at].at,
    };

    LayoutBox {
        x: brick.x,
        y: brick.y,
        width: brick.width,
        height: brick.height,
    }
}

// A frame's box with its name's room above it
fn with_title(frame: LayoutBox) -> LayoutBox {
    LayoutBox {
        y: frame.y - TITLE,
        height: frame.height + TITLE,
        ..frame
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

// A block at its place; a group moved whole with all it holds, as they were among themselves
fn put(model: &mut Model, at: At, x: f64, y: f64) {
    match at {
        At::Table(at) => {
            let item = &mut model.tables[at];
            (item.brick.x, item.brick.y) = (x, y);
            item.placed = true;
        }
        At::Type(at) => {
            let item = &mut model.types[at];
            (item.brick.x, item.brick.y) = (x, y);
            item.placed = true;
        }
        At::Whole(group) => {
            let members = held_by(model, group);
            let frame = &mut model.groups[group].brick;
            let (dx, dy) = (x - frame.x, y + TITLE - frame.y);
            (frame.x, frame.y) = (snapped(x), snapped(y + TITLE));

            for own in members {
                let brick = match own {
                    At::Type(at) => &mut model.types[at].brick,
                    At::Table(at) => &mut model.tables[at].brick,
                    At::Whole(_) | At::Free(_) => continue,
                };
                (brick.x, brick.y) = (snapped(brick.x + dx), snapped(brick.y + dy));
            }
        }
        At::Free(at) => {
            let Free { at, .. } = &mut model.free[at];
            (at.x, at.y) = (x, y);
        }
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
