// The portals' thumbnails (docs/specs/portals.md, The thumbnail): a frame with an inside is shown
// on its board by a picture of what its inside holds, baked here. Each inside is painted from its
// region's bricks and arrows, the portals within it drawn with their own thumbnails, so the
// insides are baked from the innermost outwards and the root board's portals show every level.
// Each whiteboard page's region is baked too, shown by a portal or not, so a view of the page
// has its picture (docs/specs/page-thumbs.md).
//
// A bake is cheap when nothing changed: each inside's sources are named by a signature (its
// region's chunks, its arrows, its frame's fill, its children's thumbnails' revisions), and an
// inside whose signature is the one stored is not painted again. A picture painted again that
// comes out the same keeps its revision, so its parents keep theirs.
//
// As the chunks' bake (rebake.rs), a bake reads in a snapshot and paints off any lock, then writes
// in one short write transaction, after checking that the board is still the version it read and
// that no other bake numbered thumbnails meanwhile. The seed paints them in its own transaction.
//
// The bricks' texts are painted in Inter where they stand at least TEXT_MIN_PX high, laid out as
// the board lays them out (lettering.rs; docs/specs/text-sharpness.md); smaller, a free text and
// a frame's title are a grey bar, as on the board's tiles.
//
// A rectangle with corners, a slant or points (docs/specs/shape-settings.md) is painted to its
// outline (look.rs), its grey border along it; a shape with a fill opacity blends its fill at it
// over what is under it, its border kept opaque.
//
// An arrow is a line ARROW_PX thick, without its heads nor its label. One with values of its own
// (docs/specs/arrow-free-values.md) shows them: its line as wide as it is set (no thinner than the
// others for its width), its dots, its colour's opacity, and its label where it can be read.
// A brick's shadow (docs/specs/shadow-and-image-fill.md) is painted before it, around its outline,
// and a box filled with a picture is painted in the picture's average colour, as a picture is.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::Mutex;

use applied_contracts::arrow::{
    ARROW_THIN, ArrowFields, ROUTE_ELBOW, SIDE_E, SIDE_N, SIDE_S, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_CENTER, BORDER_WIDTHS, Brick, Bricks, INSIDE_ORIGIN, INSIDE_PAD, INSIDE_SIDE, NO_SHADOW,
    Paints, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_GRID, SHAPE_ICON, SHAPE_IMAGE,
    SHAPE_STROKE, SHAPE_TEXT, angle_of, angle_step, border_halves, inside_at, inside_origin,
    text_size_code, text_units, turned_box, unpack_shadow,
};
use applied_contracts::chunk::{CHUNK_SIZE, cell_of};
use applied_contracts::look::{LookBox, anchor_on, drawn_look, opacity_of};
use applied_contracts::plot::{Shape, read_plot, shape_of};
use applied_contracts::rich_text::PLOT_MARK;
use applied_contracts::stroke::{STROKE_HIGHLIGHTER, stroke_points};
use applied_contracts::style_more::{EffectKind, Shade, StyleMore};
use applied_contracts::surface::read_surface;
use applied_formulas::charts::across;
use rusqlite::types::ValueRef;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::clips::{ClipBox, Clips, Frames, fade_of, seen_box, shown};
use crate::colours::board_paints;
use crate::db::DbError;
use crate::grid_paint::{GridInks, paint_grid};
use crate::layers::Hidden;
use crate::lettering::{
    FREE_TEXT_PADDING, TextFont, TextLayout, layout_rich, layout_text, measure, paint_rich,
    paint_text,
};
use crate::looks::{Body, Fills, Sides, style_of};
use crate::notebook::page_backgrounds;
use crate::palette::{PaletteImage, to_palette_image};
use crate::png::{FAST, decode_png, encode_png};
use crate::raster::{
    HIGHLIGHTER_TINT, ICON_TINT, TEXT_BAR, is_pictured, is_rich, rich_bars, tint, title_bar,
};
use crate::surface_paint::surface_pixels;
use crate::trace::writing;

/// A thumbnail's long side, in pixels.
pub const THUMB_SIDE: usize = 384;

/// A sharp thumbnail's long side (docs/specs/portal-zoom.md): painted on demand for a portal grown
/// on the screen past what THUMB_SIDE shows sharply.
pub const SHARP_SIDE: usize = 1536;

/// The share of a portal's smaller side left as a margin around its thumbnail (thumb_rect).
pub const THUMB_MARGIN: f64 = 0.08;

// The thumbnail is painted at twice its size, then each pixel averaged from four: smooth edges
const SUPERSAMPLE: usize = 2;

// The room left around the contents, a share of their larger side
const BOUNDS_PAD: f64 = 0.03;

// The outline of a box, mid grey, so a white box on a white frame still shows; its width and an
// arrow's, in the thumbnail's pixels
const OUTLINE: u32 = 0x868e9c;
const OUTLINE_PX: f64 = 1.0;
const ARROW_PX: f64 = 1.5;

// An arrow's label, as the board lays it out (arrows.ts, arrowLabelLayout): the width it wraps at,
// the size past which that width grows with it, the room the line leaves around it
const LABEL_MAX_WIDTH: f64 = 200.0;
const LABEL_LARGEST_PRESET: f64 = 24.0;
const LABEL_GAP: f64 = 4.0;

const CHANNELS: usize = 4;

// Below this height in a thumbnail's pixels a text is not written: a free text and a frame's
// title are a bar instead, a box's text left out
const TEXT_MIN_PX: f64 = 3.0;

// The way thumbnails are painted: a change of it paints every inside again, as their sources
// have not changed (2: the bricks' texts written; 3: the looks' outlines and opacities,
// docs/specs/shape-settings.md; 4: the texts' fonts and line heights, docs/specs/typography.md,
// the shadows and the boxes filled with a picture, docs/specs/shadow-and-image-fill.md; 5: the
// texts' spacing, case, place and lines, their underlines, docs/specs/inspector-looks.md; 6: the
// blocks' plots, docs/specs/plots-and-algebra.md; 9: its surfaces)
const PAINT_VERSION: u32 = 9;

// A plot's colours (plots.ts, CURVE_COLORS), as 0xRRGGBBAA; the side from which it has its squares, and how far
// apart they are at least, in a thumbnail's pixels
const PLOT_CURVES: [u32; 8] = [
    0x3366_d6ff,
    0xe859_0cff,
    0x2f9e_5bff,
    0x7048_e8ff,
    0x8fab_e8ff,
    0xf3a8_78ff,
    0x86cb_a1ff,
    0xb09a_f1ff,
];
const PLOT_AXIS: u32 = 0x1d21_28ff;
const PLOT_SQUARE: u32 = 0xd5d9_dfff;
const PLOT_SQUARED_PX: f64 = 40.0;
const PLOT_SQUARE_PX: f64 = 14.0;

// How far apart a plot's squares are: one, two or five of a power of ten (plots.ts, ticksOf)
fn square_step((from, to): (f64, f64), most: f64) -> f64 {
    let rough = (to - from) / most.max(1.0);
    let power = 10_f64.powf(rough.log10().floor());
    let times = [1.0, 2.0, 5.0]
        .into_iter()
        .find(|times| times * power >= rough * (1.0 - 1e-9));
    times.unwrap_or(10.0) * power
}

/// Portal
///
/// Usage:  a frame with an inside, as the bake and the description read it: its id, its inside,
/// its box, title and fill, and the inside it lies in (0 for the board itself).
#[derive(Clone, Debug, PartialEq)]
pub struct Portal {
    pub frame: i64,
    pub inside: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub title: String,
    pub fill: u8,
    pub parent: u32,
}

/// read_portals
///
/// Args:    connection: in a snapshot, when read with other things
/// Returns: every frame with an inside, by id (through the partial index of the portals)
pub fn read_portals(connection: &Connection) -> Result<Vec<Portal>, DbError> {
    // `+id`: sorted apart, or SQLite reads every brick of the board in the order of the ids
    let mut statement = connection.prepare_cached(
        "SELECT id, inside, x, y, width, height, text, fill FROM brick WHERE inside > 0 ORDER BY +id",
    )?;
    let portals = statement
        .query_map([], |row| {
            let (x, y): (f64, f64) = (row.get(2)?, row.get(3)?);

            Ok(Portal {
                frame: row.get(0)?,
                inside: row.get(1)?,
                x,
                y,
                width: row.get(4)?,
                height: row.get(5)?,
                title: row.get(6)?,
                fill: row.get(7)?,
                parent: inside_at(x, y),
            })
        })?
        .collect::<Result<_, _>>()?;

    Ok(portals)
}

/// read_page_regions
///
/// Args:    connection: in the bake's snapshot
/// Returns: each whiteboard page's region past the board (docs/specs/page-thumbs.md), as a portal
///          of no frame lying on no board, painted on white
/// Purpose: a page no portal shows still has its picture
pub fn read_page_regions(connection: &Connection) -> Result<Vec<Portal>, DbError> {
    let mut statement =
        connection.prepare_cached("SELECT region FROM page WHERE region > 0 ORDER BY region")?;
    let regions = statement
        .query_map([], |row| {
            Ok(Portal {
                frame: 0,
                inside: row.get(0)?,
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
                title: String::new(),
                fill: 0,
                parent: 0,
            })
        })?
        .collect::<Result<_, _>>()?;

    Ok(regions)
}

/// thumb_rect
///
/// Args:    place: a portal's box (x, y, width, height); bounds_width, bounds_height: the size of
///          what its thumbnail shows (its contents' bounds)
/// Returns: the rectangle the thumbnail is drawn in (x, y, width, height): the box inset by a
/// margin of THUMB_MARGIN of its smaller side, the contents scaled to fit in it, their ratio kept,
/// centred
/// Purpose: the rule the front keeps too (insides.ts, thumbRect), so a portal's thumbnail lies on
/// the same pixels in a parent's thumbnail as on the board
pub fn thumb_rect(
    place: (f64, f64, f64, f64),
    bounds_width: f64,
    bounds_height: f64,
) -> (f64, f64, f64, f64) {
    let (x, y, width, height) = place;
    let margin = width.min(height) * THUMB_MARGIN;
    let (inner_width, inner_height) = (width - 2.0 * margin, height - 2.0 * margin);

    if bounds_width <= 0.0 || bounds_height <= 0.0 {
        return (x + width / 2.0, y + height / 2.0, 0.0, 0.0);
    }

    let scale = (inner_width / bounds_width).min(inner_height / bounds_height);
    let (shown_width, shown_height) = (bounds_width * scale, bounds_height * scale);

    (
        x + margin + (inner_width - shown_width) / 2.0,
        y + margin + (inner_height - shown_height) / 2.0,
        shown_width,
        shown_height,
    )
}

/// Shown
///
/// Usage:  what each inside's picture was painted from the last time, kept by the baker from one bake to the
///         next: its revision, and a number told from all it was painted with.
/// Purpose: a signature moves with every change of a region, seen or not (a brick locked or named, one
///          moved and put back): what is read again but is the same as then is not painted again. Not kept in
///          the file: a server started again paints once what it does not remember
#[derive(Default)]
pub struct Shown(HashMap<u32, (i64, u64)>);

/// bake_thumbs
///
/// Args:    as bake_thumbs_since
/// Returns: as bake_thumbs_since, nothing remembered of the bakes before
pub fn bake_thumbs(reader: &mut Connection, writer: &Mutex<Connection>) -> Result<usize, DbError> {
    bake_thumbs_since(reader, writer, &mut Shown::default())
}

/// bake_thumbs_since
///
/// Args:    reader: a connection of the baker's own, for its snapshot; writer: the board's
///          writing connection, taken only to write what was painted; shown: what the bakes before
///          painted, brought up to date
/// Returns: the thumbnails written with a new revision (0 when nothing changed, or when the board
/// changed under the bake: tried again at the next one)
/// Purpose: every inside's and whiteboard page's thumbnail made current, the innermost first; the
/// rows of insides no longer held by any frame or page deleted
pub fn bake_thumbs_since(
    reader: &mut Connection,
    writer: &Mutex<Connection>,
    shown: &mut Shown,
) -> Result<usize, DbError> {
    let snapshot = reader.transaction_with_behavior(TransactionBehavior::Deferred)?;
    let planned = plan_thumbs(&snapshot, shown)?;
    snapshot.commit()?;

    let Some(bake) = planned.filter(|bake| !bake.rows.is_empty() || !bake.gone.is_empty()) else {
        return Ok(0);
    };
    let mut writer = writing(writer)?;
    let transaction = writer.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let Some(written) = write_thumbs(&transaction, &bake)? else {
        return Ok(0);
    };
    transaction.commit()?;
    // Only once written: the revisions of a bake refused are another picture's
    shown.0.extend(bake.painted_from);

    for inside in &bake.gone {
        shown.0.remove(inside);
    }

    Ok(written)
}

/// bake_thumbs_on
///
/// Args:    connection: in the caller's write transaction (the seed's)
/// Returns: the thumbnails written with a new revision
/// Purpose: bake_thumbs on one connection, read and written in the same transaction, so a board
/// seeded with portals (the gallery) has their thumbnails as soon as it is written
pub fn bake_thumbs_on(connection: &Connection) -> Result<usize, DbError> {
    match plan_thumbs(connection, &Shown::default())? {
        Some(bake) => Ok(write_thumbs(connection, &bake)?.unwrap_or(0)),
        None => Ok(0),
    }
}

