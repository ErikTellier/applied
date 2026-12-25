// The board in SQLite (docs/specs/engine-optimisation.md, docs/specs/brick.md), as apps/api's
// board.store.ts kept it in PostgreSQL: its bricks (one row a brick), written by the seed with
// what it bakes (board_chunk, board_preview, board_arrows) and the board's row last; read back
// for the description, a chunk or the preview only for the board's current version.

use std::collections::HashMap;

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::{
    Bricks, DASH_DOTTED, INSIDE_ORIGIN, MAX_GROUP_ID, ORDER_START, angle_of, groups_from_blob,
    groups_to_blob, in_inside,
};
use applied_contracts::chunk::cell_of;
use applied_contracts::numbers::{f32_stored, f32_value, json_f32, json_number};
use applied_contracts::stroke::to_base64;
use applied_contracts::title::DEFAULT_TITLE;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Map, Value, json};

use crate::arrows::{read_arrows, write_seed_arrows};
use crate::bake::bake_board;
use crate::containers::contained;
use crate::db::{DbError, next_board_version};
use crate::listed::{Lines, Listed};
use crate::notebook::{notebook_json, reset_notebook};
use crate::remarks::REMARK_REV_SQL;
use crate::thumbs::{bake_thumbs_on, read_portals, region_chunks};

/// BoardState
///
/// Usage:  what changes the description: the version, the last change saved, the last baked,
/// the preview's revision, the title's, the last thumbnail's (docs/specs/portals.md), the notebook's
/// revision and the count of the board's own colours (docs/specs/free-values.md); `tag` names
/// them together (the description's ETag).
#[derive(Clone, Debug, PartialEq)]
pub struct BoardState {
    pub version: i64,
    pub seq: i64,
    pub baked: i64,
    pub preview_rev: i64,
    pub title_rev: i64,
    pub thumb_rev: i64,
    pub notebook_rev: i64,
    pub colours: i64,
    /// The prefabs' revision (docs/specs/variables-and-prefabs.md, step 3).
    pub prefab_rev: i64,
    /// The remarks' revision (docs/specs/one-simple-app.md, item 27).
    pub remark_rev: i64,
    pub tag: String,
}

impl BoardState {
    // One argument a part of the tag, each read by the same query
    #[allow(clippy::too_many_arguments)]
    fn new(
        version: i64,
        seq: i64,
        baked: i64,
        preview_rev: i64,
        title_rev: i64,
        thumb_rev: i64,
        notebook_rev: i64,
        colours: i64,
        prefab_rev: i64,
        remark_rev: i64,
    ) -> Self {
        Self {
            version,
            seq,
            baked,
            preview_rev,
            title_rev,
            thumb_rev,
            notebook_rev,
            colours,
            prefab_rev,
            remark_rev,
            tag: format!(
                "{version}.{seq}.{baked}.{preview_rev}.{title_rev}.{thumb_rev}.{notebook_rev}.{colours}.{prefab_rev}.{remark_rev}"
            ),
        }
    }
}

// The last thumbnail's revision: a thumbnail baked again changes the description (its portals)
const THUMB_REV_SQL: &str = "coalesce((SELECT max(rev) FROM inside_thumb), 0)";

// The count of the board's own colours, and the revision of its variables: a colour added, or a
// variable's value changed, changes the description (docs/specs/free-values.md,
// docs/specs/variables-and-prefabs.md). A board holds fewer than 256 colours, so the two never
// meet in one number.
const COLOURS_SQL: &str =
    "((SELECT count(*) FROM colour) + 256 * (SELECT variables_rev FROM board))";

// The prefabs' revision: a prefab made, renamed, or a copy's link changed, changes the description
const PREFAB_REV_SQL: &str = "coalesce((SELECT value FROM meta WHERE key = 'prefab_rev'), 0)";

// The last change saved, counted from the logs: the last baked once they are emptied
const SEQ_SQL: &str = "max(board.baked, coalesce((SELECT max(seq) FROM brick_change), 0),
     coalesce((SELECT max(seq) FROM arrow_change), 0))";

/// read_state
///
/// Args:    connection
/// Returns: the board's state, None when there is no board: one query
pub fn read_state(connection: &Connection) -> Result<Option<BoardState>, DbError> {
    Ok(connection
        .query_row(
            &format!(
                "SELECT version, {SEQ_SQL}, baked, coalesce((SELECT rev FROM board_preview), 0), title_rev, {THUMB_REV_SQL}, notebook_rev, {COLOURS_SQL}, {PREFAB_REV_SQL}, {REMARK_REV_SQL} FROM board"
            ),
            [],
            |row| Ok(BoardState::new(row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get(6)?, row.get(7)?, row.get(8)?, row.get(9)?)),
        )
        .optional()?)
}

