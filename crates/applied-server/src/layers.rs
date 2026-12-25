// The layers of a page (docs/specs/layers-and-modes.md, step 2): the rows its tree lists, read a
// block at a time, since the page holds the chunks in view alone and may have a million objects; and
// what is hidden on it, which no chunk in view may tell of an arrow's far end.
//
// A list is what a page, a frame or a group holds itself, the front first; under a frame that lays
// its children out, in the order they are read in. A group stands where its frontmost member does.
// The arrows are listed apart, under the innermost frame that holds both their ends: their frames
// are worked out once a change (ArrowHolders), as that reads every arrow.

use std::collections::{HashMap, HashSet};

use applied_contracts::brick::{
    SHAPE_ICON, SHAPE_STROKE, border_halves, groups_from_blob, groups_to_blob, inside_at,
};
use applied_contracts::grid::grid_plain;
use applied_contracts::layout::{LAYOUT_NONE, LayoutBox, flow_of, read_order, unpack_layout};
use applied_contracts::layout_more::parse_more;
use applied_contracts::rich_text::rich_plain;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};

use crate::changes::MAX_FRAME_DEPTH;
use crate::db::DbError;

/// The rows of a block.
pub const LAYERS_BLOCK: usize = 200;

// The letters of a text a row is given: more than the column is wide
const LABEL_LETTERS: usize = 120;

// A brick's region, in the words of brick_layer_idx, so that it is read from it
const REGION: &str = "(CASE WHEN x < 1073741824.0 OR y < 1073741824.0 THEN 0
        ELSE CAST((y - 1073741824.0) / 1048576.0 AS INTEGER) * 1024
           + CAST((x - 1073741824.0) / 1048576.0 AS INTEGER) + 1 END)";

/// Within
///
/// Usage:  what a list is of: a page's region, the frame in it (0 for the page itself), and the
/// groups entered there, from the outermost (none for the frame's or the page's own list).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Within {
    pub region: i64,
    pub frame: i64,
    pub groups: Vec<u32>,
}

impl Within {
    /// parse
    ///
    /// Args:    region: the page's; text: the request's `in`: "" for the page, "12" for a frame,
    ///          "g5.7" for the group 7 within the group 5 of the page, "12g5" for one in a frame
    /// Returns: the list asked, None for a text that names none
    pub fn parse(region: i64, text: &str) -> Option<Self> {
        let (frame, groups) = match text.split_once('g') {
            Some((frame, groups)) => (
                frame,
                groups
                    .split('.')
                    .map(|group| group.parse().ok())
                    .collect::<Option<_>>()?,
            ),
            None => (text, Vec::new()),
        };

        Some(Self {
            region,
            frame: if frame.is_empty() {
                0
            } else {
                frame.parse().ok().filter(|&id| id > 0)?
            },
            groups,
        })
    }

    // As the request names it
    fn name(&self) -> String {
        let frame = match self.frame {
            0 => String::new(),
            frame => frame.to_string(),
        };

        if self.groups.is_empty() {
            return frame;
        }

        let groups: Vec<String> = self.groups.iter().map(u32::to_string).collect();

        format!("{frame}g{}", groups.join("."))
    }

    fn group(mut self, id: u32) -> Self {
        self.groups.push(id);
        self
    }
}

// A row: a brick, or a group with what is told of its members
#[derive(Clone, Debug)]
enum Unit {
    Brick(i64),
    Group {
        id: u32,
        // Its frontmost member
        lead: i64,
        holds: usize,
        hidden: bool,
        locked: bool,
    },
}

// A brick of a list, as its place in it is worked out
struct Member {
    id: i64,
    order: i64,
    groups: Vec<u32>,
    shape: u8,
    place: LayoutBox,
    absolute: bool,
    hidden: bool,
    locked: bool,
    border: f64,
    more: String,
}

const MEMBER_COLUMNS: &str = "id, ord, groups, shape, x, y, width, height, absolute, hidden, locked, border, border_width, layout_more";