/// paint_sharp
///
/// Args:    connection: a reader; inside: an inside; rev: the revision of its thumbnail asked for
/// Returns: its picture SHARP_SIDE pixels long, as a PNG, over exactly the bounds of its stored
///          thumbnail (so the front swaps one for the other in place); None when that revision is
///          not its current one, or it shows nothing
/// Purpose: the sharp thumbnail of a portal grown on the screen (docs/specs/portal-zoom.md),
///          painted on demand rather than stored: only the portals zoomed into ask for it
pub fn paint_sharp(
    connection: &Connection,
    inside: u32,
    rev: i64,
) -> Result<Option<Vec<u8>>, DbError> {
    let stored = read_stored(connection)?;
    let Some(bounds) = stored
        .get(&inside)
        .filter(|row| row.rev == rev)
        .and_then(|row| row.bounds)
    else {
        return Ok(None);
    };
    let portals = read_portals(connection)?;
    let Some(frame) = portals.iter().find(|portal| portal.inside == inside) else {
        return Ok(None);
    };
    let mut pictures: HashMap<u32, Option<Child>> = HashMap::new();

    for child in portals
        .iter()
        .filter(|child| child.parent == inside && child.inside != inside)
    {
        if let Some(row) = stored.get(&child.inside) {
            pictures.insert(
                child.inside,
                child_picture(connection, child.inside, &row.level())?,
            );
        }
    }

    let arrows = read_region_arrows(connection)?;
    let (ids, bricks) = region_bricks(connection, inside, None)?;
    let arrows = arrows.get(&inside).map_or(&[][..], Vec::as_slice);
    let clips = region_clips(connection, &bricks, &ids, arrows)?;
    let paints = board_paints(connection)?;
    let background = page_backgrounds(connection)?
        .get(&inside)
        .copied()
        .unwrap_or_else(|| paints.fill_rgb(frame.fill));
    let Some(painted) = paint_inside(
        inside,
        &bricks,
        &ids,
        arrows,
        &clips,
        &paints,
        &pictures,
        background,
        Some(bounds),
    ) else {
        return Ok(None);
    };
    let image = to_palette_image(&painted.pixels, background);

    Ok(Some(encode_png(
        &image,
        painted.width,
        painted.height,
        FAST,
    )?))
}

/// paint_bricks
///
/// Args:    connection: a reader; inside: the region they lie in; keep: the bricks painted;
///          bounds: the box painted, in board units; fill: the background's fill
/// Returns: them as a PNG of SHARP_SIDE pixels at most, None when it shows nothing: the picture of a
///          prefab in Insert (docs/specs/variables-and-prefabs.md, item 23)
pub fn paint_bricks(
    connection: &Connection,
    inside: u32,
    keep: &std::collections::HashSet<i64>,
    bounds: [f64; 4],
    fill: u8,
) -> Result<Option<Vec<u8>>, DbError> {
    let (ids, bricks) = region_bricks_kept(connection, inside, Some(keep), None)?;
    let clips = region_clips(connection, &bricks, &ids, &[])?;
    let paints = board_paints(connection)?;
    let background = paints.fill_rgb(fill);
    let Some(painted) = paint_inside(
        inside,
        &bricks,
        &ids,
        &[],
        &clips,
        &paints,
        &HashMap::new(),
        background,
        Some(bounds),
    ) else {
        return Ok(None);
    };
    let image = to_palette_image(&painted.pixels, background);

    Ok(Some(encode_png(
        &image,
        painted.width,
        painted.height,
        FAST,
    )?))
}

// What a bake read and painted: the board's version and the thumbnails' counter it read, the rows
// to write, the counter after them, and the insides whose rows go
struct ThumbBake {
    version: i64,
    seq: i64,
    next: i64,
    rows: Vec<ThumbRow>,
    gone: Vec<u32>,
    // What the pictures of `rows` are painted from, as Shown keeps it
    painted_from: Vec<(u32, (i64, u64))>,
}

// One inside's thumbnail as it is stored; `painted` when it has a new revision
struct ThumbRow {
    inside: u32,
    rev: i64,
    src: String,
    png: Option<Vec<u8>>,
    width: i64,
    height: i64,
    bounds: Option<[f64; 4]>,
    count: i64,
    painted: bool,
}

// An inside's thumbnail as known during the bake, for its parent: stored or just painted
struct Level {
    rev: i64,
    count: i64,
    bounds: Option<[f64; 4]>,
    png: Option<Vec<u8>>,
}

/// forget_thumbs
///
/// Args:    connection: in a write transaction
/// Returns: once every thumbnail is to be looked at again, by the bake that follows:
///          what they are all painted with changed. One the change does not show in keeps its revision
pub fn forget_thumbs(connection: &Connection) -> Result<(), DbError> {
    // No picture has this signature
    connection.execute("UPDATE inside_thumb SET src = ''", [])?;
    // A bake under way read the state of before: its counter moved, it writes nothing
    connection.execute(
        "UPDATE meta SET value = value + 1 WHERE key = 'thumb_seq'",
        [],
    )?;

    Ok(())
}

// The thumbnail's rows written; the number of new revisions, None when the board or the counter
// moved since the plan was read
fn write_thumbs(connection: &Connection, bake: &ThumbBake) -> Result<Option<usize>, DbError> {
    let now: Option<(i64, i64)> = connection
        .query_row(
            "SELECT version, (SELECT value FROM meta WHERE key = 'thumb_seq') FROM board",
            [],
            |row| Ok((row.get(0)?, row.get::<_, Option<i64>>(1)?.unwrap_or(0))),
        )
        .optional()?;

    if now != Some((bake.version, bake.seq)) {
        return Ok(None);
    }

    for row in &bake.rows {
        let [min_x, min_y, max_x, max_y] = row.bounds.map_or([None; 4], |b| b.map(Some));

        if row.painted {
            connection.execute(
                "INSERT INTO inside_thumb (inside, rev, src, png, width, height, min_x, min_y, max_x, max_y, count)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT (inside) DO UPDATE SET rev = ?2, src = ?3, png = ?4, width = ?5, height = ?6,
                 min_x = ?7, min_y = ?8, max_x = ?9, max_y = ?10, count = ?11",
                params![row.inside, row.rev, row.src, row.png, row.width, row.height, min_x, min_y, max_x, max_y, row.count],
            )?;
        } else {
            // The same picture from new sources: only the signature changes
            connection.execute(
                "UPDATE inside_thumb SET src = ?2 WHERE inside = ?1",
                params![row.inside, row.src],
            )?;
        }
    }

    for inside in &bake.gone {
        connection.execute("DELETE FROM inside_thumb WHERE inside = ?1", [inside])?;
    }

    connection.execute(
        "INSERT INTO meta (key, value) VALUES ('thumb_seq', ?1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [bake.next],
    )?;

    Ok(Some(bake.rows.iter().filter(|row| row.painted).count()))
}

// The bake read and painted on one connection; None without a board
fn plan_thumbs(connection: &Connection, shown: &Shown) -> Result<Option<ThumbBake>, DbError> {
    let paints = board_paints(connection)?;
    let Some((version, seq)) = connection
        .query_row(
            "SELECT version, (SELECT value FROM meta WHERE key = 'thumb_seq') FROM board",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<i64>>(1)?.unwrap_or(0),
                ))
            },
        )
        .optional()?
    else {
        return Ok(None);
    };
    let portals = read_portals(connection)?;
    let pages = read_page_regions(connection)?;
    let backgrounds = page_backgrounds(connection)?;
    let stored = read_stored(connection)?;

    // Each inside once, shown by its first frame (a copy of a portal shares its inside: TODO.md);
    // a whiteboard page's region no portal shows is baked as an inside lying on no board
    // (docs/specs/page-thumbs.md)
    let mut frames: HashMap<u32, &Portal> = HashMap::new();

    for portal in portals.iter().chain(&pages) {
        frames.entry(portal.inside).or_insert(portal);
    }

    let mut bake = ThumbBake {
        version,
        seq,
        next: seq,
        rows: Vec::new(),
        gone: stored
            .keys()
            .filter(|inside| !frames.contains_key(inside))
            .copied()
            .collect(),
        painted_from: Vec::new(),
    };
    bake.gone.sort_unstable();

    if frames.is_empty() {
        return Ok(Some(bake));
    }

    let mut insides: Vec<(usize, u32)> = frames
        .keys()
        .map(|&inside| (depth_of(inside, &frames), inside))
        .collect();
    // The innermost first, so a parent is painted with its children's latest thumbnails
    insides.sort_unstable_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let arrows = read_region_arrows(connection)?;
    let mut levels: HashMap<u32, Level> = HashMap::new();

    for &(_, inside) in &insides {
        let frame = frames[&inside];
        let mut children: Vec<u32> = frames
            .values()
            .filter(|child| child.parent == inside && child.inside != inside)
            .map(|child| child.inside)
            .collect();
        children.sort_unstable();
        let region_arrows = arrows.get(&inside).map_or(&[][..], Vec::as_slice);
        let mut src = signature(
            connection,
            inside,
            frame.fill,
            region_arrows,
            &children,
            &levels,
        )?;

        // The page's own background (docs/specs/page-settings.md), named only when it has one: a
        // page without keeps its signature, so its thumbnail is not painted again
        if let Some(background) = backgrounds.get(&inside) {
            src.push_str(&format!(";b{background:06x}"));
        }

        let kept = stored.get(&inside);

        if let Some(kept) = kept.filter(|kept| kept.src == src) {
            levels.insert(inside, kept.level());
            continue;
        }

        let mut from = DefaultHasher::new();
        let (ids, bricks) = region_bricks(connection, inside, Some(&mut from))?;
        let clips = region_clips(connection, &bricks, &ids, region_arrows)?;
        let background = backgrounds
            .get(&inside)
            .copied()
            .unwrap_or_else(|| paints.fill_rgb(frame.fill));
        let count = bricks.len() as i64
            + children
                .iter()
                .filter_map(|child| levels.get(child))
                .map(|level| level.count)
                .sum::<i64>();
        let within: Vec<(u32, Option<i64>)> = children
            .iter()
            .map(|child| (*child, levels.get(child).map(|level| level.rev)))
            .collect();
        (background, count, within).hash(&mut from);
        tell(&mut from, &(region_arrows, &clips, &paints));
        let from = from.finish();

        // All it would be painted with is as it was when the picture stored was: it would come out the same
        if let Some(kept) = kept.filter(|kept| shown.0.get(&inside) == Some(&(kept.rev, from))) {
            levels.insert(inside, kept.level());
            bake.rows.push(ThumbRow {
                inside,
                rev: kept.rev,
                src,
                png: None,
                width: 0,
                height: 0,
                bounds: kept.bounds,
                count,
                painted: false,
            });
            continue;
        }

        let mut pictures: HashMap<u32, Option<Child>> = HashMap::new();

        for child in &children {
            if let Some(level) = levels.get(child) {
                pictures.insert(*child, child_picture(connection, *child, level)?);
            }
        }

        let painted = paint_inside(
            inside,
            &bricks,
            &ids,
            region_arrows,
            &clips,
            &paints,
            &pictures,
            background,
            None,
        );
        let (png, width, height, bounds) = match painted {
            Some(painted) => {
                let image = to_palette_image(&painted.pixels, background);
                let png = encode_png(&image, painted.width, painted.height, FAST)?;
                (
                    Some(png),
                    painted.width as i64,
                    painted.height as i64,
                    Some(painted.bounds),
                )
            }
            None => (None, 0, 0, None),
        };
        // A picture that comes out as it was keeps its revision, so its parents keep theirs
        let same = match kept {
            Some(kept) if kept.count == count && kept.bounds == bounds => {
                stored_png(connection, inside)? == png
            }
            _ => false,
        };
        let rev = match kept {
            Some(kept) if same => kept.rev,
            _ => {
                bake.next += 1;
                bake.next
            }
        };
        bake.painted_from.push((inside, (rev, from)));
        levels.insert(
            inside,
            Level {
                rev,
                count,
                bounds,
                png: png.clone(),
            },
        );
        bake.rows.push(ThumbRow {
            inside,
            rev,
            src,
            png,
            width,
            height,
            bounds,
            count,
            painted: !same,
        });
    }

    Ok(Some(bake))
}

// An inside's depth: the portals between it and the board (a loop, which no edit makes, cut)
fn depth_of(inside: u32, frames: &HashMap<u32, &Portal>) -> usize {
    let mut seen = HashSet::new();
    let mut at = inside;
    let mut depth = 0;

    while let Some(frame) = frames.get(&at) {
        if frame.parent == 0 || !seen.insert(at) {
            break;
        }
        depth += 1;
        at = frame.parent;
    }

    depth
}

// A thumbnail's row as stored, its picture aside (read only when needed)
struct Stored {
    rev: i64,
    src: String,
    count: i64,
    bounds: Option<[f64; 4]>,
}

impl Stored {
    // Its picture is read from the table when a parent is painted
    fn level(&self) -> Level {
        Level {
            rev: self.rev,
            count: self.count,
            bounds: self.bounds,
            png: None,
        }
    }
}

fn read_stored(connection: &Connection) -> Result<HashMap<u32, Stored>, DbError> {
    let mut statement = connection.prepare_cached(
        "SELECT inside, rev, src, count, min_x, min_y, max_x, max_y FROM inside_thumb",
    )?;
    let rows = statement
        .query_map([], |row| {
            let bounds = match row.get::<_, Option<f64>>(4)? {
                Some(min_x) => Some([min_x, row.get(5)?, row.get(6)?, row.get(7)?]),
                None => None,
            };

            Ok((
                row.get::<_, u32>(0)?,
                Stored {
                    rev: row.get(1)?,
                    src: row.get(2)?,
                    count: row.get(3)?,
                    bounds,
                },
            ))
        })?
        .collect::<Result<_, _>>()?;

    Ok(rows)
}

fn stored_png(connection: &Connection, inside: u32) -> Result<Option<Vec<u8>>, DbError> {
    Ok(connection
        .query_row(
            "SELECT png FROM inside_thumb WHERE inside = ?1",
            [inside],
            |row| row.get(0),
        )
        .optional()?
        .flatten())
}