/// KnownBoard
///
/// Usage:  a description (the body of GET /v1/board, its variables apart: crate::listed) and the state it
///         was read at.
#[derive(Clone)]
pub struct KnownBoard {
    pub state: BoardState,
    rest: Vec<u8>,
    pub lines: std::sync::Arc<Lines>,
}

impl KnownBoard {
    /// body
    ///
    /// Args:    known: the list of variables the page has, if it is remembered
    /// Returns: the description as it is sent, with the variables that differ from those known alone
    pub fn body(self, known: Option<&Listed>) -> Vec<u8> {
        self.lines.within(self.rest, known)
    }
}

/// read_board_since
///
/// Args:    connection; known: the description last read, if any
/// Returns: the description and its state, `known` itself while the state is unchanged; None
/// when there is no board
pub fn read_board_since(
    connection: &mut Connection,
    known: Option<&KnownBoard>,
) -> Result<Option<KnownBoard>, DbError> {
    read_board_with(connection, known, crate::variables::lines_json)
}

/// read_board_with
///
/// Args:    connection, known: as read_board_since; lines: gives the project's lines as
///          crate::variables::lines_json does, from the description's snapshot
/// Returns: as read_board_since
/// Purpose: the server keeps the lines calculated from one description to the next (App::engine)
pub fn read_board_with(
    connection: &mut Connection,
    known: Option<&KnownBoard>,
    lines: impl FnOnce(&Connection) -> Result<Value, DbError>,
) -> Result<Option<KnownBoard>, DbError> {
    let Some(state) = read_state(connection)? else {
        return Ok(None);
    };

    if let Some(known) = known.filter(|known| known.state.tag == state.tag) {
        return Ok(Some(known.clone()));
    }

    describe_board(connection, lines)
}

/// read_board
///
/// Args:    connection
/// Returns: the board's description, in one read transaction (a snapshot: the chunks are those of
/// its version even while a seed replaces the board), and the state it was read at; None when
/// there is no board
pub fn read_board(connection: &mut Connection) -> Result<Option<KnownBoard>, DbError> {
    describe_board(connection, crate::variables::lines_json)
}