fn member_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<Member> {
    Ok(Member {
        id: row.get(0)?,
        order: row.get(1)?,
        groups: groups_from_blob(&row.get::<_, Vec<u8>>(2)?),
        shape: row.get(3)?,
        place: LayoutBox {
            x: row.get(4)?,
            y: row.get(5)?,
            width: row.get(6)?,
            height: row.get(7)?,
        },
        absolute: row.get(8)?,
        hidden: row.get(9)?,
        locked: row.get(10)?,
        border: f64::from(border_halves(row.get(11)?, row.get(12)?)) / 2.0,
        more: row.get(13)?,
    })
}

// The bricks a list is made of, in its order. Not for a page's own list, which may be a million
fn members(connection: &Connection, within: &Within) -> Result<Vec<Member>, DbError> {
    let mut members: Vec<Member> = if let Some(outer) = within.groups.first() {
        let frame = (within.frame != 0).then_some(within.frame);
        connection
            .prepare_cached(&format!(
                "SELECT {MEMBER_COLUMNS} FROM brick
                 WHERE groups <> x'' AND substr(groups, 1, 4) = ?1 AND parent IS ?2 AND {REGION} = ?3"
            ))?
            .query_map(
                params![groups_to_blob(&[*outer]), frame, within.region],
                member_of,
            )?
            .collect::<Result<_, _>>()?
    } else {
        connection
            .prepare_cached(&format!(
                "SELECT {MEMBER_COLUMNS} FROM brick WHERE parent = ?1 AND {REGION} = ?2"
            ))?
            .query_map(params![within.frame, within.region], member_of)?
            .collect::<Result<_, _>>()?
    };
    members.retain(|member| member.groups.starts_with(&within.groups));
    members.sort_unstable_by_key(|member| std::cmp::Reverse((member.order, member.id)));

    if within.frame != 0 {
        read_by_layout(connection, within.frame, &mut members)?;
    }

    Ok(members)
}

// The children of a frame that lays them out put in the order they are read in; those out of the
// layout (absolute, drawn) stay first, over the others as on the board. A locked or a hidden one
// keeps its place among the rest
fn read_by_layout(
    connection: &Connection,
    frame: i64,
    members: &mut Vec<Member>,
) -> Result<(), DbError> {
    let Some((layout, more)) = connection
        .prepare_cached("SELECT layout, layout_more FROM brick WHERE id = ?1 AND shape = 5")?
        .query_row([frame], |row| {
            Ok((row.get::<_, u32>(0)?, row.get::<_, String>(1)?))
        })
        .optional()?
    else {
        return Ok(());
    };
    let layout = unpack_layout(layout);

    if layout.mode == LAYOUT_NONE {
        return Ok(());
    }

    let (mut over, laid): (Vec<Member>, Vec<Member>) = std::mem::take(members)
        .into_iter()
        .partition(|member| member.absolute || member.shape == SHAPE_STROKE);
    let flow = flow_of(
        layout,
        &parse_more(&more),
        laid.iter().map(|member| {
            (
                member.border,
                parse_more(&member.more).span_rows.unwrap_or(1),
            )
        }),
    );
    // A hidden one stands a step before the child it comes before (hidden_places): given that one's
    // size, so that its own does not stretch the line it is read in
    let beside = |member: &Member| {
        laid.iter().find(|other| {
            !other.hidden
                && (other.place.x - member.place.x).abs() + (other.place.y - member.place.y).abs()
                    < 1.0
        })
    };
    let boxes: Vec<(LayoutBox, u32)> = laid
        .iter()
        .map(|member| {
            let sized = Some(member)
                .filter(|member| member.hidden)
                .and_then(beside)
                .unwrap_or(member);

            (
                LayoutBox {
                    x: member.place.x,
                    y: member.place.y,
                    width: sized.place.width,
                    height: sized.place.height,
                },
                member.id as u32,
            )
        })
        .collect();
    let order = read_order(layout.mode, &boxes, flow);
    let mut laid: Vec<Option<Member>> = laid.into_iter().map(Some).collect();
    over.extend(order.into_iter().filter_map(|i| laid[i].take()));
    *members = over;

    Ok(())
}