// The corner of an inside's region, on each axis (its origin less the pad)
fn region_corner(inside: u32) -> (f64, f64) {
    let (x, y) = inside_origin(inside);

    (x - INSIDE_PAD, y - INSIDE_PAD)
}

/// region_chunks
///
/// Args:    connection: the board's; inside: a page's region
/// Returns: its chunks as last baked: how many, the last change baked in them, and their bricks, those
///          of that page alone (docs/specs/page-cards-names.md, item 5)
/// Purpose: the signature of its thumbnail, and what its cards say the page holds
pub fn region_chunks(connection: &Connection, inside: u32) -> Result<(i64, i64, i64), DbError> {
    let (left, top) = region_corner(inside);
    let (cx0, cy0) = (
        (left / CHUNK_SIZE).floor() as i64,
        (top / CHUNK_SIZE).floor() as i64,
    );
    let (cx1, cy1) = (
        ((left + INSIDE_SIDE) / CHUNK_SIZE).floor() as i64 - 1,
        ((top + INSIDE_SIDE) / CHUNK_SIZE).floor() as i64 - 1,
    );

    Ok(connection
        .prepare_cached(
            "SELECT count(*), coalesce(max(rev), 0), coalesce(sum(count), 0) FROM board_chunk
             WHERE cy BETWEEN ?1 AND ?2 AND cx BETWEEN ?3 AND ?4",
        )?
        .query_row(params![cy0, cy1, cx0, cx1], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?)
}

// What an inside is painted from: its region's chunks (how many, the last change baked in them,
// their bricks), a hash of its arrows, its frame's fill, and its children's thumbnails' revisions.
// A change of a brick of the region gives its chunk the latest change's number, a chunk emptied
// leaves the count of chunks: either changes the signature
fn signature(
    connection: &Connection,
    inside: u32,
    fill: u8,
    arrows: &[(i64, ArrowFields)],
    children: &[u32],
    levels: &HashMap<u32, Level>,
) -> Result<String, DbError> {
    let (chunks, rev, bricks) = region_chunks(connection, inside)?;
    let hash = arrows.iter().fold(FNV_OFFSET, |hash, (id, arrow)| {
        format!("{id}{arrow:?}").bytes().fold(hash, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(FNV_PRIME)
        })
    });
    let children: Vec<String> = children
        .iter()
        .map(|child| format!("{child}:{}", levels.get(child).map_or(0, |level| level.rev)))
        .collect();

    Ok(format!(
        "p{PAINT_VERSION};c{chunks}.{rev}.{bricks};a{}.{hash:016x};f{fill};k{}",
        arrows.len(),
        children.join(",")
    ))
}

// FNV-1a, 64 bits: a stable hash of the region's arrows
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

// The arrows whose start lies in an inside's region, by inside (through the partial index), the
// hidden ones left out (docs/specs/layers-and-modes.md)
fn read_region_arrows(
    connection: &Connection,
) -> Result<HashMap<u32, Vec<(i64, ArrowFields)>>, DbError> {
    let mut statement = connection.prepare_cached(&format!(
        "SELECT id, {ARROW_COLUMNS} FROM arrow WHERE start_x >= ?1 AND start_y >= ?1 ORDER BY id"
    ))?;
    let mut rows = statement.query([INSIDE_ORIGIN])?;
    let mut arrows: HashMap<u32, Vec<(i64, ArrowFields)>> = HashMap::new();
    let hidden = Hidden::read(connection)?;

    while let Some(row) = rows.next()? {
        if hidden.arrow(row.get(0)?) {
            continue;
        }

        let arrow = fields_of(row, 1)?;
        let inside = inside_at(arrow.start.x, arrow.start.y);

        if inside != 0 {
            arrows.entry(inside).or_default().push((row.get(0)?, arrow));
        }
    }

    Ok(arrows)
}

// What something holds, told to a hasher as its Debug writes it, without the text being made
fn tell(hasher: &mut DefaultHasher, what: &impl std::fmt::Debug) {
    struct Told<'a>(&'a mut DefaultHasher);

    impl std::fmt::Write for Told<'_> {
        fn write_str(&mut self, text: &str) -> std::fmt::Result {
            self.0.write(text.as_bytes());
            Ok(())
        }
    }

    // A hasher refuses nothing
    let _ = std::fmt::Write::write_fmt(&mut Told(hasher), format_args!("{what:?}"));
}

// The bricks of an inside's region, in drawing order (by order, then id), with their ids: those
// whose corner lies in it, read through the cells' index, the hidden ones left out. `from` is told all that
// is read of them
fn region_bricks(
    connection: &Connection,
    inside: u32,
    from: Option<&mut DefaultHasher>,
) -> Result<(Vec<i64>, Bricks), DbError> {
    region_bricks_kept(connection, inside, None, from)
}

// A region's bricks, those of `keep` alone when it is given
fn region_bricks_kept(
    connection: &Connection,
    inside: u32,
    keep: Option<&std::collections::HashSet<i64>>,
    mut from: Option<&mut DefaultHasher>,
) -> Result<(Vec<i64>, Bricks), DbError> {
    let (left, top) = region_corner(inside);
    let (x0, y0) = (cell_of(left), cell_of(top));
    let (x1, y1) = (
        cell_of(left + INSIDE_SIDE) - 1,
        cell_of(top + INSIDE_SIDE) - 1,
    );
    let mut statement = connection.prepare_cached(
        "SELECT id, x, y, width, height, fill, text, text_size, shape, color, points, angle,
         (SELECT average FROM image WHERE image.hash = brick.image), inside, align, look, rich, text_px, image, shadow, ord, parent, style_more FROM brick
         WHERE cell_y BETWEEN ?1 AND ?2 AND cell_x BETWEEN ?3 AND ?4 AND hidden = 0 ORDER BY ord, id",
    )?;
    let columns = statement.column_count();
    let mut rows = statement.query(params![y0, y1, x0, x1])?;
    let mut ids = Vec::new();
    let mut bricks = Bricks::default();

    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;

        if keep.is_some_and(|keep| !keep.contains(&id)) {
            continue;
        }

        // Every column as SQLite gives it, so that one read later is never forgotten here
        if let Some(from) = from.as_deref_mut() {
            for column in 0..columns {
                match row.get_ref(column)? {
                    ValueRef::Null => 0u8.hash(from),
                    ValueRef::Integer(value) => (1u8, value).hash(from),
                    ValueRef::Real(value) => (2u8, value.to_bits()).hash(from),
                    ValueRef::Text(value) => (3u8, value).hash(from),
                    ValueRef::Blob(value) => (4u8, value).hash(from),
                }
            }
        }

        ids.push(id);
        bricks.push(&Brick {
            x: row.get(1)?,
            y: row.get(2)?,
            width: row.get::<_, f64>(3)? as f32,
            height: row.get::<_, f64>(4)? as f32,
            fill: row.get(5)?,
            text: row.get(6)?,
            text_size: row.get(7)?,
            shape: row.get(8)?,
            color: row.get(9)?,
            points: row.get(10)?,
            angle: angle_step(row.get(11)?),
            image_average: row.get::<_, Option<i64>>(12)?.unwrap_or(0) as u32,
            inside: row.get(13)?,
            align: row.get(14)?,
            look: row.get(15)?,
            rich: row.get(16)?,
            text_px: row.get(17)?,
            image: row.get::<_, Option<String>>(18)?.unwrap_or_default(),
            shadow: row.get(19)?,
            order: row.get(20)?,
            parent: row.get::<_, Option<u32>>(21)?.unwrap_or(0),
            style_more: row.get(22)?,
            ..Brick::default()
        });
    }

    Ok((ids, bricks))
}

// The clips a region's bricks and arrows are seen through (clips.rs), each by its place in its
// list. An arrow is cut as a brick of the innermost frame holding both the bricks its ends are on; one
// with an end elsewhere is cut by none (docs/specs/layouts-without-limits.md, item 13)
#[derive(Debug, Default)]
struct RegionClips {
    bricks: Clips,
    arrows: Vec<Vec<ClipBox>>,
}

fn region_clips(
    connection: &Connection,
    bricks: &Bricks,
    ids: &[i64],
    arrows: &[(i64, ArrowFields)],
) -> Result<RegionClips, DbError> {
    let mut frames = Frames::new(connection)?;

    if !frames.any() {
        return Ok(RegionClips::default());
    }

    let places: HashMap<i64, usize> = ids.iter().enumerate().map(|(i, &id)| (id, i)).collect();
    let parent_of = |brick: Option<u64>| {
        brick
            .and_then(|id| places.get(&(id as i64)))
            .map_or(0, |&i| bricks.parent[i])
    };
    let mut lines = Vec::with_capacity(arrows.len());

    for (_, arrow) in arrows {
        let holder = frames.shared(parent_of(arrow.start.brick), parent_of(arrow.end.brick))?;
        lines.push(frames.clips_of(holder)?);
    }

    Ok(RegionClips {
        bricks: Clips::read(connection, &bricks.parent)?,
        arrows: lines,
    })
}

// A child's thumbnail, decoded, and the bounds it shows
struct Child {
    image: PaletteImage,
    width: usize,
    height: usize,
    bounds: [f64; 4],
}

fn child_picture(
    connection: &Connection,
    inside: u32,
    level: &Level,
) -> Result<Option<Child>, DbError> {
    let Some(bounds) = level.bounds else {
        return Ok(None);
    };
    let png = match &level.png {
        Some(png) => Some(png.clone()),
        None => stored_png(connection, inside)?,
    };
    let Some(png) = png else {
        return Ok(None);
    };
    let (image, width, height) = decode_png(&png)?;

    Ok(Some(Child {
        image,
        width,
        height,
        bounds,
    }))
}

// A thumbnail's pixels (RGBA, opaque), its size, and the bounds of the region it shows exactly
struct Painted {
    pixels: Vec<u8>,
    width: usize,
    height: usize,
    bounds: [f64; 4],
}

// An inside painted: None when its region holds nothing. `sharp`: the bounds of its stored
// thumbnail, painted again SHARP_SIDE pixels long, its lines thicker by the root of the ratio; None
// for the thumbnail itself, its bounds from its contents. The board's paints come apart from its
// bricks, as they are the board's and not the region's
#[allow(clippy::too_many_arguments)]
fn paint_inside(
    inside: u32,
    bricks: &Bricks,
    ids: &[i64],
    arrows: &[(i64, ArrowFields)],
    clips: &RegionClips,
    paints: &Paints,
    children: &HashMap<u32, Option<Child>>,
    background: u32,
    sharp: Option<[f64; 4]>,
) -> Option<Painted> {
    let places: HashMap<i64, usize> = ids.iter().enumerate().map(|(i, &id)| (id, i)).collect();
    let mut lines: Vec<Line> = arrows
        .iter()
        .enumerate()
        .map(|(at, (_, arrow))| Line {
            clips: clips.arrows.get(at).cloned().unwrap_or_default(),
            ..Line::of(arrow, arrow_points(arrow, bricks, &places))
        })
        .collect();
    let (width, height, bounds, weight) = match sharp {
        Some(bounds) => {
            let (wide, tall) = (bounds[2] - bounds[0], bounds[3] - bounds[1]);
            let long = wide.max(tall).max(1e-9);
            let side = SHARP_SIDE as f64;
            (
                ((side * wide / long).round() as usize).clamp(1, SHARP_SIDE),
                ((side * tall / long).round() as usize).clamp(1, SHARP_SIDE),
                bounds,
                (side / THUMB_SIDE as f64).sqrt(),
            )
        }
        None => {
            let (width, height, bounds) =
                picture_size(contents_bounds(bricks, &clips.bricks, &lines)?);
            (width, height, bounds, 1.0)
        }
    };
    let mut canvas = Canvas::new(width * SUPERSAMPLE, height * SUPERSAMPLE, background);
    let scale = canvas.width as f64 / (bounds[2] - bounds[0]);
    let at = |x: f64, y: f64| ((x - bounds[0]) * scale, (y - bounds[1]) * scale);
    let outline = OUTLINE_PX * weight * SUPERSAMPLE as f64;

    // The arrows with a place among the bricks, each painted over those under it
    // (docs/specs/layouts-without-limits.md, item 10); the others, over every brick
    lines.sort_by_key(|line| line.order.unwrap_or(u32::MAX));
    let mut left = lines.iter().peekable();

    for i in 0..bricks.len() {
        while let Some(line) =
            left.next_if(|line| line.order.is_some_and(|order| order < bricks.order[i]))
        {
            canvas.seen_through(&line.clips, (bounds[0], bounds[1]), scale);
            canvas.arrow(line, paints, &at, scale, weight);
        }

        canvas.seen_through(clips.bricks.at(i), (bounds[0], bounds[1]), scale);
        let shape = bricks.shape[i];
        // Its own opacity within its frames' (docs/specs/inspector-looks.md, item 8)
        let style = style_of(bricks, i);
        canvas.fade *= f64::from(style.opacity.unwrap_or(100)) / 100.0;

        let (x, y) = at(bricks.x[i], bricks.y[i]);
        let (width, height) = (
            f64::from(bricks.width[i]) * scale,
            f64::from(bricks.height[i]) * scale,
        );
        let angle = angle_of(bricks.angle[i]);
        let place = (x, y, width, height);

        for shade in shadows_of(bricks, i, &style) {
            let seen = Seen::of(bricks, i, &style, paints, scale);
            let color = paints.color(shade.color);
            canvas.shadow(place, angle, shape, (&shade, color), scale, &seen);
        }

        match shape {
            SHAPE_STROKE => {
                let (points, line) = stroke_points(&bricks.points[i]);
                let ink = paints.color_rgb(bricks.color[i]);
                let ink = if bricks.points[i].get(2) == Some(&STROKE_HIGHLIGHTER) {
                    tint(ink, HIGHLIGHTER_TINT)
                } else {
                    ink
                };
                let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
                let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);
                let turned: Vec<(f64, f64)> = points
                    .iter()
                    .map(|&(px, py)| {
                        let (dx, dy) = ((px - 0.5) * width, (py - 0.5) * height);
                        (
                            center_x + dx * cos - dy * sin,
                            center_y + dx * sin + dy * cos,
                        )
                    })
                    .collect();
                let line = (line * scale).max(SUPERSAMPLE as f64);

                if canvas.fade < 1.0 {
                    // Laid once where it crosses itself
                    canvas.own_line(&turned, line, (ink << 8) | 0xff, false, None);
                } else {
                    canvas.line(&turned, line, ink);
                }
            }
            SHAPE_TEXT => {
                if canvas.text(bricks, paints, i, place, scale, angle) {
                    // Its text written
                } else if angle == 0.0 && is_rich(bricks, i) {
                    // A rich text's lines as their bars (docs/specs/rich-text.md)
                    for (dx, dy, bar_width, bar_height) in rich_bars(bricks, i) {
                        let bar = (
                            x + dx * scale,
                            y + dy * scale,
                            bar_width * scale,
                            bar_height * scale,
                        );
                        canvas.shape(bar, 0.0, SHAPE_FRAME, TEXT_BAR, None, None);
                    }
                } else {
                    let size = text_units(bricks.text_code(i));
                    let bar = (x, y, width, height.min(size * scale));
                    canvas.shape(bar, 0.0, SHAPE_TEXT, TEXT_BAR, None, None);
                }
            }
            SHAPE_IMAGE => {
                canvas.shape(place, angle, shape, bricks.image_average[i], None, None);
            }
            SHAPE_ICON => {
                let ink = tint(paints.color_rgb(bricks.color[i]), ICON_TINT);
                canvas.shape(place, angle, shape, ink, None, None);
            }
            _ => {
                let seen = Seen::of(bricks, i, &style, paints, scale);
                // A box filled with a picture as its average colour, as a picture is
                let fill = if is_pictured(bricks, i) {
                    bricks.image_average[i]
                } else {
                    paints.fill_rgb(bricks.fill[i])
                };
                canvas.shape(
                    place,
                    angle,
                    shape,
                    fill,
                    Some((OUTLINE, outline)),
                    Some(&seen),
                );

                if shape != SHAPE_FRAME {
                    canvas.text(bricks, paints, i, place, scale, angle);
                }
            }
        }

        if shape != SHAPE_FRAME {
            continue;
        }

        if canvas.text(bricks, paints, i, place, scale, angle) {
            // Its title written
        } else if let Some((dx, dy, bar_width, bar_height)) = title_bar(bricks, i) {
            let bar = (
                x + dx * scale,
                y + dy * scale,
                bar_width * scale,
                bar_height * scale,
            );
            canvas.shape(bar, 0.0, SHAPE_FRAME, TEXT_BAR, None, None);
        }

        // A portal within: its own thumbnail fitted in its box, as the board shows it
        let child = bricks.inside[i];

        if child != 0
            && child != inside
            && let Some(Some(child)) = children.get(&child)
        {
            let shown = thumb_rect(
                place,
                child.bounds[2] - child.bounds[0],
                child.bounds[3] - child.bounds[1],
            );
            canvas.picture(shown, child);
        }
    }

    for line in left {
        canvas.seen_through(&line.clips, (bounds[0], bounds[1]), scale);
        canvas.arrow(line, paints, &at, scale, weight);
    }

    Some(Painted {
        pixels: canvas.reduced(),
        width,
        height,
        bounds,
    })
}