fn describe_board(
    connection: &mut Connection,
    lines: impl FnOnce(&Connection) -> Result<Value, DbError>,
) -> Result<Option<KnownBoard>, DbError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let board = transaction
        .query_row(
            &format!(
                "SELECT version, baked, {SEQ_SQL}, count, min_x, min_y, max_x, max_y, title, title_rev, {THUMB_REV_SQL}, notebook_rev FROM board"
            ),
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    [row.get::<_, f64>(4)?, row.get::<_, f64>(5)?, row.get::<_, f64>(6)?, row.get::<_, f64>(7)?],
                    row.get::<_, String>(8)?,
                    row.get::<_, i64>(9)?,
                    row.get::<_, i64>(10)?,
                    row.get::<_, i64>(11)?,
                ))
            },
        )
        .optional()?;

    let Some((version, baked, seq, count, bounds, title, title_rev, thumb_rev, notebook_rev)) =
        board
    else {
        return Ok(None);
    };

    let chunks: Vec<Value> = transaction
        .prepare("SELECT cx, cy, count, rev FROM board_chunk ORDER BY cy, cx")?
        .query_map([], |row| {
            Ok(json!({ "cx": row.get::<_, i64>(0)?, "cy": row.get::<_, i64>(1)?, "count": row.get::<_, i64>(2)?, "rev": row.get::<_, i64>(3)? }))
        })?
        .collect::<Result<_, _>>()?;
    let preview = transaction.query_row(
        "SELECT cx, cy, columns, rows, rev FROM board_preview",
        [],
        |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
            ))
        },
    )?;
    let live: Vec<Value> = transaction
        .prepare(
            "SELECT brick_id, max(seq), op, x, y, width, height, fill, border, dashed, text, text_size,
             coalesce(shape, 0), -- a change logged before the shapes is of a rectangle
             coalesce(hand_sized, 0), -- and one before the note followed its text
             coalesce(color, 0), -- and one before the colours was in Ink
             coalesce(align, 0), -- and one before the alignments was centred
             coalesce(points, x''), -- and one before the strokes had no points
             coalesce(ord, 0), -- and one before the stacking order was given its brick's
             coalesce(groups, x''), -- and one before the groups is in none
             coalesce(angle, 0), -- and one before the rotation is not turned
             coalesce(locked, 0), -- and one before the locks is unlocked
             coalesce(image, ''), -- and one before the images is not one
             (SELECT average FROM image WHERE image.hash = brick_change.image),
             coalesce(inside, 0), -- and one before the insides has none
             coalesce(inside_scale, 1),
             coalesce(layout, 0), -- and one before the layouts has none
             look, -- 0, today's look, for one before the looks
             rich, -- 0, a text drawn as typed, for one before the rich texts
             border_width, -- 0, its preset's, for one before the free widths
             text_px, -- 0, its preset's, for one before the free text sizes
             font, line_height, shadow, sizing, image_fit, -- 0, none, for one before the POCs
             stroke_color, -- null, its colour's, for one before the borders' own colours
             parent, absolute, -- null and 0, in no frame, for one before the containers
             clip, -- 0, a frame that hides nothing, for one before the clips
             layout_more, -- '', none, for one before the layouts' further settings
             hidden, name, -- 0 and '', shown with no name, for one before the layers
             style_more, -- '', none, for one before the looks past the columns
             definition -- '', none, for one before the database pages
             FROM brick_change WHERE seq > ?1 GROUP BY brick_id ORDER BY brick_id",
        )?
        .query_map([baked], |row| {
            let brick = match (row.get::<_, i64>(2)?, row.get::<_, Option<f64>>(3)?) {
                (0, Some(x)) => json!({
                    "x": json_place(x),
                    "y": json_place(row.get(4)?),
                    "width": json_f32(row.get(5)?),
                    "height": json_f32(row.get(6)?),
                    "fill": row.get::<_, i64>(7)?,
                    "border": row.get::<_, i64>(8)?,
                    "dashed": row.get::<_, i64>(9)? != 0,
                    "text": row.get::<_, String>(10)?,
                    "textSize": row.get::<_, i64>(11)?,
                    "shape": row.get::<_, i64>(12)?,
                    "handSized": row.get::<_, i64>(13)? != 0,
                    "color": row.get::<_, i64>(14)?,
                    "align": row.get::<_, i64>(15)?,
                    "points": to_base64(&row.get::<_, Vec<u8>>(16)?),
                    "order": row.get::<_, i64>(17)?,
                    "groups": groups_from_blob(&row.get::<_, Vec<u8>>(18)?),
                    "angle": row.get::<_, f64>(19)?,
                    "locked": row.get::<_, i64>(20)? != 0,
                    "image": row.get::<_, String>(21)?,
                }),
                _ => Value::Null,
            };
            let mut brick = brick;

            // A frame's inside and its scale, only when it has one: a brick without them has
            // none, at scale 1 (docs/specs/insides.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(23)? != 0
            {
                fields.insert("inside".into(), json!(row.get::<_, i64>(23)?));
                fields.insert("insideScale".into(), json_number(row.get(24)?));
            }

            // A frame's layout, only when it has one (docs/specs/container-layout.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(25)? != 0
            {
                fields.insert("layout".into(), json!(row.get::<_, i64>(25)?));
            }

            // A brick's look, only when it has one (docs/specs/shape-settings.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(26)? != 0
            {
                fields.insert("look".into(), json!(row.get::<_, i64>(26)?));
            }

            // A rich text's flag, only when it is rich (docs/specs/rich-text.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(27)? != 0
            {
                fields.insert("rich".into(), json!(true));
            }

            // A border's own width, only when it has one (docs/specs/free-values.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(28)? != 0
            {
                fields.insert("borderWidth".into(), json!(row.get::<_, i64>(28)?));
            }

            // A text's own size, only when it has one (docs/specs/free-values.md)
            if let Some(fields) = brick.as_object_mut()
                && row.get::<_, i64>(29)? != 0
            {
                fields.insert("textPx".into(), json!(row.get::<_, i64>(29)?));
            }

            // The POCs' values, each only when it is not today's; a dotted border is stored as
            // dashed 2 (docs/specs/figma-like-pocs.md)
            if let Some(fields) = brick.as_object_mut() {
                for (k, name) in [
                    (30, "font"),
                    (31, "lineHeight"),
                    (32, "shadow"),
                    (33, "sizing"),
                    (34, "imageFit"),
                ] {
                    let value = row.get::<_, i64>(k)?;

                    if value != 0 {
                        fields.insert(name.into(), json!(value));
                    }
                }

                if row.get::<_, i64>(9)? == i64::from(DASH_DOTTED) {
                    fields.insert("dotted".into(), json!(true));
                }

                // A border's own colour, only when it has one (docs/specs/stroke-colour.md)
                if let Some(color) = row.get::<_, Option<i64>>(35)? {
                    fields.insert("strokeColor".into(), json!(color));
                }

                // The frame it is in, and whether it keeps its place in its layout, only when so
                // (docs/specs/layouts-without-limits.md)
                if let Some(parent) = row.get::<_, Option<i64>>(36)? {
                    fields.insert("parent".into(), json!(parent));
                }

                if row.get::<_, i64>(37)? != 0 {
                    fields.insert("absolute".into(), json!(true));
                }

                // A frame that clips what it holds (step 3)
                if row.get::<_, i64>(38)? != 0 {
                    fields.insert("clip".into(), json!(true));
                }

                // What its layout says past its number (step 4)
                let more: String = row.get(39)?;

                if !more.is_empty() {
                    fields.insert("layoutMore".into(), json!(more));
                }

                // One hidden, and the name it was given (docs/specs/layers-and-modes.md)
                if row.get::<_, i64>(40)? != 0 {
                    fields.insert("hidden".into(), json!(true));
                }

                let name: String = row.get(41)?;

                if !name.is_empty() {
                    fields.insert("name".into(), json!(name));
                }

                // What its look says past its columns (docs/specs/inspector-looks.md)
                let style: String = row.get(42)?;

                if !style.is_empty() {
                    fields.insert("styleMore".into(), json!(style));
                }

                // A table's, an enum's or a group's definition (docs/specs/database-diagram.md)
                let definition: String = row.get(43)?;

                if !definition.is_empty() {
                    fields.insert("definition".into(), json!(definition));
                }
            }

            // An image's average colour beside it, drawn while its picture loads
            // (docs/specs/images.md)
            let mut live = json!({ "id": row.get::<_, i64>(0)?, "seq": row.get::<_, i64>(1)?, "brick": brick });

            if let Some(average) = row.get::<_, Option<i64>>(22)? {
                live["imageAverage"] = json!(average);
            }

            Ok(live)
        })?
        .collect::<Result<_, _>>()?;
    let ((arrows_rev, arrows_count), live_arrows) = read_arrows(&transaction, baked)?;
    let preview_rev = preview.4;
    let mut body = Map::new();
    body.insert("version".into(), json!(version));
    body.insert("title".into(), json!(title));
    body.insert("titleRev".into(), json!(title_rev));
    body.insert("seq".into(), json!(seq));
    body.insert("baked".into(), json!(baked));
    body.insert("count".into(), json!(count));
    // The orders' ends, where a brick brought to the front or sent to the back goes
    // (docs/specs/stacking-order.md): asked one by one, each an end of the index, as both in one
    // SELECT read it whole, 60 ms at a million bricks at every description
    let (top, bottom): (Option<i64>, Option<i64>) = transaction.query_row(
        "SELECT (SELECT max(ord) FROM brick), (SELECT min(ord) FROM brick)",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    body.insert(
        "orders".into(),
        json!({ "top": top.unwrap_or(i64::from(ORDER_START)), "bottom": bottom.unwrap_or(i64::from(ORDER_START)) }),
    );
    body.insert(
        "bounds".into(),
        json!({ "minX": json_f32(bounds[0]), "minY": json_f32(bounds[1]), "maxX": json_f32(bounds[2]), "maxY": json_f32(bounds[3]) }),
    );
    body.insert("chunks".into(), Value::Array(chunks));
    body.insert(
        "preview".into(),
        json!({ "cx": preview.0, "cy": preview.1, "columns": preview.2, "rows": preview.3, "rev": preview_rev }),
    );
    body.insert("live".into(), Value::Array(live));
    body.insert(
        "arrows".into(),
        json!({ "rev": arrows_rev, "count": arrows_count }),
    );
    body.insert(
        "liveArrows".into(),
        Value::Array(
            live_arrows
                .iter()
                .map(|live| json!({ "id": live.id, "seq": live.seq, "arrow": live.arrow.as_ref().map_or(Value::Null, arrow_json) }))
                .collect(),
        ),
    );
    body.insert("portals".into(), Value::Array(portals_json(&transaction)?));
    body.insert(
        "pageThumbs".into(),
        Value::Array(page_thumbs_json(&transaction)?),
    );
    // The project's sections and pages (docs/specs/notebook.md)
    body.insert("notebook".into(), notebook_json(&transaction)?);
    // The board's own colours (docs/specs/free-values.md)
    body.insert(
        "colours".into(),
        crate::colours::colours_json(&transaction)?,
    );
    // The project's variables (docs/specs/variables-and-prefabs.md)
    let mut lines = lines(&transaction)?;
    let variables = Lines::of(&lines["variables"].take())?;
    // The variables pages' sections (docs/specs/variables-pages.md)
    body.insert("variableSections".into(), lines["sections"].take());

    // The sign the blocks write their numbers with: a page on another kind of PC changes it
    // (docs/specs/formulas-for-people.md, item 18)
    if lines["comma"] == json!(true) {
        body.insert("variableComma".into(), json!(true));
    }

    // The values the arrows carry and the pages' cases (docs/specs/formulas.md, steps 4 and 5): a board
    // without any is sent nothing more
    for (key, name) in [("arrows", "variableArrows"), ("cases", "variableCases")] {
        if lines[key][0].is_object() {
            body.insert(name.into(), lines[key].take());
        }
    }

    let colours: i64 =
        transaction.query_row(&format!("SELECT {COLOURS_SQL}"), [], |row| row.get(0))?;
    let prefab_rev: i64 =
        transaction.query_row(&format!("SELECT {PREFAB_REV_SQL}"), [], |row| row.get(0))?;
    // The prefabs' revision: the page reads its copies' links again when it moves
    body.insert("prefabRev".into(), json!(prefab_rev));
    let remark_rev: i64 =
        transaction.query_row(&format!("SELECT {REMARK_REV_SQL}"), [], |row| row.get(0))?;

    // The remarks' too, only when there are some
    if remark_rev > 0 {
        body.insert("remarkRev".into(), json!(remark_rev));
    }

    transaction.commit()?;

    Ok(Some(KnownBoard {
        state: BoardState::new(
            version,
            seq,
            baked,
            preview_rev,
            title_rev,
            thumb_rev,
            notebook_rev,
            colours,
            prefab_rev,
            remark_rev,
        ),
        rest: serde_json::to_vec(&Value::Object(body))?,
        lines: std::sync::Arc::new(variables),
    }))
}