// The rows of a list's bricks: a group at its first member's place
fn gathered(within: &Within, members: &[Member]) -> Vec<Unit> {
    let depth = within.groups.len();
    let mut places: HashMap<u32, usize> = HashMap::new();
    let mut units: Vec<Unit> = Vec::with_capacity(members.len());

    for member in members {
        let Some(&group) = member.groups.get(depth) else {
            units.push(Unit::Brick(member.id));
            continue;
        };

        if let Some(&at) = places.get(&group)
            && let Unit::Group {
                holds,
                hidden,
                locked,
                ..
            } = &mut units[at]
        {
            *holds += 1;
            *hidden &= member.hidden;
            *locked &= member.locked;
            continue;
        }

        places.insert(group, units.len());
        units.push(Unit::Group {
            id: group,
            lead: member.id,
            holds: 1,
            hidden: member.hidden,
            locked: member.locked,
        });
    }

    units
}

// The groups of a page's own list: each one's row by its frontmost member, and the members that
// have none, with their order. Few bricks are in a group, and an index names them
struct PageGroups {
    leads: HashMap<i64, Unit>,
    others: HashMap<i64, i64>,
}

fn page_groups(connection: &Connection, within: &Within) -> Result<PageGroups, DbError> {
    let mut members: Vec<Member> = connection
        .prepare_cached(&format!(
            "SELECT {MEMBER_COLUMNS} FROM brick INDEXED BY brick_group_idx
             WHERE groups <> x'' AND parent IS NULL AND {REGION} = ?1"
        ))?
        .query_map([within.region], member_of)?
        .collect::<Result<_, _>>()?;
    members.sort_unstable_by_key(|member| std::cmp::Reverse((member.order, member.id)));
    let mut units = gathered(within, &members).into_iter();
    let mut seen = HashSet::new();
    let mut leads = HashMap::new();
    let mut others = HashMap::new();

    for member in &members {
        if seen.insert(member.groups.first()) {
            leads.extend(units.next().map(|unit| (member.id, unit)));
        } else {
            others.insert(member.id, member.order);
        }
    }

    Ok(PageGroups { leads, others })
}

// The rows of a page's own list from `from` on, a block at most, read through brick_layer_idx
fn page_units(
    connection: &Connection,
    within: &Within,
    groups: &PageGroups,
    from: usize,
    total: usize,
) -> Result<Vec<Unit>, DbError> {
    // A block of the second half is reached from the end, its rows then read backwards
    let count = LAYERS_BLOCK.min(total.saturating_sub(from));

    if groups.others.is_empty() && from > total / 2 {
        let ids: Vec<i64> = connection
            .prepare_cached(&format!(
                "SELECT id FROM brick INDEXED BY brick_layer_idx
                 WHERE parent IS NULL AND {REGION} = ?1 ORDER BY ord, id LIMIT ?2 OFFSET ?3"
            ))?
            .query_map(
                params![
                    within.region,
                    count as i64,
                    total.saturating_sub(from + count) as i64
                ],
                |row| row.get(0),
            )?
            .collect::<Result<_, _>>()?;

        return Ok(ids
            .into_iter()
            .rev()
            .map(|id| groups.leads.get(&id).cloned().unwrap_or(Unit::Brick(id)))
            .collect());
    }

    let mut statement = connection.prepare_cached(&format!(
        "SELECT id FROM brick INDEXED BY brick_layer_idx
         WHERE parent IS NULL AND {REGION} = ?1 ORDER BY ord DESC, id DESC LIMIT -1 OFFSET ?2"
    ))?;
    // Past the rows before by the index alone; with groups, counted one by one, as some of their
    // members have no row
    let skipped = if groups.others.is_empty() { from } else { 0 };
    let mut rows = statement.query(params![within.region, skipped as i64])?;
    let mut left = from - skipped;
    let mut units = Vec::with_capacity(LAYERS_BLOCK);

    while units.len() < LAYERS_BLOCK
        && let Some(row) = rows.next()?
    {
        let id: i64 = row.get(0)?;

        if groups.others.contains_key(&id) {
            continue;
        }

        if left > 0 {
            left -= 1;
            continue;
        }

        units.push(groups.leads.get(&id).cloned().unwrap_or(Unit::Brick(id)));
    }

    Ok(units)
}