// An arrow as a thumbnail paints it, in board units: its points, its colour, and its own values
// (docs/specs/arrow-free-values.md), none for an arrow that has none: its line's width, whether it
// is dotted, its label; its place among the bricks, and the clips it is seen through
struct Line {
    points: Vec<(f64, f64)>,
    color: u8,
    width: Option<f64>,
    dotted: bool,
    label: Option<Label>,
    order: Option<u32>,
    clips: Vec<ClipBox>,
}

// A label of its own size or line height, laid out, its box, and whether the line is cut around it
// (not on a line too short for it)
struct Label {
    layout: TextLayout,
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    cut: bool,
}

impl Line {
    fn of(arrow: &ArrowFields, points: Vec<(f64, f64)>) -> Self {
        Self {
            color: arrow.color,
            order: arrow.order,
            clips: Vec::new(),
            width: (arrow.line_width != 0).then(|| f64::from(arrow.line_width) / 2.0),
            dotted: arrow.dotted,
            label: (arrow.text_px != 0 || arrow.line_height != 0)
                .then(|| Label::of(arrow, &points))
                .flatten(),
            points,
        }
    }
}

impl Label {
    // The label laid out as the board lays it out and placed along the route, kept off its ends;
    // None without a text
    fn of(arrow: &ArrowFields, points: &[(f64, f64)]) -> Option<Self> {
        let code = text_size_code(arrow.text_size, arrow.text_px);
        let size = text_units(code);
        let room = LABEL_MAX_WIDTH * (size / LABEL_LARGEST_PRESET).max(1.0);
        let mut layout = layout_text(
            &arrow.text,
            code,
            room + 2.0 * FREE_TEXT_PADDING,
            f64::from(u32::MAX),
            SHAPE_TEXT,
            ALIGN_CENTER,
            TextFont::default(),
        )?;

        if layout.lines.is_empty() {
            return None;
        }

        if arrow.line_height != 0 {
            layout.line_height = size * f64::from(arrow.line_height) / 100.0;
        }

        let width = layout
            .lines
            .iter()
            .filter_map(|line| measure(line))
            .fold(0.0, f64::max)
            * size;
        let height = layout.lines.len() as f64 * layout.line_height;
        let total = length_of(points);
        let (first, last) = (points.first()?, points.last()?);
        let taken = |from: &(f64, f64), to: &(f64, f64)| {
            LABEL_GAP
                + if (to.0 - from.0).abs() >= (to.1 - from.1).abs() {
                    width / 2.0
                } else {
                    height / 2.0
                }
        };
        let low = taken(first, points.get(1)?);
        let high = total - taken(points.get(points.len() - 2)?, last);
        let cut = low <= high;
        let along = arrow.label_at * total;
        let (x, y) = point_along(points, if cut { along.clamp(low, high) } else { along });

        Some(Self {
            layout,
            left: x - width / 2.0,
            top: y - height / 2.0,
            width,
            height,
            cut,
        })
    }
}

// A polyline's length
fn length_of(points: &[(f64, f64)]) -> f64 {
    points
        .windows(2)
        .map(|pair| (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1))
        .sum()
}

// The point of a polyline `along` it from its start
fn point_along(points: &[(f64, f64)], along: f64) -> (f64, f64) {
    let mut left = along;

    for pair in points.windows(2) {
        let length = (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1);

        if left <= length && length > 0.0 {
            let share = (left / length).max(0.0);
            return (
                pair[0].0 + (pair[1].0 - pair[0].0) * share,
                pair[0].1 + (pair[1].1 - pair[0].1) * share,
            );
        }

        left -= length;
    }

    points.last().copied().unwrap_or_default()
}

// The union of the bricks' boxes (turned, a frame's title above it) and the arrows' points, the part
// of them their clips show; None when there are none
fn contents_bounds(bricks: &Bricks, clips: &Clips, lines: &[Line]) -> Option<[f64; 4]> {
    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    let mut add = |clips: &[ClipBox], left: f64, top: f64, right: f64, bottom: f64| {
        let Some([left, top, right, bottom]) = seen_box(clips, [left, top, right, bottom]) else {
            return;
        };
        bounds[0] = bounds[0].min(left);
        bounds[1] = bounds[1].min(top);
        bounds[2] = bounds[2].max(right);
        bounds[3] = bounds[3].max(bottom);
    };

    for i in 0..bricks.len() {
        let seen = clips.at(i);
        let (x, y) = (bricks.x[i], bricks.y[i]);
        let (width, height) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
        let (left, top, right, bottom) = turned_box(x, y, width, height, angle_of(bricks.angle[i]));
        add(seen, left, top, right, bottom);

        // Its shadows too, so the picture's edge does not cut them
        for shade in shadows_of(bricks, i, &style_of(bricks, i)) {
            let reach = shadow_reach(&shade);
            let (left, top, right, bottom) = turned_box(
                x - reach,
                y - reach,
                width + reach * 2.0,
                height + reach * 2.0,
                angle_of(bricks.angle[i]),
            );
            add(seen, left, top, right, bottom);
        }

        if bricks.shape[i] == SHAPE_FRAME
            && let Some((dx, dy, bar_width, bar_height)) = title_bar(bricks, i)
        {
            add(
                seen,
                x + dx,
                y + dy,
                x + dx + bar_width,
                y + dy + bar_height,
            );
        }
    }

    for line in lines {
        let half = line.width.unwrap_or(0.0) / 2.0;

        for &(x, y) in &line.points {
            add(&line.clips, x - half, y - half, x + half, y + half);
        }

        if let Some(label) = &line.label {
            add(
                &line.clips,
                label.left,
                label.top,
                label.left + label.width,
                label.top + label.height,
            );
        }
    }

    (bounds[0] <= bounds[2]).then_some(bounds)
}

// The thumbnail's size for the contents' bounds, and the bounds it shows: those padded by
// BOUNDS_PAD of their larger side, THUMB_SIDE pixels on the long side, then widened on the short
// side so that the picture's ratio is theirs exactly (the front maps a thumbnail's pixels to the
// region's units by these bounds)
fn picture_size(bounds: [f64; 4]) -> (usize, usize, [f64; 4]) {
    let (width, height) = (bounds[2] - bounds[0], bounds[3] - bounds[1]);
    let pad = width.max(height) * BOUNDS_PAD;
    let (width, height) = ((width + 2.0 * pad).max(1.0), (height + 2.0 * pad).max(1.0));
    let long = width.max(height);
    let side = THUMB_SIDE as f64;
    let columns = ((side * width / long).round() as usize).clamp(1, THUMB_SIDE);
    let rows = ((side * height / long).round() as usize).clamp(1, THUMB_SIDE);
    let scale = (columns as f64 / width).min(rows as f64 / height);
    let (shown_width, shown_height) = (columns as f64 / scale, rows as f64 / scale);
    let (center_x, center_y) = ((bounds[0] + bounds[2]) / 2.0, (bounds[1] + bounds[3]) / 2.0);

    (
        columns,
        rows,
        [
            center_x - shown_width / 2.0,
            center_y - shown_height / 2.0,
            center_x + shown_width / 2.0,
            center_y + shown_height / 2.0,
        ],
    )
}

// An arrow's line in board units: its start, its bends, its end. An end on a brick of the region
// is placed on that brick's side, where it is now (on a rectangle with an outline, moved onto it:
// docs/specs/shape-settings.md); a computed elbow (no bends) turns once halfway
fn arrow_points(
    arrow: &ArrowFields,
    bricks: &Bricks,
    places: &HashMap<i64, usize>,
) -> Vec<(f64, f64)> {
    let end_of = |end: &applied_contracts::arrow::ArrowEnd| {
        let Some(&i) = end.brick.and_then(|id| places.get(&(id as i64))) else {
            return (end.x, end.y);
        };
        let (x, y) = (bricks.x[i], bricks.y[i]);
        let (width, height) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
        let look = bricks.look.get(i).copied().unwrap_or(0);

        if let Some(look) = drawn_look(bricks.shape[i], look).filter(|_| end.side <= SIDE_W) {
            let point = anchor_on(
                LookBox {
                    x,
                    y,
                    width,
                    height,
                },
                look,
                end.side,
                end.at,
            );
            return (point.x, point.y);
        }

        match end.side {
            SIDE_N => (x + end.at * width, y),
            SIDE_E => (x + width, y + end.at * height),
            SIDE_S => (x + end.at * width, y + height),
            SIDE_W => (x, y + end.at * height),
            _ => (end.x, end.y),
        }
    };
    // A carried end's place is its offset from the other end's (docs/specs/free-anchors.md)
    let (mut start, mut end) = (end_of(&arrow.start), end_of(&arrow.end));

    if arrow.start.carried {
        start = (end.0 + arrow.start.x, end.1 + arrow.start.y);
    } else if arrow.end.carried {
        end = (start.0 + arrow.end.x, start.1 + arrow.end.y);
    }

    let mut points = vec![start];

    if arrow.bends.len() >= 2 {
        points.extend(arrow.bends.as_chunks::<2>().0.iter().map(|&[x, y]| (x, y)));
    } else if arrow.route == ROUTE_ELBOW {
        if arrow.start.side == SIDE_E || arrow.start.side == SIDE_W {
            let middle = (start.0 + end.0) / 2.0;
            points.extend([(middle, start.1), (middle, end.1)]);
        } else {
            let middle = (start.1 + end.1) / 2.0;
            points.extend([(start.0, middle), (end.0, middle)]);
        }
    }

    points.push(end);
    points
}

// A brick's look as a thumbnail paints it (docs/specs/shape-settings.md): a rectangle's outline,
// in board units with its box's top-left corner at the origin, and its box's size; the canvas
// pixels a board unit; the fill's opacity; its fills when it has several, and its border's sides when
// some are off (docs/specs/inspector-looks.md)
struct Seen {
    drawn: Option<Body>,
    width: f64,
    height: f64,
    scale: f64,
    opacity: f64,
    fills: Option<Fills>,
    sides: Option<Sides>,
}

impl Seen {
    fn of(bricks: &Bricks, i: usize, style: &StyleMore, paints: &Paints, scale: f64) -> Self {
        let look = bricks.look.get(i).copied().unwrap_or(0);
        let (width, height) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
        let shape = bricks.shape[i];
        let place = LookBox {
            x: 0.0,
            y: 0.0,
            width,
            height,
        };

        Self {
            drawn: Body::of(shape, look, style, place),
            width,
            height,
            scale,
            opacity: opacity_of(look),
            fills: Fills::of(bricks, i, style, paints),
            sides: Sides::of(shape, look, style, width, height),
        }
    }