// The portals (docs/specs/portals.md): each frame with an inside, its box and title, the inside
// it lies in, and its inside's thumbnail as last baked (its revision and size, the bounds it shows
// in the region's units, the count of objects inside, every level below included); `own`, the bricks of that page alone, for its cards
// (docs/specs/page-cards-names.md); `thumb` null
// while the inside holds nothing or is not baked yet, `bounds` null while it holds nothing
fn portals_json(connection: &Connection) -> Result<Vec<Value>, DbError> {
    let mut thumbs = connection.prepare_cached(
        "SELECT rev, png IS NOT NULL, width, height, min_x, min_y, max_x, max_y, count FROM inside_thumb WHERE inside = ?1",
    )?;
    let mut portals = Vec::new();

    for portal in read_portals(connection)? {
        let thumb = thumbs
            .query_row([portal.inside], |row| {
                let bounds = match row.get::<_, Option<f64>>(4)? {
                    Some(min_x) => json!({
                        "minX": json_number(min_x),
                        "minY": json_number(row.get(5)?),
                        "maxX": json_number(row.get(6)?),
                        "maxY": json_number(row.get(7)?),
                    }),
                    None => Value::Null,
                };
                let thumb = if row.get::<_, bool>(1)? {
                    json!({ "rev": row.get::<_, i64>(0)?, "width": row.get::<_, i64>(2)?, "height": row.get::<_, i64>(3)? })
                } else {
                    Value::Null
                };

                Ok((thumb, bounds, row.get::<_, i64>(8)?))
            })
            .optional()?;
        let (thumb, bounds, count) = thumb.unwrap_or((Value::Null, Value::Null, 0));
        let (_, _, own) = region_chunks(connection, portal.inside)?;
        portals.push(json!({
            "inside": portal.inside,
            "frame": portal.frame,
            "x": json_place(portal.x),
            "y": json_place(portal.y),
            "width": json_f32(portal.width),
            "height": json_f32(portal.height),
            "title": portal.title,
            "fill": portal.fill,
            "parent": portal.parent,
            "count": count,
            "own": own,
            "bounds": bounds,
            "thumb": thumb,
        }));
    }

    Ok(portals)
}