// The first line of a text as a row shows it
fn label(text: &str, rich: bool) -> String {
    let plain = if rich {
        rich_plain(text)
    } else {
        grid_plain(text).to_owned()
    };

    plain
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("")
        .chars()
        .take(LABEL_LETTERS)
        .collect()
}

// A brick's row, None for one deleted since
fn brick_row(connection: &Connection, id: i64) -> Result<Option<Value>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT shape, look, layout,
                    CASE WHEN shape IN (10, 11)
                         THEN concat_ws('.', nullif(definition ->> '$.schema', ''), definition ->> '$.name')
                         ELSE text END,
                    rich, name, hidden, locked, absolute,
                    CASE WHEN shape = 5 THEN (SELECT count(*) FROM brick c WHERE c.parent = brick.id)
                         ELSE 0 END,
                    ord, x, y, width, height
             FROM brick WHERE id = ?1",
        )?
        .query_row([id], |row| {
            let shape: u8 = row.get(0)?;
            let mut value = Map::new();
            value.insert("id".into(), json!(id));
            value.insert("shape".into(), json!(shape));
            value.insert("order".into(), json!(row.get::<_, i64>(10)?));
            let side = |at: usize| row.get::<_, f64>(at);
            let place = [side(11)?, side(12)?, side(13)?, side(14)?];
            value.insert("box".into(), json!(place));

            for (key, at) in [("look", 1), ("layout", 2), ("holds", 9)] {
                let given: i64 = row.get(at)?;

                if given != 0 {
                    value.insert(key.into(), json!(given));
                }
            }

            let mut text = label(&row.get::<_, String>(3)?, row.get(4)?);

            // An icon's text is its name in the library, whose last part says it; a table's and an
            // enum's name is in their definition (docs/specs/database-diagram.md)
            if shape == SHAPE_ICON {
                text = text.rsplit('/').next().unwrap_or_default().to_owned();
            }

            for (key, given) in [("name", row.get(5)?), ("text", text)] {
                if !given.is_empty() {
                    value.insert(key.into(), json!(given));
                }
            }

            for (key, at) in [("hidden", 6), ("locked", 7), ("absolute", 8)] {
                if row.get::<_, bool>(at)? {
                    value.insert(key.into(), json!(true));
                }
            }

            Ok(Value::Object(value))
        })
        .optional()?)
}

// Where a brick is: its order, and its box `[x, y, width, height]`
fn place_of(connection: &Connection, id: i64) -> Result<(Value, Value), DbError> {
    Ok(connection
        .prepare_cached("SELECT ord, x, y, width, height FROM brick WHERE id = ?1")?
        .query_row([id], |row| {
            let side = |at: usize| row.get::<_, f64>(at);

            Ok((
                json!(row.get::<_, i64>(0)?),
                json!([side(1)?, side(2)?, side(3)?, side(4)?]),
            ))
        })?)
}

fn rows_of(connection: &Connection, units: &[Unit]) -> Result<Vec<Value>, DbError> {
    let mut rows = Vec::with_capacity(units.len());

    for unit in units {
        match unit {
            Unit::Brick(id) => rows.extend(brick_row(connection, *id)?),
            Unit::Group {
                id,
                lead,
                holds,
                hidden,
                locked,
            } => {
                let mut row = json!({ "group": id, "holds": holds, "lead": lead });
                let (order, place) = place_of(connection, *lead)?;
                row["order"] = order;
                row["box"] = place;

                for (key, set) in [("hidden", hidden), ("locked", locked)] {
                    if *set {
                        row[key] = json!(true);
                    }
                }

                rows.push(row);
            }
        }
    }

    Ok(rows)
}