    // The signed distance, in canvas pixels, from a point of the shape's own frame (from its
    // centre, in canvas pixels) to its outline; None for a brick drawn without one
    fn distance(&self, dx: f64, dy: f64) -> Option<f64> {
        self.drawn.as_ref().map(|shape| {
            shape.distance(
                dx / self.scale + self.width / 2.0,
                dy / self.scale + self.height / 2.0,
            ) * self.scale
        })
    }

    // Whether the border is drawn at such a point, `line` canvas pixels wide, where `edge` says the
    // whole outline's would be
    fn bordered(&self, dx: f64, dy: f64, line: f64, edge: bool) -> bool {
        let (half_x, half_y) = (self.width / 2.0, self.height / 2.0);
        let (x, y) = (dx / self.scale, dy / self.scale);

        self.sides.as_ref().map_or(edge, |sides| {
            let gaps = [half_y + y, half_x - x, half_y - y, half_x + x];
            sides.draws(gaps, line / self.scale, edge)
        })
    }

    // The fill's colour and opacity at such a point: its fills', or the one given
    fn fill_at(&self, dx: f64, dy: f64, fill: u32) -> (u32, f64) {
        self.fills.as_ref().map_or((fill, self.opacity), |fills| {
            let (half_x, half_y) = (self.width / 2.0, self.height / 2.0);
            fills.at(dx / self.scale, dy / self.scale, half_x, half_y)
        })
    }
}

// The pixels a thumbnail is painted in, at SUPERSAMPLE times its size, opaque, and the clips of what
// is painted now, in those pixels (docs/specs/layouts-without-limits.md, step 3), with the opacity it
// is seen at: its frames' and its own (docs/specs/inspector-looks.md)
struct Canvas {
    width: usize,
    height: usize,
    pixels: Vec<u8>,
    clips: Vec<ClipBox>,
    fade: f64,
}

impl Canvas {
    // What is painted from now on is seen through these clips alone, given in board units; origin:
    // the board point at the canvas's corner; scale: canvas pixels a board unit
    fn seen_through(&mut self, clips: &[ClipBox], origin: (f64, f64), scale: f64) {
        self.clips.clear();
        self.clips
            .extend(clips.iter().map(|clip| clip.on(origin, scale)));
        self.fade = fade_of(clips);
    }

    // An arrow as the board draws it: its line, its width, its dots and its label; at: a board
    // point's place in the canvas's pixels
    fn arrow(
        &mut self,
        line: &Line,
        paints: &Paints,
        at: &impl Fn(f64, f64) -> (f64, f64),
        scale: f64,
        weight: f64,
    ) {
        let points: Vec<(f64, f64)> = line.points.iter().map(|&(x, y)| at(x, y)).collect();
        let common = ARROW_PX * weight * SUPERSAMPLE as f64;
        let paint = paints.color(line.color);
        let label = line
            .label
            .as_ref()
            .filter(|label| label.layout.font_size * scale >= TEXT_MIN_PX * SUPERSAMPLE as f64);

        if self.fade >= 1.0
            && line.width.is_none()
            && !line.dotted
            && paint & 0xff == 0xff
            && label.is_none()
        {
            self.line(&points, common, paint >> 8);
            return;
        }

        // Its own width, never thinner than the others' but for a line finer than Thin
        let width = line.width.map_or(common, |units| {
            (units * scale)
                .max(common * (units / BORDER_WIDTHS[usize::from(ARROW_THIN)]).min(1.0))
                .max(1.0)
        });
        let hole = label.filter(|label| label.cut).map(|label| {
            let (left, top) = at(label.left - LABEL_GAP, label.top - LABEL_GAP);
            let (right, bottom) = at(
                label.left + label.width + LABEL_GAP,
                label.top + label.height + LABEL_GAP,
            );
            [left, top, right, bottom]
        });
        self.own_line(&points, width, paint, line.dotted, hole);

        if let Some(label) = label {
            let centre = at(
                label.left + label.width / 2.0,
                label.top + label.height / 2.0,
            );
            self.label(&label.layout, centre, scale, paint);
        }
    }

    fn new(width: usize, height: usize, background: u32) -> Self {
        let rgba = rgba_of(background);

        Self {
            width,
            height,
            pixels: rgba.repeat(width * height),
            clips: Vec::new(),
            fade: 1.0,
        }
    }

    fn set(&mut self, column: usize, row: usize, rgba: [u8; 4]) {
        if self.fade < 1.0 {
            self.blend(column, row, rgba, 1.0);
            return;
        }

        if !shown(&self.clips, column as f64 + 0.5, row as f64 + 0.5) {
            return;
        }

        let at = (row * self.width + column) * CHANNELS;
        self.pixels[at..at + CHANNELS].copy_from_slice(&rgba);
    }

    // A shape (place: x, y, width, height unturned, in canvas pixels; angle in turns): the pixels
    // whose centre, turned back about the shape's centre, lies in it, in its fill; with an
    // outline, those within its width of the edge in the outline's colour. A shape smaller than a
    // pixel paints the pixel under its centre. With a look (seen), a rectangle's pixels are those
    // in its outline, its edge along it, and the fill is blended at its opacity over the pixel
    fn shape(
        &mut self,
        place: (f64, f64, f64, f64),
        angle: f64,
        shape: u8,
        fill: u32,
        outline: Option<(u32, f64)>,
        seen: Option<&Seen>,
    ) {
        let (x, y, width, height) = place;
        let (left, top, right, bottom) = turned_box(x, y, width, height, angle);
        let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
        let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);
        let (half_x, half_y) = ((width / 2.0).max(0.5), (height / 2.0).max(0.5));
        let inner = outline.map(|(_, line)| (half_x - line, half_y - line));
        let fill_rgba = rgba_of(fill);
        let outline_rgba = outline.map_or(fill_rgba, |(color, _)| rgba_of(color));
        let x0 = left.floor().max(0.0) as usize;
        let y0 = top.floor().max(0.0) as usize;
        let x1 = (right.ceil().max(0.0) as usize).min(self.width);
        let y1 = (bottom.ceil().max(0.0) as usize).min(self.height);
        let mut painted = false;

        for row in y0..y1 {
            for column in x0..x1 {
                let (px, py) = (column as f64 + 0.5 - center_x, row as f64 + 0.5 - center_y);
                let dx = px * cos + py * sin;
                let dy = py * cos - px * sin;
                let edge = match seen.and_then(|seen| seen.distance(dx, dy)) {
                    // A rectangle's outline: its edge the outline's width in from it
                    Some(distance) => {
                        if distance > 0.0 {
                            continue;
                        }

                        outline.is_some_and(|(_, line)| distance > -line)
                    }
                    None => {
                        if !within(shape, dx, dy, half_x, half_y) {
                            continue;
                        }

                        inner.is_some_and(|(inner_x, inner_y)| {
                            inner_x <= 0.0
                                || inner_y <= 0.0
                                || !within(shape, dx, dy, inner_x, inner_y)
                        })
                    }
                };

                let edge = match (outline, seen) {
                    (Some((_, line)), Some(seen)) => seen.bordered(dx, dy, line, edge),
                    _ => edge,
                };

                if edge {
                    self.set(column, row, outline_rgba);
                } else {
                    let (color, opacity) =
                        seen.map_or((fill, 1.0), |seen| seen.fill_at(dx, dy, fill));
                    self.blend(column, row, rgba_of(color), opacity);
                }

                painted = true;
            }
        }