// The whiteboard pages' thumbnails (docs/specs/page-thumbs.md): each page past the board whose
// region holds a picture, its revision and size, for its cards. Joined to the pages, so
// a page deleted leaves the list before the bake deletes its row
fn page_thumbs_json(connection: &Connection) -> Result<Vec<Value>, DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT page.region, inside_thumb.rev, inside_thumb.width, inside_thumb.height
         FROM page JOIN inside_thumb ON inside_thumb.inside = page.region
         WHERE page.region > 0 AND inside_thumb.png IS NOT NULL
         ORDER BY page.region",
    )?;
    let thumbs = statement
        .query_map([], |row| {
            Ok(json!({
                "region": row.get::<_, i64>(0)?,
                "rev": row.get::<_, i64>(1)?,
                "width": row.get::<_, i64>(2)?,
                "height": row.get::<_, i64>(3)?,
            }))
        })?
        .collect::<Result<_, _>>()?;

    Ok(thumbs)
}

/// The most group ids a page asks for at once (docs/specs/groups.md).
pub const MAX_GROUP_BLOCK: u64 = 256;

/// reserve_groups
///
/// Args:    connection; count: the ids wanted, 1 to MAX_GROUP_BLOCK
/// Returns: the first of `count` group ids never handed out before (docs/specs/groups.md), the
/// counter moved past them; None once the ids would pass MAX_GROUP_ID
pub fn reserve_groups(connection: &Connection, count: u64) -> Result<Option<i64>, DbError> {
    let last: i64 = connection.query_row(
        "UPDATE meta SET value = value + ?1 WHERE key = 'group_seq' RETURNING value",
        [count as i64],
        |row| row.get(0),
    )?;

    Ok((last <= i64::from(MAX_GROUP_ID)).then_some(last - count as i64 + 1))
}