/// page_bricks
///
/// Args:    connection: a reader; region: a page's
/// Returns: how many of its bricks are in no frame
/// Purpose: counted apart, as it reads them all: 40 ms for a million, kept until the next change
pub fn page_bricks(connection: &Connection, region: i64) -> Result<usize, DbError> {
    let bricks: i64 = connection
        .prepare_cached(&format!(
            "SELECT count(*) FROM brick INDEXED BY brick_layer_idx
             WHERE parent IS NULL AND {REGION} = ?1"
        ))?
        .query_row([region], |row| row.get(0))?;

    Ok(bricks as usize)
}

/// layers
///
/// Args:    connection: a reader; within: the list asked; from: the rows before the block;
///          page_bricks: how many bricks the page's own list is made of (page_bricks)
/// Returns: `{ total, from, rows }`: how many rows the list has, and a block of them in their order
///          (docs/specs/layers-and-modes.md, item 22). A brick's is `{ id, shape, order, box, look?,
///          layout?, holds?, name?, text?, hidden?, locked?, absolute? }`, a group's `{ group, holds,
///          lead, order, box, hidden?, locked? }`, its frontmost member and where that one is, hidden
///          or locked when all its members are
pub fn layers(
    connection: &Connection,
    within: &Within,
    from: usize,
    page_bricks: usize,
) -> Result<Value, DbError> {
    let (total, units) = if within.frame == 0 && within.groups.is_empty() {
        let groups = page_groups(connection, within)?;
        let total = page_bricks - groups.others.len();

        (total, page_units(connection, within, &groups, from, total)?)
    } else {
        let units = gathered(within, &members(connection, within)?);

        (
            units.len(),
            units.into_iter().skip(from).take(LAYERS_BLOCK).collect(),
        )
    };

    Ok(json!({ "total": total, "from": from, "rows": rows_of(connection, &units)? }))
}

/// layer_path
///
/// Args:    connection: a reader; region: the page's; id: a brick's
/// Returns: where its row is: each list to unfold down to it, from the page's own, with the place in
///          it of the row that holds the brick, `[{ in, index }]`; none for a brick not of the page
/// Purpose: what is selected on the board is shown in the layers (item 23)
pub fn layer_path(connection: &Connection, region: i64, id: i64) -> Result<Value, DbError> {
    let mut chain = Vec::new();
    let mut at = id;

    while chain.len() <= MAX_FRAME_DEPTH {
        let found = connection
            .prepare_cached("SELECT parent, ord, groups, x, y FROM brick WHERE id = ?1")?
            .query_row([at], |row| {
                Ok((
                    row.get::<_, Option<i64>>(0)?.unwrap_or(0),
                    row.get::<_, i64>(1)?,
                    groups_from_blob(&row.get::<_, Vec<u8>>(2)?),
                    inside_at(row.get(3)?, row.get(4)?),
                ))
            })
            .optional()?;
        let Some((parent, order, groups, _)) =
            found.filter(|(_, _, _, inside)| i64::from(*inside) == region)
        else {
            return Ok(json!([]));
        };
        chain.push((at, parent, order, groups));

        if parent == 0 {
            break;
        }

        at = parent;
    }

    let mut path = Vec::new();

    for (id, parent, order, groups) in chain.into_iter().rev() {
        let mut within = Within {
            region,
            frame: parent,
            groups: Vec::new(),
        };

        loop {
            let group = groups.get(within.groups.len()).copied();
            let index = if within.frame == 0 && within.groups.is_empty() {
                page_index(connection, &within, (order, id), group)?
            } else {
                gathered(&within, &members(connection, &within)?)
                    .iter()
                    .position(|unit| match unit {
                        Unit::Brick(brick) => *brick == id,
                        Unit::Group { id, .. } => Some(*id) == group,
                    })
                    .unwrap_or(0)
            };
            path.push(json!({ "in": within.name(), "index": index }));

            let Some(group) = group else {
                break;
            };
            within = within.group(group);
        }
    }

    Ok(json!(path))
}