        if !painted && center_x >= 0.0 && center_y >= 0.0 {
            let (column, row) = (center_x as usize, center_y as usize);

            if column < self.width && row < self.height {
                self.set(column, row, outline.map_or(fill_rgba, |_| outline_rgba));
            }
        }
    }

    // A brick's shadow, its colour 0xRRGGBBAA (docs/specs/shadow-and-image-fill.md), as the board's
    // shader draws it: the shape moved by the offset, its edge by the spread, and blurred on both sides of it,
    // outside the shape alone, blended over what is there. `seen` holds a rectangle's outline, if any
    fn shadow(
        &mut self,
        place: (f64, f64, f64, f64),
        angle: f64,
        shape: u8,
        (shade, color): (&Shade, u32),
        scale: f64,
        seen: &Seen,
    ) {
        let (x, y, width, height) = place;
        let reach = shadow_reach(shade) * scale;
        let (left, top, right, bottom) = turned_box(
            x - reach,
            y - reach,
            width + reach * 2.0,
            height + reach * 2.0,
            angle,
        );
        let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
        let (center_x, center_y) = (x + width / 2.0, y + height / 2.0);
        let half = ((width / 2.0).max(0.5), (height / 2.0).max(0.5));
        let distance = |dx: f64, dy: f64| {
            seen.distance(dx, dy)
                .unwrap_or_else(|| shape_distance(shape, dx, dy, half.0, half.1))
        };
        let (drop_x, drop_y) = (f64::from(shade.x) * scale, f64::from(shade.y) * scale);
        let spread = f64::from(shade.spread) * scale;
        // A sharp shadow's edge is smoothed over a pixel
        let blur = (f64::from(shade.blur) * scale).max(0.5);
        let alpha = f64::from(color & 0xff) / 255.0 * f64::from(shade.opacity) / 100.0;
        let rgba = rgba_of(color >> 8);
        let x0 = left.floor().max(0.0) as usize;
        let y0 = top.floor().max(0.0) as usize;
        let x1 = (right.ceil().max(0.0) as usize).min(self.width);
        let y1 = (bottom.ceil().max(0.0) as usize).min(self.height);

        for row in y0..y1 {
            for column in x0..x1 {
                let (px, py) = (column as f64 + 0.5 - center_x, row as f64 + 0.5 - center_y);
                let dx = px * cos + py * sin;
                let dy = py * cos - px * sin;

                if distance(dx, dy) <= 0.0 {
                    continue;
                }

                let edge = distance(dx - drop_x, dy - drop_y) - spread;
                let share = ((edge + blur) / (2.0 * blur)).clamp(0.0, 1.0);
                let opacity = alpha * (1.0 - share * share * (3.0 - 2.0 * share));

                if opacity > 0.0 {
                    self.blend(column, row, rgba, opacity);
                }
            }
        }
    }

    // A pixel painted with a colour at an opacity over what it holds: set when opaque
    fn blend(&mut self, column: usize, row: usize, rgba: [u8; 4], opacity: f64) {
        let opacity = opacity * self.fade;

        if opacity >= 1.0 {
            self.set(column, row, rgba);
            return;
        }

        if !shown(&self.clips, column as f64 + 0.5, row as f64 + 0.5) {
            return;
        }

        let at = (row * self.width + column) * CHANNELS;

        for c in 0..3 {
            let under = f64::from(self.pixels[at + c]);
            self.pixels[at + c] = (under + (f64::from(rgba[c]) - under) * opacity).round() as u8;
        }
    }

    // A block's surfaces (docs/specs/plots-and-algebra.md, item 15c), under its title's room and turned with it; false for
    // a brick that shows none
    fn surface(
        &mut self,
        text: &str,
        (x, y, width, height): (f64, f64, f64, f64),
        title: f64,
        (angle, scale): (f64, f64),
    ) -> bool {
        let Some(shown) = text
            .split_once(PLOT_MARK)
            .and_then(|(_, rest)| read_surface(rest.split('\n').next().unwrap_or(rest)))
        else {
            return false;
        };
        let tall = height - title;
        // Larger than the canvas, it is painted at its size: no more of its pixels would be seen
        let most = (self.width.max(self.height) as f64).max(1.0);
        let shrink = (most / width.max(tall)).min(1.0);
        let (columns, rows) = (
            (width * shrink).round() as usize,
            (tall * shrink).round() as usize,
        );

        if columns < 2 || rows < 2 {
            return true;
        }

        let pixels = surface_pixels(&shown, (columns, rows), scale * shrink, SUPERSAMPLE as f64);
        let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
        let (middle_x, middle_y) = (x + width / 2.0, y + height / 2.0);
        let reach = width.hypot(height) / 2.0;
        let ends = |middle: f64, most: usize| {
            let held = |value: f64| value.clamp(0.0, most as f64) as usize;
            held((middle - reach).floor())..held((middle + reach).ceil())
        };

        for row in ends(middle_y, self.height) {
            for column in ends(middle_x, self.width) {
                let (dx, dy) = (column as f64 + 0.5 - middle_x, row as f64 + 0.5 - middle_y);
                let across = (dx * cos + dy * sin + width / 2.0) * shrink;
                let down = (dy * cos - dx * sin + height / 2.0 - title) * shrink;

                if across < 0.0 || down < 0.0 {
                    continue;
                }

                let (own_x, own_y) = (across as usize, down as usize);

                if own_x < columns
                    && own_y < rows
                    && let Some([red, green, blue]) = pixels[own_y * columns + own_x]
                {
                    self.blend(column, row, [red, green, blue, 255], 1.0);
                }
            }
        }

        true
    }

    // A block's plot (docs/specs/plots-and-algebra.md, item 15): its squares when it is large enough, its axes and
    // its curves, under its title's room; false for a brick that shows none
    fn plot(
        &mut self,
        text: &str,
        (x, y, width, height): (f64, f64, f64, f64),
        title: f64,
        angle: f64,
    ) -> bool {
        let Some(plot) = text
            .split_once(PLOT_MARK)
            .and_then(|(_, rest)| read_plot(rest.split('\n').next().unwrap_or(rest)))
        else {
            return false;
        };
        let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
        let (tall, side) = (height - title, width.min(height - title));
        let plot = plot.shown_in(width, tall);
        // A share of the plot, from its bottom-left corner, in the canvas's pixels
        let at = |(across, up): (f64, f64)| {
            let (dx, dy) = (
                (across - 0.5) * width,
                title + (1.0 - up) * tall - height / 2.0,
            );
            (
                x + width / 2.0 + dx * cos - dy * sin,
                y + height / 2.0 + dx * sin + dy * cos,
            )
        };
        let pixel = SUPERSAMPLE as f64;
        let share = |value: f64, (from, to): (f64, f64)| (value - from) / (to - from);
        let shape = |nth: usize| {
            let (shape, color) = shape_of(&plot.shapes, nth);
            let ink = usize::from(color) % PLOT_CURVES.len();
            let color = if color == 15 {
                PLOT_AXIS
            } else {
                PLOT_CURVES[ink]
            };
            (shape, color)
        };

        // A pie has no axes
        if plot.shapes.iter().any(|(shape, _)| *shape == Shape::Slices) {
            for (nth, curve) in plot.curves.iter().enumerate() {
                for &(start, sweep) in curve.iter().flatten() {
                    self.slice(
                        at((0.5, 0.5)),
                        side * 0.45,
                        (start + angle, sweep),
                        shape(nth).1,
                    );
                }
            }

            return true;
        }

        if side >= PLOT_SQUARED_PX * pixel {
            // Named places have no squares between them
            let upright = plot.labels.is_empty().then_some((true, plot.x, width));

            for (upright, ends, long) in upright.into_iter().chain([(false, plot.y, tall)]) {
                let step = square_step(ends, long / (PLOT_SQUARE_PX * pixel));
                let first = (ends.0 / step).ceil();
                let count = ((ends.1 / step).floor() - first).clamp(0.0, 100.0) as usize;

                for nth in 0..=count {
                    let place = share((first + nth as f64) * step, ends);

                    if (0.0..=1.0).contains(&place) {
                        let line = if upright {
                            [at((place, 0.0)), at((place, 1.0))]
                        } else {
                            [at((0.0, place)), at((1.0, place))]
                        };
                        self.own_line(&line, pixel, PLOT_SQUARE, false, None);
                    }
                }
            }
        }

        let zero = |ends| share(0.0, ends).clamp(0.0, 1.0);
        let named = !plot.labels.is_empty();
        let (left, bottom) = (if named { 0.0 } else { zero(plot.x) }, zero(plot.y));

        // A region's slanted lines, pale
        for (nth, curve) in plot.curves.iter().enumerate() {
            if let (Shape::Hatch, color) = shape(nth) {
                for line in curve.iter().flat_map(|line| across(line)) {
                    let points: Vec<(f64, f64)> = line.into_iter().map(at).collect();
                    self.own_line(&points, pixel, (color & !0xff) | 0x60, false, None);
                }
            }
        }

        for (nth, curve) in plot.curves.iter().enumerate() {
            let (Shape::Boxes, color) = shape(nth) else {
                continue;
            };

            for pair in curve.iter().flat_map(|points| points.as_chunks::<2>().0) {
                let ((x0, y0), (x1, y1)) = (pair[0], pair[1]);
                let middle = f64::midpoint(x0, x1);
                // A box is a line as thick as it is wide, half seen
                self.own_line(
                    &[at((middle, y0)), at((middle, y1))],
                    (x1 - x0) * width,
                    (color & !0xff) | 0x80,
                    false,
                    None,
                );
            }
        }

        for axis in [[(0.0, bottom), (1.0, bottom)], [(left, 0.0), (left, 1.0)]] {
            self.own_line(&axis.map(at), pixel, PLOT_AXIS, false, None);
        }

        let thick = (side / 60.0).clamp(pixel, 3.0 * pixel);

        for (nth, curve) in plot.curves.iter().enumerate() {
            let (shape, color) = shape(nth);

            for stretch in curve {
                if shape == Shape::Line {
                    // What its block's shape leaves out is not drawn over the board
                    for line in across(stretch) {
                        let points: Vec<(f64, f64)> = line.into_iter().map(at).collect();
                        self.own_line(&points, thick, color, false, None);
                    }

                    continue;
                }

                let points: Vec<(f64, f64)> = stretch.iter().copied().map(at).collect();

                match shape {
                    Shape::Dots => {
                        for &dot in &points {
                            self.slice(dot, thick, (0.0, 1.0), color);
                        }
                    }
                    Shape::Line | Shape::Hatch | Shape::Boxes | Shape::Slices => {}
                }
            }
        }

        true
    }

    // A slice of a disc: its middle, its radius, where it starts, clockwise from the top, and its share, in turns
    fn slice(&mut self, (x, y): (f64, f64), radius: f64, (start, sweep): (f64, f64), color: u32) {
        let rgba = rgba_of(color >> 8);
        let ends = |middle: f64, most: usize| {
            let held = |value: f64| value.clamp(0.0, most as f64) as usize;
            held((middle - radius).floor())..held((middle + radius).ceil())
        };

        for row in ends(y, self.height) {
            for column in ends(x, self.width) {
                let (dx, dy) = (column as f64 + 0.5 - x, row as f64 + 0.5 - y);
                let turn = dx.atan2(-dy) / std::f64::consts::TAU - start;

                if dx.hypot(dy) <= radius && (sweep >= 1.0 || turn.rem_euclid(1.0) < sweep) {
                    self.set(column, row, rgba);
                }
            }
        }
    }

    // A brick's text written in its box (place, in canvas pixels; scale: canvas pixels a board
    // unit), in its colour's text shade; false when it is not: too small, turned, or empty
    fn text(
        &mut self,
        bricks: &Bricks,
        paints: &Paints,
        i: usize,
        place: (f64, f64, f64, f64),
        scale: f64,
        angle: f64,
    ) -> bool {
        let text = bricks.text.get(i).map_or("", String::as_str);
        let size = text_units(bricks.text_code(i));

        // A small table's cells (docs/specs/one-simple-app.md, item 21)
        if bricks.shape[i] == SHAPE_GRID {
            let inks = GridInks {
                text: rgba_of(paints.text(bricks.color[i]) >> 8),
                line: rgba_of(paints.color_rgb(bricks.stroke_color[i].unwrap_or(bricks.color[i]))),
                fill: |paint| rgba_of(paints.fill_rgb(paint)),
                border: f64::from(border_halves(bricks.border[i], bricks.border_width[i])) / 2.0,
            };
            let font = TextFont::of(bricks.font[i], bricks.line_height[i], "");
            let (columns, rows) = (self.width as i64, self.height as i64);

            return paint_grid(
                text,
                (bricks.text_code(i), font),
                place,
                scale,
                size * scale >= TEXT_MIN_PX * SUPERSAMPLE as f64,
                &inks,
                &mut |column, row, ink, share| {
                    if (0..columns).contains(&column) && (0..rows).contains(&row) {
                        self.blend(column as usize, row as usize, ink, share);
                    }
                },
            );
        }

        // A plot fills its block, under its title's row (plots.ts, plotAreaOf)
        if is_rich(bricks, i) && text.contains(PLOT_MARK) {
            let titles: Vec<&str> = text
                .split('\n')
                .filter(|line| !line.starts_with(PLOT_MARK))
                .collect();
            let wanted = (size * 1.25 + 12.0) * scale;
            let title = if !titles.concat().is_empty() && wanted < place.3 / 2.0 {
                wanted
            } else {
                0.0
            };
            let drawn = self.surface(text, place, title, (angle, scale))
                || self.plot(text, place, title, angle);
            let readable = angle == 0.0 && size * scale >= TEXT_MIN_PX * SUPERSAMPLE as f64;

            if title > 0.0 && readable {
                self.words(
                    bricks,
                    paints,
                    i,
                    &titles.join("\n"),
                    (place.0, place.1, place.2, title),
                    scale,
                );
            }

            return drawn;
        }

        // A turned text is left to the bar: its glyphs are painted upright
        if text.trim().is_empty() || angle != 0.0 || size * scale < TEXT_MIN_PX * SUPERSAMPLE as f64
        {
            return false;
        }

        self.words(bricks, paints, i, text, place, scale)
    }

    // Words written in a box as a brick's own text is
    fn words(
        &mut self,
        bricks: &Bricks,
        paints: &Paints,
        i: usize,
        text: &str,
        place: (f64, f64, f64, f64),
        scale: f64,
    ) -> bool {
        let (x, y, width, height) = place;
        let ink = rgba_of(paints.text(bricks.color[i]) >> 8);
        let (columns, rows) = (self.width as i64, self.height as i64);
        let mut draw = |column: i64, row: i64, coverage: f32, ink: [u8; 4]| {
            if column < 0
                || row < 0
                || column >= columns
                || row >= rows
                || !shown(&self.clips, column as f64 + 0.5, row as f64 + 0.5)
            {
                return;
            }

            let at = (row as usize * self.width + column as usize) * CHANNELS;
            let share = coverage.clamp(0.0, 1.0) * self.fade as f32;

            for c in 0..3 {
                let under = f32::from(self.pixels[at + c]);
                self.pixels[at + c] = (under + (f32::from(ink[c]) - under) * share).round() as u8;
            }
        };

        // Its family, weight and line height (docs/specs/typography.md), and what its look says of it
        // (docs/specs/inspector-looks.md, items 13 to 17)
        let font = TextFont::of(bricks.font[i], bricks.line_height[i], &bricks.style_more[i]);

        // A rich text a line at a time, each in its face and size (docs/specs/rich-text.md)
        if is_rich(bricks, i) {
            let Some(layout) = layout_rich(
                text,
                bricks.text_code(i),
                width / scale,
                height / scale,
                bricks.shape[i],
                bricks.align[i],
                font,
            ) else {
                return false;
            };

            // A block's words in their tones (docs/specs/formulas.md)
            let inks: [[u8; 4]; 8] = std::array::from_fn(|color| {
                if color == 0 {
                    ink
                } else {
                    rgba_of(paints.text(color as u8) >> 8)
                }
            });
            paint_rich(
                &layout,
                (x + width / 2.0, y + height / 2.0),
                scale,
                |column, row, coverage, color| {
                    draw(column, row, coverage, inks[usize::from(color & 7)]);
                },
            );

            return !layout.rows.is_empty();
        }

        let Some(layout) = layout_text(
            text,
            bricks.text_code(i),
            width / scale,
            height / scale,
            bricks.shape[i],
            bricks.align[i],
            font,
        ) else {
            return false;
        };

        paint_text(
            &layout,
            (x + width / 2.0, y + height / 2.0),
            scale,
            |column, row, coverage| draw(column, row, coverage, ink),
        );

        !layout.lines.is_empty()
    }

    // A polyline, each segment stamped every half pixel with a square as wide as the line
    fn line(&mut self, points: &[(f64, f64)], width: f64, color: u32) {
        let rgba = rgba_of(color);
        let half = width / 2.0;
        let mut previous = points.first().copied();

        for &(to_x, to_y) in points {
            let (from_x, from_y) = previous.unwrap_or((to_x, to_y));
            // Every point of a thumbnail's lines lies within it: the count stays bounded
            let steps = ((to_x - from_x).hypot(to_y - from_y) * 2.0)
                .ceil()
                .clamp(1.0, 1_000_000.0);

            for step in 0..=steps as usize {
                let share = step as f64 / steps;
                let (x, y) = (
                    from_x + (to_x - from_x) * share,
                    from_y + (to_y - from_y) * share,
                );
                let left = (x - half).round().max(0.0);
                let top = (y - half).round().max(0.0);
                let right = (x + half).round().max(left + 1.0).min(self.width as f64);
                let bottom = (y + half).round().max(top + 1.0).min(self.height as f64);

                for row in top as usize..bottom.max(0.0) as usize {
                    for column in left as usize..right.max(0.0) as usize {
                        self.set(column, row, rgba);
                    }
                }
            }

            previous = Some((to_x, to_y));
        }
    }

    // An arrow's line with a value of its own (docs/specs/arrow-free-values.md): the pixels whose
    // centre lies within half its width of it, cut square at its ends; or, dotted, in its round
    // dots, twice the width apart (fitted so that one ends the line as one starts it). The pixels
    // in `hole` (left, top, right, bottom), and the dots meeting it, are left out: its label's
    // place. Each pixel is blended once, at the colour's opacity (0xRRGGBBAA)
    fn own_line(
        &mut self,
        points: &[(f64, f64)],
        width: f64,
        color: u32,
        dotted: bool,
        hole: Option<[f64; 4]>,
    ) {
        let half = width / 2.0;
        let held = |value: f64, most: usize| value.clamp(0.0, most as f64) as usize;
        let (mut left, mut top) = (f64::INFINITY, f64::INFINITY);
        let (mut right, mut bottom) = (f64::NEG_INFINITY, f64::NEG_INFINITY);

        for &(x, y) in points {
            (left, top) = (left.min(x), top.min(y));
            (right, bottom) = (right.max(x), bottom.max(y));
        }

        let (x0, y0) = (
            held((left - half).floor(), self.width),
            held((top - half).floor(), self.height),
        );
        let (x1, y1) = (
            held((right + half).ceil(), self.width),
            held((bottom + half).ceil(), self.height),
        );

        if x0 >= x1 || y0 >= y1 {
            return;
        }

        // The pixels the line covers, within its own box
        let columns = x1 - x0;
        let mut covered = vec![false; columns * (y1 - y0)];

        if dotted {
            let total = length_of(points);
            let dots = ((total - width) / (2.0 * width)).round().max(0.0);
            let period = if dots > 0.0 {
                (total - width) / dots
            } else {
                0.0
            };

            for dot in 0..=dots as usize {
                let (x, y) = point_along(points, half + dot as f64 * period);
                let met = hole.is_some_and(|[left, top, right, bottom]| {
                    x + half > left && x - half < right && y + half > top && y - half < bottom
                });

                if met {
                    continue;
                }

                for row in held((y - half).floor(), y1).max(y0)..held((y + half).ceil(), y1) {
                    for column in held((x - half).floor(), x1).max(x0)..held((x + half).ceil(), x1)
                    {
                        let (dx, dy) = (column as f64 + 0.5 - x, row as f64 + 0.5 - y);

                        if dx.hypot(dy) <= half {
                            covered[(row - y0) * columns + column - x0] = true;
                        }
                    }
                }
            }
        } else {
            let segments = points.len().saturating_sub(1);

            for (i, pair) in points.windows(2).enumerate() {
                let (from, to) = (pair[0], pair[1]);
                let length = (to.0 - from.0).hypot(to.1 - from.1);

                if length <= 0.0 {
                    continue;
                }

                let (ux, uy) = ((to.0 - from.0) / length, (to.1 - from.1) / length);
                let rows = held((from.1.min(to.1) - half).floor(), y1).max(y0)
                    ..held((from.1.max(to.1) + half).ceil(), y1);

                for row in rows {
                    let dy = row as f64 + 0.5 - from.1;
                    // The columns of the row near the line alone: a long diagonal's box is large
                    let (mut first, mut last) =
                        (from.0.min(to.0) - half - 1.0, from.0.max(to.0) + half + 1.0);

                    if uy.abs() > 1e-6 {
                        let middle = from.0 + dy * ux / uy;
                        let reach = half / uy.abs() + half + 1.0;
                        first = first.max(middle - reach);
                        last = last.min(middle + reach);
                    }

                    for column in held(first.floor(), x1).max(x0)..held(last.ceil(), x1) {
                        let dx = column as f64 + 0.5 - from.0;
                        let along = dx * ux + dy * uy;

                        // Cut square at the line's two ends, round at its corners
                        if (i == 0 && along < 0.0) || (i + 1 == segments && along > length) {
                            continue;
                        }

                        let on = along.clamp(0.0, length);

                        if (dx - on * ux).hypot(dy - on * uy) <= half {
                            covered[(row - y0) * columns + column - x0] = true;
                        }
                    }
                }
            }
        }

        let rgba = rgba_of(color >> 8);
        let opacity = f64::from(color & 0xff) / 255.0;

        for (at, _) in covered.iter().enumerate().filter(|&(_, &on)| on) {
            let (column, row) = (x0 + at % columns, y0 + at / columns);
            let (x, y) = (column as f64 + 0.5, row as f64 + 0.5);
            let hidden = hole.is_some_and(|[left, top, right, bottom]| {
                x >= left && x <= right && y >= top && y <= bottom
            });

            if !hidden {
                self.blend(column, row, rgba, opacity);
            }
        }
    }

    // An arrow's label written about its centre (in canvas pixels; scale: canvas pixels a board
    // unit), in its line's colour at its opacity (0xRRGGBBAA)
    fn label(&mut self, layout: &TextLayout, centre: (f64, f64), scale: f64, color: u32) {
        let rgba = rgba_of(color >> 8);
        let opacity = f64::from(color & 0xff) / 255.0;

        paint_text(layout, centre, scale, |column, row, coverage| {
            if let (Ok(column), Ok(row)) = (usize::try_from(column), usize::try_from(row))
                && column < self.width
                && row < self.height
            {
                let share = f64::from(coverage.clamp(0.0, 1.0)) * opacity;
                self.blend(column, row, rgba, share);
            }
        });
    }

    // A child's thumbnail drawn in a rectangle of canvas pixels, each pixel the nearest of its own
    fn picture(&mut self, place: (f64, f64, f64, f64), child: &Child) {
        let (x, y, width, height) = place;

        if width <= 0.0 || height <= 0.0 {
            return;
        }

        let x0 = x.floor().max(0.0) as usize;
        let y0 = y.floor().max(0.0) as usize;
        let x1 = ((x + width).ceil().max(0.0) as usize).min(self.width);
        let y1 = ((y + height).ceil().max(0.0) as usize).min(self.height);

        for row in y0..y1 {
            let v = (row as f64 + 0.5 - y) / height;

            if !(0.0..1.0).contains(&v) {
                continue;
            }

            let source_row = ((v * child.height as f64) as usize).min(child.height - 1);

            for column in x0..x1 {
                let u = (column as f64 + 0.5 - x) / width;

                if !(0.0..1.0).contains(&u) {
                    continue;
                }

                let source_column = ((u * child.width as f64) as usize).min(child.width - 1);
                let index =
                    usize::from(child.image.indices[source_row * child.width + source_column]);
                let rgb = child
                    .image
                    .palette
                    .get(index * 3..index * 3 + 3)
                    .unwrap_or(&[0, 0, 0]);
                self.set(column, row, [rgb[0], rgb[1], rgb[2], 255]);
            }
        }
    }

    // The canvas brought down to the thumbnail's size, each pixel the mean of the SUPERSAMPLE ×
    // SUPERSAMPLE it covers
    fn reduced(&self) -> Vec<u8> {
        let (width, height) = (self.width / SUPERSAMPLE, self.height / SUPERSAMPLE);
        let mut pixels = vec![255u8; width * height * CHANNELS];
        let area = (SUPERSAMPLE * SUPERSAMPLE) as u32;

        for row in 0..height {
            for column in 0..width {
                let mut sums = [0u32; 3];

                for dy in 0..SUPERSAMPLE {
                    for dx in 0..SUPERSAMPLE {
                        let at =
                            ((row * SUPERSAMPLE + dy) * self.width + column * SUPERSAMPLE + dx)
                                * CHANNELS;

                        for (c, sum) in sums.iter_mut().enumerate() {
                            *sum += u32::from(self.pixels[at + c]);
                        }
                    }
                }

                let at = (row * width + column) * CHANNELS;

                for (c, sum) in sums.iter().enumerate() {
                    pixels[at + c] = ((sum + area / 2) / area) as u8;
                }
            }
        }

        pixels
    }
}