/// arrow_json
///
/// Args:    arrow: an arrow's fields, as read back
/// Returns: them as the description and the page carry them
pub fn arrow_json(arrow: &ArrowFields) -> Value {
    let end = |end: &applied_contracts::arrow::ArrowEnd| {
        let mut value = json!({ "brick": end.brick, "side": end.side, "at": json_number(end.at), "x": json_number(end.x), "y": json_number(end.y) });

        // The host only when there is one and the flag only when carried, as the snapshot's
        // decoder gives them (docs/specs/free-anchors.md)
        if let Some(fields) = value.as_object_mut() {
            if let Some(host) = end.arrow {
                fields.insert("arrow".into(), json!(host));
            }

            if end.carried {
                fields.insert("carried".into(), json!(true));
            }
        }

        value
    };

    let mut value = json!({
        "start": end(&arrow.start),
        "end": end(&arrow.end),
        "width": arrow.width,
        "dashed": arrow.dashed,
        "startHead": arrow.start_head,
        "endHead": arrow.end_head,
        "route": arrow.route,
        "bends": arrow.bends.iter().map(|&v| json_number(v)).collect::<Vec<_>>(),
        "text": arrow.text,
        "textSize": arrow.text_size,
        "labelAt": json_number(arrow.label_at),
        "color": arrow.color,
        "groups": arrow.groups,
        "locked": arrow.locked,
    });

    // The POCs' values only when they are not today's, as the snapshot's decoder gives them
    // (docs/specs/figma-like-pocs.md)
    if let Some(fields) = value.as_object_mut() {
        for (name, given) in [
            ("lineWidth", arrow.line_width),
            ("textPx", arrow.text_px),
            ("lineHeight", arrow.line_height),
        ] {
            if given != 0 {
                fields.insert(name.into(), json!(given));
            }
        }

        if arrow.dotted {
            fields.insert("dotted".into(), json!(true));
        }

        // Its place among the bricks, only when it has one (docs/specs/layouts-without-limits.md)
        if let Some(order) = arrow.order {
            fields.insert("order".into(), json!(order));
        }

        // Its row in the layers (docs/specs/layers-and-modes.md)
        if arrow.hidden {
            fields.insert("hidden".into(), json!(true));
        }

        if !arrow.name.is_empty() {
            fields.insert("name".into(), json!(arrow.name));
        }

        // A relation's (docs/specs/database-diagram.md)
        if !arrow.definition.is_empty() {
            fields.insert("definition".into(), json!(arrow.definition));
        }
    }

    value
}

/// write_title
///
/// Args:    connection; title: checked (parse_title)
/// Returns: the title written, its revision counted; None when there is no board
pub fn write_title(connection: &Connection, title: &str) -> Result<Option<String>, DbError> {
    Ok(connection
        .query_row(
            "UPDATE board SET title = ?1, title_rev = title_rev + 1 RETURNING title",
            [title],
            |row| row.get(0),
        )
        .optional()?)
}

/// ensure_board
///
/// Args:    connection: migrated
/// Returns: once the file holds a board: an empty one written when it held none
pub fn ensure_board(connection: &mut Connection) -> Result<(), DbError> {
    if read_state(connection)?.is_none() {
        replace_bricks(connection, &Bricks::default(), &[], &mut |_, _| {})?;
    }

    Ok(())
}

/// Asset
///
/// Usage:  a chunk, the preview or the arrows' snapshot as the routes ask for it: the version
/// asked is not the current one (Stale), the asset has no such revision (Missing), or its bytes.
pub enum Asset {
    Stale,
    Missing,
    Found(std::sync::Arc<Vec<u8>>),
}

/// AssetCache
///
/// Usage:  the current version's assets kept in memory once read, each at its current revision
/// only, emptied when a seed writes a new version: a route then costs one query (the state), as
/// apps/api's AssetCache.
#[derive(Default)]
pub struct AssetCache {
    version: Option<i64>,
    assets: HashMap<String, (i64, std::sync::Arc<Vec<u8>>)>,
}