// The place in a page's own list of a brick, given by its order and id, or of the group it is in
fn page_index(
    connection: &Connection,
    within: &Within,
    brick: (i64, i64),
    group: Option<u32>,
) -> Result<usize, DbError> {
    let groups = page_groups(connection, within)?;
    let lead = groups
        .leads
        .iter()
        .find(|(_, unit)| matches!(unit, Unit::Group { id, .. } if Some(*id) == group))
        .map(|(&id, _)| id);
    let (order, id) = match lead {
        Some(lead) => {
            connection.query_row("SELECT ord, id FROM brick WHERE id = ?1", [lead], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?
        }
        None => brick,
    };
    let before: i64 = connection
        .prepare_cached(&format!(
            "SELECT (SELECT count(*) FROM brick INDEXED BY brick_layer_idx
                     WHERE parent IS NULL AND {REGION} = ?1 AND ord > ?2)
                  + (SELECT count(*) FROM brick INDEXED BY brick_layer_idx
                     WHERE parent IS NULL AND {REGION} = ?1 AND ord = ?2 AND id > ?3)"
        ))?
        .query_row(params![within.region, order, id], |row| row.get(0))?;
    let others = groups
        .others
        .iter()
        .filter(|&(&other, &at)| (at, other) > (order, id))
        .count();

    Ok(before as usize - others)
}

// The region an arrow is in, from its ends' bricks, else its own point; an end carried along has its
// place from the other's. `a` the arrow, `s` and `e` its bricks
const ARROW_PLACE: &str = "coalesce(s.x, e.x, iif(a.start_carried, a.end_x, a.start_x)),
       coalesce(s.y, e.y, iif(a.start_carried, a.end_y, a.start_y))";
const ARROW_ENDS: &str = "arrow a LEFT JOIN brick s ON s.id = a.start_brick
       LEFT JOIN brick e ON e.id = a.end_brick";

/// ArrowHolders
///
/// Usage:  the arrows of the whole board by where they are listed, as they were at `at`, its version
/// and its last change:
/// ArrowHolders::read, then `counts` and `rows`. Kept between requests while the board is the same.
pub struct ArrowHolders {
    pub at: (i64, i64),
    // By region and frame (0 for the page), the front first
    lists: HashMap<(i64, i64), Vec<i64>>,
}

impl ArrowHolders {
    /// read
    ///
    /// Args:    connection: a reader; at: the board's version and last change, read in the same
    ///          snapshot
    /// Returns: every arrow under the innermost frame that holds both its ends, its page otherwise
    pub fn read(connection: &Connection, at: (i64, i64)) -> Result<Self, DbError> {
        let mut parents: HashMap<i64, i64> = HashMap::new();
        let mut parent_of =
            connection.prepare("SELECT parent FROM brick WHERE id = ?1 AND shape = 5")?;
        let mut above = |frame: i64| -> Result<Vec<i64>, DbError> {
            let mut chain = Vec::new();
            let mut at = frame;

            while at != 0 && chain.len() <= MAX_FRAME_DEPTH {
                chain.push(at);
                at = match parents.get(&at) {
                    Some(&parent) => parent,
                    None => {
                        let parent = parent_of
                            .query_row([at], |row| row.get::<_, Option<i64>>(0))
                            .optional()?
                            .flatten()
                            .unwrap_or(0);
                        parents.insert(at, parent);
                        parent
                    }
                };
            }

            Ok(chain)
        };
        let mut lists: HashMap<(i64, i64), Vec<i64>> = HashMap::new();
        let mut statement = connection.prepare(&format!(
            "SELECT a.id, s.parent, e.parent, {ARROW_PLACE} FROM {ARROW_ENDS}
             ORDER BY a.ord IS NULL DESC, a.ord DESC, a.id DESC"
        ))?;
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            let ends: (Option<i64>, Option<i64>) = (row.get(1)?, row.get(2)?);
            let frame = match ends {
                (Some(start), Some(end)) if start == end => start,
                (Some(start), Some(end)) => {
                    let holders = above(start)?;
                    above(end)?
                        .into_iter()
                        .find(|frame| holders.contains(frame))
                        .unwrap_or(0)
                }
                _ => 0,
            };
            let region = i64::from(inside_at(row.get(3)?, row.get(4)?));
            lists.entry((region, frame)).or_default().push(row.get(0)?);
        }