// Whether a point of a shape's own frame (from its centre) lies in it, its half axes given
fn within(shape: u8, dx: f64, dy: f64, half_x: f64, half_y: f64) -> bool {
    let (u, v) = (dx / half_x, dy / half_y);

    match shape {
        SHAPE_ELLIPSE => u * u + v * v <= 1.0,
        SHAPE_DIAMOND => u.abs() + v.abs() <= 1.0,
        _ => u.abs() <= 1.0 && v.abs() <= 1.0,
    }
}

// The signed distance from a point of a shape's own frame (from its centre) to its outline, its half
// axes given: negative inside; an ellipse's to first order, as the board's shader
fn shape_distance(shape: u8, dx: f64, dy: f64, half_x: f64, half_y: f64) -> f64 {
    match shape {
        SHAPE_ELLIPSE => {
            let k0 = (dx / half_x).hypot(dy / half_y);
            let k1 = (dx / (half_x * half_x)).hypot(dy / (half_y * half_y));

            if k0 < 1e-4 {
                -half_x.min(half_y)
            } else {
                k0 * (k0 - 1.0) / k1
            }
        }
        SHAPE_DIAMOND => {
            // To the nearest side's segment
            let (x, y) = (dx.abs(), dy.abs());
            let (bx, by) = (half_x - 2.0 * x, half_y - 2.0 * y);
            let length = half_x * half_x + half_y * half_y;
            let t = ((bx * half_x - by * half_y) / length).clamp(-1.0, 1.0);
            let distance = (x - 0.5 * half_x * (1.0 - t)).hypot(y - 0.5 * half_y * (1.0 + t));
            distance * (x * half_y + y * half_x - half_x * half_y).signum()
        }
        _ => {
            let (x, y) = (dx.abs() - half_x, dy.abs() - half_y);
            x.max(0.0).hypot(y.max(0.0)) + x.max(y).min(0.0)
        }
    }
}

// The drop shadows a brick shows, from the lowest to the highest: its column's, then those of its look
// (docs/specs/inspector-looks.md, item 10). A free text and a stroke have none
fn shadows_of(bricks: &Bricks, i: usize, style: &StyleMore) -> Vec<Shade> {
    if matches!(bricks.shape[i], SHAPE_TEXT | SHAPE_STROKE) {
        return Vec::new();
    }

    let packed = bricks.shadow.get(i).copied().unwrap_or(NO_SHADOW);
    let column = (packed != NO_SHADOW).then(|| {
        let shadow = unpack_shadow(packed);
        Shade {
            x: shadow.x.into(),
            y: shadow.y.into(),
            blur: shadow.blur.into(),
            spread: 0,
            color: shadow.color,
            opacity: 100,
        }
    });
    column
        .into_iter()
        .chain(
            style
                .effects
                .iter()
                .filter_map(|effect| match &effect.kind {
                    EffectKind::Drop(shade) if !effect.hidden => Some(*shade),
                    _ => None,
                }),
        )
        .collect()
}

// How far a shadow reaches past its brick's box, in board units: its blur, its spread and its larger
// offset
fn shadow_reach(shade: &Shade) -> f64 {
    f64::from((shade.blur + shade.spread + shade.x.abs().max(shade.y.abs())).max(0))
}