impl AssetCache {
    /// read
    ///
    /// Args:    connection; version, key, rev: the asset asked; sql: its query, ?1 its revision
    ///          (and more parameters after)
    /// Returns: the asset as Asset says
    pub fn read(
        &mut self,
        connection: &Connection,
        version: i64,
        key: &str,
        rev: i64,
        sql: &str,
        more: &[i64],
    ) -> Result<Asset, DbError> {
        let current = read_state(connection)?.map(|state| state.version);

        if current != Some(version) {
            return Ok(Asset::Stale);
        }

        if self.version != current {
            self.assets.clear();
            self.version = current;
        }

        if let Some((kept, bytes)) = self.assets.get(key)
            && *kept == rev
        {
            return Ok(Asset::Found(bytes.clone()));
        }

        let mut values = vec![rev];
        values.extend_from_slice(more);
        let bytes: Option<Vec<u8>> = connection
            .query_row(sql, rusqlite::params_from_iter(values), |row| row.get(0))
            .optional()?;

        let Some(bytes) = bytes else {
            return Ok(Asset::Missing);
        };
        let bytes = std::sync::Arc::new(bytes);

        if self.assets.get(key).is_none_or(|(kept, _)| *kept < rev) {
            self.assets.insert(key.to_owned(), (rev, bytes.clone()));
        }

        Ok(Asset::Found(bytes))
    }
}

/// BoardSummary
///
/// Usage:  the board a seed wrote, and what was baked.
pub struct BoardSummary {
    pub version: i64,
    pub count: usize,
    pub chunks: usize,
    pub chunk_bytes: usize,
    pub columns: i64,
    pub rows: i64,
    pub preview_bytes: usize,
}

/// replace_bricks
///
/// Args:
///   - connection: the board's
///   - bricks:     the new board, in id order
///   - arrows:     its arrows, their ends' bricks by id
///   - step:       told each step done and its time, in ms
///
/// Returns: the new board's summary
/// Purpose: `seed`, in one transaction, so a failure leaves the previous board as it was: a new
/// project (docs/specs/notebook.md), its name the default one and its notebook one section and
/// one page; the bricks, the logs, the arrows and the baked assets emptied; the bricks written
/// (ids from 1, so what the old ones were linked to goes with them), the cell index rebuilt, the
/// board baked, then the board's row written last with a new version
pub fn replace_bricks(
    connection: &mut Connection,
    bricks: &Bricks,
    arrows: &[ArrowFields],
    step: &mut dyn FnMut(&str, f64),
) -> Result<BoardSummary, DbError> {
    let mut started = std::time::Instant::now();
    let mut done = |name: &str| {
        step(name, started.elapsed().as_secs_f64() * 1000.0);
        started = std::time::Instant::now();
    };
    // What lies in a frame is in it, as in a board made before the containers
    // (docs/specs/layouts-without-limits.md)
    let contained = contained(bricks);
    let bricks = contained.as_ref().unwrap_or(bricks);
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    transaction.execute_batch(
        "DELETE FROM brick; DELETE FROM brick_change; DELETE FROM arrow; DELETE FROM arrow_change;
         DELETE FROM board_arrows; DELETE FROM board_chunk; DELETE FROM board_preview;
         DELETE FROM board_preview_dirty; DELETE FROM board; DELETE FROM inside_thumb;
         DELETE FROM prefab_part; DELETE FROM prefab_original; DELETE FROM prefab;
         DELETE FROM prefab_gone;
         DELETE FROM brick_formula; DELETE FROM brick_test; DELETE FROM text_formula;
         DELETE FROM arrow_formula; DELETE FROM arrow_input; DELETE FROM variable_case;
         DELETE FROM variable_case_value;
         DELETE FROM remark_text; DELETE FROM remark_pin;
         DELETE FROM brick_link; DELETE FROM brick_action; DELETE FROM play_start;
         DELETE FROM colour WHERE named = 1; DELETE FROM variable;
         DELETE FROM variable_section;
         DELETE FROM sqlite_sequence WHERE name IN ('brick', 'arrow');
         UPDATE meta SET value = 0 WHERE key IN ('change_seq', 'containers_due');
         DROP INDEX brick_cell_idx; DROP INDEX brick_ord_idx;",
    )?;
    done("emptied");

    {
        let mut insert = transaction.prepare(
            "INSERT INTO brick (id, x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, border_width, text_px, font, line_height, shadow, sizing, image_fit, stroke_color, parent, absolute, clip, layout_more, hidden, name, style_more, definition, cell_x, cell_y)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37, ?38, ?39, ?40, ?41, ?42, ?43)",
        )?;

        for i in 0..bricks.len() {
            let x = bricks.x[i];
            let y = bricks.y[i];
            insert.execute(params![
                i as i64 + 1,
                x,
                y,
                f64::from(bricks.width[i]),
                f64::from(bricks.height[i]),
                bricks.fill[i],
                bricks.border[i],
                bricks.dashed[i],
                bricks.text[i],
                bricks.text_size[i],
                bricks.shape[i],
                bricks.hand_sized[i],
                bricks.color[i],
                bricks.align[i],
                bricks.points[i],
                bricks.order[i],
                groups_to_blob(&bricks.groups[i]),
                angle_of(bricks.angle[i]),
                bricks.locked[i],
                (!bricks.image[i].is_empty()).then(|| bricks.image[i].clone()),
                bricks.inside[i],
                f64::from(bricks.inside_scale[i]),
                bricks.layout[i],
                bricks.look[i],
                bricks.rich[i],
                bricks.border_width[i],
                bricks.text_px[i],
                bricks.font[i],
                bricks.line_height[i],
                bricks.shadow[i],
                bricks.sizing[i],
                bricks.image_fit[i],
                bricks.stroke_color[i],
                (bricks.parent[i] != 0).then_some(bricks.parent[i]),
                bricks.absolute[i],
                bricks.clip[i],
                bricks.layout_more[i],
                bricks.hidden[i],
                bricks.name[i],
                bricks.style_more[i],
                bricks.definition(i),
                cell_of(x),
                cell_of(y),
            ])?;
        }
    }

    // The groups' counter past every id the new bricks hold (docs/specs/groups.md), their
    // insides' too, which take their ids from it (docs/specs/insides.md)
    let highest = bricks
        .groups
        .iter()
        .flatten()
        .chain(bricks.inside.iter())
        .max()
        .copied()
        .unwrap_or(0);
    transaction.execute(
        "UPDATE meta SET value = max(value, ?1) WHERE key = 'group_seq'",
        [i64::from(highest)],
    )?;

    done("bricks written");
    transaction.execute_batch(
        "CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);
         CREATE INDEX brick_ord_idx ON brick (ord);",
    )?;
    done("cell index built");
    let (chunks, preview) = bake_board(bricks)?;
    done("baked");

    for chunk in &chunks {
        transaction.execute(
            "INSERT INTO board_chunk (cx, cy, count, bytes) VALUES (?1, ?2, ?3, ?4)",
            params![chunk.cx, chunk.cy, chunk.count as i64, chunk.bytes],
        )?;
    }

    transaction.execute(
        "INSERT INTO board_preview (id, cx, cy, columns, rows, png) VALUES (1, ?1, ?2, ?3, ?4, ?5)",
        params![
            preview.cx,
            preview.cy,
            preview.columns,
            preview.rows,
            preview.png
        ],
    )?;
    write_seed_arrows(&transaction, arrows)?;
    done("arrows stored");

    let bounds = bounds_of(bricks);
    let version = next_board_version(&transaction)?;
    transaction.execute(
        "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y, title) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            version,
            bricks.len() as i64,
            f32_stored(bounds[0]),
            f32_stored(bounds[1]),
            f32_stored(bounds[2]),
            f32_stored(bounds[3]),
            DEFAULT_TITLE,
        ],
    )?;
    // A new project's notebook: one section, one page on the board (docs/specs/notebook.md)
    reset_notebook(&transaction, None)?;
    // The portals' thumbnails, painted from what was just written, so a board seeded with
    // portals (the gallery) shows them at once (docs/specs/portals.md)
    bake_thumbs_on(&transaction)?;
    done("thumbnails baked");
    transaction.commit()?;
    done("stored");

    Ok(BoardSummary {
        version,
        count: bricks.len(),
        chunks: chunks.len(),
        chunk_bytes: chunks.iter().map(|chunk| chunk.bytes.len()).sum(),
        columns: preview.columns,
        rows: preview.rows,
        preview_bytes: preview.png.len(),
    })
}