        Ok(Self { at, lists })
    }

    /// counts
    ///
    /// Args:    region: a page's
    /// Returns: how many arrows each list of the page has, by its frame's id, "0" for its own
    pub fn counts(&self, region: i64) -> Value {
        Value::Object(
            self.lists
                .iter()
                .filter(|((of, _), _)| *of == region)
                .map(|((_, frame), arrows)| (frame.to_string(), json!(arrows.len())))
                .collect(),
        )
    }

    /// path
    ///
    /// Args:    connection: a reader; region: a page's; id: an arrow's
    /// Returns: where its row is, as layer_path, its last step in the arrows of a frame or of the
    ///          page, `{ in, index, arrows: true }`; none for an arrow not of the page
    pub fn path(&self, connection: &Connection, region: i64, id: i64) -> Result<Value, DbError> {
        let found = self
            .lists
            .iter()
            .filter(|((of, _), _)| *of == region)
            .find_map(|((_, frame), arrows)| {
                let at = arrows.iter().position(|&arrow| arrow == id)?;
                Some((*frame, at))
            });
        let Some((frame, index)) = found else {
            return Ok(json!([]));
        };
        let mut path = match frame {
            0 => Vec::new(),
            _ => match layer_path(connection, region, frame)? {
                Value::Array(path) => path,
                _ => Vec::new(),
            },
        };
        let within = Within {
            region,
            frame,
            groups: Vec::new(),
        };
        path.push(json!({ "in": within.name(), "index": index, "arrows": true }));

        Ok(json!(path))
    }

    /// rows
    ///
    /// Args:    connection: a reader; region: a page's; frame: one of its, 0 for the page; from: the
    ///          rows before the block
    /// Returns: `{ total, from, rows }`, each row `{ arrow, name?, text?, hidden?, locked? }`
    pub fn rows(
        &self,
        connection: &Connection,
        region: i64,
        frame: i64,
        from: usize,
    ) -> Result<Value, DbError> {
        let arrows = self
            .lists
            .get(&(region, frame))
            .map_or(&[][..], Vec::as_slice);
        let mut rows = Vec::new();
        let mut statement = connection
            .prepare_cached("SELECT name, text, hidden, locked FROM arrow WHERE id = ?1")?;

        for id in arrows.iter().skip(from).take(LAYERS_BLOCK) {
            let row = statement
                .query_row([id], |row| {
                    let mut value = Map::new();
                    value.insert("arrow".into(), json!(id));
                    let text = label(&row.get::<_, String>(1)?, false);

                    for (key, given) in [("name", row.get(0)?), ("text", text)] {
                        if !given.is_empty() {
                            value.insert(key.into(), json!(given));
                        }
                    }

                    for (key, at) in [("hidden", 2), ("locked", 3)] {
                        if row.get::<_, bool>(at)? {
                            value.insert(key.into(), json!(true));
                        }
                    }

                    Ok(Value::Object(value))
                })
                .optional()?;
            rows.extend(row);
        }

        Ok(json!({ "total": arrows.len(), "from": from, "rows": rows }))
    }
}

/// The hidden bricks, with all the hidden frames hold, at any depth: `held`, for a query to follow.
pub const HIDDEN_HELD: &str = "WITH RECURSIVE held(id) AS (
       SELECT id FROM brick WHERE hidden = 1
       UNION SELECT brick.id FROM brick JOIN held ON brick.parent = held.id)";