fn rgba_of(color: u32) -> [u8; 4] {
    [(color >> 16) as u8, (color >> 8) as u8, color as u8, 255]
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::SHAPE_RECTANGLE;

    #[test]
    fn fits_the_contents_in_the_box_inset_by_its_margin_centred() {
        // A box of 1 000 × 500: a margin of 40, an inner box of 920 × 420
        let (x, y, width, height) = thumb_rect((100.0, 200.0, 1000.0, 500.0), 200.0, 100.0);
        // The contents, twice as wide as high, fit the inner height: 840 × 420, centred
        assert!((width - 840.0).abs() < 1e-9);
        assert!((height - 420.0).abs() < 1e-9);
        assert!((x - (100.0 + 40.0 + 40.0)).abs() < 1e-9);
        assert!((y - 240.0).abs() < 1e-9);
    }

    #[test]
    fn fits_tall_contents_by_their_height_and_keeps_their_ratio() {
        let (x, y, width, height) = thumb_rect((0.0, 0.0, 400.0, 400.0), 50.0, 200.0);
        // A margin of 32, an inner square of 336: the contents 84 × 336, centred across
        assert!((height - 336.0).abs() < 1e-9);
        assert!((width - 84.0).abs() < 1e-9);
        assert!((x - (32.0 + (336.0 - 84.0) / 2.0)).abs() < 1e-9);
        assert!((y - 32.0).abs() < 1e-9);
        assert!((width / height - 50.0 / 200.0).abs() < 1e-12);
    }

    #[test]
    fn shows_nothing_for_empty_bounds() {
        assert_eq!(
            thumb_rect((0.0, 0.0, 100.0, 50.0), 0.0, 10.0),
            (50.0, 25.0, 0.0, 0.0)
        );
    }

    #[test]
    fn sizes_a_picture_to_its_long_side_with_the_ratio_of_its_bounds() {
        let (width, height, bounds) = picture_size([0.0, 0.0, 1000.0, 500.0]);
        assert_eq!(width, THUMB_SIDE);
        // 1 060 × 560 once padded: 384 × 203
        assert_eq!(height, 203);
        let (shown_width, shown_height) = (bounds[2] - bounds[0], bounds[3] - bounds[1]);
        assert!((shown_width / shown_height - width as f64 / height as f64).abs() < 1e-9);
        // Padded by 3 % of the larger side at least on each side
        assert!(bounds[0] <= -30.0 + 1e-9 && bounds[2] >= 1030.0 - 1e-9);
    }

    #[test]
    fn paints_a_white_box_on_a_white_frame_with_a_grey_outline() {
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 400.0,
            height: 400.0,
            fill: 0,
            ..Brick::default()
        });
        let painted = paint_inside(
            1,
            &bricks,
            &[1],
            &[],
            &RegionClips::default(),
            &Paints::default(),
            &HashMap::new(),
            0xffffff,
            None,
        )
        .expect("a picture");
        let pixel = |column: usize, row: usize| {
            let at = (row * painted.width + column) * CHANNELS;
            [
                painted.pixels[at],
                painted.pixels[at + 1],
                painted.pixels[at + 2],
            ]
        };
        // The middle white, the box's edge grey (the pad is 3 %, about 11 pixels)
        let middle = painted.width / 2;
        assert_eq!(pixel(middle, middle), [0xff, 0xff, 0xff]);
        let edge = (0..middle)
            .find(|&column| pixel(column, middle) != [0xff, 0xff, 0xff])
            .expect("an outline");
        assert!(pixel(edge, middle)[0] < 0xff);
        assert!((9..14).contains(&edge), "the outline at {edge}");
        // A region that holds nothing paints nothing
        assert!(
            paint_inside(
                1,
                &Bricks::default(),
                &[],
                &[],
                &RegionClips::default(),
                &Paints::default(),
                &HashMap::new(),
                0,
                None
            )
            .is_none()
        );
    }

    // An arrow from (0, 0) to (400, 0) over a white board 400 × 200
    fn arrow_painted(change: impl FnOnce(&mut ArrowFields), paints: &Paints) -> Painted {
        let end = |x: f64| applied_contracts::arrow::ArrowEnd {
            brick: None,
            side: SIDE_E,
            at: 0.5,
            x,
            y: 0.0,
            arrow: None,
            carried: false,
        };
        let mut arrow = ArrowFields {
            start: end(0.0),
            end: end(400.0),
            width: ARROW_THIN,
            dashed: false,
            start_head: 0,
            end_head: 0,
            route: applied_contracts::arrow::ROUTE_STRAIGHT,
            bends: Vec::new(),
            text: String::new(),
            text_size: 1,
            label_at: 0.5,
            color: 0,
            groups: Vec::new(),
            locked: false,
            line_width: 0,
            text_px: 0,
            line_height: 0,
            dotted: false,
            order: None,
            hidden: false,
            name: String::new(),
            definition: String::new(),
        };
        change(&mut arrow);

        let arrows = [(1, arrow)];
        // Sharp, over bounds of its own: 1 536 pixels for 400 units
        paint_inside(
            1,
            &Bricks::default(),
            &[],
            &arrows,
            &RegionClips::default(),
            paints,
            &HashMap::new(),
            0xffffff,
            Some([0.0, -100.0, 400.0, 100.0]),
        )
        .expect("a picture")
    }

    // The red of a pixel at a place of the board, in an arrow's picture
    fn red_at(painted: &Painted, x: f64, y: f64) -> u8 {
        let scale = painted.width as f64 / 400.0;
        let (column, row) = ((x * scale) as usize, ((y + 100.0) * scale) as usize);
        painted.pixels[(row * painted.width + column) * CHANNELS]
    }

    #[test]
    fn paints_an_arrows_own_width_and_dots_and_the_others_as_before() {
        let paints = Paints::default();
        let common = arrow_painted(|_| {}, &paints);
        assert!(red_at(&common, 101.0, 0.0) < 0x40);
        assert_eq!(red_at(&common, 101.0, 2.0), 0xff);

        let wide = arrow_painted(|arrow| arrow.line_width = 24, &paints);
        assert!(red_at(&wide, 101.0, 5.5) < 0x40 && red_at(&wide, 101.0, -5.5) < 0x40);
        assert_eq!(red_at(&wide, 101.0, 6.5), 0xff);

        // Dots of 12 near 24 apart (400 − 12 is 16 periods of 24.25): round, white between
        let dotted = arrow_painted(
            |arrow| {
                arrow.line_width = 24;
                arrow.dashed = true;
                arrow.dotted = true;
            },
            &paints,
        );
        let centre = 6.0 + 24.25 * 4.0;
        assert!(red_at(&dotted, centre, 0.0) < 0x40);
        assert!(red_at(&dotted, centre, 5.5) < 0x40);
        assert_eq!(red_at(&dotted, centre + 5.5, 5.5), 0xff);
        assert_eq!(red_at(&dotted, centre + 12.0, 0.0), 0xff);
    }

    #[test]
    fn paints_a_see_through_arrow_once_at_its_opacity() {
        let paints = Paints::new(&[(100, 0x0000_0066)]);
        let painted = arrow_painted(
            |arrow| {
                arrow.line_width = 24;
                arrow.color = 100;
            },
            &paints,
        );
        // Black at 40 % over white
        assert_eq!(red_at(&painted, 101.0, 0.0), 153);
        assert_eq!(red_at(&painted, 101.0, 4.0), 153);
    }

    #[test]
    fn writes_a_label_of_its_own_size_the_line_cut_around_it() {
        let paints = Paints::default();
        let painted = arrow_painted(
            |arrow| {
                arrow.text = "HH".into();
                arrow.text_px = 40;
            },
            &paints,
        );
        let dark = |y: f64| (150..250).any(|x| red_at(&painted, f64::from(x), y) < 0x80);
        // The capitals 10 units over the line; beside them, white where the line is cut, then the
        // line
        assert!(dark(-10.0) && !dark(30.0));
        assert!(red_at(&painted, 100.0, 0.0) < 0x40);
        assert_eq!(red_at(&painted, 168.0, 0.0), 0xff);
        // A preset's label stays out of the thumbnails, as before
        let before = arrow_painted(|arrow| arrow.text = "HH".into(), &paints);
        assert!(red_at(&before, 200.0, 0.0) < 0x40);
    }

    #[test]
    fn paints_a_shadow_around_its_brick_and_a_filled_box_in_its_pictures_average() {
        use applied_contracts::brick::{Shadow, pack_shadow};

        // A board's own black at 50 %
        let paints = Paints::new(&[(9, 0x00_00_00_80)]);
        let shadow = pack_shadow(Shadow {
            x: 0,
            y: 40,
            blur: 20,
            color: 9,
        });
        let painted = |shadow: u32, shape: u8, image: &str| {
            let mut bricks = Bricks::default();
            bricks.push(&Brick {
                x: 0.0,
                y: 0.0,
                width: 400.0,
                height: 400.0,
                shape,
                shadow,
                image: image.to_owned(),
                image_average: 0x12_34_56,
                ..Brick::default()
            });
            paint_inside(
                1,
                &bricks,
                &[1],
                &[],
                &RegionClips::default(),
                &paints,
                &HashMap::new(),
                0xffffff,
                None,
            )
            .expect("a picture")
        };
        let red = |painted: &Painted, x: f64, y: f64| {
            let scale = painted.width as f64 / (painted.bounds[2] - painted.bounds[0]);
            let column = ((x - painted.bounds[0]) * scale) as usize;
            let row = ((y - painted.bounds[1]) * scale) as usize;
            painted.pixels[(row * painted.width + column) * CHANNELS]
        };

        let shaded = painted(shadow, SHAPE_RECTANGLE, "");
        // Its bounds hold the shadow
        assert!(shaded.bounds[3] >= 460.0);
        // Below the box half black, above it nothing, and nothing through the white box
        assert!((0x7c..=0x84).contains(&red(&shaded, 200.0, 410.0)));
        assert_eq!(red(&shaded, 200.0, -10.0), 0xff);
        assert_eq!(red(&shaded, 200.0, 380.0), 0xff);

        // A free text has none
        let text = painted(shadow, SHAPE_TEXT, "");
        assert!(text.bounds[3] < 460.0);

        // An ellipse filled with a picture: its average in it, the ground at its box's corner
        let pictured = painted(0, SHAPE_ELLIPSE, &"ab".repeat(32));
        assert_eq!(red(&pictured, 200.0, 200.0), 0x12);
        assert_eq!(red(&pictured, 10.0, 10.0), 0xff);
    }

    #[test]
    fn paints_a_gradient_with_its_corners_its_sides_and_its_opacity() {
        // Two of the board's own colours, red and blue
        let paints = Paints::new(&[(20, 0xff_00_00_ff), (21, 0x00_00_ff_ff)]);
        let painted = |style: &str| {
            let mut bricks = Bricks::default();
            bricks.push(&Brick {
                width: 400.0,
                height: 200.0,
                style_more: style.to_owned(),
                ..Brick::default()
            });
            paint_inside(
                1,
                &bricks,
                &[1],
                &[],
                &RegionClips::default(),
                &paints,
                &HashMap::new(),
                0xffffff,
                None,
            )
            .expect("a picture")
        };
        let pixel = |painted: &Painted, x: f64, y: f64| {
            let scale = painted.width as f64 / (painted.bounds[2] - painted.bounds[0]);
            let column = ((x - painted.bounds[0]) * scale) as usize;
            let row = ((y - painted.bounds[1]) * scale) as usize;
            let at = (row * painted.width + column) * CHANNELS;
            [
                painted.pixels[at],
                painted.pixels[at + 1],
                painted.pixels[at + 2],
            ]
        };

        let across = painted("fills:l,90,0,20,100,100,21,100 corners:100,0,0,0 sides:b");
        let (left, right) = (pixel(&across, 20.0, 150.0), pixel(&across, 380.0, 50.0));
        assert!(left[0] > 0xe0 && left[2] < 0x20, "{left:?}");
        assert!(right[0] < 0x20 && right[2] > 0xe0, "{right:?}");
        // Its top left corner is the ground, its top right one square, without a line
        assert_eq!(pixel(&across, 10.0, 10.0), [0xff; 3]);
        assert!(pixel(&across, 398.0, 2.0)[2] > 0xe0);
        // A line under it alone
        let line = |y: f64| (pixel(&across, 200.0, y)[1], pixel(&across, 200.0, 100.0)[1]);
        let (under, inside) = line(199.0);
        assert!(under > inside + 0x30, "{under} {inside}");
        let (above, inside) = line(1.0);
        assert!(above < inside + 0x10, "{above} {inside}");

        // Whole, half of it seen: its line as well as its fill
        let faded = painted("fills:c,20,100 opacity:50");
        assert_eq!(pixel(&faded, 200.0, 100.0), [0xff, 0x80, 0x80]);
    }

    #[test]
    fn paints_each_drop_shadow_of_a_look_with_its_spread_and_no_other_effect() {
        let paints = Paints::new(&[(9, 0x0000_00ff)]);
        let painted = |style_more: &str| {
            let mut bricks = Bricks::default();
            bricks.push(&Brick {
                width: 400.0,
                height: 400.0,
                shape: SHAPE_RECTANGLE,
                style_more: style_more.to_owned(),
                ..Brick::default()
            });
            paint_inside(
                1,
                &bricks,
                &[1],
                &[],
                &RegionClips::default(),
                &paints,
                &HashMap::new(),
                0xffffff,
                None,
            )
            .expect("a picture")
        };
        let red = |painted: &Painted, x: f64, y: f64| {
            let scale = painted.width as f64 / (painted.bounds[2] - painted.bounds[0]);
            let column = ((x - painted.bounds[0]) * scale) as usize;
            let row = ((y - painted.bounds[1]) * scale) as usize;
            painted.pixels[(row * painted.width + column) * CHANNELS]
        };

        // Sharp, 40 units all around at 50 %; a second one 60 below, black
        let two = painted("effects:d,0,0,0,40,9,50;d,0,60,0,0,9,100");
        assert!(two.bounds[0] <= -40.0 && two.bounds[3] >= 460.0);
        assert!((0x7c..=0x84).contains(&red(&two, -20.0, 200.0)));
        assert!((0x7c..=0x84).contains(&red(&two, 200.0, -20.0)));
        assert!(red(&two, 200.0, 450.0) < 0x10);

        // Hidden, inner or blurs: as without any
        let none = painted("");
        for look in ["effects:-d,0,0,0,40,9,50", "effects:i,0,0,8,0,9,50;l,8;b,8"] {
            let other = painted(look);
            assert_eq!(other.bounds, none.bounds, "{look}");
            assert_eq!(other.pixels, none.pixels, "{look}");
        }
    }

    #[test]
    fn paints_a_parallelogram_to_its_outline_and_a_fill_seen_through_its_border_opaque() {
        use applied_contracts::look::{CORNERS_SQUARE, Look, pack_look};

        let look = |corners: u16, slant: u16, opacity: u16| {
            pack_look(Look {
                corners,
                slant,
                points: 0,
                opacity,
            })
        };
        let mut bricks = Bricks::default();
        bricks.push(&Brick {
            x: 0.0,
            y: 0.0,
            width: 1000.0,
            height: 500.0,
            fill: 2,
            border: 1,
            look: look(CORNERS_SQUARE, 2, 2),
            ..Brick::default()
        });
        let painted = paint_inside(
            1,
            &bricks,
            &[1],
            &[],
            &RegionClips::default(),
            &Paints::default(),
            &HashMap::new(),
            0xffffff,
            None,
        )
        .expect("a picture");
        let scale = painted.width as f64 / (painted.bounds[2] - painted.bounds[0]);
        let pixel = |x: f64, y: f64| {
            let column = ((x - painted.bounds[0]) * scale) as usize;
            let row = ((y - painted.bounds[1]) * scale) as usize;
            let at = (row * painted.width + column) * CHANNELS;
            [
                painted.pixels[at],
                painted.pixels[at + 1],
                painted.pixels[at + 2],
            ]
        };
        // Beside the slant, near the top-left corner: the ground; in the middle, the blue fill
        // at 50 % over white
        assert_eq!(pixel(40.0, 50.0), [0xff, 0xff, 0xff]);
        assert_eq!(pixel(500.0, 250.0), [0xee, 0xf4, 0xff]);
        // The border along the slant, grey and opaque, where the box's left side is not
        let darkest = |from: f64| {
            (0..40)
                .map(|k| pixel(from + f64::from(k), 50.0)[0])
                .min()
                .expect("pixels")
        };
        assert!(darkest(115.0) < 0xd0, "{}", darkest(115.0));
        assert_eq!(darkest(0.0), 0xff);
    }

    #[test]
    fn a_bake_under_way_as_a_colour_changes_writes_nothing() {
        let mut connection = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut connection).unwrap();
        crate::store::ensure_board(&mut connection).unwrap();
        let planned =
            |connection: &Connection| plan_thumbs(connection, &Shown::default()).unwrap().unwrap();
        let before = planned(&connection);
        forget_thumbs(&connection).unwrap();
        // It was painted in the colour of before
        assert!(write_thumbs(&connection, &before).unwrap().is_none());
        let after = planned(&connection);
        assert!(write_thumbs(&connection, &after).unwrap().is_some());
    }

    #[test]
    fn paints_a_plots_curve_over_its_axes_and_squares() {
        let text = format!(
            "{PLOT_MARK}{}",
            applied_contracts::plot::write_plot(&applied_contracts::plot::PlotShown {
                x: (-1.0, 1.0),
                y: (-1.0, 1.0),
                curves: vec![vec![vec![(0.0, 0.25), (1.0, 0.25)]]],
                ..Default::default()
            })
        );
        let mut canvas = Canvas::new(200, 200, 0xff_ffff);
        assert!(canvas.plot(&text, (0.0, 0.0, 200.0, 200.0), 0.0, 0.0));
        let seen = |x: usize, y: usize| {
            let at = (y * 200 + x) * CHANNELS;
            [
                canvas.pixels[at],
                canvas.pixels[at + 1],
                canvas.pixels[at + 2],
            ]
        };
        // Its curve a quarter up, its two axes through the middle
        assert_eq!(seen(30, 150), [0x33, 0x66, 0xd6]);
        assert_eq!(seen(30, 100), [0x1d, 0x21, 0x28]);
        assert_eq!(seen(100, 30), [0x1d, 0x21, 0x28]);
        let mut other = Canvas::new(200, 200, 0xff_ffff);
        assert!(!other.plot("words", (0.0, 0.0, 200.0, 200.0), 0.0, 0.0));
        assert!((square_step((0.0, 10.0), 5.0) - 2.0).abs() < 1e-12);
    }
}