// The bricks' extents (all 0 for no brick), the board's alone: a brick of an inside's region is
// passed over (docs/specs/insides.md)
fn bounds_of(bricks: &Bricks) -> [f64; 4] {
    if (0..bricks.len()).all(|i| in_inside(bricks.x[i], bricks.y[i])) {
        return [0.0; 4];
    }

    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];

    for i in 0..bricks.len() {
        let x = bricks.x[i];
        let y = bricks.y[i];

        if in_inside(x, y) {
            continue;
        }

        bounds[0] = bounds[0].min(x);
        bounds[1] = bounds[1].min(y);
        bounds[2] = bounds[2].max(x + f64::from(bricks.width[i]));
        bounds[3] = bounds[3].max(y + f64::from(bricks.height[i]));
    }

    bounds
}

/// json_place
///
/// Args:    value: a brick's corner, as stored
/// Returns: it as JSON: as the NestJS API answered a `real` when a float32 holds it (every place
/// of the board), else whole: a place of an inside's region, past 2^30, keeps its 1/32 step
/// (docs/specs/insides.md), also when a float32 happens to hold it: its shortest decimal there is
/// another place (1 074 003 968, a page's top, would read as 1 074 004 000)
pub fn json_place(value: f64) -> Value {
    if value < INSIDE_ORIGIN && f64::from(value as f32) == value {
        json_f32(value)
    } else {
        json_number(value)
    }
}

/// read_real
///
/// Args:    value: a REAL column's value
/// Returns: it as the NestJS API read a `real` back
pub fn read_real(value: f64) -> f64 {
    f32_value(value)
}