/// Hidden
///
/// Usage:  what is hidden on the board (docs/specs/layers-and-modes.md, item 27): Hidden::read, then
/// asked of a brick or of an arrow. Empty, after one look at two indexes, where nothing is.
#[derive(Default)]
pub struct Hidden {
    bricks: HashSet<i64>,
    arrows: HashSet<i64>,
}

impl Hidden {
    /// read
    ///
    /// Args:    connection: a reader
    /// Returns: the bricks hidden, on their own or by a frame that holds them, and the arrows
    ///          hidden, on their own, by an end's brick, or by the arrow an end lies on
    pub fn read(connection: &Connection) -> Result<Self, DbError> {
        let any: bool = connection
            .prepare_cached(
                "SELECT EXISTS (SELECT 1 FROM brick WHERE hidden = 1)
                     OR EXISTS (SELECT 1 FROM arrow WHERE hidden = 1)",
            )?
            .query_row([], |row| row.get(0))?;

        if !any {
            return Ok(Self::default());
        }

        let bricks: HashSet<i64> = connection
            .prepare_cached(&format!("{HIDDEN_HELD} SELECT id FROM held"))?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let mut left: Vec<i64> = connection
            .prepare_cached(&format!(
                "{HIDDEN_HELD} SELECT id FROM arrow WHERE hidden = 1
                 OR start_brick IN (SELECT id FROM held) OR end_brick IN (SELECT id FROM held)"
            ))?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let mut arrows: HashSet<i64> = left.iter().copied().collect();
        let mut on = connection.prepare_cached(
            "SELECT id FROM arrow WHERE start_arrow = ?1 AND start_arrow != 0
             UNION SELECT id FROM arrow WHERE end_arrow = ?1 AND end_arrow != 0",
        )?;

        while let Some(arrow) = left.pop() {
            for guest in on.query_map([arrow], |row| row.get::<_, i64>(0))? {
                let guest = guest?;

                if arrows.insert(guest) {
                    left.push(guest);
                }
            }
        }

        Ok(Self { bricks, arrows })
    }

    /// arrow, brick
    ///
    /// Args:    id: an arrow's, or a brick's
    /// Returns: whether it is hidden, on its own, by an end or by a frame
    pub fn arrow(&self, id: i64) -> bool {
        self.arrows.contains(&id)
    }

    pub fn brick(&self, id: i64) -> bool {
        self.bricks.contains(&id)
    }

    /// is_empty
    ///
    /// Returns: whether nothing is hidden
    pub fn is_empty(&self) -> bool {
        self.bricks.is_empty() && self.arrows.is_empty()
    }
}

/// hidden_json
///
/// Args:    connection: a reader; region: a page's
/// Returns: `{ bricks, arrows, ends }`: the ids hidden on their own, what "Show all" shows, and
///          those of the arrows hidden by an end, which the page cannot tell when the chunk of that
///          end is not read
pub fn hidden_json(connection: &Connection, region: i64) -> Result<Value, DbError> {
    let hidden = Hidden::read(connection)?;

    if hidden.is_empty() {
        return Ok(json!({ "bricks": [], "arrows": [], "ends": [] }));
    }

    let bricks: Vec<i64> = connection
        .prepare_cached(&format!(
            "SELECT id FROM brick WHERE hidden = 1 AND {REGION} = ?1 ORDER BY id"
        ))?
        .query_map([region], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut own = Vec::new();
    let mut ends = Vec::new();
    let mut statement = connection.prepare_cached(&format!(
        "SELECT a.hidden, {ARROW_PLACE} FROM {ARROW_ENDS} WHERE a.id = ?1"
    ))?;
    let mut arrows: Vec<i64> = hidden.arrows.into_iter().collect();
    arrows.sort_unstable();

    for id in arrows {
        let (hides, at): (bool, u32) = statement.query_row([id], |row| {
            Ok((row.get(0)?, inside_at(row.get(1)?, row.get(2)?)))
        })?;

        if i64::from(at) == region {
            if hides { &mut own } else { &mut ends }.push(id);
        }
    }

    Ok(json!({ "bricks": bricks, "arrows": own, "ends": ends }))
}
